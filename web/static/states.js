// Pure logic for the demo page: no DOM, no camera, so it can be tested with `node --test`.

const MODEL_SERVER = "wss://emotion-api.144-217-26-191.sslip.io/ws/emotion";

/** Screens that replace the camera. `button: null` means there is nothing to press yet; `photo` offers a picture instead. */
export const MESSAGES = {
  waiting: { heading: "Waiting for your camera", text: "Your browser is asking for permission. Choose Allow.", button: null },
  connecting: { heading: "Connecting", text: "Your camera works. Reaching the server that reads faces.", button: null },
  stopped: { heading: "Stopped", text: "Your camera is off and the last result is cleared.", button: "Start again" },
  refused: { heading: "The camera is blocked", text: "Tap the icon beside the web address, choose Allow for the camera, then try again.", button: "Try again", photo: true },
  nocam: { heading: "No camera found", text: "This device has no camera we can use. Plug one in, or open this page on your phone.", button: "Try again", photo: true },
  busy: { heading: "Your camera is busy", text: "Another app is using it. Close video calls and camera apps, then try again.", button: "Try again", photo: true },
  inapp: { heading: "Open this in your browser", text: "The browser inside LinkedIn or your email app cannot use the camera. Open the link in Safari or Chrome.", button: "Copy the link", photo: true },
  down: { heading: "We lost the server", text: "Your camera is now off. The computer that reads faces stopped answering. Try again in a minute.", button: "Try again" },
  full: { heading: "The demo is full", text: "Too many people are using it right now. Try again in a minute.", button: "Try again" },
  timeup: { heading: "Time for a break", text: "The demo stops after ten minutes, and your camera is now off.", button: "Start again" },
  reading: { heading: "Reading your photo", text: "Sending it to the server that reads faces.", button: null },
  photo: { heading: "Use a photo", text: "Pick a picture with one clear face. It is sent to my server to be read, and not saved.", button: "Choose a photo" },
  badphoto: { heading: "That file did not open", text: "Pick a picture, such as a JPEG or PNG.", button: "Choose a photo" },
  failed: { heading: "The camera did not start", text: "Your browser would not open it. Try again, or try another browser.", button: "Try again", photo: true },
};

const CAMERA_ERRORS = {
  NotAllowedError: "refused",
  SecurityError: "refused",
  NotFoundError: "nocam",
  OverconstrainedError: "nocam",
  NotReadableError: "busy",
  AbortError: "busy",
};

// Reasons the server gives when it ends a session (web/main.py).
const SERVER_ERRORS = { full: "full", timeup: "timeup", idle: "stopped", unreadable: "down" };

export function serverErrorView(reason) {
  return SERVER_ERRORS[reason] ?? "down";
}

/** The size to send: the network looks at 48 by 48 pixels, so larger frames only cost time. */
export function sendSize(width, height, longest = 640) {
  const scale = Math.min(1, longest / Math.max(width, height));
  return [Math.round(width * scale), Math.round(height * scale)];
}

const IN_APP = /LinkedInApp|FBAN|FBAV|Instagram|; wv\)/;

export function cameraErrorView(errorName, userAgent) {
  if (IN_APP.test(userAgent)) return "inapp";
  return CAMERA_ERRORS[errorName] ?? "failed";
}

// Run locally, the page and the model share a host. Hosted, the model is on its own server.
export function socketUrl(hostname, host) {
  return ["localhost", "127.0.0.1"].includes(hostname) ? `ws://${host}/ws/emotion` : MODEL_SERVER;
}

/** Maps a box in video pixels onto a frame that shows the video with `object-fit: cover`. */
export function coverBox([x, y, w, h], [videoW, videoH], [viewW, viewH]) {
  const scale = Math.max(viewW / videoW, viewH / videoH);
  const left = (viewW - videoW * scale) / 2;
  const top = (viewH - videoH * scale) / 2;
  return [left + x * scale, top + y * scale, w * scale, h * scale];
}

export function resultView({ emotion, probabilities, face_box: box }) {
  if (!box) return { view: "noface" };
  const percents = Object.fromEntries(
    Object.entries(probabilities).map(([name, p]) => [name, Math.round(p * 100)]),
  );
  return { view: "live", label: emotion[0].toUpperCase() + emotion.slice(1), percents, box };
}
