import type { Course } from "@/types/course";

// SQLite導入前の画面確認用データ。現在の画面では使用していない。
export const sampleCourses: Course[] = [
  {
    id: "c001",
    name: "アカデミックリテラシー",
    units: 1,
    category: "教養基礎科目",
    subCategory: "情報リテラシー",
    standardYear: 1,
    method: "メディア",
  },
    {
    id: "c097",
    name: "初級プログラミングⅠ",
    units: 1,
    category: "情報システム",
    subCategory: "プログラミング・データ処理",
    standardYear: 1,
    method: "メディア",
  },
    {
    id: "c099",
    name: "プログラミング演習Ⅰ",
    units: 1,
    category: "情報システム",
    subCategory: "プログラミング・データ処理",
    standardYear: 2,
    method: "メディア",
  },
];