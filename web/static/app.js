import { MESSAGES, cameraErrorView, coverBox, socketUrl, resultView } from "./states.js";

const EMOTIONS = ["angry", "disgust", "fear", "happy", "neutral", "sad", "surprise"];
const TARGET_FPS = 8;
const SERVER_TIMEOUT_MS = 8000;
const BOX_COLOUR = "#1D3FBB";

const $ = (id) => document.getElementById(id);
const video = $("video");
const overlay = $("overlay");
const ctx = overlay.getContext("2d");
const sender = document.createElement("canvas");
const senderCtx = sender.getContext("2d");

// Everything belonging to one camera run. Replaced, never patched in place, when a run ends.
let session = null;

$("bars").append(...EMOTIONS.map((name) => {
  const row = document.createElement("div");
  row.className = "bar-row";
  row.innerHTML = `<span class="name">${name}</span><span class="bar"><span id="bar-${name}"></span></span><span class="pct" id="pct-${name}">0%</span>`;
  return row;
}));

/** @param {string} view "live", "noface" or a key of MESSAGES */
function show(view) {
  const message = MESSAGES[view];
  const onStage = view === "live" || view === "noface";
  $("stage").hidden = !onStage;
  $("result").hidden = view !== "live";
  $("noface").hidden = view !== "noface";
  $("message").hidden = !message;
  $("stopBtn").hidden = !(onStage || view === "connecting");
  if (view !== "live") ctx.clearRect(0, 0, overlay.width, overlay.height);
  if (view === "noface") announce("No face found");
  if (!message) return;
  announce("");
  $("messageHeading").textContent = message.heading;
  $("messageText").textContent = message.text;
  $("messageBtn").textContent = message.button ?? "Please wait…";
  $("messageBtn").disabled = !message.button;
  $("messageBtn").dataset.view = view;
}

// Screen readers hear a change of emotion, not eight updates a second.
function announce(text) {
  if ($("said").textContent !== text) $("said").textContent = text;
}

function drawBox(box) {
  const { width, height } = video.getBoundingClientRect();
  overlay.width = width;
  overlay.height = height;
  ctx.strokeStyle = BOX_COLOUR;
  ctx.lineWidth = 4;
  ctx.strokeRect(...coverBox(box, [video.videoWidth, video.videoHeight], [width, height]));
}

function render(payload) {
  const result = resultView(payload);
  show(result.view);
  if (result.view !== "live") return;
  $("emotion").textContent = result.label;
  announce(`Emotion: ${result.label}`);
  for (const [name, percent] of Object.entries(result.percents)) {
    $(`bar-${name}`).style.width = `${percent}%`;
    $(`pct-${name}`).textContent = `${percent}%`;
  }
  drawBox(result.box);
}

const stopTracks = (stream) => stream?.getTracks().forEach((track) => track.stop());

function release(run) {
  clearInterval(run.sendTimer);
  clearTimeout(run.watchdog);
  run.ws?.close();
  stopTracks(run.stream);
  video.srcObject = null;
}

function end(view) {
  if (!session) return;
  const run = session;
  session = null;
  release(run);
  show(view);
}

function expectReply(run) {
  clearTimeout(run.watchdog);
  run.watchdog = setTimeout(() => session === run && end("down"), SERVER_TIMEOUT_MS);
}

// One frame in flight at a time, so a slow server never builds up a queue of stale frames.
function sendFrame(run) {
  if (run.inFlight || run.ws.readyState !== WebSocket.OPEN || !video.videoWidth) return;
  run.inFlight = true;
  sender.width = video.videoWidth;
  sender.height = video.videoHeight;
  senderCtx.drawImage(video, 0, 0);
  sender.toBlob((blob) => {
    if (session !== run || !blob) { run.inFlight = false; return; }
    run.ws.send(blob);
    expectReply(run);
  }, "image/jpeg", 0.7);
}

function connect(run) {
  show("connecting");
  run.ws = new WebSocket(socketUrl(location.hostname, location.host));
  expectReply(run);
  run.ws.onopen = () => {
    clearTimeout(run.watchdog);
    run.sendTimer = setInterval(() => sendFrame(run), 1000 / TARGET_FPS);
  };
  run.ws.onmessage = (event) => {
    if (session !== run) return;
    clearTimeout(run.watchdog);
    run.inFlight = false;
    const payload = JSON.parse(event.data);
    if (payload.error) { console.error("server:", payload.error); end("down"); return; }
    render(payload);
  };
  run.ws.onclose = () => session === run && end("down");
}

async function start() {
  if (session) return;
  const run = { stream: null, ws: null, sendTimer: null, watchdog: null, inFlight: false };
  session = run;
  show("waiting");
  try {
    if (!navigator.mediaDevices) throw new DOMException("no camera API", "NotSupportedError");
    run.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
    // The visitor may have left while the permission prompt was open.
    if (session !== run) { stopTracks(run.stream); return; }
    video.srcObject = run.stream;
    await video.play();
  } catch (error) {
    console.error("camera:", error);
    if (session === run) end(cameraErrorView(error.name, navigator.userAgent));
    return;
  }
  if (session === run) connect(run);
}

// The demo is its own history entry, so the browser's Back button leaves it and frees the camera.
function route() {
  const demo = location.hash === "#demo";
  $("landing").hidden = demo;
  $("demo").hidden = !demo;
  window.scrollTo(0, 0);
  if (demo) start();
  else end("stopped");
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(location.origin);
    $("messageBtn").textContent = "Copied";
  } catch (error) {
    console.error("clipboard:", error);
    $("messageText").textContent = `Copy this address into Safari or Chrome: ${location.origin}`;
  }
}

document.querySelectorAll("[data-turn-on]").forEach((button) => {
  button.addEventListener("click", () => { location.hash = "demo"; });
});
document.querySelectorAll("[data-face]").forEach((button) => {
  button.addEventListener("click", () => {
    const name = button.dataset.face;
    $("heroFace").setAttribute("href", `#face-${name}`);
    $("heroSays").textContent = name;
  });
});
$("messageBtn").addEventListener("click", () => {
  if ($("messageBtn").dataset.view === "inapp") copyLink();
  else start();
});
$("stopBtn").addEventListener("click", () => end("stopped"));
window.addEventListener("hashchange", route);
window.addEventListener("pagehide", () => end("stopped"));
route();
