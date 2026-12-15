import json
import os
import unittest
import numpy as np

from grouping import (
    FaceRecord,
    GroupState,
    GroupingParams,
    assess_face_quality,
    assign_face_to_group,
    assign_photo_auto_tags_best_first,
    assign_photo_groups_best_first,
    combine_flip_tta,
    compute_retroactive_auto_tags,
    decide_tag_for_face,
    find_same_photo_duplicate_faces,
    l2_normalize,
    landmark_geometry_ok,
    merge_multiscale_detections,
    regroup_all_faces,
)


def make_vec(seed: int, base: np.ndarray | None = None, noise: float = 0.0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    if base is None:
        return l2_normalize(rng.standard_normal(512).astype(np.float32))
    return l2_normalize(base + noise * rng.standard_normal(512).astype(np.float32))


class TestGrouping(unittest.TestCase):
    def test_same_photo_rule_keeps_siblings_apart(self):
        # Two similar-looking people (distance ~0.58, under grouping cutoff 0.62) in the same photo
        arya_base = make_vec(1)
        # Create a sibling vector at cosine distance ~0.55 from arya_base
        ortho = make_vec(2)
        ortho = l2_normalize(ortho - np.dot(ortho, arya_base) * arya_base)
        brother_base = l2_normalize(0.45 * arya_base + np.sqrt(1 - 0.45**2) * ortho)

        groups: dict[str, GroupState] = {}
        f1 = FaceRecord("f1", "photo1", arya_base, "grouped", quality=0.9)
        f2 = FaceRecord("f2", "photo1", brother_base, "grouped", quality=0.9)

        g1, _ = assign_face_to_group(f1, groups)
        g2, _ = assign_face_to_group(f2, groups)

        self.assertIsNotNone(g1)
        self.assertIsNotNone(g2)
        self.assertNotEqual(g1, g2)

    def test_second_best_margin_prevents_sibling_mis_autotag(self):
        arya_base = make_vec(10)
        ortho = make_vec(11)
        ortho = l2_normalize(ortho - np.dot(ortho, arya_base) * arya_base)
        # Put brother at cosine distance ~0.50 from arya, and query halfway between them
        brother_base = l2_normalize(0.50 * arya_base + np.sqrt(1 - 0.50**2) * ortho)
        ambiguous = l2_normalize(0.51 * arya_base + 0.49 * brother_base)

        groups = {
            "g_arya": GroupState(
                group_id="g_arya",
                guest_id="guest_arya",
                confirmed_media_ids={"p1", "p2", "p3"},
                embeddings=[arya_base],
                weights=[1.0],
                confirmed_embeddings=[arya_base],
            ),
            "g_bro": GroupState(
                group_id="g_bro",
                guest_id="guest_bro",
                confirmed_media_ids={"p4", "p5", "p6"},
                embeddings=[brother_base],
                weights=[1.0],
                confirmed_embeddings=[brother_base],
            ),
        }

        face = FaceRecord("f_amb", "p99", ambiguous, "grouped", quality=0.8)
        decision = decide_tag_for_face(face, groups, set(), GroupingParams())
        # Even though distance < 0.52, margin between Arya & Brother is tiny -> asks instead of wrong auto-tag!
        self.assertEqual(decision.action, "ask_confirm")
        self.assertEqual(len(decision.candidates), 2)

    def test_requires_three_confirmations_before_autotag(self):
        base = make_vec(20)
        query = make_vec(21, base=base, noise=0.02)

        groups = {
            "g1": GroupState(
                group_id="g1",
                guest_id="guest_1",
                confirmed_media_ids={"p1", "p2"},  # only 2 confirmations
                embeddings=[base],
                weights=[1.0],
                confirmed_embeddings=[base],
            )
        }
        face = FaceRecord("f1", "p3", query, "grouped", quality=0.9)
        d2 = decide_tag_for_face(face, groups, set(), GroupingParams())
        self.assertEqual(d2.action, "ask_confirm")

        groups["g1"].confirmed_media_ids.add("p_extra")  # now 3 confirmations
        d3 = decide_tag_for_face(face, groups, set(), GroupingParams())
        self.assertEqual(d3.action, "auto_tag")
        self.assertEqual(d3.guest_id, "guest_1")

    def test_face_decline_blocks_rejoining_and_autotag(self):
        base = make_vec(30)
        groups = {
            "g1": GroupState(
                group_id="g1",
                guest_id="guest_1",
                confirmed_media_ids={"p1", "p2", "p3"},
                embeddings=[base],
                weights=[1.0],
                confirmed_embeddings=[base],
            )
        }
        face = FaceRecord("f1", "p4", base, "grouped", quality=0.9, declined_guest_ids={"guest_1"})
        gid, _ = assign_face_to_group(face, groups)
        self.assertNotEqual(gid, "g1")
        decision = decide_tag_for_face(face, groups, set(), GroupingParams())
        self.assertEqual(decision.action, "ask_who")

    def test_regroup_preserves_locked_decisions(self):
        base = make_vec(40)
        locked = {
            "g_named": GroupState(
                group_id="g_named",
                guest_id="guest_a",
                confirmed_media_ids={"p1"},
                face_ids=["f_locked"],
                media_ids={"p1"},
                embeddings=[base],
                weights=[1.0],
                confirmed_embeddings=[base],
            )
        }
        f_locked = FaceRecord("f_locked", "p1", base, "grouped", is_locked=True, group_id="g_named")
        f_new = FaceRecord("f_new", "p2", make_vec(41, base=base, noise=0.02), "grouped", quality=0.9)

        out = regroup_all_faces([f_locked, f_new], locked)
        self.assertIn("f_new", out["g_named"].face_ids)
        self.assertIn("f_locked", out["g_named"].face_ids)

    def test_landmark_geometry_rejects_bad_false_positives(self):
        # Upside-down / nonsensical landmarks (like a clock)
        box = np.array([0, 0, 100, 100], dtype=np.float32)
        bad_lm = np.array([[30, 80], [70, 80], [50, 50], [35, 20], [65, 20]], dtype=np.float32)
        ok, reason = landmark_geometry_ok(box, bad_lm)
        self.assertFalse(ok)
        self.assertEqual(reason, "bad_vertical_order")

        # Valid upright face landmarks
        good_lm = np.array([[32, 38], [68, 38], [50, 55], [36, 75], [64, 75]], dtype=np.float32)
        ok2, _ = landmark_geometry_ok(box, good_lm)
        self.assertTrue(ok2)

    def test_combine_flip_tta_stays_unit_length(self):
        v = combine_flip_tta(make_vec(50), make_vec(51))
        self.assertAlmostEqual(float(np.linalg.norm(v)), 1.0, places=5)

    def test_regroup_post_pass_merges_split_same_person_but_respects_same_photo(self):
        # Two sub-clusters of the same person (split by initial pair distance ~0.58)
        # whose centroids end up ~0.35 apart should merge in post-pass.
        base = make_vec(60)
        o1 = make_vec(61)
        o1 = l2_normalize(o1 - np.dot(o1, base) * base)
        o2 = make_vec(62)
        o2 = l2_normalize(o2 - np.dot(o2, base) * base - np.dot(o2, o1) * o1)

        # Cluster A around 0.85*base + 0.52*o1; Cluster B around 0.85*base - 0.52*o1 (centroid dist ~0.54? No, dot = 0.7225 - 0.2704 = 0.45 -> dist 0.55)
        # Use 0.90*base +/- 0.43*o1 -> dot = 0.81 - 0.185 = 0.625 -> dist = 0.375 (< 0.48 merge cutoff)
        v_a = l2_normalize(0.90 * base + 0.43 * o1)
        v_b = l2_normalize(0.90 * base - 0.43 * o1)

        # Force initial split with a tight grouping_cutoff=0.25, then verify post-pass merges them
        faces = [
            FaceRecord("fa1", "p1", v_a, "grouped", quality=0.9),
            FaceRecord("fa2", "p2", l2_normalize(v_a + 0.05 * o2), "grouped", quality=0.9),
            FaceRecord("fb1", "p3", v_b, "grouped", quality=0.9),
            FaceRecord("fb2", "p4", l2_normalize(v_b + 0.05 * o2), "grouped", quality=0.9),
        ]
        params = GroupingParams(grouping_cutoff=0.25, merge_centroid_cutoff=0.48, merge_pairwise_cutoff=0.56)
        out = regroup_all_faces(faces, {}, params=params)
        self.assertEqual(len(out), 1)

        # Now put fa1 and fb1 in the SAME photo ("p1") — cannot-link must prevent merging!
        faces_same_photo = [
            FaceRecord("fa1", "p1", v_a, "grouped", quality=0.9),
            FaceRecord("fb1", "p1", v_b, "grouped", quality=0.9),
        ]
        out2 = regroup_all_faces(faces_same_photo, {}, params=params)
        self.assertEqual(len(out2), 2)

    def test_low_embedding_norm_routes_blurry_faces_to_unsure_and_ranks_prominence(self):
        good_lm = np.array([[32, 38], [68, 38], [50, 55], [36, 75], [64, 75]], dtype=np.float32)
        big_box = np.array([0, 0, 300, 300], dtype=np.float32)
        small_box = np.array([0, 0, 60, 60], dtype=np.float32)
        frame_area = 2000.0 * 1500.0

        # Blurry degenerate face (norm 14.5) must be marked unsure, never grouped
        state_blur, q_blur, reason = assess_face_quality(
            small_box, good_lm * 0.6, 0.90, 100.0, 22.0, emb_norm=14.5, frame_area=frame_area
        )
        self.assertEqual(state_blur, "unsure")
        self.assertEqual(reason, "low_confidence")

        # Prominent sharp foreground portrait scores much higher than small background face
        state_fg, q_fg, _ = assess_face_quality(
            big_box, good_lm * 3.0, 0.96, 130.0, 1200.0, emb_norm=25.0, frame_area=frame_area
        )
        state_bg, q_bg, _ = assess_face_quality(
            small_box, good_lm * 0.6, 0.90, 110.0, 180.0, emb_norm=18.5, frame_area=frame_area
        )
        self.assertEqual(state_fg, "grouped")
        self.assertEqual(state_bg, "grouped")
        self.assertGreater(q_fg, q_bg + 0.25)

    def _load_sibling_fixture(self) -> tuple[list[FaceRecord], list[FaceRecord]]:
        fixture_path = os.path.join(
            os.path.dirname(__file__), "fixtures", "sibling_regression_embeddings.json"
        )
        with open(fixture_path) as fp:
            data = json.load(fp)

        def to_records(items, prefix):
            out = []
            for idx, item in enumerate(items):
                emb = l2_normalize(np.array(item["emb"], dtype=np.float32))
                out.append(
                    FaceRecord(
                        face_id=f"{prefix}_{idx}",
                        media_id=item["media_id"],
                        embedding=emb,
                        state="grouped",
                        quality=float(item["quality"]),
                    )
                )
            return out

        person_a = (
            to_records(data["arya_mona"], "a_mona")
            + to_records(data["arya_tanya"], "a_tanya")
            + to_records(data["arya_jasmine"], "a_jasmine")
        )
        person_b = to_records(data["brother_mona"], "b_mona")
        return person_a, person_b

    def test_real_siblings_never_merge_under_regroup(self):
        person_a, person_b = self._load_sibling_fixture()
        a_ids = {f.face_id for f in person_a}
        b_ids = {f.face_id for f in person_b}

        # Test both with real photo IDs AND with all unique photo IDs (disabling same-photo cannot-link)
        for mode, faces in [
            ("real_media_ids", person_a + person_b),
            (
                "unique_media_ids",
                [
                    FaceRecord(
                        face_id=f.face_id,
                        media_id=f"uniq_{f.face_id}",
                        embedding=f.embedding,
                        state="grouped",
                        quality=f.quality,
                    )
                    for f in (person_a + person_b)
                ],
            ),
        ]:
            groups = regroup_all_faces(faces, {})
            for gid, g in groups.items():
                g_set = set(g.face_ids)
                self.assertFalse(
                    (g_set & a_ids) and (g_set & b_ids),
                    f"Sibling leak in mode={mode}, group={gid}: "
                    f"{len(g_set & a_ids)} person_a + {len(g_set & b_ids)} person_b",
                )

            # Person A across all 3 weddings should still consolidate cleanly (>= 95% in primary cluster)
            largest_a = max(len(set(g.face_ids) & a_ids) for g in groups.values())
            self.assertGreaterEqual(
                largest_a / len(a_ids),
                0.95,
                f"Expected >=95% of person_a faces to cluster together in mode={mode}",
            )

    def test_real_siblings_never_merge_online_in_any_order(self):
        person_a, person_b = self._load_sibling_fixture()
        a_ids = {f.face_id for f in person_a}
        b_ids = {f.face_id for f in person_b}

        # Interleaved order (worst-case online arrival) with unique media_ids
        interleaved: list[FaceRecord] = []
        for i in range(max(len(person_a), len(person_b))):
            if i < len(person_a):
                interleaved.append(person_a[i])
            if i < len(person_b):
                interleaved.append(person_b[i])

        for order_name, seq in [
            ("a_then_b", person_a + person_b),
            ("b_then_a", person_b + person_a),
            ("interleaved", interleaved),
        ]:
            groups: dict[str, GroupState] = {}
            counter = 0
            for f in seq:
                rec = FaceRecord(
                    face_id=f.face_id,
                    media_id=f"online_{f.face_id}",
                    embedding=f.embedding,
                    state="grouped",
                    quality=f.quality,
                )
                gid, _ = assign_face_to_group(rec, groups)
                if gid is None:
                    counter += 1
                    gid = f"g{counter}"
                    groups[gid] = GroupState(group_id=gid)
                g = groups[gid]
                g.face_ids.append(rec.face_id)
                g.media_ids.add(rec.media_id)
                g.embeddings.append(rec.embedding)
                g.weights.append(rec.quality)

            for gid, g in groups.items():
                g_set = set(g.face_ids)
                self.assertFalse(
                    (g_set & a_ids) and (g_set & b_ids),
                    f"Online sibling leak in order={order_name}, group={gid}",
                )

    def test_real_brother_never_autotags_as_person_a_when_confirmed(self):
        person_a, person_b = self._load_sibling_fixture()

        # Simulate Person A confirmed with 5 high-quality photos across weddings
        confirmed_a = GroupState(group_id="g_person_a", guest_id="guest_a")
        for f in person_a[:5]:
            confirmed_a.face_ids.append(f.face_id)
            confirmed_a.media_ids.add(f.media_id)
            confirmed_a.confirmed_media_ids.add(f.media_id)
            confirmed_a.embeddings.append(f.embedding)
            confirmed_a.weights.append(f.quality)
            confirmed_a.confirmed_embeddings.append(f.embedding)

        groups = {"g_person_a": confirmed_a}
        for bf in person_b:
            rec = FaceRecord(
                face_id=bf.face_id,
                media_id=f"tagcheck_{bf.face_id}",
                embedding=bf.embedding,
                state="grouped",
                quality=bf.quality,
            )
            decision = decide_tag_for_face(rec, groups, set())
            self.assertNotEqual(
                decision.action,
                "auto_tag",
                f"Brother face {bf.face_id} falsely auto-tagged as {decision.guest_id}",
            )

    def test_already_tagged_best_match_never_promotes_sibling_to_autotag(self):
        # If Guest A is already tagged on the photo and a face matches Guest A best (d=0.05)
        # with Sibling B as #2 (d=0.45), dropping Guest A must NOT promote Sibling B to auto-tag!
        rng = np.random.default_rng(77)
        a_vec = l2_normalize(rng.standard_normal(512).astype(np.float32))
        orth = l2_normalize(rng.standard_normal(512).astype(np.float32))
        orth = l2_normalize(orth - float(np.dot(orth, a_vec)) * a_vec)
        # Put Sibling B at cosine distance ~0.45 from A
        b_vec = l2_normalize(0.55 * a_vec + np.sqrt(1.0 - 0.55**2) * orth)
        query = l2_normalize(0.95 * a_vec + 0.312 * orth)  # matches A closely, ~0.45 from B

        groups = {
            "g_a": GroupState(
                group_id="g_a",
                guest_id="guest_a",
                confirmed_media_ids={"p1", "p2", "p3"},
                embeddings=[a_vec],
                weights=[1.0],
                confirmed_embeddings=[a_vec],
            ),
            "g_b": GroupState(
                group_id="g_b",
                guest_id="guest_b",
                confirmed_media_ids={"p4", "p5", "p6"},
                embeddings=[b_vec],
                weights=[1.0],
                confirmed_embeddings=[b_vec],
            ),
        }
        face = FaceRecord("f_dup", "p99", query, "grouped", quality=0.9)
        decision = decide_tag_for_face(face, groups, {"guest_a"})
        self.assertEqual(decision.action, "none")

    def test_regroup_clears_stale_group_id_on_detached_unsure_face(self):
        base = make_vec(301)
        far_unsure = make_vec(302)  # orthogonal, far from base
        locked_named = GroupState(
            group_id="g_named",
            guest_id="guest_1",
            confirmed_media_ids={"p1", "p2", "p3"},
            face_ids=["f_locked"],
            media_ids={"p1"},
            embeddings=[base],
            weights=[1.0],
            confirmed_embeddings=[base],
        )
        unsure_face = FaceRecord(
            face_id="f_unsure",
            media_id="p2",
            embedding=far_unsure,
            state="unsure",
            quality=0.3,
            is_locked=False,
            group_id="g_named",  # stale attachment to named guest's group
        )
        regroup_all_faces([unsure_face], {"g_named": locked_named})
        self.assertIsNone(unsure_face.group_id)

    def test_same_photo_higher_quality_sibling_cannot_steal_autotag(self):
        # Face 0 (brother, higher quality so sorted first) is at d=0.49 from Arya;
        # Face 1 (actual Arya, lower quality) is at d=0.14 from Arya.
        # Joint best-match-first MUST tag Face 1 as Arya and leave Face 0 untagged.
        named_candidates = {
            0: [("guest_arya", 5, 0.49)],
            1: [("guest_arya", 5, 0.14)],
        }
        tags = assign_photo_auto_tags_best_first(
            named_candidates_by_face=named_candidates,
            existing_guest_ids=set(),
            declined_by_face={0: set(), 1: set()},
        )
        self.assertEqual(tags, {1: "guest_arya"})

    def test_same_photo_higher_quality_sibling_cannot_steal_group(self):
        # Face 0 (brother) is at d=0.49 from Arya's group; Face 1 (actual Arya) is at d=0.14.
        # Joint best-match-first MUST assign Face 1 to g_arya and leave Face 0 unassigned.
        candidates = {
            0: [("g_arya", "guest_arya", 0.49)],
            1: [("g_arya", "guest_arya", 0.14)],
        }
        assigned = assign_photo_groups_best_first(
            candidates_by_face=candidates,
            used_group_ids=set(),
            existing_guest_ids=set(),
            declined_by_face={0: set(), 1: set()},
            complete_link_ok=lambda _idx, _gid: True,
        )
        self.assertEqual(assigned, {1: "g_arya"})

    def test_regroup_higher_quality_sibling_in_same_photo_cannot_steal_locked_group(self):
        # In regroup_all_faces, if a brother has higher quality than Arya in the same photo
        # and is at d=0.45 from Arya's locked group while Arya is at d=0.10, Arya must still
        # claim the locked group and the brother must be placed in a separate group.
        rng = np.random.default_rng(404)
        arya_vec = l2_normalize(rng.standard_normal(512).astype(np.float32))
        orth = l2_normalize(rng.standard_normal(512).astype(np.float32))
        orth = l2_normalize(orth - float(np.dot(orth, arya_vec)) * arya_vec)
        # Brother at cosine distance ~0.45 from Arya; Arya at ~0.10
        brother_vec = l2_normalize(0.55 * arya_vec + np.sqrt(1.0 - 0.55**2) * orth)
        arya_photo_vec = l2_normalize(0.90 * arya_vec + np.sqrt(1.0 - 0.90**2) * orth)

        locked_arya = GroupState(
            group_id="g_arya",
            guest_id="guest_arya",
            confirmed_media_ids={"seed1", "seed2", "seed3"},
            face_ids=["f_seed"],
            media_ids={"seed1"},
            embeddings=[arya_vec],
            weights=[1.0],
            confirmed_embeddings=[arya_vec],
        )
        brother_face = FaceRecord(
            "f_brother", "photo_both", brother_vec, "grouped", quality=0.95
        )
        arya_face = FaceRecord(
            "f_arya", "photo_both", arya_photo_vec, "grouped", quality=0.72
        )
        regroup_all_faces([brother_face, arya_face], {"g_arya": locked_arya})
        self.assertEqual(arya_face.group_id, "g_arya")
        self.assertNotEqual(brother_face.group_id, "g_arya")

    def test_merge_multiscale_detections_keeps_higher_score_and_distant_faces(self):
        # Overlapping close-up face detected at 1920 (score 0.78) and 640 (score 0.944)
        # plus a distant background face only detected at 1920 (score 0.86).
        box_1920_closeup = np.array([488.0, 536.0, 539.0, 637.0], dtype=np.float32)
        box_640_closeup = np.array([394.0, 444.0, 599.0, 861.0], dtype=np.float32)
        box_1920_distant = np.array([50.0, 60.0, 70.0, 85.0], dtype=np.float32)
        lm_dummy = np.zeros((5, 2), dtype=np.float32)

        merged = merge_multiscale_detections(
            [
                (box_1920_closeup, lm_dummy, 0.78),
                (box_640_closeup, lm_dummy, 0.944),
                (box_1920_distant, lm_dummy, 0.86),
            ],
            iou_threshold=0.4,
        )
        self.assertEqual(len(merged), 2)
        self.assertAlmostEqual(merged[0][2], 0.944, places=3)
        self.assertAlmostEqual(merged[1][2], 0.86, places=3)

    def test_named_group_ignores_single_outlier_seed_under_complete_link(self):
        # Even if a named group contains a single distant/blurry seed photo (> 0.68 away),
        # a new face clearly matching the person's centroid should still join their group.
        base = make_vec(301)
        outlier = make_vec(999)  # orthogonal (~1.0 cosine distance from base)
        locked_named = GroupState(
            group_id="g_christa",
            guest_id="guest_christa",
            confirmed_media_ids={"seed1", "seed2", "seed3", "seed_bad"},
            face_ids=["s1", "s2", "s3", "s_bad"],
            media_ids={"seed1", "seed2", "seed3", "seed_bad"},
            embeddings=[
                make_vec(302, base, 0.015),
                make_vec(303, base, 0.015),
                make_vec(304, base, 0.015),
                outlier,
            ],
            weights=[0.8, 0.8, 0.8, 0.6],
            confirmed_embeddings=[
                make_vec(302, base, 0.015),
                make_vec(303, base, 0.015),
                make_vec(304, base, 0.015),
                outlier,
            ],
        )
        new_face = FaceRecord("f_new", "wedding_1", make_vec(305, base, 0.015), "grouped", quality=0.7)
        # Online assign_face_to_group
        gid, _ = assign_face_to_group(new_face, {"g_christa": locked_named})
        self.assertEqual(gid, "g_christa")

        # Global regroup_all_faces
        new_face_2 = FaceRecord("f_new2", "wedding_2", make_vec(306, base, 0.015), "grouped", quality=0.7)
        regroup_all_faces([new_face_2], {"g_christa": locked_named})
        self.assertEqual(new_face_2.group_id, "g_christa")

    def test_unnamed_group_p90_tolerates_single_outlier_but_blocks_small_cluster_chaining(self):
        base = make_vec(401)
        outlier = make_vec(888)  # ~1.0 distance from base
        # Small unnamed group (2 faces: 1 base, 1 outlier): P90 is ~0.9 > 0.68 -> blocks
        small_grp = GroupState(
            group_id="u_small",
            face_ids=["a", "b"],
            media_ids={"m1", "m2"},
            embeddings=[base, outlier],
            weights=[0.8, 0.8],
        )
        probe = make_vec(402, base, 0.015)
        self.assertGreater(small_grp.p90_distance_to(probe), GroupingParams().complete_link_guard)

        # Larger unnamed group (11 faces: 10 near base, 1 outlier): P90 ignores the single outlier
        large_embs = [make_vec(410 + i, base, 0.015) for i in range(10)] + [outlier]
        large_grp = GroupState(
            group_id="u_large",
            face_ids=[f"f{i}" for i in range(11)],
            media_ids={f"m{i}" for i in range(11)},
            embeddings=large_embs,
            weights=[0.8] * 11,
        )
        self.assertLess(large_grp.p90_distance_to(probe), GroupingParams().complete_link_guard)

    def test_compute_retroactive_auto_tags_backfills_and_respects_guards(self):
        alice_base = make_vec(501)
        bob_base = make_vec(502)

        groups = {
            "g_alice": GroupState(
                group_id="g_alice",
                guest_id="guest_alice",
                confirmed_media_ids={"m1", "m2", "m3"},
                embeddings=[alice_base],
                weights=[1.0],
                confirmed_embeddings=[alice_base],
            ),
            "g_bob": GroupState(
                group_id="g_bob",
                guest_id="guest_bob",
                confirmed_media_ids={"m4", "m5"},  # only 2 confirmations -> not eligible yet
                embeddings=[bob_base],
                weights=[1.0],
                confirmed_embeddings=[bob_base],
            ),
        }

        faces = [
            # Eligible older photo face of Alice
            FaceRecord("f_old_alice", "m_old_1", make_vec(510, alice_base, 0.02), "grouped", quality=0.8),
            # Seed media face -> must NOT be tagged
            FaceRecord("f_seed_alice", "m_seed", make_vec(511, alice_base, 0.02), "grouped", quality=0.9),
            # Declined face -> must NOT be tagged
            FaceRecord(
                "f_declined",
                "m_old_2",
                make_vec(512, alice_base, 0.02),
                "grouped",
                quality=0.8,
                declined_guest_ids={"guest_alice"},
            ),
            # Photo where Alice is already tagged -> must NOT be tagged again
            FaceRecord("f_already_media", "m_old_3", make_vec(513, alice_base, 0.02), "grouped", quality=0.8),
            # Bob only has 2 confirmations -> must NOT be auto-tagged
            FaceRecord("f_old_bob", "m_old_4", make_vec(514, bob_base, 0.02), "grouped", quality=0.8),
        ]

        out = compute_retroactive_auto_tags(
            faces=faces,
            groups=groups,
            photo_media_ids={"m_old_1", "m_old_2", "m_old_3", "m_old_4"},
            existing_tags_by_media={"m_old_3": {"guest_alice"}},
            tagged_face_ids=set(),
        )
        self.assertEqual(out, [("m_old_1", "guest_alice", "f_old_alice")])

    def test_assign_photo_groups_never_promotes_runner_up_when_best_claimed(self):
        # Photobooth strip: Face 0 and Face 1 are both Celine. Face 0 claims g_celine
        # (d=0.20). Face 1's #1 match is also g_celine (d=0.45), with runner-up g_shelly
        # (d=0.52). Face 1 must NOT fall through to g_shelly.
        assigned = assign_photo_groups_best_first(
            candidates_by_face={
                0: [("g_celine", "guest_celine", 0.20)],
                1: [("g_celine", "guest_celine", 0.45), ("g_shelly", "guest_shelly", 0.52)],
            },
            used_group_ids=set(),
            existing_guest_ids=set(),
            declined_by_face={0: set(), 1: set()},
            complete_link_ok=lambda _fidx, _gid: True,
        )
        self.assertEqual(assigned, {0: "g_celine"})

    def test_find_same_photo_duplicate_faces_suppresses_triptych_keeps_siblings(self):
        # Construct two orthogonal unit vectors to control exact cosine distances
        u = np.zeros(512, dtype=np.float32)
        u[0] = 1.0
        v = np.zeros(512, dtype=np.float32)
        v[1] = 1.0
        w = np.zeros(512, dtype=np.float32)
        w[2] = 1.0

        # Panel 1 & Panel 2 of same person: cos = 0.78 -> dist = 0.22 (< 0.40)
        p1 = u
        p2 = l2_normalize(0.78 * u + np.sqrt(1 - 0.78**2) * v)
        # Sibling: cos = 0.53 -> dist = 0.47 (> 0.40)
        sibling = l2_normalize(0.53 * u + np.sqrt(1 - 0.53**2) * w)

        dups = find_same_photo_duplicate_faces(
            embeddings_by_face={0: p1, 1: p2, 2: sibling},
            quality_by_face={0: 0.9, 1: 0.7, 2: 0.8},
            cutoff=0.40,
        )
        # Lower-quality duplicate panel (1) is suppressed; panel 0 and sibling (2) are kept
        self.assertEqual(dups, {1})

        # If p1 is already locked, even a higher-quality unlocked duplicate panel is suppressed
        dups_locked = find_same_photo_duplicate_faces(
            embeddings_by_face={1: p2, 2: sibling},
            quality_by_face={1: 0.95, 2: 0.8},
            locked_embeddings=[p1],
            cutoff=0.40,
        )
        self.assertEqual(dups_locked, {1})

    def test_regroup_never_promotes_runner_up_when_best_claimed_in_same_photo(self):
        u = np.zeros(512, dtype=np.float32)
        u[0] = 1.0
        v = np.zeros(512, dtype=np.float32)
        v[1] = 1.0

        # g_celine at u; face2 is closer to celine (dist ~0.29) than to shelly (dist ~0.46 < 0.54)
        celine_emb = u
        shelly_emb = l2_normalize(-0.2 * u + np.sqrt(1 - 0.04) * v)
        face2_emb = l2_normalize(0.71 * u + 0.70 * v)

        locked_groups = {
            "g_celine": GroupState(
                group_id="g_celine",
                guest_id="guest_celine",
                kind="person",
                face_ids=["f_lock_c"],
                media_ids={"m_seed_c"},
                embeddings=[celine_emb],
                weights=[1.0],
                confirmed_embeddings=[celine_emb],
                confirmed_media_ids={"m_seed_c"},
            ),
            "g_shelly": GroupState(
                group_id="g_shelly",
                guest_id="guest_shelly",
                kind="person",
                face_ids=["f_lock_s"],
                media_ids={"m_seed_s"},
                embeddings=[shelly_emb],
                weights=[1.0],
                confirmed_embeddings=[shelly_emb],
                confirmed_media_ids={"m_seed_s"},
            ),
        }
        faces = [
            FaceRecord(face_id="f1", media_id="m_strip", embedding=celine_emb, state="grouped", quality=0.9),
            FaceRecord(face_id="f2", media_id="m_strip", embedding=face2_emb, state="grouped", quality=0.8),
        ]
        groups = regroup_all_faces(faces, locked_groups, params=GroupingParams())
        self.assertEqual(faces[0].group_id, "g_celine")
        # f2 must NOT be placed into g_shelly
        self.assertNotEqual(faces[1].group_id, "g_shelly")
        self.assertNotIn("f2", groups["g_shelly"].face_ids)


if __name__ == "__main__":
    unittest.main()
