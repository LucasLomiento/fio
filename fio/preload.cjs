const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('fioLocal', {
  enviar: texto => ipcRenderer.send('fio', texto)
});
