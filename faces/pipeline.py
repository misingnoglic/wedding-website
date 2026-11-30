"""Production photo processing pipeline for Wedding Photo Feed.

Reads originals from Cloudflare R2, converts HEIC / orients upright, writes
full.jpg (GPS stripped), display.jpg (2048 px), and thumb.jpg (480 px) back to R2,
detects faces with YuNet, embeds with Flip-TTA 8-bit AuraFace, and groups/auto-tags
inside a Neon PgBouncer-safe pg_advisory_xact_lock transaction.
"""
from __future__ import annotations

import datetime as dt
import io
import os
import secrets
import threading
import time
from pathlib import Path

import boto3
import cv2
import numpy as np
import onnxruntime as ort
import psycopg
from botocore.config import Config
from PIL import Image, ImageOps
from pillow_heif import register_heif_opener

from grouping import (
    ARCFACE_DST,
    MODEL_NAME,
    FaceRecord,
    GroupState,
    GroupingParams,
    assess_face_quality,
    assign_face_to_group,
    combine_flip_tta,
    decide_tag_for_face,
    l2_normalize,
    regroup_all_faces,
)

register_heif_opener()

HERE = Path(__file__).resolve().parent
DETECT_MAX_SIDE = 1920
MIN_DET_SCORE = 0.75
GROUPING_LOCK_KEY = 4242001  # Transaction-scoped advisory lock key

_t0 = time.perf_counter()
detector = cv2.FaceDetectorYN.create(
    str(HERE / "models/face_detection_yunet_2023mar.onnx"),
    "",
    (320, 320),
    MIN_DET_SCORE,
    0.3,
    5000,
)
_opts = ort.SessionOptions()
_opts.intra_op_num_threads = 1  # one vCPU per concurrent photo
aura = ort.InferenceSession(
    str(HERE / "models/glintr100_static_qop.onnx"),
    _opts,
    providers=["CPUExecutionProvider"],
)
aura_input = aura.get_inputs()[0].name
DETECT_LOCK = threading.Lock()
MODEL_LOAD_S = time.perf_counter() - _t0


def _s3():
    return boto3.client(
        "s3",
        endpoint_url=f"https://{os.environ['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
        config=Config(signature_version="s3v4"),
    )


def _bucket() -> str:
    return os.environ["R2_BUCKET"]


def _db():
    return psycopg.connect(os.environ["DATABASE_URL"])


def _new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_urlsafe(12)}"


def _to_pgvec(emb: np.ndarray) -> str:
    return "[" + ",".join(f"{float(v):.6f}" for v in emb) + "]"


def _from_pgvec(raw: str | list[float]) -> np.ndarray:
    if isinstance(raw, str):
        vals = [float(x) for x in raw.strip("[]").split(",")]
        return np.asarray(vals, dtype=np.float32)
    return np.asarray(raw, dtype=np.float32)


def _jpeg_bytes(img: Image.Image, max_side: int | None, quality: int = 85) -> bytes:
    im = img.copy()
    if max_side is not None:
        im.thumbnail((max_side, max_side), Image.LANCZOS)
    buf = io.BytesIO()
    # Saving without exif= strips GPS and camera metadata automatically
    im.save(buf, "JPEG", quality=quality, optimize=True)
    return buf.getvalue()


def _parse_exif_taken_at(raw_bytes: bytes) -> dt.datetime | None:
    try:
        exif = Image.open(io.BytesIO(raw_bytes)).getexif().get_ifd(0x8769)
        val = exif.get(36867) or exif.get(36868)  # DateTimeOriginal / DateTimeDigitized
        if isinstance(val, str):
            return dt.datetime.strptime(val.strip(), "%Y:%m:%d %H:%M:%S").replace(
                tzinfo=dt.timezone.utc
            )
    except Exception:
        pass
    return None


