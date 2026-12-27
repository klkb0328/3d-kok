'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('kokDesk', {
  first: () => ipcRenderer.invoke('first'), // 두 번 눌러 연 파일
  got: () => ipcRenderer.send('got'), // 그 파일을 다 열었다
  onFile: fn => ipcRenderer.on('file', (e, d) => fn(d)), // 켜져 있을 때 또 연 파일
  pathOf: f => {
    try {
      return webUtils.getPathForFile(f);
    } catch (e) {
      return '';
    }
  },
  save: (bytes, o) => ipcRenderer.invoke('save', bytes, o),
  show: p => ipcRenderer.send('show', p),
  lang: v => ipcRenderer.send('lang', v), // 화면에서 고른 말
  close: () => ipcRenderer.send('close'),
});
