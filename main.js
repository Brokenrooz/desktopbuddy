const { app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");

let petWin;

let tray = null;
let isQuitting = false;

// ---- CONFIG ----
const PET_SIZE = 75;          // window size in pixels || adjust in pet.html aswell to match
const MARGIN = 10;            // padding from edges

const SLEEP_ONLY_MODE = true; // set to false for run.gif to enable

// vert pad from bottom of workArea
// 0 - sits flush to the taskbar
// increase for floaties
// decrease for grounding
const CORNER_Y_PAD = -15;
// Wander/nap timing (ms)
const WANDER_MIN = 12_000;
const WANDER_MAX = 30_000;
const NAP_MIN = 6_000;
const NAP_MAX = 18_000;
// Speed
const VX_MIN = 1;
const VX_MAX = 3;
const VY_MIN = 1;
const VY_MAX = 2;
// Taskbar lane: restricts movement to a line somewhat near to the top of the taskbar
// should give the idea of the sprite running on top of the bar
const TASKBAR_LANE_HEIGHT = -22; // pixels
// ----------------

let vx = 2;
let vy = 1;

let dragPaused = false;
let napUntil = 0;
let nextWanderUntil = 0;

let targetDisplay = null;
let lastDir = "right";
let lastState = null;

let lastTopAssert = 0;
let currentTheme = "eevee";

let currentThemeSize = PET_SIZE;
let currentThemeYPad = CORNER_Y_PAD;
let currentThemeFacing = "right"; // default

function loadThemeMeta(themeId) {
  const metaPath = path.join(__dirname, "assets", "themes", themeId, "meta.json");
  if (!fs.existsSync(metaPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(metaPath, "utf8"));
  } catch {
    return {};
  }
}

function applyThemeMeta(themeId) {
  const meta = loadThemeMeta(themeId);

  if (typeof meta.size === "number" && Number.isFinite(meta.size)) currentThemeSize = Math.round(meta.size);
  else currentThemeSize = PET_SIZE;

  if (typeof meta.yPad === "number" && Number.isFinite(meta.yPad)) currentThemeYPad = meta.yPad;
  else currentThemeYPad = CORNER_Y_PAD;

  const f = String(meta.facing ?? meta.defaultFacing ?? "").toLowerCase();
  currentThemeFacing = (f === "left" || f === "right") ? f : "right";
}


function now() { return Date.now(); }
function randInt(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

// Fallback tray icon
const TRAY_ICON_FALLBACK_PATH = path.join(__dirname, "assets", "protos.ico");

function sendTheme() {
  if (!petWin || petWin.isDestroyed()) return;
  petWin.webContents.send("pet-theme", { id: currentTheme, facing: currentThemeFacing });
}

function setTheme(theme) {
  currentTheme = theme;
  applyThemeMeta(theme);

  if (petWin && !petWin.isDestroyed()) {
    petWin.setSize(currentThemeSize, currentThemeSize, false);
    moveToCorner();
  }

  sendTheme();
}

const THEMES_DIR = path.join(__dirname, "assets", "themes");

function titleCaseTheme(name) {
  return name
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function detectThemes() {
  const out = [];

  if (!fs.existsSync(THEMES_DIR)) return out;

  const dirs = fs.readdirSync(THEMES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b));

  const seen = new Set();

  for (const id of dirs) {
    const key = id.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const base = path.join(THEMES_DIR, id);
    const sleep = path.join(base, "sleep.gif");
    const run = path.join(base, "run.gif");

    if (!fs.existsSync(sleep)) continue;

    out.push({
      id,
      label: titleCaseTheme(id),
      hasRun: fs.existsSync(run),
    });
  }

  return out;
}

function buildThemesSubmenu() {
  const themes = detectThemes();

  return themes.map((t) => ({
    label: t.label,
    type: "radio",
    checked: currentTheme === t.id,
    click: () => setTheme(t.id),
  }));
}

function createTray() {
  if (tray) return;

  // pref real ico file later
  const trayIconPath = path.join(__dirname, "assets", "protos.ico");



  let icon = fs.existsSync(trayIconPath)
    ? nativeImage.createFromPath(trayIconPath)
    : nativeImage.createFromPath(TRAY_ICON_FALLBACK_PATH);

  if (!icon || icon.isEmpty()) icon = nativeImage.createFromDataURL(TRAY_ICON_FALLBACK_DATA_URL);

  tray = new Tray(icon);
  tray.setToolTip("desktop-buddy");

  const menu = Menu.buildFromTemplate([
    {
      label: "Themes",
      submenu: buildThemesSubmenu(),
    },
    { type: "separator" },
    {
      label: "Show Sylvette",

      click: () => {
        if (!petWin || petWin.isDestroyed()) return;
        petWin.show();
        petWin.setAlwaysOnTop(true, "screen-saver");
        petWin.moveTop();
        moveToCorner();
      }
    },
    {
      label: "Hide Sylvette",
      click: () => {
        if (!petWin || petWin.isDestroyed()) return;
        petWin.hide();
      }
    },
    { type: "separator" },
    {
      label: "Exit",
      click: () => {
        isQuitting = true;
        if (petWin && !petWin.isDestroyed()) petWin.destroy();
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(menu);

  // Left click - rehome the fomx
  tray.on("click", () => {
    if (!petWin || petWin.isDestroyed()) return;
    petWin.show();
    petWin.setAlwaysOnTop(true, "screen-saver");
    petWin.moveTop();
    moveToCorner();
  });
}

function setState(state) {
  if (!petWin || petWin.isDestroyed()) return;
  if (state === lastState) return;
  lastState = state;
  petWin.webContents.send("pet-state", state);
}

function setDirection(dir) {
  if (!petWin || petWin.isDestroyed()) return;
  if (dir !== lastDir) {
    lastDir = dir;
    petWin.webContents.send("pet-direction", dir);
  }
}

function pickTargetDisplay() {
  const primary = screen.getPrimaryDisplay();
  const displays = screen.getAllDisplays();
  const secondary = displays.find(d => d.id !== primary.id);
  return secondary || primary;
}

function cornerPosition(display) {
  const wa = display.workArea; // excludes taskbar
  const x = wa.x + wa.width - currentThemeSize - MARGIN;
  const y = wa.y + wa.height - currentThemeSize - currentThemeYPad;
  return { x, y };
}

function moveToCorner() {
  if (!petWin || petWin.isDestroyed()) return;
  const { x, y } = cornerPosition(targetDisplay);
  petWin.setPosition(x, y, false);
}

function scheduleWander() {
  nextWanderUntil = now() + randInt(WANDER_MIN, WANDER_MAX);
}

function startNap() {
  napUntil = now() + randInt(NAP_MIN, NAP_MAX);

}

function startWindow() {
  applyThemeMeta(currentTheme);

  targetDisplay = pickTargetDisplay();
  const { x, y } = cornerPosition(targetDisplay);

  petWin = new BrowserWindow({
    width: currentThemeSize,
    height: currentThemeSize,
    x, y,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    }
  });

  // keep visible over virt desktops / fullscreen contxts
  petWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  petWin.on("show", () => {
    petWin.setAlwaysOnTop(true, "screen-saver");
    petWin.moveTop();
  });

  // control surface = tray
  createTray();

  // on chance of alt+f4, hide item instead of quit
  petWin.on("close", (e) => {
    if (isQuitting) return;
    e.preventDefault();
    petWin.hide();
  });

  petWin.setAlwaysOnTop(true, "screen-saver");
  petWin.loadFile(path.join(__dirname, "pet.html"));

  petWin.webContents.once("did-finish-load", () => {
    sendTheme();
    petWin.webContents.send("pet-state", lastState || "sleep");
    petWin.webContents.send("pet-direction", lastDir || "right");
  });

  moveToCorner();
  setState("sleep");

  // start asleep, optional wander if SOM = false
  startNap();
  nextWanderUntil = 0;

  // Tick loop
  setInterval(() => {
    if (!petWin || petWin.isDestroyed()) return;

    const t = now();

    if (t - lastTopAssert > 2000) {
      lastTopAssert = t;
      petWin.setAlwaysOnTop(true, "screen-saver");
      petWin.moveTop();
    }

    if (dragPaused) {
      setState("sleep");
      return;
    }

    if (SLEEP_ONLY_MODE) {
      moveToCorner();
      setState("sleep");
      return;
    }

    if (nextWanderUntil && t >= nextWanderUntil) {
      nextWanderUntil = 0;
      startNap();
      setState("sleep");
      return;
    }

    const inNap = t < napUntil;
    if (inNap) {
      setState("sleep");
      return;
    }
    // starts active run cycle if not currently running
    if (!nextWanderUntil) scheduleWander();

    // Otherwise move (RUN)
    setState("run");

    const wa = targetDisplay.workArea;
    const bounds = petWin.getBounds();

    const laneLocked = TASKBAR_LANE_HEIGHT === 0;

    // Slight random drift so it feels less like a screensaver
    if (Math.random() < 0.02) vx += (Math.random() < 0.5 ? -1 : 1);
    if (!laneLocked && Math.random() < 0.02) vy += (Math.random() < 0.5 ? -1 : 1);

    vx = clamp(vx, -VX_MAX, VX_MAX);
    if (laneLocked) vy = 0;
    else vy = clamp(vy, -VY_MAX, VY_MAX);

    // ditto 0 velo
    if (vx === 0) vx = (Math.random() < 0.5 ? -1 : 1) * VX_MIN;
    if (!laneLocked && vy === 0) vy = (Math.random() < 0.5 ? -1 : 1) * VY_MIN;

    let nx = bounds.x + vx;
    let ny = bounds.y + vy;

    const minX = wa.x + MARGIN;
    const maxX = wa.x + wa.width - currentThemeSize - MARGIN;

    // bottom lane: clamp Y to last TASKBAR_LANE_HEIGHT px of workArea
    const maxY = wa.y + wa.height - currentThemeSize - MARGIN;
    const minY = Math.max(wa.y + MARGIN, maxY - TASKBAR_LANE_HEIGHT);

    // Hardlock to taskbar if height = 0
    if (laneLocked) ny = maxY;

    // bouncy
    if (nx <= minX || nx >= maxX) vx *= -1;
    if (!laneLocked && (ny <= minY || ny >= maxY)) vy *= -1;

    nx = clamp(nx, minX, maxX);
    ny = clamp(ny, minY, maxY);

    petWin.setPosition(nx, ny, false);

    setDirection(vx >= 0 ? "right" : "left");
  }, 16);
}

// Drag support (renderer sends screen deltas)
ipcMain.on("pet-drag-start", () => {
  dragPaused = true;
});

ipcMain.on("pet-drag-end", () => {
  dragPaused = false;
  if (SLEEP_ONLY_MODE) moveToCorner();
});

ipcMain.on("pet-drag-move", (_evt, dx, dy) => {
  if (!petWin || petWin.isDestroyed()) return;
  const b = petWin.getBounds();
  petWin.setPosition(b.x + dx, b.y + dy, false);
});

app.whenReady().then(startWindow);

app.on("activate", () => {
  if (!petWin || petWin.isDestroyed()) startWindow();
  else petWin.show();
});

app.on("window-all-closed", () => {
  // tray app: don't quit unless user = exit
  if (process.platform !== "darwin" && isQuitting) app.quit();
});
