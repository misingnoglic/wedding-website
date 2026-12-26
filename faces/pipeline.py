"""Production photo processing pipeline for Wedding Photo Feed.

Reads originals from Cloudflare R2, converts HEIC / orients upright, writes
full.jpg (GPS stripped), display.jpg (2048 px), and thumb.jpg (480 px) back to R2,
detects faces with YuNet, embeds with Flip-TTA 8-bit AuraFace, and groups/auto-tags
using O(top-10) pgvector centroid lookups inside a Neon PgBouncer-safe
pg_advisory_xact_lock transaction.
"""
from __future__ import annotations

import datetime as dt
import io
import json
import os
import secrets
import threading
import time
import urllib.request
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
    assign_photo_auto_tags_best_first,
    assign_photo_groups_best_first,
    combine_flip_tta,
    compute_retroactive_auto_tags,
    cosine_distance,
    find_same_photo_duplicate_faces,
    l2_normalize,
    merge_multiscale_detections,
    regroup_all_faces,
)

register_heif_opener()

HERE = Path(__file__).resolve().parent
DETECT_SCALES = (1920, 640)  # 1920 catches distant/crowd faces; 640 catches close-up portraits/selfies
MIN_DET_SCORE = 0.75
GROUPING_LOCK_KEY = 4242001  # Transaction-scoped advisory lock key

_MODEL_INIT_LOCK = threading.Lock()
_detector: cv2.FaceDetectorYN | None = None
_aura: ort.InferenceSession | None = None
_aura_input: str | None = None
DETECT_LOCK = threading.Lock()
MODEL_LOAD_S: float = 0.0


def _get_detector() -> cv2.FaceDetectorYN:
    global _detector, MODEL_LOAD_S
    if _detector is None:
        with _MODEL_INIT_LOCK:
            if _detector is None:
                t0 = time.perf_counter()
                _detector = cv2.FaceDetectorYN.create(
                    str(HERE / "models/face_detection_yunet_2023mar.onnx"),
                    "",
                    (320, 320),
                    MIN_DET_SCORE,
                    0.3,
                    5000,
                )
                MODEL_LOAD_S += time.perf_counter() - t0
    return _detector


def _get_aura() -> tuple[ort.InferenceSession, str]:
    global _aura, _aura_input, MODEL_LOAD_S
    if _aura is None or _aura_input is None:
        with _MODEL_INIT_LOCK:
            if _aura is None or _aura_input is None:
                t0 = time.perf_counter()
                opts = ort.SessionOptions()
                opts.intra_op_num_threads = 1  # one vCPU per concurrent photo
                sess = ort.InferenceSession(
                    str(HERE / "models/glintr100_static_qop.onnx"),
                    opts,
                    providers=["CPUExecutionProvider"],
                )
                _aura_input = sess.get_inputs()[0].name
                _aura = sess
                MODEL_LOAD_S += time.perf_counter() - t0
    return _aura, _aura_input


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
    # Saving without exif= strips GPS and camera metadata automatically; skip optimize=True to save CPU
    im.save(buf, "JPEG", quality=quality)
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


def _embed_tta_with_norm(crop_bgr: np.ndarray) -> tuple[np.ndarray, float]:
    aura_sess, aura_input_name = _get_aura()

    def _run_raw(img_bgr: np.ndarray) -> np.ndarray:
        blob = (
            (cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB).astype(np.float32) - 127.5) / 127.5
        ).transpose(2, 0, 1)[None]
        return np.asarray(aura_sess.run(None, {aura_input_name: blob})[0], dtype=np.float32).flatten()

    raw_orig = _run_raw(crop_bgr)
    raw_flip = _run_raw(cv2.flip(crop_bgr, 1))
    emb_norm = 0.5 * (float(np.linalg.norm(raw_orig)) + float(np.linalg.norm(raw_flip)))
    return combine_flip_tta(raw_orig, raw_flip), emb_norm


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


def _acquire_grouping_lock(cur) -> tuple[float, dict[str, int]]:
    """Take the grouping lock; return (perf_counter at acquisition, wait timings in ms).

    lockWaitMs is measured on the server, from receiving this statement to getting the lock.
    preLockMs is the rest of the client-side wait: network round trips plus any PgBouncer
    queueing for a free server connection.
    """
    t0 = time.perf_counter()
    row = cur.execute(
        """SELECT pg_advisory_xact_lock(%s),
                  EXTRACT(EPOCH FROM clock_timestamp() - statement_timestamp()) * 1000""",
        (GROUPING_LOCK_KEY,),
    ).fetchone()
    acquired_at = time.perf_counter()
    total_ms = round((acquired_at - t0) * 1000)
    lock_ms = round(float(row[1]))
    return acquired_at, {"lockWaitMs": lock_ms, "preLockMs": max(0, total_ms - lock_ms)}


