const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("pet", {
  dragStart: () => ipcRenderer.send("pet-drag-start"),
  dragEnd: () => ipcRenderer.send("pet-drag-end"),
  dragMove: (dx, dy) => ipcRenderer.send("pet-drag-move", dx, dy),

  onDirection: (cb) => ipcRenderer.on("pet-direction", (_e, dir) => cb(dir)),
  onState: (cb) => ipcRenderer.on("pet-state", (_e, state) => cb(state)),
  onTheme: (cb) => ipcRenderer.on("pet-theme", (_e, theme) => cb(theme)),
});
