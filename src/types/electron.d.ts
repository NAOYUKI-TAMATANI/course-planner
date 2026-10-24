import type { CoursePlannerApi } from "./desktop-api";

declare global {
  interface Window {
    readonly coursePlanner?: CoursePlannerApi;
  }
}