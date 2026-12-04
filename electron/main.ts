import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent, dialog, protocol } from "electron";
import { join } from "node:path";
import { closeDatabase, getDatabase, installRestoreCandidate } from "./database.js";
import { addCourseToBasket, readPlannerSnapshot, removeCourseFromBasket, registerBasketCourses, cancelEnrollment, clearCourseBasket, saveDraftGrade, advanceTerm, correctGrade, enableQualification, disableQualification } from "./planner-repository.js";
import { gradeValues, type CorrectionGrade } from "../src/types/planners.js";
import { isManagedBackupPath, pruneBackupHistory, writeAutomaticBackup, writeDatabaseBackup } from "./database-backup.js";
import type { RestoreBackupResult } from "../src/types/desktop-api.js";
import { prepareRestoreCandidate } from "./database-restore.js";
import { openPlannerDatabase } from "./database-startup.js";
import { devServerUrl, productionUrl, isTrustedPageUrl, registerAppProtocol } from "./app-protocol.js";
import { readCatalogImportContext } from "./catalog-import-context.js";
import { importCatalogWithBackup } from "./catalog-import-service.js";

const staticMode = app.isPackaged || process.argv.includes("--static");
const windowUrl = staticMode ? productionUrl : devServerUrl;

protocol.registerSchemesAsPrivileged([
  {
    scheme: "planner",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let pendingBackup: Promise<void> | null = null;
let isRestoring = false;
let isImporting = false;

const getAutomaticBackupDirectory = (): string =>
  join(app.getPath("userData"), "auto-backups");

const queueBackup = <Result,>(
  save: () => Promise<Result>,
): Promise<Result> => {
  const current = (pendingBackup ?? Promise.resolve()).then(save, save);
  const completion = current.then(
    () => undefined,
    () => undefined,
  );
  pendingBackup = completion;

  void completion.then(() => {
    if (pendingBackup === completion) {
      pendingBackup = null;
    }
  });

  return current;
};

const getAutomaticBackupWarning = async (): Promise<string | null> => {
  try {
    await queueBackup(() =>
      writeAutomaticBackup(getDatabase(), getAutomaticBackupDirectory()),
    );
    return null;
  } catch (cause) {
    console.error("自動バックアップの処理に失敗しました。", cause);
    return "自動バックアップの作成または整理に失敗しました。";
  }
};

const assertTrustedSender = (event: IpcMainInvokeEvent): void => {
  const senderFrame = event.senderFrame;

  if (
    !mainWindow ||
    event.sender.id !== mainWindow.webContents.id ||
    !senderFrame ||
    senderFrame.frameTreeNodeId !==
    mainWindow.webContents.mainFrame.frameTreeNodeId ||
    !isTrustedPageUrl(senderFrame.url, staticMode)
  ) {
    throw new Error("許可されていない画面からの呼び出しです。");
  }

  if (isImporting) {
    throw new Error("科目情報を更新中でsy。完了までお待ちください。");
  }

  if (isRestoring) {
    throw new Error("復元中です。完了までお待ちください。");
  }
};

const requireCourseId = (courseId: unknown): string => {
  if (typeof courseId !== "string" || courseId.trim() === "") {
    throw new Error("科目IDを指定してください。");
  }

  return courseId;
};

const requireEnrollmentId = (enrollmentId: unknown): number => {
  if (
    typeof enrollmentId !== "number" ||
    !Number.isSafeInteger(enrollmentId) ||
    enrollmentId <= 0
  ) {
    throw new Error("有効な履修記録IDを指定してください。");
  }

  return enrollmentId;
};

const requireCorrectionGrade = (grade: unknown): CorrectionGrade => {
  const validGrade = gradeValues.find((value) => value === grade);

  if (validGrade === undefined || validGrade === "F") {
    throw new Error("訂正する評価は S・A・B・C・N から選んでください。");
  }

  return validGrade;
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

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isTrustedPageUrl(url, staticMode)) event.preventDefault();
  });
  console.log("[App] 画面:", windowUrl);
  mainWindow.loadURL(windowUrl).catch((error) => {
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

  app.whenReady().then(async () => {
    try {
      if (staticMode) {
        registerAppProtocol(join(app.getAppPath(), "out"));
      }
      const startupWarning = await openPlannerDatabase();
      if (startupWarning) {
        await dialog.showMessageBox({
          type: "warning",
          title: "DB移行後の確認",
          message: startupWarning,
        });
      }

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

    ipcMain.handle("catalog:import-context", (event) => {
      assertTrustedSender(event);
      return readCatalogImportContext();
    });

    ipcMain.handle("catalog:import", async (event, request: unknown) => {
      assertTrustedSender(event);
      isImporting = true;

      try {
        return await queueBackup(() =>
          importCatalogWithBackup(
            getDatabase(),
            app.getPath("userData"),
            request,
          ),
        );
      } finally {
        isImporting = false;
      }
    });

    ipcMain.handle("backup:save", async (event): Promise<string | null> => {
      assertTrustedSender(event);

      if (!mainWindow) {
        return null;
      }

      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: "バックアップを保存",
        defaultPath: join(
          app.getPath("documents"),
          `course-planner-backup-${stamp}.sqlite3`,
        ),
        filters: [{ name: "SQLite バックアップ", extensions: ["sqlite3"] }],
      });
      if (canceled || !filePath) {
        return null;
      }

      assertTrustedSender(event);

      await queueBackup(() => {
        if (isManagedBackupPath(filePath, app.getPath("userData"))) {
          throw new Error("アプリ管理用のファイル名です。別の名前を選んでください。");
        }

        return writeDatabaseBackup(getDatabase(), filePath);
      });
      return filePath;
    });


    ipcMain.handle(
      "backup:restore",
      async (event): Promise<RestoreBackupResult | null> => {
        assertTrustedSender(event);

        const window = mainWindow;
        if (!window) {
          return null;
        }

        isRestoring = true;
        try {
          return await queueBackup(async () => {
            const { canceled, filePaths } = await dialog.showOpenDialog(window, {
              title: "復元するバックアップを選択",
              properties: ["openFile"],
              filters: [
                {
                  name: "SQLite バックアップ",
                  extensions: ["sqlite3", "sqlite", "db"],
                },
              ],
            });
            if (canceled || filePaths.length === 0) {
              return null;
            }
            const prepared = await prepareRestoreCandidate(
              filePaths[0],
              app.getPath("userData"),
            );
            let result: RestoreBackupResult | null = null;

            try {
              const { yearLevel, quarter } = prepared.info;
              const { response } = await dialog.showMessageBox(window, {
                type: "warning",
                title: "バックアップから復元",
                message: `${yearLevel}年次 / Q${quarter} のデータを復元しますか？`,
                detail: "現在の履修・成績・設定を、選んだバックアップの内容で置き換えます。現在のデータは復元前に退避します。",
                buttons: ["復元する", "キャンセル"],
                defaultId: 1,
                cancelId: 1,
                noLink: true,
              });
              if (response !== 0) {
                return null;
              }

              const backupPath = await installRestoreCandidate(prepared.workingPath);
              result = {
                snapshot: readPlannerSnapshot(),
                backupPath,
                removedBasketCourseNames: prepared.removedBasketCourseNames,
                warning: null,
              };

              const cleanups = [pruneBackupHistory(backupPath, "restore")];
              if (prepared.migrationBackupPath) {
                cleanups.push(pruneBackupHistory(prepared.migrationBackupPath, "migration"));
              }

              const cleanupResults = await Promise.allSettled(cleanups);
              for (const cleanup of cleanupResults) {
                if (cleanup.status === "rejected") {
                  console.error("退避ファイルの整理に失敗しました。", cleanup.reason);
                  result.warning = "復元は完了しましたが、退避ファイルの整理に失敗しました。";
                }
              }

              return result;
            } finally {
              await prepared.discard().catch((cause) => {
                console.error("復元用ファイルの整理に失敗しました。", cause);
                if (result) {
                  result.warning = [
                    result.warning,
                    "復元は完了しましたが、作業用ファイルの整理に失敗しました。",
                  ].filter(Boolean).join("\n");
                }
              });
            }
          });
        } finally {
          isRestoring = false;
        }
      },
    );


    ipcMain.handle("qualification:enable", (event, sourceId: unknown) => {
      assertTrustedSender(event);

      if (typeof sourceId !== "string" || sourceId.trim() === "") {
        throw new Error("資格IDを指定してください。");
      }

      return enableQualification(sourceId);
    });

    ipcMain.handle("qualification:disable", (event, sourceId: unknown) => {
      assertTrustedSender(event);

      if (typeof sourceId !== "string" || sourceId.trim() === "") {
        throw new Error("資格IDを指定してください。");
      }

      return disableQualification(sourceId);
    });

    ipcMain.handle("basket:add", (event, courseId: unknown) => {
      assertTrustedSender(event);
      addCourseToBasket(requireCourseId(courseId));
    });

    ipcMain.handle("basket:remove", (event, courseId: unknown) => {
      assertTrustedSender(event);
      removeCourseFromBasket(requireCourseId(courseId));
    });

    ipcMain.handle("basket:clear", (event) => {
      assertTrustedSender(event);
      clearCourseBasket();
    });

    ipcMain.handle("basket:register", async (event) => {
      assertTrustedSender(event);
      const registeredCount = registerBasketCourses();
      const backupWarning = await getAutomaticBackupWarning();
      return { registeredCount, backupWarning };
    });

    ipcMain.handle("enrollment:cancel", (event, enrollmentId: unknown) => {
      assertTrustedSender(event);
      return cancelEnrollment(requireEnrollmentId(enrollmentId));
    });

    ipcMain.handle(
      "enrollment:save-draft-grade",
      (event, enrollmentId: unknown, grade: unknown) => {
        assertTrustedSender(event);

        const id = requireEnrollmentId(enrollmentId);
        const validGrade = gradeValues.find((value) => value === grade);

        if (validGrade === undefined) {
          throw new Error("評価は S・A・B・C・N・F から選んでください。");
        }
        saveDraftGrade(id, validGrade);
      },
    );

    ipcMain.handle("term:advance", async (event) => {
      assertTrustedSender(event);
      const result = advanceTerm();
      const backupWarning = await getAutomaticBackupWarning();
      return { ...result, backupWarning };
    });

    ipcMain.handle(
      "enrollment:correct-grade",
      (
        event,
        enrollmentId: unknown,
        previousGrade: unknown,
        correctedGrade: unknown,
        reason: unknown,
      ) => {
        assertTrustedSender(event);

        if (typeof reason !== "string") {
          throw new Error("訂正理由を入力してください。");
        }

        correctGrade(
          requireEnrollmentId(enrollmentId),
          requireCorrectionGrade(previousGrade),
          requireCorrectionGrade(correctedGrade),
          reason,
        );
      },
    );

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

  app.on("before-quit", (event) => {
    if (pendingBackup) {
      event.preventDefault();
      const finishQuit = () => app.quit();
      void pendingBackup.then(finishQuit, finishQuit);
    }
  });
}