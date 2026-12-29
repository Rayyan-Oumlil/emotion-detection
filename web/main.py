"""FastAPI app — serves the demo page and streams emotion predictions over WebSocket."""

from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import AsyncIterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager

# A small file can unpack into a huge picture. OpenCV reads this limit once, at import.
os.environ["OPENCV_IO_MAX_IMAGE_PIXELS"] = str(1920 * 1080)

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from fastapi import FastAPI, WebSocket, WebSocketDisconnect  # noqa: E402
from fastapi.responses import FileResponse, Response  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402

from predictor import EmotionPredictor  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("emotion-web")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")

MAX_VISITORS = 20
IDLE_SECONDS = 20
SESSION_SECONDS = 10 * 60
FRAME_SECONDS = 1 / 12  # the page sends 8 frames a second

predictor: EmotionPredictor | None = None
visitors = 0
# One thread: the face detector is not safe to share between threads. It also keeps the
# event loop free, so a slow frame never stops other visitors from connecting.
worker = ThreadPoolExecutor(max_workers=1)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    global predictor
    log.info("Loading EmotionCNN...")
    predictor = EmotionPredictor()
    log.info("Model ready on %s", predictor.device)
    yield


app = FastAPI(title="Emotion Detection — Live Web Demo", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))


@app.get("/favicon.ico")
def favicon() -> Response:
    return Response(status_code=204)


@app.get("/healthz")
def healthz() -> dict[str, object]:
    return {
        "ok": predictor is not None,
        "device": str(predictor.device) if predictor else None,
    }


def read_face(data: bytes) -> dict:
    try:
        frame = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    except cv2.error:  # empty, or past the pixel limit
        frame = None
    return {"error": "unreadable"} if frame is None else predictor.predict(frame)


async def refuse(ws: WebSocket, reason: str) -> None:
    await ws.send_json({"error": reason})
    await ws.close(code=1013 if reason == "full" else 1000)


async def serve(ws: WebSocket) -> None:
    ends = time.monotonic() + SESSION_SECONDS
    while True:
        try:
            message = await asyncio.wait_for(ws.receive(), IDLE_SECONDS)
        except asyncio.TimeoutError:
            return await refuse(ws, "idle")
        if message["type"] == "websocket.disconnect":
            return
        if message.get("bytes") is None:
            return await ws.close(code=1003)
        started = time.monotonic()
        if started > ends:
            return await refuse(ws, "timeup")
        answer = await asyncio.get_running_loop().run_in_executor(worker, read_face, message["bytes"])
        await ws.send_json(answer)
        await asyncio.sleep(max(0.0, FRAME_SECONDS - (time.monotonic() - started)))


@app.websocket("/ws/emotion")
async def ws_emotion(ws: WebSocket) -> None:
    global visitors
    await ws.accept()
    if visitors >= MAX_VISITORS:
        log.warning("refused a visitor: %d connected", visitors)
        return await refuse(ws, "full")
    visitors += 1
    try:
        await serve(ws)
    except WebSocketDisconnect:
        pass
    except Exception:
        log.exception("ws error")
        await ws.close(code=1011)
    finally:
        visitors -= 1
        log.info("client left, %d connected", visitors)
