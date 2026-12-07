import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent, dialog, protocol } from "electron";
import { join } from "node:path";
import { closeDatabase, getDatabase, installRestoreCandidate, RestoreRecoveryError } from "./database.js";
import { addCourseToBasket, readPlannerSnapshot, removeCourseFromBasket, registerBasketCourses, cancelEnrollment, clearCourseBasket, saveDraftGrade, advanceTerm, correctGrade, enableQualification, disableQualification } from "./planner-repository.js";
import { gradeValues, type CorrectionGrade } from "../src/types/planners.js";
import { isManagedBackupPath, pruneBackupHistory, writeAutomaticBackup, writeDatabaseBackup } from "./database-backup.js";
import type { RestoreBackupResult } from "../src/types/desktop-api.js";
import { prepareRestoreCandidate } from "./database-restore.js";
import { openPlannerDatabase } from "./database-startup.js";
import { devServerUrl, productionUrl, isTrustedPageUrl, registerAppProtocol } from "./app-protocol.js";
import { readCatalogImportContext } from "./catalog-import-context.js";
import { importCatalogWithBackup } from "./catalog-import-service.js";
import { reportStartupError } from "./startup-error.js";
import { mkdirSync } from "node:fs";

// 開発起動のDB・バックアップ・ログを、インストール版から分離する。
if (!app.isPackaged) {
  let developmentDataDirectory: string | null = null;
  try {
    developmentDataDirectory = join(app.getPath("appData"), "course-planner-dev");
    mkdirSync(developmentDataDirectory, { recursive: true });
    app.setPath("userData", developmentDataDirectory);
    app.setPath("sessionData", developmentDataDirectory);
  } catch (cause) {
    // 保存先の設定に失敗した場合は、本番の保存先で起動を続けない。
    reportStartupError(cause, {
      getDataDirectory: () => {
        if (developmentDataDirectory === null) {
          throw new Error("開発用データの保存先を取得できませんでした。");
        }
        return developmentDataDirectory;
      },
      getVersion: () => app.getVersion(),
      showErrorBox: (title, content) => dialog.showErrorBox(title, content),
    });
    app.exit(1);
  }
}

// 配布版や--static起動では同梱画面を使い、それ以外は開発サーバーを使う。
const staticMode = app.isPackaged || process.argv.includes("--static");
const windowUrl = staticMode ? productionUrl : devServerUrl;

// アプリ内画面用のplanner://を、必要な通信機能とともに起動完了前に登録する。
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

// メイン画面・バックアップの完了待ち・復元と取り込みの実行状態を管理する。
let mainWindow: BrowserWindow | null = null;
let pendingBackup: Promise<void> | null = null;
let isRestoring = false;
let isImporting = false;
let isRecoveryRequired = false;

// アプリ専用の保存先から、自動バックアップ用フォルダーの場所を求める。
const getAutomaticBackupDirectory = (): string =>
  join(app.getPath("userData"), "auto-backups");

// バックアップ・復元・取り込みを順番に実行し、同時実行を避ける。
const queueBackup = <Result,>(
  save: () => Promise<Result>,
): Promise<Result> => {
  const current = (pendingBackup ?? Promise.resolve()).then(save, save);
  // 次の処理や終了待ちを続けられるよう、成功・失敗を同じ完了通知にまとめる。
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

// 自動バックアップを実行し、失敗時は画面へ渡す注意文に変換する。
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

// 許可したメイン画面からの要求か確認し、復元・取り込み中の操作も拒否する。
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

  // 復旧不能になった後は、終了まで追加操作を受け付けない。
  if (isRecoveryRequired) {
    throw new Error("DBの復旧が必要なため操作できません。アプリを開き直してください。");
  }

  if (isImporting) {
    throw new Error("科目情報を更新中です。完了までお待ちください。");
  }

  if (isRestoring) {
    throw new Error("復元中です。完了までお待ちください。");
  }
};

// 科目IDが、空でない文字列か確認する。
const requireCourseId = (courseId: unknown): string => {
  if (typeof courseId !== "string" || courseId.trim() === "") {
    throw new Error("科目IDを指定してください。");
  }

  return courseId;
};