def _embed_tta(crop_bgr: np.ndarray) -> np.ndarray:
    def _run(img_bgr: np.ndarray) -> np.ndarray:
        blob = (
            (cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB).astype(np.float32) - 127.5) / 127.5
        ).transpose(2, 0, 1)[None]
        return l2_normalize(aura.run(None, {aura_input: blob})[0])

    return combine_flip_tta(_run(crop_bgr), _run(cv2.flip(crop_bgr, 1)))


def _load_settings(cur) -> GroupingParams:
    row = cur.execute(
        """SELECT "groupingCutoff", "autoTagCutoff", "askBandTop", "confirmationsNeeded"
           FROM "FaceSettings" WHERE id = 'default'"""
    ).fetchone()
    if not row:
        return GroupingParams()
    return GroupingParams(
        grouping_cutoff=float(row[0]),
        auto_tag_cutoff=float(row[1]),
        ask_band_top=float(row[2]),
        confirmations_needed=int(row[3]),
    )


def _load_groups(cur) -> dict[str, GroupState]:
    groups: dict[str, GroupState] = {}
    for gid, guest_id, kind in cur.execute(
        """SELECT id, "guestId", kind FROM "FaceGroup" """
    ).fetchall():
        groups[gid] = GroupState(group_id=gid, guest_id=guest_id, kind=kind)

    for fid, mid, gid, quality, emb_raw, is_locked in cur.execute(
        """SELECT id, "mediaId", "groupId", "qualityScore", embedding::text, "isLocked"
           FROM "Face"
           WHERE "groupId" IS NOT NULL AND embedding IS NOT NULL AND "modelName" = %s""",
        (MODEL_NAME,),
    ).fetchall():
        grp = groups.get(gid)
        if grp is None:
            continue
        emb = l2_normalize(_from_pgvec(emb_raw))
        grp.face_ids.append(fid)
        grp.media_ids.add(mid)
        grp.embeddings.append(emb)
        grp.weights.append(max(0.2, float(quality)))

    # Load confirmed faces (from confirmed tags, profile pics, and seed photos)
    for gid, mid, emb_raw in cur.execute(
        """SELECT f."groupId", f."mediaId", f.embedding::text
           FROM "Face" f
           JOIN "Media" m ON m.id = f."mediaId"
           LEFT JOIN "Tag" t ON t."faceId" = f.id AND t.source = 'confirmed'
           WHERE f."groupId" IS NOT NULL
             AND f.embedding IS NOT NULL
             AND f."modelName" = %s
             AND (t.id IS NOT NULL OR m.kind IN ('seed', 'profile'))""",
        (MODEL_NAME,),
    ).fetchall():
        grp = groups.get(gid)
        if grp is None:
            continue
        grp.confirmed_media_ids.add(mid)
        grp.confirmed_embeddings.append(l2_normalize(_from_pgvec(emb_raw)))

    return groups


