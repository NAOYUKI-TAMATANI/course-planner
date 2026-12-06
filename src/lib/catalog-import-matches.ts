import type { CatalogImportDocument } from "../types/catalog-import.js";
import type { CatalogImportContext, CatalogImportMatch } from "../types/catalog-import-preview.js";

// 科目名の全角・半角、空白、英字の大小の違いをそろえる。
const normalizeName = (name: string): string =>
  name.normalize("NFKC").replace(/\s+/g, "").toLowerCase();

// 入学年度・学部の一致を確認し、公式コード優先、次に科目名で照合候補を探す。
export const findCatalogImportMatches = (
  data: CatalogImportDocument,
  context: CatalogImportContext,
): CatalogImportMatch[] => {
  if (data.admissionYear !== context.admissionYear || data.faculty !== context.faculty) {
    throw new Error("取込データの入学年度・学部が、現在の設定と一致していません。");
  }

  const byCode = new Map<string, string>();
  const byName = new Map<string, string[]>();
  for (const course of context.courses) {
    if (course.courseCode !== null) {
      byCode.set(course.courseCode, course.id);
    }
    const name = normalizeName(course.name);
    const ids = byName.get(name) ?? [];
    ids.push(course.id);
    byName.set(name, ids);
  }

  return data.courses.map((course): CatalogImportMatch => {
    const byOfficialCode = course.courseCode === null
      ? undefined
      : byCode.get(course.courseCode);
    if (byOfficialCode !== undefined) {
      return {
        importKey: course.importKey,
        kind: "code",
        candidateIds: [byOfficialCode],
      };
    }

    const candidateIds = byName.get(normalizeName(course.name)) ?? [];
    return {
      importKey: course.importKey,
      kind: candidateIds.length > 0 ? "name" : "none",
      candidateIds: [...candidateIds],
    };
  });
};