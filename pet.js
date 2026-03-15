const RUN_SRC = new URL("./assets/run.gif", window.location.href).href;
const SLEEP_SRC = new URL("./assets/sleep.gif", window.location.href).href;
//const TALK_SRC = new URL("./assets/talk.gif", window.location.href).href; || Disabled, talk/chat no longer a feature

// If the sprite *faces left* by default, set this to "left"
// If it faces right by default, set to "right".
let assetDefaultFacing = "left"; // "left" | "right"
let lastDirection = "right";

function applyFlip(dir) {
  const movingRight = dir === "right";
  const defaultFacesLeft = assetDefaultFacing === "left";

  const shouldFlip = defaultFacesLeft ? movingRight : !movingRight;

  img.style.transform = shouldFlip ? "scaleX(-1)" : "scaleX(1)";
}

let currentState = "sleep";
let theme = "eevee";

const img = document.getElementById("pet");

// If the theme sprite fails to load, log the URL and try ONE fallback.
let triedFallback = false;
img.addEventListener("error", () => {
  console.error(`[pet] sprite failed to load: ${img.src}`);
  if (triedFallback) return;
  triedFallback = true;

  const fallback = (currentState === "run") ? RUN_SRC : SLEEP_SRC;
  if (fallback && fallback !== img.src) img.src = fallback;
});

function spriteSrc(kind) {
  return new URL(`./assets/themes/${theme}/${kind}.gif`, window.location.href).href;
}

function applyState(state) {
  img.src = (state === "run") ? spriteSrc("run") : spriteSrc("sleep");
}

// set ini on load
applyState(currentState);

window.pet.onState((state) => {
  currentState = state;
  applyState(state);
});

window.pet.onTheme((t) => {

  if (typeof t === "string") {
    theme = t;
  } else if (t && typeof t === "object") {
    if (typeof t.id === "string") theme = t.id;

    if (typeof t.facing === "string") {
      const f = t.facing.toLowerCase();
      if (f === "left" || f === "right") assetDefaultFacing = f;
    }
  }

  applyState(currentState);
  applyFlip(lastDirection);
});

// Flip based on direction and the asset's default facing.
window.pet.onDirection((dir) => {
  lastDirection = dir;
  applyFlip(dir);
});

// Dragging
let dragging = false;
let dragArmed = false;
let downX = 0, downY = 0;
let lastX = 0, lastY = 0;
const DRAG_THRESHOLD = 4; // pixels

window.addEventListener("mousedown", (e) => {
  dragArmed = true;
  downX = lastX = e.screenX;
  downY = lastY = e.screenY;
});

window.addEventListener("mousemove", (e) => {
  if (!dragArmed && !dragging) return;

  const dxFromDown = e.screenX - downX;
  const dyFromDown = e.screenY - downY;

  if (
    dragArmed &&
    (Math.abs(dxFromDown) > DRAG_THRESHOLD || Math.abs(dyFromDown) > DRAG_THRESHOLD)
  ) {
    dragging = true;
    dragArmed = false;
    window.pet.dragStart();
  }

  if (!dragging) return;

  const dx = e.screenX - lastX;
  const dy = e.screenY - lastY;
  lastX = e.screenX;
  lastY = e.screenY;
  window.pet.dragMove(dx, dy);
});

window.addEventListener("mouseup", () => {
  if (dragging) {
    dragging = false;
    window.pet.dragEnd();
    return;
  }

  if (dragArmed) {
    dragArmed = false;

  }
});
