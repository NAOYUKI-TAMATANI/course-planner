export type Course = {
  id: string;
  name: string;
  units: number;
  category: string;
  subCategory: string;
  standardYear: number;
  method: string;
};

export type CourseOffering = {
  courseId: string;
  quarter: number;
};

export type CoursePrerequisite = {
  courseId: string;
  prerequisiteId: string;
  groupNo: number;
};