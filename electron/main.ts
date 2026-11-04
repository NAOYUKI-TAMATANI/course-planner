import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from "electron";
import { join } from "node:path";
import { openDatabase, closeDatabase } from "./database.js";
import { readPlannerSnapshot } from "./planner-repository.js";

const devServerUrl = "http://127.0.0.1:3000"

let mainWindow: BrowserWindow | null = null;

const assertTrustedSender = (event: IpcMainInvokeEvent): void => {
  const senderFrame = event.senderFrame;

  if (
    !mainWindow ||
    event.sender.id !== mainWindow.webContents.id ||
    !senderFrame ||
    senderFrame.frameTreeNodeId !==
    mainWindow.webContents.mainFrame.frameTreeNodeId ||
    senderFrame.origin !== new URL(devServerUrl).origin
  ) {
    throw new Error("許可されていない画面からの呼び出しです。");
  }
};

const createWindow = (): void => {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    title: "履修管理アプリ",
    backgroundColor: "#f7f5f1",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    }
  });

  mainWindow.loadURL(devServerUrl).catch((error) => {
    console.error("画面の読み込みに失敗しました:", error);
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

const hasLock = app.requestSingleInstanceLock();

if (!hasLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) {
      createWindow();
      return;
    }

    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }

    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    try {
      openDatabase();

      const snapshot = readPlannerSnapshot();

      console.log(
        `[App] ${snapshot.catalog.length}科目 / ${snapshot.currentTerm.yearLevel}年次 Q${snapshot.currentTerm.quarter}`
      );

    } catch (error) {
      console.log("[DB] 初期化に失敗しました:", error);
      app.quit();
      return;
    }

    ipcMain.handle("app:get-platform", (event) => {
      assertTrustedSender(event);
      return process.platform;
    });

    ipcMain.handle("planner:get-snapshot", (event) => {
      assertTrustedSender(event);
      return readPlannerSnapshot();
    });

    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("will-quit", () => {
    closeDatabase();
  });
}