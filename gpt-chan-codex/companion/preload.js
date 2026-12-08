const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('companion', {
  action: (name, value) => ipcRenderer.send('action', name, value),
  onView: callback => ipcRenderer.on('view', (_event, view) => callback(view)),
  onFocus: callback => ipcRenderer.on('focus-character', () => callback())
});
