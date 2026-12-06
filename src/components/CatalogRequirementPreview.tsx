"use client";
import type { CatalogImportDocument } from "@/types/catalog-import";
import type { CatalogImportContext } from "@/types/catalog-import-preview";

type Props = {
  data: CatalogImportDocument;
  context: CatalogImportContext;
};

export default function CatalogRequirementPreview({ data, context }: Props) {
  const incoming = data.requirementSet;
  if (!incoming) return null;

  const current = context.snapshot.graduationRequirements;
  const names = new Map(
    data.courses.map((course) => [course.importKey, course.name]),
  );

  // 更新前・更新後の卒業要件を、親区分や対象科目名を含む共通の表示形式にそろえる。
  const versions = [
    {
      label: "更新前",
      name: current.requirementSet.name,
      total: current.requirementSet.totalUnits,
      provisional: current.requirementSet.provisional === 1,
      rules: current.requirements.map((rule) => ({
        ...rule,
        parent: current.requirements.find(
          (item) => item.id === rule.parentId,
        )?.categoryLabel,
        targets: current.requirementCourses
          .filter((item) => item.requirementId === rule.id)
          .map((item) => item.courseName),
      })),
    },
    {
      label: "更新後",
      name: incoming.name,
      total: incoming.totalUnits,
      provisional: incoming.provisional,
      rules: incoming.rules.map((rule) => ({
        ...rule,
        parent: incoming.rules.find(
          (item) => item.ruleKey === rule.parentRuleKey,
        )?.categoryLabel,
        targets: rule.courseKeys.map((key) => names.get(key) ?? key),
      })),
    },
  ];

  return (
    <div className="catalog-requirements">
      <p>卒業要件も更新します。資料：{incoming.sourceTitle}</p>

      {versions.map((version) => (
        <details key={version.label}>
          <summary>
            {version.label}：{version.name}/{version.total}単位
            ({version.provisional ? "暫定" : "確定"})
          </summary>
          <ul>
            {version.rules.map((rule) => (
              <li key={rule.ruleKey}>
                <strong>
                  {rule.majorLabel}/{rule.categoryLabel}：{rule.requiredUnits}単位
                </strong>
                <div>
                  {rule.badge}
                  {rule.parent && `/親区分：${rule.parent}`}
                  /{rule.displayRow ? "進捗表に表示" : "内訳・合計用"}
                </div>
                <div>
                  対象：{rule.kind === "total" ? "総取得単位"
                    : rule.kind === "free" ? "総取得単位の参考表示"
                      : rule.targets.join("、")}
                </div>
                {rule.note && <div>{rule.note}</div>}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}