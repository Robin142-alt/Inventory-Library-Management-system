const { app, BrowserWindow } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

let mainWindow;
let serverProcess;

function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function createWindow() {
    const isDev = process.env.NODE_ENV === 'development';
    const iconPath = path.join(__dirname, isDev ? 'public' : 'dist', 'app-icon.png');

    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        icon: iconPath,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        },
        autoHideMenuBar: true
    });

    if (isDev) {
        mainWindow.loadURL('http://localhost:5173');
        mainWindow.webContents.openDevTools();
    } else {
        mainWindow.loadURL('http://127.0.0.1:4000');
    }

    mainWindow.on('closed', function () {
        mainWindow = null;
    });
}

function startServer() {
    const serverPath = path.join(__dirname, 'server', 'index.js');
    const isDev = process.env.NODE_ENV === 'development';

    if (!isDev) {
        require(serverPath);
        return wait(1000);
    }

    serverProcess = spawn('node', [serverPath], {
        stdio: 'inherit',
        windowsHide: true
    });

    return wait(1000);
}

app.on('ready', async () => {
    await startServer();
    createWindow();
});

app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') {
        if (serverProcess) {
            serverProcess.kill();
        }
        app.quit();
    }
});

app.on('activate', function () {
    if (mainWindow === null) {
        createWindow();
    }
});

app.on('before-quit', () => {
    if (serverProcess) {
        serverProcess.kill();
    }
});
