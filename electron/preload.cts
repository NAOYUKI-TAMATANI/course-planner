import { contextBridge, ipcRenderer } from "electron";
import type { CoursePlannerApi } from "../src/types/desktop-api.js"

const api: CoursePlannerApi = {
  isDesktop: true,
  getPlatform: () =>ipcRenderer.invoke("app:get-platform"),
};

contextBridge.exposeInMainWorld("coursePlanner", api);