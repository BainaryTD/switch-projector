// "ลงชื่อเข้างาน" — check-in program for the registration desk (a separate .exe built from
// this repo, see package.json "dist:registration"). It only imports the name list, checks
// people in and exports the attendance file; the projector app imports that file
// (column "สถานะ": มา/ไม่มา) so everyone who checked in is already registered there.
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { readSheet } = require('./lib/sheet-reader');
const { buildXlsx } = require('./lib/xlsx-writer');

// Own data folder, so running both programs on one PC never mixes their lists
// (a --user-data-dir given on the command line still wins, e.g. for tests).
if (!app.commandLine.hasSwitch('user-data-dir')) {
    app.setPath('userData', path.join(app.getPath('appData'), 'projector-registration'));
}

let win = null;

function createWindow() {
    win = new BrowserWindow({
        width: 1100,
        height: 760,
        minWidth: 760,
        minHeight: 560,
        title: 'ลงชื่อเข้างาน',
        autoHideMenuBar: true,
        backgroundColor: '#1D1F26',
        webPreferences: {
            preload: path.join(__dirname, 'src', 'registration-preload.js'),
            contextIsolation: true,
            nodeIntegration: false
        }
    });
    win.loadFile(path.join(__dirname, 'src', 'registration.html'));
    win.on('closed', () => { win = null; });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

const parent = () => (win && !win.isDestroyed() ? win : undefined);

ipcMain.handle('reg:openNames', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(parent(), {
        title: 'นำเข้ารายชื่อ',
        properties: ['openFile'],
        filters: [{ name: 'Excel / CSV', extensions: ['xlsx', 'xlsm', 'csv', 'xls'] }]
    });
    if (canceled || !filePaths.length) return null;
    try {
        return { file: filePaths[0], rows: readSheet(filePaths[0]) };
    } catch (e) {
        return { file: filePaths[0], error: e.message };
    }
});

ipcMain.handle('reg:export', async (event, sheet) => {
    if (!sheet || !Array.isArray(sheet.rows)) return { error: 'INVALID' };
    const fileName = String(sheet.fileName || 'ผู้เข้าร่วม.xlsx').replace(/[\\/:*?"<>|]/g, '-');
    const { canceled, filePath } = await dialog.showSaveDialog(parent(), {
        title: 'Export รายชื่อผู้ลงชื่อ',
        defaultPath: path.join(app.getPath('documents'), fileName),
        filters: [{ name: 'Excel', extensions: ['xlsx'] }]
    });
    if (canceled || !filePath) return null;
    try {
        fs.writeFileSync(filePath, buildXlsx(sheet));
        return { file: filePath };
    } catch (e) {
        return { file: filePath, error: e.code === 'EBUSY' || e.code === 'EPERM' ? 'BUSY' : e.message };
    }
});
