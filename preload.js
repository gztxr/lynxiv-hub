// The hub page is the same on phone and desktop; this adds the desktop-only extras.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  exportCsv: () => ipcRenderer.invoke("csv:export"),
  importCsv: () => ipcRenderer.invoke("csv:import"),
  openFolder: () => ipcRenderer.invoke("app:folder"),
  editProjects: () => ipcRenderer.invoke("projects:edit"),
  openLink: (url) => ipcRenderer.send("link:open", url),
  window: (what) => ipcRenderer.send("win:control", what),
  chooseFolder: () => ipcRenderer.invoke("app:choose-folder"),
  remote: ipcRenderer.sendSync("app:remote"),
});
