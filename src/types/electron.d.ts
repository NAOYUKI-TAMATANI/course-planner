import type { CoursePlannerApi } from "./desktop-api";

// preloadで公開したwindow.coursePlannerの型を、画面側のTypeScriptへ知らせる。
declare global {
  interface Window {
    readonly coursePlanner?: CoursePlannerApi;
  }
}