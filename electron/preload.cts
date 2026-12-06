import { contextBridge, ipcRenderer } from "electron";
import type { CoursePlannerApi } from "../src/types/desktop-api.js"

// 画面用のAPIを定義し、各操作をElectronのメイン処理へつなぐ。
const api: CoursePlannerApi = {
  isDesktop: true,
  getPlatform: () => ipcRenderer.invoke("app:get-platform"),
  getSnapshot: () => ipcRenderer.invoke("planner:get-snapshot"),
  getCatalogImportContext: () => ipcRenderer.invoke("catalog:import-context"),
  saveBackup: () => ipcRenderer.invoke("backup:save"),
  restoreBackup: () => ipcRenderer.invoke("backup:restore"),
  enableQualification: (sourceId) =>
    ipcRenderer.invoke("qualification:enable", sourceId),
  disableQualification: (sourceId) =>
    ipcRenderer.invoke("qualification:disable", sourceId),
  addToBasket: (courseId) => ipcRenderer.invoke("basket:add", courseId),
  removeFromBasket: (courseId) => ipcRenderer.invoke("basket:remove", courseId),
  clearBasket: () => ipcRenderer.invoke("basket:clear"),
  registerBasket: () => ipcRenderer.invoke("basket:register"),
  cancelEnrollment: (enrollmentId) =>
    ipcRenderer.invoke("enrollment:cancel", enrollmentId),
  saveDraftGrade: (enrollmentId, grade) =>
    ipcRenderer.invoke("enrollment:save-draft-grade", enrollmentId, grade),
  advanceTerm: () => ipcRenderer.invoke("term:advance"),
  correctGrade: (enrollmentId, previousGrade, correctedGrade, reason) =>
    ipcRenderer.invoke(
      "enrollment:correct-grade",
      enrollmentId,
      previousGrade,
      correctedGrade,
      reason,
    ),
  importCatalog: (request) =>
    ipcRenderer.invoke("catalog:import", request),
};

// 定義したAPIを、画面側のwindow.coursePlannerとして公開する。
contextBridge.exposeInMainWorld("coursePlanner", api);