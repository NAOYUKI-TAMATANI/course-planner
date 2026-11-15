import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from "electron";
import { join } from "node:path";
import { openDatabase, closeDatabase } from "./database.js";
import { addCourseToBasket, readPlannerSnapshot, removeCourseFromBasket, registerBasketCourses, cancelEnrollment, clearCourseBasket, saveDraftGrade, advanceTerm, correctGrade, enableQualification, disableQualification } from "./planner-repository.js";
import { gradeValues, type CorrectionGrade } from "../src/types/planners.js";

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

    ipcMain.handle("basket:register", (event) => {
      assertTrustedSender(event);
      return registerBasketCourses();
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

    ipcMain.handle("term:advance", (event) => {
      assertTrustedSender(event);
      return advanceTerm();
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
}