def process_media(media_id: str) -> dict:
    t_start = time.perf_counter()
    s3 = _s3()
    bucket = _bucket()

    # 1. Atomically claim the job
    with _db() as conn:
        with conn.cursor() as cur:
            row = cur.execute(
                """UPDATE "Media"
                   SET "faceStatus" = 'processing', "faceAttempts" = "faceAttempts" + 1, "updatedAt" = now()
                   WHERE id = %s AND "faceStatus" IN ('waiting', 'failed')
                   RETURNING "r2OriginalKey", kind, "takenAt", "faceAttempts" """,
                (media_id,),
            ).fetchone()
        conn.commit()

    if row is None:
        return {"skipped": True}

    orig_key, kind, existing_taken_at, attempts = row
    if not orig_key:
        return {"skipped": True, "reason": "no_r2_key"}

    try:
        # 2. Download from R2, orient upright, generate full/display/thumb JPEGs (GPS stripped)
        raw = s3.get_object(Bucket=bucket, Key=orig_key)["Body"].read()
        exif_taken = _parse_exif_taken_at(raw) if existing_taken_at is None else None
        pil = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
        w, h = pil.size

        full_key = f"media/{media_id}/full.jpg"
        display_key = f"media/{media_id}/display.jpg"
        thumb_key = f"media/{media_id}/thumb.jpg"

        if kind != "seed":
            s3.put_object(Bucket=bucket, Key=full_key, Body=_jpeg_bytes(pil, None, 92), ContentType="image/jpeg")
            s3.put_object(Bucket=bucket, Key=display_key, Body=_jpeg_bytes(pil, 2048, 85), ContentType="image/jpeg")
            s3.put_object(Bucket=bucket, Key=thumb_key, Body=_jpeg_bytes(pil, 480, 80), ContentType="image/jpeg")
        else:
            s3.put_object(Bucket=bucket, Key=thumb_key, Body=_jpeg_bytes(pil, 480, 80), ContentType="image/jpeg")

        # 3. Detect faces (one photo at a time per instance for OpenCV 4.x thread safety)
        full_bgr = cv2.cvtColor(np.asarray(pil), cv2.COLOR_RGB2BGR)
        scale = min(1.0, DETECT_MAX_SIDE / max(h, w))
        small = (
            cv2.resize(full_bgr, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
            if scale < 1.0
            else full_bgr
        )
        with DETECT_LOCK:
            detector.setInputSize((small.shape[1], small.shape[0]))
            _, dets = detector.detect(small)
        dets = [] if dets is None else dets

        # 4. Align, score quality, and embed with Flip-TTA
        extracted = []
        for f in dets:
            box = f[:4] / scale
            lm = (f[4:14].reshape(5, 2) / scale).astype(np.float32)
            M, _ = cv2.estimateAffinePartial2D(lm, ARCFACE_DST, method=cv2.LMEDS)
            if M is None:
                continue
            crop = cv2.warpAffine(full_bgr, M, (112, 112), borderValue=0)
            gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
            bright = float(gray.mean())
            sharp = float(cv2.Laplacian(gray, cv2.CV_64F).var())
            det_score = float(f[14])

            state, quality, reason = assess_face_quality(box, lm, det_score, bright, sharp)
            emb = _embed_tta(crop) if state != "dismissed" else None

            norm_box = (
                max(0.0, float(box[0]) / w),
                max(0.0, float(box[1]) / h),
                min(1.0, float(box[2]) / w),
                min(1.0, float(box[3]) / h),
            )
            norm_lm = [[float(p[0]) / w, float(p[1]) / h] for p in lm]
            extracted.append((norm_box, norm_lm, det_score, quality, reason, state, emb))

        # 5. Group & auto-tag behind transaction-scoped pg_advisory_xact_lock (Neon PgBouncer safe!)
        auto_tagged = 0
        with _db() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT pg_advisory_xact_lock(%s)", (GROUPING_LOCK_KEY,))
                params = _load_settings(cur)

                # Clear previous unlocked faces if reprocessing
                cur.execute(
                    """DELETE FROM "Face" WHERE "mediaId" = %s AND "isLocked" = false""",
                    (media_id,),
                )
                groups = _load_groups(cur)

                existing_guest_ids = {
                    r[0]
                    for r in cur.execute(
                        """SELECT "guestId" FROM "Tag" WHERE "mediaId" = %s""",
                        (media_id,),
                    ).fetchall()
                }

                # Process higher-quality faces first
                extracted.sort(key=lambda item: (item[5] == "grouped", item[3]), reverse=True)

                for norm_box, norm_lm, det_score, quality, reason, state, emb in extracted:
                    face_id = _new_id("face")
                    assigned_gid = None

                    if emb is not None and state != "dismissed":
                        rec = FaceRecord(
                            face_id=face_id,
                            media_id=media_id,
                            embedding=emb,
                            state=state,
                            quality=quality,
                        )

                        def _create_group_id() -> str:
                            new_gid = _new_id("fg")
                            cur.execute(
                                """INSERT INTO "FaceGroup" (id, kind, "faceCount", "confirmedCount", "createdAt", "updatedAt")
                                   VALUES (%s, 'person', 0, 0, now(), now())""",
                                (new_gid,),
                            )
                            return new_gid

                        assigned_gid, _ = assign_face_to_group(
                            rec, groups, params=params, new_group_id_fn=_create_group_id
                        )

                        cur.execute(
                            """INSERT INTO "Face"
                               (id, "mediaId", "boxX", "boxY", "boxW", "boxH", landmarks,
                                "detScore", "qualityScore", "qualityReason", "modelName",
                                embedding, "groupId", state, "isLocked", "createdAt")
                               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::vector, %s, %s, false, now())""",
                            (
                                face_id,
                                media_id,
                                norm_box[0],
                                norm_box[1],
                                norm_box[2],
                                norm_box[3],
                                psycopg.types.json.Jsonb(norm_lm),
                                det_score,
                                quality,
                                reason,
                                MODEL_NAME,
                                _to_pgvec(emb),
                                assigned_gid,
                                state,
                            ),
                        )

                        if assigned_gid:
                            cur.execute(
                                """UPDATE "FaceGroup"
                                   SET "faceCount" = (SELECT count(*) FROM "Face" WHERE "groupId" = %s),
                                       "updatedAt" = now()
                                   WHERE id = %s""",
                                (assigned_gid, assigned_gid),
                            )

                        # Auto-tag photos (never auto-tag seed/profile media)
                        if kind == "photo":
                            decision = decide_tag_for_face(rec, groups, existing_guest_ids, params)
                            if decision.action == "auto_tag" and decision.guest_id:
                                tag_id = _new_id("tag")
                                cur.execute(
                                    """INSERT INTO "Tag" (id, "mediaId", "guestId", "faceId", source, "createdAt")
                                       VALUES (%s, %s, %s, %s, 'auto', now())
                                       ON CONFLICT ("mediaId", "guestId") DO NOTHING""",
                                    (tag_id, media_id, decision.guest_id, face_id),
                                )
                                existing_guest_ids.add(decision.guest_id)
                                auto_tagged += 1
                    else:
                        cur.execute(
                            """INSERT INTO "Face"
                               (id, "mediaId", "boxX", "boxY", "boxW", "boxH", landmarks,
                                "detScore", "qualityScore", "qualityReason", "modelName",
                                state, "isLocked", "createdAt")
                               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'dismissed', false, now())""",
                            (
                                face_id,
                                media_id,
                                norm_box[0],
                                norm_box[1],
                                norm_box[2],
                                norm_box[3],
                                psycopg.types.json.Jsonb(norm_lm),
                                det_score,
                                quality,
                                reason,
                                MODEL_NAME,
                            ),
                        )

                cur.execute(
                    """UPDATE "Media"
                       SET "faceStatus" = 'done',
                           "faceLastError" = null,
                           width = %s,
                           height = %s,
                           "r2FullKey" = CASE WHEN kind <> 'seed' THEN %s ELSE "r2FullKey" END,
                           "r2DisplayKey" = CASE WHEN kind <> 'seed' THEN %s ELSE "r2DisplayKey" END,
                           "r2ThumbKey" = %s,
                           "takenAt" = COALESCE("takenAt", %s),
                           "updatedAt" = now()
                       WHERE id = %s""",
                    (w, h, full_key, display_key, thumb_key, exif_taken, media_id),
                )
            conn.commit()

        elapsed_ms = round((time.perf_counter() - t_start) * 1000)
        return {"faces": len(extracted), "autoTagged": auto_tagged, "ms": elapsed_ms}

    except Exception as exc:
        final = attempts >= 3
        with _db() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """UPDATE "Media"
                       SET "faceStatus" = %s, "faceLastError" = %s, "updatedAt" = now()
                       WHERE id = %s""",
                    ("failed" if final else "waiting", f"{type(exc).__name__}: {exc}"[:500], media_id),
                )
            conn.commit()
        if final:
            return {"failed": True, "error": str(exc)[:200]}
        raise


