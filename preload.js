const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('inkbookNative', {
  get: k => ipcRenderer.invoke('kv:get', k),
  set: (k, v) => ipcRenderer.invoke('kv:set', k, v),
  del: k => ipcRenderer.invoke('kv:del', k),
  list: p => ipcRenderer.invoke('kv:list', p),
  getBin: k => ipcRenderer.invoke('bin:get', k),
  setBin: (k, b) => ipcRenderer.invoke('bin:set', k, b),
  openPdfs: () => ipcRenderer.invoke('dialog:openPdfs'),
});
