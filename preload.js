const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('inkbookNative', {
  get: k => ipcRenderer.invoke('kv:get', k),
  set: (k, v) => ipcRenderer.invoke('kv:set', k, v),
  del: k => ipcRenderer.invoke('kv:del', k),
  list: p => ipcRenderer.invoke('kv:list', p),
  getBin: k => ipcRenderer.invoke('bin:get', k),
  setBin: (k, b) => ipcRenderer.invoke('bin:set', k, b),
  openPdfs: () => ipcRenderer.invoke('dialog:openPdfs'),
  version: () => ipcRenderer.invoke('app:version'),
  update: {
    get: () => ipcRenderer.invoke('update:get'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    onState: cb => ipcRenderer.on('update:state', (_e, s) => cb(s)),
  },
});
