// 卒業要件1区分の必要単位数・判定種別・表示情報を表す型。
type InitialRequirement = {
  ruleKey: string;
  majorLabel: string;
  categoryLabel: string;
  requiredUnits: number;
  note: string;
  badge: string;
  kind: "total" | "category" | "core" | "field" | "free";
  parentRuleKey?: string;
  // falseは表の独立行を非表示にし、省略時は表示する。
  displayRow?: boolean;
};

// 初期登録する卒業要件。6つの表示区分と、合計・分野別内訳のルールを定義する。
export const initialRequirements: InitialRequirement[] = [
  {
    ruleKey: "basic",
    majorLabel: "共通基礎",
    categoryLabel: "教養基礎科目",
    requiredUnits: 1,
    note: "アカデミックリテラシー",
    badge: "必修",
    kind: "category",
  },
  {
    ruleKey: "language",
    majorLabel: "教養教育",
    categoryLabel: "外国語科目",
    requiredUnits: 2,
    note: "科目区分「外国語科目」から選択",
    badge: "選択必修",
    kind: "category",
  },
  {
    ruleKey: "liberal",
    majorLabel: "共通基礎",
    categoryLabel: "教養教育科目",
    requiredUnits: 28,
    note: "科目区分「教養教育科目」から選択",
    badge: "選択",
    kind: "category",
  },
  {
    ruleKey: "major-base",
    majorLabel: "専門基礎",
    categoryLabel: "専門科目必須",
    requiredUnits: 30,
    note: "必修30一覧",
    badge: "必修",
    kind: "core",
  },
  {
    ruleKey: "major",
    majorLabel: "専門",
    categoryLabel:
      "情報システム / マネジメント / データサイエンス / TOUゼミ / 指定演習 ",
    requiredUnits: 32,
    note: "3分野各5単位以上・指定演習2単位以上を含む",
    badge: "選択必修",
    kind: "category",
  },
  {
    ruleKey: "free",
    majorLabel: "共通",
    categoryLabel: "共通(自由選択)",
    requiredUnits: 31,
    note: "自由選択・スクーリング含む",
    badge: "選択",
    kind: "free",
  },

  {
    ruleKey: "total",
    majorLabel: "",
    categoryLabel: "合計",
    requiredUnits: 124,
    note: "",
    badge: "",
    kind: "total",
    displayRow: false,
  },
  {
    ruleKey: "field_0",
    majorLabel: "専門",
    categoryLabel: "情報システム",
    requiredUnits: 5,
    note: "情報システム",
    badge: "",
    kind: "field",
    parentRuleKey: "major",
    displayRow: false,
  },
  {
    ruleKey: "field-1",
    majorLabel: "専門",
    categoryLabel: "マネジメント",
    requiredUnits: 5,
    note: "マネジメント",
    badge: "",
    kind: "field",
    parentRuleKey: "major",
    displayRow: false,
  },
  {
    ruleKey: "field-2",
    majorLabel: "専門",
    categoryLabel: "情報社会とデータサイエンス",
    requiredUnits: 5,
    note: "データサイエンス",
    badge: "",
    kind: "field",
    parentRuleKey: "major",
    displayRow: false,
  },
  {
    ruleKey: "field-3",
    majorLabel: "専門",
    categoryLabel: "指定演習",
    requiredUnits: 2,
    note: "指定演習",
    badge: "",
    kind: "field",
    parentRuleKey: "major",
    displayRow: false,
  },
];