// 履修記録IDが、正の整数かつ正確に扱える数値の範囲内か確認する。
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

// 成績訂正で使う評価を、S・A・B・C・Nに限定する。
const requireCorrectionGrade = (grade: unknown): CorrectionGrade => {
  const validGrade = gradeValues.find((value) => value === grade);

  if (validGrade === undefined || validGrade === "F") {
    throw new Error("訂正する評価は S・A・B・C・N から選んでください。");
  }

  return validGrade;
};

// 初期サイズ・最小サイズ・背景色を指定して、メインウィンドウを作成する。
const createWindow = (): void => {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    title: "履修管理アプリ",
    backgroundColor: "#f7f5f1",
    // 画面側の実行環境を分離し、必要な機能をpreload経由で使う構成にする。
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    }
  });

  // 新しいウィンドウの作成と、許可していないURLへの移動を禁止する。
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isTrustedPageUrl(url, staticMode)) event.preventDefault();
  });
  console.log("[App] 画面:", windowUrl);
  // 起動先の画面を読み込み、読み込みに失敗した場合はログに残す。
  mainWindow.loadURL(windowUrl).catch((error) => {
    console.error("画面の読み込みに失敗しました:", error);
  });

  // 閉じたウィンドウへの参照を解除する。
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// 多重起動を防ぐため起動権を取得し、取得できないプロセスは終了する。
const hasLock = app.requestSingleInstanceLock();

if (!hasLock) {
  app.quit();
} else {
  // 二重起動の要求を受けたら、既存画面を前面に出す。画面がなければ作成する。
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

  // Electronの起動完了後に、画面の配信・DB・操作受付を準備する。
  app.whenReady().then(async () => {
    try {
      // 同梱HTMLをplanner://から表示できるよう、読み込み処理を登録する。
      if (staticMode) {
        registerAppProtocol(join(app.getAppPath(), "out"));
      }
      // DBを準備し、必要なら初期作成や旧形式からの移行を行う。
      const startupWarning = await openPlannerDatabase();
      // 起動を続けられる注意事項を、確認ダイアログでユーザーに伝える。
      if (startupWarning) {
        await dialog.showMessageBox({
          type: "warning",
          title: "DB移行後の確認",
          message: startupWarning,
        });
      }

      // 起動時の科目数と現在の学期を取得し、動作確認用のログに残す。
      const snapshot = readPlannerSnapshot();

      console.log(
        `[App] ${snapshot.catalog.length}科目 / ${snapshot.currentTerm.yearLevel}年次 Q${snapshot.currentTerm.quarter}`
      );

    } catch (error) {
      // 起動失敗を画面とログに残し、通知後に終了する。
      try {
        reportStartupError(error, {
          getDataDirectory: () => app.getPath("userData"),
          getVersion: () => app.getVersion(),
          showErrorBox: (title, content) => dialog.showErrorBox(title, content),
        });
      } finally {
        app.quit();
      }
      return;
    }

    // 画面からの要求を受け取り、呼び出し元を確認して各処理へ渡す。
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

    // 検査・確認後、現在のDBを退避してバックアップを復元する。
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
        } catch (cause) {
          if (cause instanceof RestoreRecoveryError) {
            isRecoveryRequired = true;
            console.error("復元後のDB接続を復旧できませんでした:", cause);
            try {
              dialog.showErrorBox(
                "復元後のDB接続を復旧できませんでした",
                [
                  "操作を続けられないため、アプリを終了します。",
                  `復元前の退避先:\n${cause.backupPath}`,
                  "DBや退避ファイルは削除せずに保管してください。"
                  + "再起動しても開けない場合は、退避ファイルからの復旧が必要です。",
                ].join("\n\n"),
              );
            } catch (notificationCause) {
              console.error("復旧エラーの表示に失敗しました:", notificationCause);
            } finally {
              app.quit();
            }
          }
          throw cause;
        } finally {
          isRestoring = false;
        }
      },
    );

    // 資格・カゴ・履修・成績の変更を受け付け、履修登録・学期更新後は自動バックアップする。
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

    // 画面の再表示と、OSに応じたアプリの終了動作を管理する。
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

  // 終了前にバックアップの完了を待ち、終了時にDB接続を閉じる。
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