def regroup_all() -> dict:
    """Nightly global regrouping preserving all locked/confirmed admin & guest decisions."""
    with _db() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT pg_advisory_xact_lock(%s)", (GROUPING_LOCK_KEY,))
            params = _load_settings(cur)

            # Load declines
            declines_by_face: dict[str, set[str]] = {}
            for fid, gid in cur.execute("""SELECT "faceId", "guestId" FROM "FaceDecline" """).fetchall():
                declines_by_face.setdefault(fid, set()).add(gid)

            # Load locked groups (named or non-person or containing locked faces)
            locked_groups: dict[str, GroupState] = {}
            for gid, guest_id, kind in cur.execute(
                """SELECT id, "guestId", kind FROM "FaceGroup"
                   WHERE "guestId" IS NOT NULL OR kind <> 'person'"""
            ).fetchall():
                locked_groups[gid] = GroupState(group_id=gid, guest_id=guest_id, kind=kind)

            all_faces: list[FaceRecord] = []
            for fid, mid, gid, state, q, emb_raw, is_locked in cur.execute(
                """SELECT id, "mediaId", "groupId", state, "qualityScore", embedding::text, "isLocked"
                   FROM "Face"
                   WHERE embedding IS NOT NULL AND "modelName" = %s AND state <> 'dismissed'""",
                (MODEL_NAME,),
            ).fetchall():
                emb = l2_normalize(_from_pgvec(emb_raw))
                rec = FaceRecord(
                    face_id=fid,
                    media_id=mid,
                    embedding=emb,
                    state=state,
                    quality=float(q),
                    is_locked=bool(is_locked),
                    group_id=gid,
                    declined_guest_ids=declines_by_face.get(fid, set()),
                )
                all_faces.append(rec)
                if is_locked and gid and gid in locked_groups:
                    lg = locked_groups[gid]
                    lg.face_ids.append(fid)
                    lg.media_ids.add(mid)
                    lg.embeddings.append(emb)
                    lg.weights.append(max(0.2, float(q)))
                    lg.confirmed_media_ids.add(mid)
                    lg.confirmed_embeddings.append(emb)

            new_groups = regroup_all_faces(all_faces, locked_groups, params=params)

            # Create any newly formed unnamed groups and update Face.groupId
            existing_ids = set(locked_groups.keys())
            id_map: dict[str, str] = {}
            for gid, grp in new_groups.items():
                if gid in existing_ids:
                    id_map[gid] = gid
                else:
                    real_id = _new_id("fg")
                    cur.execute(
                        """INSERT INTO "FaceGroup" (id, kind, "faceCount", "confirmedCount", "createdAt", "updatedAt")
                           VALUES (%s, 'person', %s, 0, now(), now())""",
                        (real_id, len(grp.face_ids)),
                    )
                    id_map[gid] = real_id

            for face in all_faces:
                if face.is_locked:
                    continue
                target_gid = id_map.get(face.group_id) if face.group_id else None
                cur.execute(
                    """UPDATE "Face" SET "groupId" = %s WHERE id = %s""",
                    (target_gid, face.face_id),
                )

            # Prune empty unnamed person groups & refresh counts
            cur.execute(
                """DELETE FROM "FaceGroup" fg
                   WHERE fg."guestId" IS NULL AND fg.kind = 'person'
                     AND NOT EXISTS (SELECT 1 FROM "Face" f WHERE f."groupId" = fg.id)"""
            )
            cur.execute(
                """UPDATE "FaceGroup" fg
                   SET "faceCount" = (SELECT count(*) FROM "Face" f WHERE f."groupId" = fg.id),
                       "updatedAt" = now()"""
            )
        conn.commit()
    return {"regroupedFaces": len(all_faces), "groups": len(new_groups)}
