"""Pure face quality, alignment, embedding normalization, and clustering rules.

Kept free of DB/R2 I/O so it can be unit-tested and benchmarked directly.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable, Iterable

import numpy as np

MODEL_NAME = "auraface-v1-int8-qop-tta"

# Standard ArcFace 112x112 5-point destination landmarks
ARCFACE_DST = np.array(
    [
        [38.2946, 51.6963],
        [73.5318, 51.5014],
        [56.0252, 71.7366],
        [41.5493, 92.3655],
        [70.7299, 92.2041],
    ],
    dtype=np.float32,
)


def cosine_distance(a: np.ndarray, b: np.ndarray) -> float:
    return float(1.0 - float(np.dot(a, b)))


def box_iou_xywh(
    a: tuple[float, float, float, float] | np.ndarray,
    b: tuple[float, float, float, float] | np.ndarray,
) -> float:
    ax1, ay1, aw, ah = float(a[0]), float(a[1]), float(a[2]), float(a[3])
    bx1, by1, bw, bh = float(b[0]), float(b[1]), float(b[2]), float(b[3])
    ax2, ay2 = ax1 + aw, ay1 + ah
    bx2, by2 = bx1 + bw, by1 + bh
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    union = aw * ah + bw * bh - inter
    return inter / union if union > 0.0 else 0.0


def merge_multiscale_detections(
    detections: list[tuple[np.ndarray, np.ndarray, float]],
    iou_threshold: float = 0.4,
) -> list[tuple[np.ndarray, np.ndarray, float]]:
    """Merge detections across scales with score-ordered NMS (highest confidence wins)."""
    ordered = sorted(detections, key=lambda d: float(d[2]), reverse=True)
    kept: list[tuple[np.ndarray, np.ndarray, float]] = []
    for box, lm, score in ordered:
        if any(box_iou_xywh(box, kbox) >= iou_threshold for kbox, _klm, _ks in kept):
            continue
        kept.append((box, lm, float(score)))
    return kept


def l2_normalize(vec: np.ndarray) -> np.ndarray:
    v = np.asarray(vec, dtype=np.float32).flatten()
    norm = float(np.linalg.norm(v))
    if norm < 1e-8:
        return v
    return v / norm


def combine_flip_tta(emb_orig: np.ndarray, emb_flip: np.ndarray) -> np.ndarray:
    """Horizontal-flip TTA: averages original and mirrored embeddings, then L2-normalizes."""
    return l2_normalize(l2_normalize(emb_orig) + l2_normalize(emb_flip))


def frontalness(lm: np.ndarray) -> float:
    """0..1 score of how centered the nose is between the eyes (1 = straight on)."""
    le, re, nose = lm[0], lm[1], lm[2]
    eye = re - le
    denom = float(np.dot(eye, eye)) + 1e-6
    t = float(np.dot(nose - le, eye)) / denom
    return float(max(0.0, 1.0 - abs(t - 0.5) * 2.0))


def landmark_geometry_ok(box: np.ndarray, lm: np.ndarray) -> tuple[bool, str | None]:
    """Reject obvious non-face false positives (clocks, glasses, patterns) via 5-point geometry."""
    bw, bh = float(box[2]), float(box[3])
    if bw <= 1 or bh <= 1:
        return False, "tiny_box"

    aspect = bw / bh
    if aspect < 0.45 or aspect > 1.8:
        return False, "bad_aspect"

    le, re, nose, lm_m, rm_m = lm[0], lm[1], lm[2], lm[3], lm[4]
    eye_dist = float(np.linalg.norm(re - le))
    mouth_dist = float(np.linalg.norm(rm_m - lm_m))
    eye_mid_y = 0.5 * (float(le[1]) + float(re[1]))
    mouth_mid_y = 0.5 * (float(lm_m[1]) + float(rm_m[1]))

    # Eyes should be meaningfully spaced relative to face box width
    if eye_dist < 0.16 * bw or eye_dist > 0.85 * bw:
        return False, "bad_eye_spacing"

    # Mouth corners should be below eyes (after upright EXIF rotation)
    if mouth_mid_y <= eye_mid_y + 0.12 * bh:
        return False, "bad_vertical_order"

    # Nose should lie between eye line and mouth line (with small tolerance for tilt)
    if float(nose[1]) < eye_mid_y - 0.1 * bh or float(nose[1]) > mouth_mid_y + 0.08 * bh:
        return False, "bad_nose_position"

    if mouth_dist < 0.10 * bw or mouth_dist > 0.85 * bw:
        return False, "bad_mouth_width"

    return True, None


def assess_face_quality(
    box: np.ndarray,
    lm: np.ndarray,
    det_score: float,
    brightness: float,
    sharpness: float,
    emb_norm: float | None = None,
    frame_area: float | None = None,
) -> tuple[str, float, str | None]:
    """Classify a detected face into ('grouped' | 'unsure') + 0..1 prominence/clarity score.

    The returned quality score (stored in Face.qualityScore) combines ArcFace recognizability
    (pre-normalization L2 norm), frontalness, prominence in the frame, sharpness, and brightness
    so feeds like "Photos of me" can sort best/clearest portraits first.
    """
    geom_ok, geom_reason = landmark_geometry_ok(box, lm)

    bw, bh = float(box[2]), float(box[3])
    size = min(bw, bh)
    front = frontalness(lm)

    # 0..1 sub-scores for prominence & clarity
    size_s = min(1.0, size / 180.0)
    if frame_area and frame_area > 0:
        rel_area = (bw * bh) / frame_area
        # A face taking ~3% of frame area is a prominent foreground portrait
        prominence_s = 0.6 * min(1.0, rel_area / 0.03) + 0.4 * size_s
    else:
        prominence_s = size_s

    norm_s = (
        min(1.0, max(0.0, (emb_norm - 15.0) / 14.0))
        if emb_norm is not None
        else 0.5
    )
    bright_s = min(1.0, max(0.0, (brightness - 25.0) / 80.0))
    sharp_s = min(1.0, sharpness / 400.0)

    quality = float(
        0.30 * norm_s
        + 0.25 * front
        + 0.25 * prominence_s
        + 0.12 * sharp_s
        + 0.08 * bright_s
    )

    if emb_norm is not None and emb_norm < 16.5:
        return "unsure", quality, "low_confidence"
    if not geom_ok and det_score < 0.88:
        return "unsure", quality * 0.5, geom_reason
    if size < 40.0:
        return "unsure", quality, "too_small"
    if front < 0.25:
        return "unsure", quality, "profile"
    if brightness < 35.0:
        return "unsure", quality, "too_dark"
    if sharpness < 45.0:
        return "unsure", quality, "blurry"
    if not geom_ok:
        return "unsure", quality, geom_reason

    return "grouped", quality, None


@dataclass
class FaceRecord:
    face_id: str
    media_id: str
    embedding: np.ndarray
    state: str  # 'grouped' | 'unsure' | 'dismissed'
    quality: float = 0.5
    is_locked: bool = False
    group_id: str | None = None
    declined_guest_ids: set[str] = field(default_factory=set)


@dataclass
class GroupState:
    group_id: str
    guest_id: str | None = None
    kind: str = "person"  # 'person' | 'not_a_guest' | 'not_a_face'
    confirmed_media_ids: set[str] = field(default_factory=set)
    face_ids: list[str] = field(default_factory=list)
    media_ids: set[str] = field(default_factory=set)
    embeddings: list[np.ndarray] = field(default_factory=list)
    weights: list[float] = field(default_factory=list)
    confirmed_embeddings: list[np.ndarray] = field(default_factory=list)

    def centroid(self) -> np.ndarray | None:
        if not self.embeddings:
            return None
        w = np.asarray(self.weights, dtype=np.float32)[:, None]
        stacked = np.stack(self.embeddings, axis=0)
        return l2_normalize((stacked * w).sum(axis=0))

    def confirmed_centroid(self) -> np.ndarray | None:
        if not self.confirmed_embeddings:
            return self.centroid()
        stacked = np.stack(self.confirmed_embeddings, axis=0)
        return l2_normalize(stacked.mean(axis=0))

    def max_distance_to(self, emb: np.ndarray) -> float:
        if not self.embeddings:
            return 2.0
        return max(cosine_distance(emb, e) for e in self.embeddings)

    def p90_distance_to(self, emb: np.ndarray) -> float:
        if not self.embeddings:
            return 2.0
        dists = [cosine_distance(emb, e) for e in self.embeddings]
        return float(np.percentile(dists, 90))


@dataclass
class GroupingParams:
    grouping_cutoff: float = 0.54  # to L2-normalized centroid (tighter than pairwise average)
    complete_link_guard: float = 0.68  # prevents chaining across distinct people
    merge_centroid_cutoff: float = 0.48  # post-pass merge for split unnamed groups
    merge_pairwise_cutoff: float = 0.56  # mean pairwise guard during post-pass merge
    unsure_join_cutoff: float = 0.46
    auto_tag_cutoff: float = 0.52
    ask_band_top: float = 0.58
    second_best_margin: float = 0.06  # if two named guests are within 0.06, ask instead of auto-tag
    confirmations_needed: int = 3
    same_photo_duplicate_cutoff: float = 0.40  # suppress duplicate panels in photobooth strips/collages


@dataclass
class TagDecision:
    action: str  # 'auto_tag' | 'ask_confirm' | 'ask_who' | 'none'
    guest_id: str | None = None
    distance: float | None = None
    candidates: list[tuple[str, float]] = field(default_factory=list)


def assign_face_to_group(
    face: FaceRecord,
    groups: dict[str, GroupState],
    params: GroupingParams = GroupingParams(),
    new_group_id_fn=None,
) -> tuple[str | None, float | None]:
    """Assign a single face to the best valid group using centroid + complete-link guard + same-photo rule."""
    if face.state == "dismissed":
        return None, None

    emb = l2_normalize(face.embedding)
    cutoff = params.grouping_cutoff if face.state == "grouped" else params.unsure_join_cutoff

    best_gid: str | None = None
    best_dist = 2.0
    closest_same_photo_dist = 2.0

    for gid, grp in groups.items():
        if grp.kind != "person":
            continue
        # Respect explicit "not this person" declines
        if grp.guest_id and grp.guest_id in face.declined_guest_ids:
            continue

        centroid = grp.centroid()
        if centroid is None:
            continue

        dist = cosine_distance(emb, centroid)
        if dist >= cutoff:
            continue

        # Hard rule: one person never appears twice in the same photo; track the closest
        # same-photo match so we never promote a #2/#3 runner-up group over it.
        if face.media_id in grp.media_ids:
            if dist < closest_same_photo_dist:
                closest_same_photo_dist = dist
            continue

        # Complete-linkage guard (P90): prevents chaining in unnamed clusters while
        # tolerating a single noisy/outlier face; named groups are already anchored.
        if not grp.guest_id and grp.p90_distance_to(emb) > params.complete_link_guard:
            continue

        if dist < best_dist:
            best_dist = dist
            best_gid = gid

    if best_gid is not None and closest_same_photo_dist < best_dist:
        best_gid = None

    if best_gid is not None:
        grp = groups[best_gid]
        grp.face_ids.append(face.face_id)
        grp.media_ids.add(face.media_id)
        grp.embeddings.append(emb)
        grp.weights.append(max(0.2, face.quality))
        face.group_id = best_gid
        return best_gid, best_dist

    if face.state == "unsure":
        face.group_id = None
        return None, None

    gid = new_group_id_fn() if new_group_id_fn else f"grp_{len(groups) + 1}"
    groups[gid] = GroupState(
        group_id=gid,
        face_ids=[face.face_id],
        media_ids={face.media_id},
        embeddings=[emb],
        weights=[max(0.2, face.quality)],
    )
    face.group_id = gid
    return gid, None


def decide_tag_for_face(
    face: FaceRecord,
    groups: dict[str, GroupState],
    existing_media_guest_ids: set[str],
    params: GroupingParams = GroupingParams(),
) -> TagDecision:
    """Decide whether to auto-tag, ask 'Is this X?', or ask 'Who is this?'."""
    if face.state == "dismissed":
        return TagDecision(action="none")

    emb = l2_normalize(face.embedding)
    scored: list[tuple[str, float, int]] = []

    for grp in groups.values():
        if grp.kind != "person" or not grp.guest_id:
            continue

        c = grp.confirmed_centroid()
        if c is None:
            continue
        d = cosine_distance(emb, c)
        scored.append((grp.guest_id, d, len(grp.confirmed_media_ids)))

    scored.sort(key=lambda item: item[1])
    if not scored:
        return TagDecision(action="ask_who" if face.state == "grouped" else "none")

    best_guest, best_dist, best_conf = scored[0]
    second_dist = scored[1][1] if len(scored) > 1 else 2.0
    margin = second_dist - best_dist

    # Never drop an already-tagged or declined #1 match to promote #2 (e.g. a sibling).
    if best_guest in existing_media_guest_ids:
        return TagDecision(action="none")

    top_candidates = [
        (gid, round(d, 4))
        for gid, d, _ in scored[:3]
        if d <= params.ask_band_top
        and gid not in existing_media_guest_ids
        and gid not in face.declined_guest_ids
    ]

    if best_guest in face.declined_guest_ids:
        return TagDecision(
            action="ask_who" if face.state == "grouped" else "none",
            candidates=top_candidates,
        )

    if (
        best_conf >= params.confirmations_needed
        and best_dist < params.auto_tag_cutoff
        and margin >= params.second_best_margin
    ):
        return TagDecision(
            action="auto_tag",
            guest_id=best_guest,
            distance=best_dist,
            candidates=top_candidates,
        )

    if best_dist <= params.ask_band_top and face.state == "grouped":
        return TagDecision(
            action="ask_confirm",
            guest_id=best_guest,
            distance=best_dist,
            candidates=top_candidates,
        )

    return TagDecision(
        action="ask_who" if face.state == "grouped" else "none",
        candidates=top_candidates,
    )


def find_same_photo_duplicate_faces(
    embeddings_by_face: dict[int, np.ndarray],
    quality_by_face: dict[int, float],
    locked_embeddings: list[np.ndarray] | None = None,
    cutoff: float = 0.40,
) -> set[int]:
    """Identify duplicate appearances of the same person within a single photo (e.g. photobooth strips).

    Any face within `cutoff` cosine distance of a locked face or a higher-quality face in
    the same photo is flagged as a duplicate so only one representative face per person is
    grouped/tagged and the remaining panels stay silent.
    """
    duplicates: set[int] = set()
    kept_embs: list[np.ndarray] = [l2_normalize(e) for e in (locked_embeddings or [])]

    ordered = sorted(
        embeddings_by_face.keys(),
        key=lambda idx: float(quality_by_face.get(idx, 0.0)),
        reverse=True,
    )
    for idx in ordered:
        emb = l2_normalize(embeddings_by_face[idx])
        if any(cosine_distance(emb, ke) < cutoff for ke in kept_embs):
            duplicates.add(idx)
        else:
            kept_embs.append(emb)
    return duplicates


def assign_photo_groups_best_first(
    candidates_by_face: dict[int, list[tuple[str, str | None, float]]],
    used_group_ids: set[str],
    existing_guest_ids: set[str],
    declined_by_face: dict[int, set[str]],
    complete_link_ok: Callable[[int, str], bool],
) -> dict[int, str]:
    """Jointly assign faces in a single photo to existing FaceGroups, closest match first.

    Solves the sibling-steals-group bug: if two faces in the same photo both fall within
    the grouping cutoff of a person's centroid, the closer face always claims that group
    first, preventing a higher-quality lookalike/sibling from stealing it.

    Also prevents runner-up promotion: if a face's closest non-declined group/guest is
    already claimed in the same photo (e.g. a second photobooth panel of the same person),
    we do not fall through to a #2/#3 lookalike group.
    """
    edges: list[tuple[float, int, str, str | None]] = []
    for face_idx, candidates in candidates_by_face.items():
        for gid, guest_id, dist in candidates:
            edges.append((float(dist), face_idx, gid, guest_id))
    edges.sort(key=lambda e: e[0])

    assigned: dict[int, str] = {}
    blocked_by_same_photo: set[int] = set()
    claimed_groups = set(used_group_ids)
    claimed_guests = set(existing_guest_ids)

    for _dist, face_idx, gid, guest_id in edges:
        if face_idx in assigned or face_idx in blocked_by_same_photo:
            continue
        if guest_id and guest_id in declined_by_face.get(face_idx, ()):
            continue
        if gid in claimed_groups or (guest_id and guest_id in claimed_guests):
            blocked_by_same_photo.add(face_idx)
            continue
        # Skip complete-link guard for already-named groups (anchored to a guest).
        if not guest_id and not complete_link_ok(face_idx, gid):
            continue
        assigned[face_idx] = gid
        claimed_groups.add(gid)
        if guest_id:
            claimed_guests.add(guest_id)

    return assigned


def assign_photo_auto_tags_best_first(
    named_candidates_by_face: dict[int, list[tuple[str, int, float]]],
    existing_guest_ids: set[str],
    declined_by_face: dict[int, set[str]],
    params: GroupingParams = GroupingParams(),
) -> dict[int, str]:
    """Jointly assign auto-tags across all faces in a single photo, closest match first.

    For each face we still rank all named guests BEFORE checking existing/declined guests
    (so an already-tagged #1 match never promotes a #2 sibling), then sort qualifying #1
    matches across all faces in the photo by ascending cosine distance so the true person
    always claims their tag before a lookalike/sibling in the same photo can steal it.
    """
    qualifying: list[tuple[float, int, str]] = []
    for face_idx, rows in named_candidates_by_face.items():
        if not rows:
            continue
        best_guest, best_conf, best_dist = rows[0][0], int(rows[0][1]), float(rows[0][2])
        if (
            best_guest in existing_guest_ids
            or best_guest in declined_by_face.get(face_idx, ())
        ):
            continue
        second_dist = float(rows[1][2]) if len(rows) > 1 else 2.0
        margin = second_dist - best_dist
        if (
            best_conf >= params.confirmations_needed
            and best_dist < params.auto_tag_cutoff
            and margin >= params.second_best_margin
        ):
            qualifying.append((best_dist, face_idx, best_guest))

    qualifying.sort(key=lambda item: item[0])

    tags: dict[int, str] = {}
    claimed_guests = set(existing_guest_ids)
    for _dist, face_idx, guest_id in qualifying:
        if guest_id in claimed_guests:
            continue
        tags[face_idx] = guest_id
        claimed_guests.add(guest_id)

    return tags


def compute_retroactive_auto_tags(
    faces: Iterable[FaceRecord],
    groups: dict[str, GroupState],
    photo_media_ids: set[str],
    existing_tags_by_media: dict[str, set[str]],
    tagged_face_ids: set[str],
    params: GroupingParams = GroupingParams(),
) -> list[tuple[str, str, str]]:
    """Compute retroactive (media_id, guest_id, face_id) auto-tags across existing photos.

    Applies the exact same best-match-first, confirmation-count, auto-tag cutoff,
    second-best-margin, and decline rules as process_media(). Only considers unlocked,
    non-dismissed, untagged faces belonging to `photo_media_ids`.
    """
    named_groups: list[tuple[str, int, np.ndarray]] = []
    has_eligible_guest = False
    for grp in groups.values():
        if grp.kind != "person" or not grp.guest_id:
            continue
        c = grp.confirmed_centroid() if grp.confirmed_embeddings else grp.centroid()
        if c is None:
            continue
        conf_count = len(grp.confirmed_media_ids)
        if conf_count >= params.confirmations_needed:
            has_eligible_guest = True
        named_groups.append((grp.guest_id, conf_count, c))

    if not has_eligible_guest:
        return []

    faces_by_media: dict[str, list[FaceRecord]] = {}
    for face in faces:
        if (
            face.is_locked
            or face.state == "dismissed"
            or face.media_id not in photo_media_ids
            or face.face_id in tagged_face_ids
        ):
            continue
        faces_by_media.setdefault(face.media_id, []).append(face)

    results: list[tuple[str, str, str]] = []
    for media_id, media_faces in faces_by_media.items():
        named_candidates_by_face: dict[int, list[tuple[str, int, float]]] = {}
        declined_by_face: dict[int, set[str]] = {}
        for idx, face in enumerate(media_faces):
            declined_by_face[idx] = face.declined_guest_ids
            emb = l2_normalize(face.embedding)
            # Deduplicate by guest_id keeping closest centroid if a guest has multiple groups
            best_by_guest: dict[str, tuple[int, float]] = {}
            for guest_id, conf_count, centroid in named_groups:
                d = cosine_distance(emb, centroid)
                prev = best_by_guest.get(guest_id)
                if prev is None or d < prev[1]:
                    best_by_guest[guest_id] = (conf_count, d)
            ranked = sorted(
                ((gid, conf, dist) for gid, (conf, dist) in best_by_guest.items()),
                key=lambda item: item[2],
            )[:5]
            named_candidates_by_face[idx] = ranked

        assigned = assign_photo_auto_tags_best_first(
            named_candidates_by_face=named_candidates_by_face,
            existing_guest_ids=existing_tags_by_media.get(media_id, set()),
            declined_by_face=declined_by_face,
            params=params,
        )
        for idx, guest_id in assigned.items():
            results.append((media_id, guest_id, media_faces[idx].face_id))

    return results


def regroup_all_faces(
    faces: Iterable[FaceRecord],
    locked_groups: dict[str, GroupState],
    params: GroupingParams = GroupingParams(),
) -> dict[str, GroupState]:
    """Global regrouping preserving all locked/confirmed faces & cannot-link constraints.

    First matches unlocked faces against existing locked/named groups in ascending distance
    order (so closer faces always claim a person's group before a same-photo sibling), then
    processes remaining faces highest-quality first to anchor new clusters cleanly.
    """
    groups: dict[str, GroupState] = {}
    for gid, lg in locked_groups.items():
        groups[gid] = GroupState(
            group_id=gid,
            guest_id=lg.guest_id,
            kind=lg.kind,
            confirmed_media_ids=set(lg.confirmed_media_ids),
            face_ids=list(lg.face_ids),
            media_ids=set(lg.media_ids),
            embeddings=list(lg.embeddings),
            weights=list(lg.weights),
            confirmed_embeddings=list(lg.confirmed_embeddings),
        )

    unlocked = [f for f in faces if not f.is_locked and f.state != "dismissed"]
    for f in unlocked:
        f.group_id = None

    # Pass 1: best-match-first against pre-existing locked/named groups so closer faces
    # claim their group before a higher-quality sibling in the same photo can steal it.
    # Include same-photo edges in the sort so a face whose #1 match is already in the photo
    # is blocked from falling through to a #2/#3 runner-up group.
    blocked_face_ids: set[str] = set()
    if groups and unlocked:
        locked_edges: list[tuple[float, int, str]] = []
        for idx, face in enumerate(unlocked):
            cutoff = (
                params.grouping_cutoff
                if face.state == "grouped"
                else params.unsure_join_cutoff
            )
            for gid, group in groups.items():
                if group.kind != "person" or not group.embeddings:
                    continue
                if group.guest_id and group.guest_id in face.declined_guest_ids:
                    continue
                c = group.centroid()
                if c is None:
                    continue
                d = cosine_distance(face.embedding, c)
                if d < cutoff:
                    locked_edges.append((d, idx, gid))

        locked_edges.sort(key=lambda e: e[0])
        blocked_by_same_photo: set[int] = set()
        for _d, idx, gid in locked_edges:
            face = unlocked[idx]
            if face.group_id is not None or idx in blocked_by_same_photo:
                continue
            group = groups[gid]
            if group.guest_id and group.guest_id in face.declined_guest_ids:
                continue
            if face.media_id in group.media_ids:
                blocked_by_same_photo.add(idx)
                blocked_face_ids.add(face.face_id)
                continue
            # Re-check distance against live centroid + complete-link guard
            cutoff = (
                params.grouping_cutoff
                if face.state == "grouped"
                else params.unsure_join_cutoff
            )
            c = group.centroid()
            if c is None or cosine_distance(face.embedding, c) >= cutoff:
                continue
            if not group.guest_id and group.p90_distance_to(face.embedding) > params.complete_link_guard:
                continue
            group.face_ids.append(face.face_id)
            group.media_ids.add(face.media_id)
            group.embeddings.append(face.embedding)
            group.weights.append(face.quality)
            face.group_id = gid

    # Pass 2: Quality-first ordering for remaining unassigned faces prevents noisy faces
    # from mis-anchoring new unnamed clusters.
    remaining = [f for f in unlocked if f.group_id is None]
    remaining.sort(key=lambda f: (f.state == "grouped", f.quality), reverse=True)

    counter = 0

    def next_id() -> str:
        nonlocal counter
        counter += 1
        return f"regroup_{counter}"

    for face in remaining:
        assign_face_to_group(face, groups, params=params, new_group_id_fn=next_id)

    # Post-pass agglomerative merge: collapse split groups of the same person
    # (e.g. outdoor vs flash lighting) while strictly respecting cannot-link
    # (same-photo), FaceDecline, named-guest separation, and mean pairwise distance.
    face_by_id = {f.face_id: f for f in unlocked}

    def can_merge(a: GroupState, b: GroupState) -> bool:
        if a.kind != "person" or b.kind != "person":
            return False
        if not a.embeddings or not b.embeddings:
            return False
        # Never merge two different named guests
        if a.guest_id and b.guest_id and a.guest_id != b.guest_id:
            return False
        # Hard same-photo cannot-link rule
        if a.media_ids & b.media_ids:
            return False
        # Respect explicit declines against a named group
        if a.guest_id and any(
            a.guest_id in face_by_id[fid].declined_guest_ids
            for fid in b.face_ids
            if fid in face_by_id
        ):
            return False
        if b.guest_id and any(
            b.guest_id in face_by_id[fid].declined_guest_ids
            for fid in a.face_ids
            if fid in face_by_id
        ):
            return False
        # Never merge a face that was blocked by a closer same-photo group into a runner-up named group
        if a.guest_id and not b.guest_id and any(fid in blocked_face_ids for fid in b.face_ids):
            return False
        if b.guest_id and not a.guest_id and any(fid in blocked_face_ids for fid in a.face_ids):
            return False
        return True

    def mean_pairwise_dist(a: GroupState, b: GroupState) -> float:
        mat_a = np.stack(a.embeddings, axis=0)
        mat_b = np.stack(b.embeddings, axis=0)
        sims = mat_a @ mat_b.T
        return float(1.0 - float(sims.mean()))

    while True:
        gids = [gid for gid, g in groups.items() if g.kind == "person" and g.embeddings]
        centroids = {gid: groups[gid].centroid() for gid in gids}
        best_pair: tuple[str, str] | None = None
        best_cdist = params.merge_centroid_cutoff

        for i in range(len(gids)):
            ga_id = gids[i]
            ga = groups[ga_id]
            ca = centroids[ga_id]
            if ca is None:
                continue
            for j in range(i + 1, len(gids)):
                gb_id = gids[j]
                gb = groups[gb_id]
                cb = centroids[gb_id]
                if cb is None:
                    continue
                cdist = cosine_distance(ca, cb)
                if cdist >= best_cdist:
                    continue
                if not can_merge(ga, gb):
                    continue
                if mean_pairwise_dist(ga, gb) >= params.merge_pairwise_cutoff:
                    continue
                best_cdist = cdist
                best_pair = (ga_id, gb_id)

        if best_pair is None:
            break

        ga_id, gb_id = best_pair
        ga, gb = groups[ga_id], groups[gb_id]
        # Keep the named group (or larger group) as the survivor
        if (gb.guest_id and not ga.guest_id) or (
            bool(ga.guest_id) == bool(gb.guest_id) and len(gb.face_ids) > len(ga.face_ids)
        ):
            keep_id, drop_id = gb_id, ga_id
        else:
            keep_id, drop_id = ga_id, gb_id

        keep, drop = groups[keep_id], groups[drop_id]
        keep.face_ids.extend(drop.face_ids)
        keep.media_ids.update(drop.media_ids)
        keep.embeddings.extend(drop.embeddings)
        keep.weights.extend(drop.weights)
        keep.confirmed_media_ids.update(drop.confirmed_media_ids)
        keep.confirmed_embeddings.extend(drop.confirmed_embeddings)
        for fid in drop.face_ids:
            if fid in face_by_id:
                face_by_id[fid].group_id = keep_id
        del groups[drop_id]

    return groups
