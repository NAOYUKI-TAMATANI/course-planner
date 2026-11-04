"use client";

import { useState } from "react";
import { usePlanner } from "@/components/PlannerProvider";

const categoryFilters = [
  "すべて",
  "教養基礎科目",
  "教養科目",
  "情報システム",
  "マネジメント",
  "情報社会とデータサイエンス",
  "TOUゼミ",
  "指定演習",
  "外国語科目",
];

export default function RegistrationPage() {
  const { snapshot, isLoading, error } = usePlanner();
  const catalog = snapshot?.catalog ?? [];

  const [selectedYear, setSelectedYear] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState("すべて");
  const [searchText, setSearchText] = useState("");

  const normalizedSearch = searchText.trim().toLowerCase();

  const filteredCourses = catalog.filter(
    (course) => {
      const matchesYear =
        selectedYear === "all" ||
        course.standardYear === Number(selectedYear);

      const matchesCategory =
        selectedCategory === "すべて" ||
        course.category === selectedCategory ||
        (selectedCategory === "外国語科目" &&
          course.subCategory === "外国語科目");

      const matchesSearch = course.name
        .toLowerCase()
        .includes(normalizedSearch);

      return matchesYear && matchesCategory && matchesSearch;
    });

  return (
    <main>
      <section className="catalog-panel">
        <div className="catalog-heading">
          <div>
            <h1>科目カタログ</h1>
            <p>科目カタログから履修する科目を選びます。</p>
          </div>

          <span>
            {isLoading || error
              ? "- / -科目"
              : `${filteredCourses.length} / ${catalog.length}科目`}
          </span>
        </div>

        <label className="year-filter">
          学年
          <select
            value={selectedYear}
            onChange={(event) => setSelectedYear(event.target.value)}
          >
            <option value="all">すべて</option>
            <option value="1">1年次</option>
            <option value="2">2年次</option>
            <option value="3">3年次</option>
            <option value="4">4年次</option>
          </select>
        </label>

        <div className="catalog-filters">
          <div
            className="catalog-filter-buttons"
            role="group"
            aria-label="科目区分で絞込み"
          >
            {categoryFilters.map((category) => (
              <button
                key={category}
                type="button"
                className={
                  selectedCategory === category
                    ? "catalog-filter active"
                    : "catalog-filter"
                }
                aria-pressed={selectedCategory === category}
                onClick={() => setSelectedCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>

          <input type="search"
            className="catalog-search"
            aria-label="科目名で検索"
            placeholder="科目名で検索"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
        </div>

        {isLoading && (
          <p className="catalog-empty" role="status">
            科目データを読み込んでいます。
          </p>
        )}

        {error && (
          <p className="catalog-empty" role="alert">
            {error}
          </p>
        )}

        <div className="course-grid">
          {filteredCourses.map((course) => (
            <article className="course-card" key={course.id}>
              <div className="course-title-row">
                <h2>{course.name}</h2>
                <span className="unit-pill">
                  {course.units}単位
                </span>
              </div>

              <div className="course-tags">
                <span>{course.category}</span>
                <span>{course.subCategory}</span>
                <span>{course.standardYear}年 / {course.method}</span>
              </div>

              <button
                type="button"
                className="add-course-button"
                disabled
              >
                かごに追加
              </button>
            </article>
          ))}
        </div>

        {!isLoading && !error && filteredCourses.length === 0 && (
          <p className="catalog-empty">
            条件に一致する科目はありません。
          </p>
        )}
      </section>
    </main>
  );
}
