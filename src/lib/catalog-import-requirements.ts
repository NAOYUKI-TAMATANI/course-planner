import type { CatalogImportRequirementSet, CatalogImportRule } from "../types/catalog-import.js";
import { readArray, readBoolean, readInteger, readObject, readText } from "./catalog-import-values.ts";

// 卒業要件の各ルールについて、種別・対象科目・表示設定などを検査する。
const ruleKinds = ["total", "category", "core", "field", "free"] as const;

const readRule = (value: unknown, index: number): CatalogImportRule => {
  const label = `requirementSet.rules[${index}]`;
  const row = readObject(value, label, [
    "ruleKey", "majorLabel", "categoryLabel", "requiredUnits",
    "note", "badge", "kind", "parentRuleKey", "displayRow", "courseKeys",
  ]);
  const kind = ruleKinds.find((candidate) => candidate === row.kind);
  if (kind === undefined) {
    throw new Error(`${label}.kindは${ruleKinds.join(" / ")}から指定してください。`);
  }

  const courseKeys = readArray(row.courseKeys, `${label}.courseKeys`)
    .map((key, keyIndex) => readText(key, `${label}.courseKeys[${keyIndex}]`));
  if (new Set(courseKeys).size !== courseKeys.length) {
    throw new Error(`${label}の対象科目キーが重複しています。`);
  }

  const usesTotal = kind === "total" || kind === "free";
  if (usesTotal && courseKeys.length > 0) {
    throw new Error(`${label}は総取得単位を使うため、courseKeysは空にしてください。`);
  }
  if (!usesTotal && courseKeys.length === 0) {
    throw new Error(`${label}に1件以上の対象科目キーを指定してください。`);
  }

  const displayRow = readBoolean(row.displayRow, `${label}.displayRow`);
  if (kind === "total" && displayRow) {
    throw new Error(`${label}の合計はフッターに表示するため、displayRowはfalseにしてください。`);
  }

  return {
    ruleKey: readText(row.ruleKey, `${label}.ruleKey`),
    majorLabel: readText(row.majorLabel, `${label}.majorLabel`, true),
    categoryLabel: readText(row.categoryLabel, `${label}.categoryLabel`),
    requiredUnits: readInteger(row.requiredUnits, `${label}.requiredUnits`),
    note: readText(row.note, `${label}.note`, true, 2000),
    badge: readText(row.badge, `${label}.badge`, true, 50),
    kind,
    parentRuleKey: row.parentRuleKey === null
      ? null
      : readText(row.parentRuleKey, `${label}.parentRuleKey`),
    displayRow,
    courseKeys,
  };
};

// 要件全体を検査し、ルールキーの重複や合計単位の不一致を拒否する。
export const readImportRequirementSet = (
  value: unknown,
): CatalogImportRequirementSet | null => {
  if (value === null) {
    return null;
  }

  const row = readObject(value, "requirementSet", [
    "name", "totalUnits", "sourceTitle", "provisional", "rules",
  ]);
  const totalUnits = readInteger(row.totalUnits, "requirementSet.totalUnits");
  const rules = readArray(row.rules, "requirementSet.rules", 1000).map(readRule);
  if (new Set(rules.map((rule) => rule.ruleKey)).size !== rules.length) {
    throw new Error("卒業要件のruleKeyが重複しています。");
  }

  const totals = rules.filter((rule) => rule.kind === "total");
  if (totals.length !== 1) {
    throw new Error("合計ルール (kind: total) は1件指定してください。");
  }
  if (totals[0].requiredUnits !== totalUnits) {
    throw new Error("合計ルールの必要単位とtotalUnitsが一致していません。");
  }

  return {
    name: readText(row.name, "requirementSet.name"),
    totalUnits,
    sourceTitle: readText(row.sourceTitle, "requirementSet.sourceTitle", false, 1000),
    provisional: readBoolean(row.provisional, "requirementSet.provisional"),
    rules,
  };
};