import { MESSAGES, cameraErrorView, coverBox, resultView, sendSize, serverErrorView, socketUrl } from "./states.js";
import { answer, newChallenge, scoreMessage, shuffled, target, timeLeft } from "./challenge.js";

const EMOTIONS = ["angry", "disgust", "fear", "happy", "neutral", "sad", "surprise"];
const TARGET_FPS = 8;
const SERVER_TIMEOUT_MS = 8000;
const BOX_COLOUR = "#1D3FBB";

const $ = (id) => document.getElementById(id);
const video = $("video");
const still = $("still");
const overlay = $("overlay");
const ctx = overlay.getContext("2d");
const sender = document.createElement("canvas");
const senderCtx = sender.getContext("2d");

// Everything belonging to one camera run. Replaced, never patched in place, when a run ends.
let session = null;
// How often the model is right, from the test pictures (evaluate.py). Null until loaded.
let accuracy = null;

$("bars").append(...EMOTIONS.map((name) => {
  const row = document.createElement("div");
  row.className = "bar-row";
  row.innerHTML = `<span class="name">${name}</span><span class="bar"><span id="bar-${name}"></span></span><span class="pct" id="pct-${name}">0%</span>`;
  return row;
}));

/** @param {string} view "live", "challenge", "noface", a key of MESSAGES, or any name given with its own message */
function show(view, message = MESSAGES[view]) {
  const onStage = ["live", "challenge", "noface"].includes(view);
  $("stage").hidden = !onStage;
  $("result").hidden = view !== "live";
  $("challenge").hidden = view !== "challenge";
  $("noface").hidden = view !== "noface";
  $("message").hidden = !message;
  $("stopBtn").hidden = !(video.srcObject && (onStage || view === "connecting"));
  $("anotherBtn").hidden = !(onStage && session?.photo);
  if (view !== "live" && view !== "challenge") ctx.clearRect(0, 0, overlay.width, overlay.height);
  if (view === "noface") announce("No face found");
  $("nofaceText").textContent = session?.photo
    ? "Try a picture where the face is larger and looks at the camera."
    : "Move closer, face the screen, or add some light.";
  if (!message) return;
  announce("");
  $("messageHeading").textContent = message.heading;
  $("messageText").textContent = message.text;
  $("messageBtn").textContent = message.button ?? "Please wait…";
  $("messageBtn").disabled = !message.button;
  $("messageBtn").dataset.view = view;
  $("photoLink").hidden = !message.photo;
}

// Screen readers hear a change of emotion, not eight updates a second.
function announce(text) {
  if ($("said").textContent !== text) $("said").textContent = text;
}

function drawBox(box) {
  const { width, height } = overlay.getBoundingClientRect();
  overlay.width = width;
  overlay.height = height;
  ctx.strokeStyle = BOX_COLOUR;
  ctx.lineWidth = 4;
  ctx.strokeRect(...coverBox(box, [sender.width, sender.height], [width, height]));
}

function renderChallenge(run, result) {
  const now = performance.now();
  const before = run.challenge.results.length;
  run.challenge = answer(run.challenge, result.view === "live" ? result.label.toLowerCase() : null, now);
  const { results, order, startsAt } = run.challenge;
  const wanted = target(run.challenge);
  if (wanted === null) { end("score", scoreMessage(run.challenge, accuracy)); return; }
  const resting = results.length > 0 && now < startsAt;
  $("chSays").textContent = resting ? (results.at(-1) ? "got it! now show me" : "missed it. now show me") : "show me";
  $("chTarget").textContent = wanted;
  $("chFace").setAttribute("href", `#face-${wanted}`);
  $("chTime").style.width = `${100 * timeLeft(run.challenge, now)}%`;
  $("chSeen").textContent = result.view === "live" ? result.label.toLowerCase() : "no face, move closer";
  $("chRounds").replaceChildren(...order.map((_, i) => {
    const mark = document.createElement("li");
    mark.className = results[i] ? "won" : "";
    mark.textContent = i >= results.length ? "" : results[i] ? "✓" : "×";
    return mark;
  }));
  show("challenge");
  if (before !== results.length || !$("said").textContent) announce(`${$("chSays").textContent} ${wanted}`);
  if (result.view === "live") drawBox(result.box);
  else ctx.clearRect(0, 0, overlay.width, overlay.height);
}

