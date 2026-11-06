import { contextBridge, ipcRenderer } from "electron";
import type { CoursePlannerApi } from "../src/types/desktop-api.js"

const api: CoursePlannerApi = {
  isDesktop: true,
  getPlatform: () =>ipcRenderer.invoke("app:get-platform"),
  getSnapshot: () => ipcRenderer.invoke("planner:get-snapshot"),
  addToBasket: (courseId) => ipcRenderer.invoke("basket:add", courseId),
  removeFromBasket: (courseId) => ipcRenderer.invoke("basket:remove", courseId),
  clearBasket: () => ipcRenderer.invoke("basket:clear"),
  registerBasket: () => ipcRenderer.invoke("basket:register"),
  cancelEnrollment: (enrollmentId) => 
    ipcRenderer.invoke("enrollment:cancel", enrollmentId),
  saveDraftGrade: (enrollmentId, grade) => 
    ipcRenderer.invoke("enrollment:save-draft-grade", enrollmentId, grade),
    advanceTerm: () => ipcRenderer.invoke("term:advance"),
};

contextBridge.exposeInMainWorld("coursePlanner", api);