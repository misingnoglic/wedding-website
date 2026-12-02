"""Private FastAPI app for the Python face service (reached via Vercel service binding)."""
import os
import platform
import time

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel

app = FastAPI()
BOOT = time.time()


def _check_secret(secret: str | None) -> None:
    expected = os.environ.get("FACE_SERVICE_SECRET")
    if not expected:
        if os.environ.get("VERCEL_ENV") == "production":
            raise HTTPException(status_code=503, detail="FACE_SERVICE_SECRET is not configured")
        return
    if secret != expected:
        raise HTTPException(status_code=401, detail="Unauthorized")


class ProcessRequest(BaseModel):
    mediaId: str


class PrecomputeRequest(BaseModel):
    mediaId: str
    r2Key: str


@app.get("/health")
def health():
    t = time.perf_counter()
    import pipeline

    return {
        "ok": True,
        "python": platform.python_version(),
        "model": pipeline.MODEL_NAME,
        "modelLoadS": round(pipeline.MODEL_LOAD_S, 2),
        "importS": round(time.perf_counter() - t, 2),
        "uptimeS": round(time.time() - BOOT, 1),
        "region": os.environ.get("VERCEL_REGION"),
    }


@app.post("/process")
def process_endpoint(
    body: ProcessRequest,
    x_face_secret: str | None = Header(default=None),
):
    _check_secret(x_face_secret)
    import pipeline

    return pipeline.process_media(body.mediaId)


@app.post("/precompute")
def precompute_endpoint(
    body: PrecomputeRequest,
    x_face_secret: str | None = Header(default=None),
):
    _check_secret(x_face_secret)
    import pipeline

    return pipeline.precompute_media(body.mediaId, body.r2Key)


@app.post("/regroup")
def regroup_endpoint(x_face_secret: str | None = Header(default=None)):
    _check_secret(x_face_secret)
    import pipeline

    return pipeline.regroup_all()