function render(run, payload) {
  const result = resultView(payload);
  if (run.challenge) { renderChallenge(run, result); return; }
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

// Fits the picture into the canvas that is sent. The box in the reply is in the same pixels.
function fitSender(source, width, height) {
  [sender.width, sender.height] = sendSize(width, height);
  senderCtx.drawImage(source, 0, 0, sender.width, sender.height);
}

function release(run) {
  clearInterval(run.sendTimer);
  clearTimeout(run.watchdog);
  run.ws?.close();
  stopTracks(run.stream);
  video.srcObject = null;
}

function end(view, message) {
  if (!session) return;
  const run = session;
  session = null;
  release(run);
  show(view, message);
}

function expectReply(run) {
  clearTimeout(run.watchdog);
  run.watchdog = setTimeout(() => session === run && end("down"), SERVER_TIMEOUT_MS);
}

// One frame in flight at a time, so a slow server never builds up a queue of stale frames.
function sendFrame(run) {
  if (run.inFlight || run.ws.readyState !== WebSocket.OPEN || !(run.photo || video.videoWidth)) return;
  run.inFlight = true;
  if (!run.photo) fitSender(video, video.videoWidth, video.videoHeight);
  sender.toBlob((blob) => {
    if (session !== run || !blob) { run.inFlight = false; return; }
    run.ws.send(blob);
    expectReply(run);
  }, "image/jpeg", 0.7);
}

function connect(run) {
  show(run.photo ? "reading" : "connecting");
  run.ws = new WebSocket(socketUrl(location.hostname, location.host));
  expectReply(run);
  run.ws.onopen = () => {
    clearTimeout(run.watchdog);
    if (run.photo) sendFrame(run);
    else run.sendTimer = setInterval(() => sendFrame(run), 1000 / TARGET_FPS);
  };
  run.ws.onmessage = (event) => {
    if (session !== run) return;
    clearTimeout(run.watchdog);
    run.inFlight = false;
    const payload = JSON.parse(event.data);
    if (payload.error) { console.error("server:", payload.error); end(serverErrorView(payload.error)); return; }
    render(run, payload);
    if (run.photo) { run.ws.onclose = null; run.ws.close(); }  // one picture, one answer
  };
  run.ws.onclose = () => session === run && end("down");
}

const newRun = (photo, challenge = null) => ({ photo, challenge, stream: null, ws: null, sendTimer: null, watchdog: null, inFlight: false });

function frame(source) {
  still.hidden = source !== still;
  video.hidden = source !== video;
}

async function start() {
  if (session) return;
  const run = newRun(false, location.hash === "#challenge" ? newChallenge(shuffled(EMOTIONS)) : null);
  session = run;
  frame(video);
  document.querySelector(".cam").style.aspectRatio = "";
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

// The same stage, with one picture in place of the camera.
async function readPhoto(file) {
  end("photo");
  const run = newRun(true);
  session = run;
  URL.revokeObjectURL(still.src);
  still.src = URL.createObjectURL(file);
  try {
    await still.decode();
  } catch (error) {
    console.error("photo:", error);
    if (session === run) end("badphoto");
    return;
  }
  if (session !== run) return;
  fitSender(still, still.naturalWidth, still.naturalHeight);
  frame(still);
  document.querySelector(".cam").style.aspectRatio = `${sender.width} / ${sender.height}`;
  connect(run);
}

const choosePhoto = () => { $("photoFile").value = ""; $("photoFile").click(); };

// Each screen is its own history entry, so the browser's Back button leaves it and frees the camera.
function route() {
  const { hash } = location;
  $("landing").hidden = ["#demo", "#photo", "#challenge"].includes(hash);
  $("demo").hidden = !$("landing").hidden;
  window.scrollTo(0, 0);
  end("stopped");
  if (hash === "#demo" || hash === "#challenge") start();
  if (hash === "#photo") show("photo");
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
document.querySelectorAll("[data-challenge]").forEach((button) => {
  button.addEventListener("click", () => { location.hash = "challenge"; });
});
document.querySelectorAll("[data-face]").forEach((button) => {
  button.addEventListener("click", () => {
    const name = button.dataset.face;
    $("heroFace").setAttribute("href", `#face-${name}`);
    $("heroSays").textContent = name;
  });
});
document.querySelectorAll("[data-photo]").forEach((button) => {
  button.addEventListener("click", () => { location.hash = "photo"; choosePhoto(); });
});
$("photoFile").addEventListener("change", () => { const [file] = $("photoFile").files; if (file) readPhoto(file); });
$("anotherBtn").addEventListener("click", choosePhoto);
$("messageBtn").addEventListener("click", () => {
  if ($("messageBtn").dataset.view === "inapp") copyLink();
  else if (location.hash === "#photo") choosePhoto();
  else start();
});
$("stopBtn").addEventListener("click", () => end("stopped"));
window.addEventListener("hashchange", route);

async function showAccuracy() {
  try {
    const response = await fetch("/static/accuracy.json");
    if (!response.ok) throw new Error(`accuracy.json answered ${response.status}`);
    accuracy = await response.json();
  } catch (error) {
    console.error("accuracy:", error);
    $("accuracy").textContent = "The figures for each emotion could not be loaded.";
    return;
  }
  $("accShown").textContent = accuracy.shown.toLocaleString("en-US");
  $("accRight").textContent = accuracy.right;
  $("accuracy").replaceChildren(...accuracy.emotions.map(({ emotion, right, mistake, mistakeRate }) => {
    const row = document.createElement("div");
    row.className = "accuracy-row";
    row.innerHTML = `<span>${emotion}</span><span class="bar"><span style="width:${right}%"></span></span><span class="pct">${right}%</span><small>${mistakeRate}% taken for ${mistake}</small>`;
    return row;
  }));
}
showAccuracy();
window.addEventListener("pagehide", () => end("stopped"));
route();