def _log_lock_timing(job: str, **fields) -> None:
    """One JSON line per lock-holding transaction, searchable by "grouping_lock"."""
    print(json.dumps({"event": "grouping_lock", "job": job, **fields}), flush=True)


def _refresh_group_centroid(cur, group_id: str) -> None:
    """Recompute a single FaceGroup's quality-weighted centroid and faceCount.

    Runs entirely in Postgres: this is called while holding the grouping lock, and large
    groups are megabytes of embeddings to download. avg() rather than sum() because it
    accumulates in double precision; the scale cancels out in the final l2_normalize.
    An empty group gets faceCount 0 and a NULL centroid.
    """
    cur.execute(
        """UPDATE "FaceGroup"
           SET ("faceCount", centroid, "updatedAt") = (
               SELECT count(*),
                      l2_normalize(avg(
                          l2_normalize(embedding)
                          * array_fill(
                              GREATEST(0.2, "qualityScore")::real,
                              ARRAY[vector_dims(embedding)]
                          )::vector
                      )),
                      now()
               FROM "Face"
               WHERE "groupId" = %s AND embedding IS NOT NULL AND "modelName" = %s
           )
           WHERE id = %s""",
        (group_id, MODEL_NAME, group_id),
    )


def _box_iou(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    ax1, ay1, aw, ah = a
    bx1, by1, bw, bh = b
    ax2, ay2 = ax1 + aw, ay1 + ah
    bx2, by2 = bx1 + bw, by1 + bh
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    union = aw * ah + bw * bh - inter
    return inter / union if union > 0.0 else 0.0


def _query_group_candidates_pgvector(
    cur,
    vec_str: str,
    state: str,
    params: GroupingParams,
) -> list[tuple[str, str | None, float]]:
    """Query top-10 nearest FaceGroups within the grouping cutoff for a single face."""
    cutoff = params.grouping_cutoff if state == "grouped" else params.unsure_join_cutoff
    rows = cur.execute(
        """SELECT id, "guestId", centroid <=> %s::vector AS dist
           FROM "FaceGroup"
           WHERE kind = 'person' AND centroid IS NOT NULL
           ORDER BY centroid <=> %s::vector
           LIMIT 10""",
        (vec_str, vec_str),
    ).fetchall()
    return [
        (str(gid), str(guest_id) if guest_id else None, float(dist))
        for gid, guest_id, dist in rows
        if float(dist) < cutoff
    ]


def _check_complete_link_pgvector(
    cur,
    vec_str: str,
    gid: str,
    params: GroupingParams,
) -> bool:
    """Verify 90th-percentile distance against members of a candidate FaceGroup."""
    p90_row = cur.execute(
        """SELECT percentile_cont(0.9) WITHIN GROUP (ORDER BY embedding <=> %s::vector)
           FROM "Face"
           WHERE "groupId" = %s AND embedding IS NOT NULL AND "modelName" = %s""",
        (vec_str, gid, MODEL_NAME),
    ).fetchone()
    p90_d = float(p90_row[0]) if p90_row and p90_row[0] is not None else 0.0
    return p90_d <= params.complete_link_guard


def _query_named_candidates_pgvector(
    cur,
    vec_str: str,
) -> list[tuple[str, int, float]]:
    """Query top-5 named FaceGroups via pgvector for auto-tag scoring."""
    rows = cur.execute(
        """SELECT "guestId", "confirmedCount",
                  COALESCE("confirmedCentroid", centroid) <=> %s::vector AS dist
           FROM "FaceGroup"
           WHERE kind = 'person'
             AND "guestId" IS NOT NULL
             AND COALESCE("confirmedCentroid", centroid) IS NOT NULL
           ORDER BY COALESCE("confirmedCentroid", centroid) <=> %s::vector
           LIMIT 5""",
        (vec_str, vec_str),
    ).fetchall()
    return [(str(gid), int(conf), float(dist)) for gid, conf, dist in rows]


PRECOMPUTE_TTL_SECONDS = 7200  # 2 hours


def _redis_cmd(command: list) -> dict | None:
    url = os.environ.get("UPSTASH_REDIS_REST_URL")
    token = os.environ.get("UPSTASH_REDIS_REST_TOKEN")
    if not url or not token:
        return None
    req = urllib.request.Request(
        url.rstrip("/"),
        data=json.dumps(command).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None


def _redis_set_precompute(media_id: str, payload: dict) -> None:
    _redis_cmd(
        [
            "SET",
            f"face_precompute:{media_id}",
            json.dumps(payload, separators=(",", ":")),
            "EX",
            str(PRECOMPUTE_TTL_SECONDS),
        ]
    )


def _redis_get_precompute(media_id: str) -> dict | None:
    res = _redis_cmd(["GET", f"face_precompute:{media_id}"])
    raw = res.get("result") if isinstance(res, dict) else None
    if not isinstance(raw, str):
        return None
    try:
        return json.loads(raw)
    except Exception:
        return None


def _redis_del_precompute(media_id: str) -> None:
    _redis_cmd(["DEL", f"face_precompute:{media_id}"])


def _detect_faces_multiscale(
    full_bgr: np.ndarray,
) -> list[tuple[np.ndarray, np.ndarray, float]]:
    """Run YuNet at 1920 (distant/crowd faces) and 640 (close-up portraits) and merge via NMS."""
    h, w = full_bgr.shape[:2]
    max_dim = max(h, w)
    if max_dim <= 0:
        return []

    raw_dets: list[tuple[np.ndarray, np.ndarray, float]] = []
    seen_dims: set[tuple[int, int]] = set()

    for max_side in DETECT_SCALES:
        scale = min(1.0, max_side / max_dim)
        tw, th = max(1, round(w * scale)), max(1, round(h * scale))
        if (tw, th) in seen_dims:
            continue
        seen_dims.add((tw, th))
        resized = (
            cv2.resize(full_bgr, (tw, th), interpolation=cv2.INTER_AREA)
            if scale < 1.0
            else full_bgr
        )
        # Hold DETECT_LOCK per pass for OpenCV 4.x FaceDetectorYN thread safety
        det = _get_detector()
        with DETECT_LOCK:
            det.setInputSize((tw, th))
            _, dets = det.detect(resized)
        if dets is None:
            continue
        for f in dets:
            box = (f[:4] / scale).astype(np.float32)
            lm = (f[4:14].reshape(5, 2) / scale).astype(np.float32)
            raw_dets.append((box, lm, float(f[14])))

    return merge_multiscale_detections(raw_dets, iou_threshold=0.4)


def _extract_photo_assets_and_faces(
    s3,
    bucket: str,
    orig_key: str,
    media_id: str,
    kind: str,
    parse_exif: bool = True,
) -> tuple[int, int, dt.datetime | None, str, str, str, list]:
    """Stateless heavy step: download R2 original, generate JPEG variants, detect & embed faces."""
    raw = s3.get_object(Bucket=bucket, Key=orig_key)["Body"].read()
    exif_taken = _parse_exif_taken_at(raw) if parse_exif else None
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

    # Detect faces across 1920 + 640 scales and merge with NMS
    full_bgr = cv2.cvtColor(np.asarray(pil), cv2.COLOR_RGB2BGR)
    merged_dets = _detect_faces_multiscale(full_bgr)

    extracted = []
    for box, lm, det_score in merged_dets:
        M, _ = cv2.estimateAffinePartial2D(lm, ARCFACE_DST, method=cv2.LMEDS)
        if M is None:
            continue
        crop = cv2.warpAffine(full_bgr, M, (112, 112), borderValue=0)
        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
        bright = float(gray.mean())
        sharp = float(cv2.Laplacian(gray, cv2.CV_64F).var())

        emb, emb_norm = _embed_tta_with_norm(crop)
        state, quality, reason = assess_face_quality(
            box,
            lm,
            det_score,
            bright,
            sharp,
            emb_norm=emb_norm,
            frame_area=float(w * h),
        )

        norm_box = (
            max(0.0, float(box[0]) / w),
            max(0.0, float(box[1]) / h),
            min(1.0, float(box[2]) / w),
            min(1.0, float(box[3]) / h),
        )
        norm_lm = [[float(p[0]) / w, float(p[1]) / h] for p in lm]
        extracted.append((norm_box, norm_lm, det_score, quality, reason, state, emb))

    return w, h, exif_taken, full_key, display_key, thumb_key, extracted


def precompute_media(media_id: str, r2_key: str) -> dict:
    """Pre-compute JPEG variants and face embeddings during draft upload without touching Postgres."""
    t_start = time.perf_counter()
    s3 = _s3()
    bucket = _bucket()

    w, h, exif_taken, full_key, display_key, thumb_key, extracted = _extract_photo_assets_and_faces(
        s3, bucket, r2_key, media_id, kind="photo", parse_exif=True
    )

    payload = {
        "r2_key": r2_key,
        "w": w,
        "h": h,
        "exif_taken": exif_taken.isoformat() if exif_taken else None,
        "full_key": full_key,
        "display_key": display_key,
        "thumb_key": thumb_key,
        "faces": [
            {
                "box": list(norm_box),
                "lm": norm_lm,
                "det_score": det_score,
                "quality": quality,
                "reason": reason,
                "state": state,
                "emb": [round(float(x), 5) for x in emb] if emb is not None else None,
            }
            for norm_box, norm_lm, det_score, quality, reason, state, emb in extracted
        ],
    }
    _redis_set_precompute(media_id, payload)
    elapsed_ms = round((time.perf_counter() - t_start) * 1000)
    return {"precomputed": True, "faces": len(extracted), "ms": elapsed_ms}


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
        # 2-4. Reuse stateless Redis precompute cache when available (zero DB pollution for abandoned drafts)
        cached = _redis_get_precompute(media_id) if kind == "photo" else None
        cache_hit = bool(cached and cached.get("r2_key") == orig_key)
        if cache_hit and cached:
            w = int(cached["w"])
            h = int(cached["h"])
            exif_taken_raw = cached.get("exif_taken")
            exif_taken = (
                dt.datetime.fromisoformat(exif_taken_raw)
                if exif_taken_raw and existing_taken_at is None
                else None
            )
            full_key = str(cached["full_key"])
            display_key = str(cached["display_key"])
            thumb_key = str(cached["thumb_key"])
            extracted = [
                (
                    tuple(f["box"]),
                    f["lm"],
                    float(f["det_score"]),
                    float(f["quality"]),
                    f["reason"],
                    str(f["state"]),
                    np.asarray(f["emb"], dtype=np.float32) if f["emb"] is not None else None,
                )
                for f in cached.get("faces", [])
            ]
        else:
            w, h, exif_taken, full_key, display_key, thumb_key, extracted = (
                _extract_photo_assets_and_faces(
                    s3,
                    bucket,
                    orig_key,
                    media_id,
                    kind=kind,
                    parse_exif=(existing_taken_at is None),
                )
            )

        # 5. Group & auto-tag via O(top-10) pgvector centroid lookups under pg_advisory_xact_lock
        auto_tagged = 0
        with _db() as conn:
            with conn.cursor() as cur:
                lock_acquired_at, lock_waits = _acquire_grouping_lock(cur)
                params = _load_settings(cur)

                # Snapshot old group IDs and guest declines before clearing unlocked faces on reprocess
                old_unlocked_rows = cur.execute(
                    """SELECT f.id, f."groupId", f."boxX", f."boxY", f."boxW", f."boxH"
                       FROM "Face" f
                       WHERE f."mediaId" = %s AND f."isLocked" = false""",
                    (media_id,),
                ).fetchall()
                old_group_ids = {r[1] for r in old_unlocked_rows if r[1]}
                prior_declines_by_box: list[tuple[tuple[float, float, float, float], set[str]]] = []
                if old_unlocked_rows:
                    old_face_ids = [r[0] for r in old_unlocked_rows]
                    decline_map: dict[str, set[str]] = {}
                    for fid, gid in cur.execute(
                        """SELECT "faceId", "guestId" FROM "FaceDecline" WHERE "faceId" = ANY(%s)""",
                        (old_face_ids,),
                    ).fetchall():
                        decline_map.setdefault(fid, set()).add(gid)
                    for fid, _gid, bx, by, bw, bh in old_unlocked_rows:
                        if fid in decline_map:
                            prior_declines_by_box.append(
                                ((float(bx), float(by), float(bw), float(bh)), decline_map[fid])
                            )

                    cur.execute(
                        """DELETE FROM "Face" WHERE "mediaId" = %s AND "isLocked" = false""",
                        (media_id,),
                    )
                    for old_gid in old_group_ids:
                        _refresh_group_centroid(cur, old_gid)

                # Locked faces & groups already present in this photo
                locked_rows = cur.execute(
                    """SELECT "groupId", "boxX", "boxY", "boxW", "boxH", embedding::text
                       FROM "Face"
                       WHERE "mediaId" = %s AND "isLocked" = true""",
                    (media_id,),
                ).fetchall()
                used_group_ids = {r[0] for r in locked_rows if r[0]}
                locked_boxes = [
                    (float(r[1]), float(r[2]), float(r[3]), float(r[4])) for r in locked_rows
                ]
                locked_embeddings = [_from_pgvec(r[5]) for r in locked_rows if r[5] is not None]
                existing_guest_ids = {
                    r[0]
                    for r in cur.execute(
                        """SELECT "guestId" FROM "Tag" WHERE "mediaId" = %s""",
                        (media_id,),
                    ).fetchall()
                }

                # Prepare non-locked faces and score ALL of them against existing centroids
                # BEFORE mutating any group centroids or claiming tags. Joint best-match-first
                # assignment ensures a closer face (e.g. Arya) always claims their group/tag
                # before a higher-quality lookalike/sibling in the same photo can steal it.
                extracted.sort(key=lambda item: (item[5] == "grouped", item[3]), reverse=True)

                prepared_faces = []
                emb_by_face: dict[int, np.ndarray] = {}
                for norm_box, norm_lm, det_score, quality, reason, state, emb in extracted:
                    # Preserve already-locked faces on reprocess without creating duplicate boxes
                    if any(_box_iou(norm_box, lb) >= 0.5 for lb in locked_boxes):
                        continue

                    declined_guest_ids: set[str] = set()
                    for prev_box, prev_declines in prior_declines_by_box:
                        if _box_iou(norm_box, prev_box) >= 0.45:
                            declined_guest_ids |= prev_declines

                    vec_str = _to_pgvec(emb) if emb is not None and state != "dismissed" else None
                    face_idx = len(prepared_faces)
                    if emb is not None and state != "dismissed":
                        emb_by_face[face_idx] = emb
                    prepared_faces.append(
                        [
                            _new_id("face"),
                            norm_box,
                            norm_lm,
                            det_score,
                            quality,
                            reason,
                            state,
                            vec_str,
                            declined_guest_ids,
                        ]
                    )

                # Suppress duplicate panels of the same person in photobooth strips / collages
                # (keeps the locked or highest-quality face per person and dismisses repeats).
                duplicate_face_idxs = find_same_photo_duplicate_faces(
                    embeddings_by_face=emb_by_face,
                    quality_by_face={idx: float(pf[4]) for idx, pf in enumerate(prepared_faces)},
                    locked_embeddings=locked_embeddings,
                    cutoff=params.same_photo_duplicate_cutoff,
                )
                for dup_idx in duplicate_face_idxs:
                    prepared_faces[dup_idx][5] = "duplicate_in_photo"
                    prepared_faces[dup_idx][6] = "dismissed"
                    prepared_faces[dup_idx][7] = None

                group_candidates_by_face: dict[int, list[tuple[str, str | None, float]]] = {}
                named_candidates_by_face: dict[int, list[tuple[str, int, float]]] = {}
                declined_by_face: dict[int, set[str]] = {}
                vec_by_face: dict[int, str] = {}

                for idx, (
                    _fid,
                    _box,
                    _lm,
                    _ds,
                    _q,
                    _r,
                    state,
                    vec_str,
                    declined_guest_ids,
                ) in enumerate(prepared_faces):
                    declined_by_face[idx] = declined_guest_ids
                    if vec_str is not None:
                        vec_by_face[idx] = vec_str
                        group_candidates_by_face[idx] = _query_group_candidates_pgvector(
                            cur, vec_str, state, params
                        )
                        if kind == "photo":
                            named_candidates_by_face[idx] = _query_named_candidates_pgvector(
                                cur, vec_str
                            )

                assigned_groups = assign_photo_groups_best_first(
                    candidates_by_face=group_candidates_by_face,
                    used_group_ids=used_group_ids,
                    existing_guest_ids=existing_guest_ids,
                    declined_by_face=declined_by_face,
                    complete_link_ok=lambda fidx, gid: _check_complete_link_pgvector(
                        cur, vec_by_face[fidx], gid, params
                    ),
                )
                auto_tags = (
                    assign_photo_auto_tags_best_first(
                        named_candidates_by_face=named_candidates_by_face,
                        existing_guest_ids=existing_guest_ids,
                        declined_by_face=declined_by_face,
                        params=params,
                    )
                    if kind == "photo"
                    else {}
                )

                groups_to_refresh: set[str] = set()
                for idx, (
                    face_id,
                    norm_box,
                    norm_lm,
                    det_score,
                    quality,
                    reason,
                    state,
                    vec_str,
                    declined_guest_ids,
                ) in enumerate(prepared_faces):
                    if vec_str is not None:
                        assigned_gid = assigned_groups.get(idx)
                        created_new_group = False

                        if assigned_gid is None and state == "grouped":
                            assigned_gid = _new_id("fg")
                            created_new_group = True
                            cur.execute(
                                """INSERT INTO "FaceGroup"
                                   (id, kind, "faceCount", "confirmedCount", centroid, "createdAt", "updatedAt")
                                   VALUES (%s, 'person', 1, 0, %s::vector, now(), now())""",
                                (assigned_gid, vec_str),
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
                                vec_str,
                                assigned_gid,
                                state,
                            ),
                        )

                        for declined_gid in declined_guest_ids:
                            cur.execute(
                                """INSERT INTO "FaceDecline" ("faceId", "guestId", "createdAt")
                                   VALUES (%s, %s, now())
                                   ON CONFLICT ("faceId", "guestId") DO NOTHING""",
                                (face_id, declined_gid),
                            )

                        if assigned_gid and not created_new_group:
                            groups_to_refresh.add(assigned_gid)

                        matched_guest = auto_tags.get(idx)
                        if matched_guest:
                            tag_id = _new_id("tag")
                            cur.execute(
                                """INSERT INTO "Tag" (id, "mediaId", "guestId", "faceId", source, "createdAt")
                                   VALUES (%s, %s, %s, %s, 'auto', now())
                                   ON CONFLICT ("mediaId", "guestId") DO NOTHING""",
                                (tag_id, media_id, matched_guest, face_id),
                            )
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

                t_refresh = time.perf_counter()
                for gid in groups_to_refresh:
                    _refresh_group_centroid(cur, gid)
                refresh_ms = round((time.perf_counter() - t_refresh) * 1000)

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
            lock_held_ms = round((time.perf_counter() - lock_acquired_at) * 1000)

        _log_lock_timing(
            "process",
            mediaId=media_id,
            **lock_waits,
            lockHeldMs=lock_held_ms,
            refreshMs=refresh_ms,
            groupsRefreshed=len(groups_to_refresh),
            faces=len(extracted),
            totalMs=round((time.perf_counter() - t_start) * 1000),
        )

        if cache_hit:
            _redis_del_precompute(media_id)

        elapsed_ms = round((time.perf_counter() - t_start) * 1000)
        return {
            "faces": len(extracted),
            "autoTagged": auto_tagged,
            "cacheHit": cache_hit,
            "ms": elapsed_ms,
        }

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
    """Nightly global regrouping preserving all locked/confirmed admin & guest decisions,
    and refreshing every FaceGroup's pgvector centroid & confirmedCentroid.
    """
    with _db() as conn:
        with conn.cursor() as cur:
            lock_acquired_at, lock_waits = _acquire_grouping_lock(cur)
            params = _load_settings(cur)

            declines_by_face: dict[str, set[str]] = {}
            for fid, gid in cur.execute("""SELECT "faceId", "guestId" FROM "FaceDecline" """).fetchall():
                declines_by_face.setdefault(fid, set()).add(gid)

            locked_groups: dict[str, GroupState] = {}
            for gid, guest_id, kind in cur.execute(
                """SELECT id, "guestId", kind FROM "FaceGroup"
                   WHERE "guestId" IS NOT NULL OR kind <> 'person'"""
            ).fetchall():
                locked_groups[gid] = GroupState(group_id=gid, guest_id=guest_id, kind=kind)

            all_faces: list[FaceRecord] = []
            original_group_by_face: dict[str, str | None] = {}
            for fid, mid, gid, state, q, emb_raw, is_locked in cur.execute(
                """SELECT id, "mediaId", "groupId", state, "qualityScore", embedding::text, "isLocked"
                   FROM "Face"
                   WHERE embedding IS NOT NULL AND "modelName" = %s AND state <> 'dismissed'""",
                (MODEL_NAME,),
            ).fetchall():
                emb = l2_normalize(_from_pgvec(emb_raw))
                original_group_by_face[fid] = gid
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

            existing_ids = set(locked_groups.keys())
            id_map: dict[str, str] = {}
            update_group_rows: list[tuple] = []
            insert_group_rows: list[tuple] = []
            for gid, grp in new_groups.items():
                c = grp.centroid()
                cc = grp.confirmed_centroid()
                c_vec = _to_pgvec(c) if c is not None else None
                cc_vec = _to_pgvec(cc) if cc is not None else None
                if gid in existing_ids:
                    id_map[gid] = gid
                    update_group_rows.append(
                        (len(grp.face_ids), len(grp.confirmed_media_ids), c_vec, cc_vec, gid)
                    )
                else:
                    real_id = _new_id("fg")
                    insert_group_rows.append((real_id, len(grp.face_ids), c_vec))
                    id_map[gid] = real_id

            if update_group_rows:
                cur.executemany(
                    """UPDATE "FaceGroup"
                       SET "faceCount" = %s,
                           "confirmedCount" = %s,
                           centroid = %s::vector,
                           "confirmedCentroid" = %s::vector,
                           "updatedAt" = now()
                       WHERE id = %s""",
                    update_group_rows,
                )
            if insert_group_rows:
                cur.executemany(
                    """INSERT INTO "FaceGroup"
                       (id, kind, "faceCount", "confirmedCount", centroid, "confirmedCentroid", "createdAt", "updatedAt")
                       VALUES (%s, 'person', %s, 0, %s::vector, NULL, now(), now())""",
                    insert_group_rows,
                )

            # Single batched UPDATE for all changed unlocked faces (1 DB round-trip instead of O(N))
            changed_face_ids: list[str] = []
            changed_group_ids: list[str | None] = []
            for face in all_faces:
                if face.is_locked:
                    continue
                target_gid = id_map.get(face.group_id) if face.group_id else None
                if target_gid != original_group_by_face.get(face.face_id):
                    changed_face_ids.append(face.face_id)
                    changed_group_ids.append(target_gid)

            if changed_face_ids:
                cur.execute(
                    """UPDATE "Face" AS f
                       SET "groupId" = u.gid
                       FROM unnest(%s::text[], %s::text[]) AS u(id, gid)
                       WHERE f.id = u.id""",
                    (changed_face_ids, changed_group_ids),
                )

            cur.execute(
                """DELETE FROM "FaceGroup" fg
                   WHERE fg."guestId" IS NULL AND fg.kind = 'person'
                     AND NOT EXISTS (SELECT 1 FROM "Face" f WHERE f."groupId" = fg.id)"""
            )

            # Retroactive auto-tagging: backfill Tag rows for older untagged photo faces
            # that now match a confirmed guest's centroid within autoTagCutoff & margin.
            photo_media_ids = {
                r[0]
                for r in cur.execute("""SELECT id FROM "Media" WHERE kind = 'photo'""").fetchall()
            }
            existing_tags_by_media: dict[str, set[str]] = {}
            tagged_face_ids: set[str] = set()
            for mid, gid, fid in cur.execute(
                """SELECT "mediaId", "guestId", "faceId" FROM "Tag" """
            ).fetchall():
                existing_tags_by_media.setdefault(mid, set()).add(gid)
                if fid:
                    tagged_face_ids.add(fid)

            retro_tags = compute_retroactive_auto_tags(
                faces=all_faces,
                groups=new_groups,
                photo_media_ids=photo_media_ids,
                existing_tags_by_media=existing_tags_by_media,
                tagged_face_ids=tagged_face_ids,
                params=params,
            )
            if retro_tags:
                cur.executemany(
                    """INSERT INTO "Tag" (id, "mediaId", "guestId", "faceId", source, "createdAt")
                       VALUES (%s, %s, %s, %s, 'auto', now())
                       ON CONFLICT ("mediaId", "guestId") DO NOTHING""",
                    [(_new_id("tag"), mid, gid, fid) for mid, gid, fid in retro_tags],
                )
        conn.commit()
        lock_held_ms = round((time.perf_counter() - lock_acquired_at) * 1000)
    _log_lock_timing("regroup", **lock_waits, lockHeldMs=lock_held_ms, faces=len(all_faces))
    return {
        "regroupedFaces": len(all_faces),
        "groups": len(new_groups),
        "autoTagged": len(retro_tags),
    }
