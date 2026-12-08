const { contextBridge, ipcRenderer } = require('electron');

// Check-in program: import the name list and export the attendance file.
contextBridge.exposeInMainWorld('regAPI', {
    openNames: () => ipcRenderer.invoke('reg:openNames'),
    exportAttendance: (sheet) => ipcRenderer.invoke('reg:export', sheet)
});
