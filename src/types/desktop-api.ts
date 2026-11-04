import type { PlannerSnapshot } from "./planners.js";

export type CoursePlannerApi = {
  readonly isDesktop: true;
  readonly getPlatform: () => Promise<string>;
  readonly getSnapshot: () => Promise<PlannerSnapshot>;
};