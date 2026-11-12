import type { CorrectionGrade, Grade, PlannerSnapshot } from "./planners.js";

export type CoursePlannerApi = {
  readonly isDesktop: true;
  readonly getPlatform: () => Promise<string>;
  readonly getSnapshot: () => Promise<PlannerSnapshot>;
  readonly addToBasket: (courseId: string) => Promise<void>;
  readonly removeFromBasket: (courseId: string) => Promise<void>;
  readonly clearBasket: () => Promise<void>;
  readonly registerBasket: () => Promise<number>;
  readonly cancelEnrollment: (enrollmentId: number) => Promise<void>;
  readonly saveDraftGrade: (enrollmentId: number, grade: Grade) => Promise<void>;
  readonly advanceTerm: () => Promise<string[]>;
  readonly correctGrade: (
    enrollmentId: number,
    previousGrade: CorrectionGrade,
    correctedGrade: CorrectionGrade,
    reason: string,
  ) => Promise<void>;
};