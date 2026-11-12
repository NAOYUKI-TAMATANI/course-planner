import type { AcquiredEnrollment, GraduationProgress, GraduationRequirements } from "../types/planners.js";

export const calculateGraduationProgress = (
  graduation: GraduationRequirements,
  acquiredEnrollments: readonly AcquiredEnrollment[],
): GraduationProgress => {
  const unitsByCourseId = new Map<string, number>();

  for (const enrollment of acquiredEnrollments) {
    unitsByCourseId.set(enrollment.courseId, enrollment.units);
  }

  let totalEarnedUnits = 0;
  for (const units of unitsByCourseId.values()) {
    totalEarnedUnits += units;
  }

  const unitsByRequirementId = new Map<string, number>();

  for (const { requirementId, courseId } of graduation.requirementCourses) {
    const courseUnits = unitsByCourseId.get(courseId) ?? 0;
    const earnedUnits = unitsByRequirementId.get(requirementId) ?? 0;
    unitsByRequirementId.set(requirementId, earnedUnits + courseUnits);
  }

  const earnedUnitsByRequirementId = Object.fromEntries(
    graduation.requirements.map((requirement) => [
      requirement.id,
      requirement.kind === "free" || requirement.kind === "total"
        ? totalEarnedUnits
        : (unitsByRequirementId.get(requirement.id) ?? 0),
    ]),
  );

  return { totalEarnedUnits, earnedUnitsByRequirementId };
}