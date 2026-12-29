import { test } from "node:test";
import assert from "node:assert/strict";
import { MESSAGES, cameraErrorView, coverBox, socketUrl, resultView } from "../web/static/states.js";

const CHROME = "Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537.36";
const LINKEDIN = "Mozilla/5.0 (iPhone) Mobile/15E148 [LinkedInApp]";

test("camera errors map to their own screen", () => {
  assert.equal(cameraErrorView("NotAllowedError", CHROME), "refused");
  assert.equal(cameraErrorView("NotFoundError", CHROME), "nocam");
  assert.equal(cameraErrorView("NotReadableError", CHROME), "busy");
  assert.equal(cameraErrorView("TypeError", CHROME), "failed");
});

test("a failure inside an in-app browser says to open a real browser", () => {
  assert.equal(cameraErrorView("NotAllowedError", LINKEDIN), "inapp");
});

test("every error screen has a heading, a text and a button", () => {
  for (const key of ["refused", "nocam", "busy", "inapp", "down", "failed", "stopped"]) {
    assert.ok(MESSAGES[key].heading && MESSAGES[key].text && MESSAGES[key].button, key);
  }
});

test("the face box follows a video cropped by object-fit: cover", () => {
  // 640x480 video in a 300x400 portrait frame: scaled by 5/6, 116.67px cut from each side
  const [x, y, w, h] = coverBox([320, 240, 60, 60], [640, 480], [300, 400]);
  assert.deepEqual([x, y, w, h].map(Math.round), [150, 200, 50, 50]);
});

test("local pages talk to their own server, the hosted page to the model server", () => {
  assert.equal(socketUrl("localhost", "localhost:8000"), "ws://localhost:8000/ws/emotion");
  assert.match(socketUrl("emotion.rayyanoumlil.com", "emotion.rayyanoumlil.com"), /^wss:\/\/emotion-api\./);
});

test("no face box means no face, not neutral", () => {
  assert.equal(resultView({ emotion: "neutral", probabilities: {}, face_box: null }).view, "noface");
});

test("a result carries the label and rounded percentages", () => {
  const out = resultView({ emotion: "happy", probabilities: { happy: 0.823, sad: 0.177 }, face_box: [1, 2, 3, 4] });
  assert.equal(out.view, "live");
  assert.equal(out.label, "Happy");
  assert.deepEqual(out.percents, { happy: 82, sad: 18 });
});
