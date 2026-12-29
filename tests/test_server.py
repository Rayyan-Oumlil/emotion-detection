"""Server limits, with a stand-in for the network: run with `pytest tests`."""

import sys
import time
import types
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

ANSWER = {"emotion": "happy", "probabilities": {"happy": 1.0}, "face_box": [1, 2, 3, 4]}


class FakePredictor:
    device = "cpu"

    def predict(self, frame):
        return ANSWER


sys.modules["predictor"] = types.SimpleNamespace(EmotionPredictor=FakePredictor)
sys.path.insert(0, str(Path(__file__).parents[1] / "web"))
import main  # noqa: E402 - before cv2, whose pixel limit it sets
import cv2  # noqa: E402
import numpy as np  # noqa: E402


@pytest.fixture
def client():
    with TestClient(main.app) as test_client:
        yield test_client


def jpeg(width=640, height=480):
    ok, data = cv2.imencode(".jpg", np.zeros((height, width, 3), np.uint8))
    assert ok
    return data.tobytes()


def test_a_frame_gets_an_answer(client):
    with client.websocket_connect("/ws/emotion") as ws:
        ws.send_bytes(jpeg())
        assert ws.receive_json() == ANSWER


@pytest.mark.parametrize("frame", [b"", b"not a picture", jpeg()[:200], jpeg(5000, 5000)])
def test_a_bad_frame_is_named_and_the_connection_survives(client, frame):
    with client.websocket_connect("/ws/emotion") as ws:
        ws.send_bytes(frame)
        assert ws.receive_json() == {"error": "unreadable"}
        ws.send_bytes(jpeg())
        assert ws.receive_json() == ANSWER


def test_text_is_refused(client):
    with client.websocket_connect("/ws/emotion") as ws:
        ws.send_text("hello")
        with pytest.raises(WebSocketDisconnect) as closed:
            ws.receive_json()
        assert closed.value.code == 1003


def test_visitors_past_the_limit_are_told_it_is_full(client, monkeypatch):
    monkeypatch.setattr(main, "MAX_VISITORS", 1)
    with client.websocket_connect("/ws/emotion") as first:
        with client.websocket_connect("/ws/emotion") as second:
            assert second.receive_json() == {"error": "full"}
        first.send_bytes(jpeg())
        assert first.receive_json() == ANSWER
    with client.websocket_connect("/ws/emotion") as third:  # the place is given back
        third.send_bytes(jpeg())
        assert third.receive_json() == ANSWER


def test_a_silent_connection_is_closed(client, monkeypatch):
    monkeypatch.setattr(main, "IDLE_SECONDS", 0.05)
    with client.websocket_connect("/ws/emotion") as ws:
        assert ws.receive_json() == {"error": "idle"}


def test_a_session_ends_after_its_time(client, monkeypatch):
    monkeypatch.setattr(main, "SESSION_SECONDS", 0.05)
    with client.websocket_connect("/ws/emotion") as ws:
        ws.send_bytes(jpeg())
        assert ws.receive_json() == ANSWER
        time.sleep(0.1)
        ws.send_bytes(jpeg())
        assert ws.receive_json() == {"error": "timeup"}


def test_frames_are_paced(client):
    with client.websocket_connect("/ws/emotion") as ws:
        started = time.monotonic()
        for _ in range(6):
            ws.send_bytes(jpeg())
        for _ in range(6):
            ws.receive_json()
        assert time.monotonic() - started >= 5 * main.FRAME_SECONDS
