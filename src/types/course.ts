// 科目名・単位数・区分・最低履修年次・授業方式などの基本情報。
export type Course = {
  id: string;
  name: string;
  units: number;
  category: string;
  subCategory: string;
  standardYear: number;
  method: string;
};

// 科目と開講Qの対応。複数のQに開講する場合は、Qごとに1件持つ。
export type CourseOffering = {
  courseId: string;
  quarter: number;
};

// 履修対象の科目と、先に取得する必要がある前提科目の対応。
export type CoursePrerequisite = {
  courseId: string;
  prerequisiteId: string;
  groupNo: number;  // 同じ番号の中は「いずれか」、番号が異なるグループ同士は「すべて」が必要。
};