"use client";

import { useState } from "react";
import { usePlanner } from "@/components/PlannerProvider";
import { getCourseRestriction } from "@/lib/course-eligibility";
import GraduationProgressPanel from "@/components/GraduationProgressPanel";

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
  const { snapshot, isLoading, error, isSaving, actionError, toggleBasketCourse, submitBasket, clearBasket } = usePlanner();
  const catalog = snapshot?.catalog ?? [];
  const registeredCourseIds = new Set(
    snapshot?.currentEnrollments.map((enrollment) => enrollment.courseId) ?? [],
  );
  const basketCourses = (snapshot?.basketCourseIds ?? [])
    .map((courseId) => catalog.find((course) => course.id === courseId))
    .filter((course) => course !== undefined);

  const basketUnits = basketCourses.reduce(
    (total, course) => total + course.units,
    0,
  );

  const [selectedYear, setSelectedYear] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState("すべて");
  const [searchText, setSearchText] = useState("");

  const normalizedSearch = searchText.trim().toLowerCase();
  const eligibleCourses =
    snapshot === null
      ? []
      : catalog.filter(
        (course) => getCourseRestriction(course.id, snapshot) === null,
      );

  const filteredCourses = eligibleCourses.filter(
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
      {snapshot && (
        <GraduationProgressPanel
          graduation={snapshot.graduationRequirements}
          progress={snapshot.graduationProgress}
          acquiredEnrollments={snapshot.acquiredEnrollments}
        />
      )}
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

        {actionError && (
          <p className="catalog-empty" role="alert">
            {actionError}
          </p>
        )}

        <div className="course-grid">
          {filteredCourses.map((course) => {
            const isInBasket =
              snapshot?.basketCourseIds.includes(course.id) ?? false;

            const isRegistered = registeredCourseIds.has(course.id);
            const basketButtonLabel = isInBasket ? "かごから削除" : "かごに追加";

            return (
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
                  data-in-basket={isInBasket && !isRegistered}
                  data-registered={isRegistered}
                  disabled={isRegistered || isSaving}
                  onClick={() => void toggleBasketCourse(course.id)}
                >
                  {isRegistered ? "登録済み" : basketButtonLabel}
                </button>
              </article>
            )
          })}
        </div>

        {!isLoading && !error && filteredCourses.length === 0 && (
          <p className="catalog-empty">
            条件に一致する科目はありません。
          </p>
        )}
      </section>

      {basketCourses.length > 0 && (
        <aside className="basket-panel" aria-labelledby="basket-title">
          <div className="basket-heading">
            <div>
              <h2 id="basket-title">履修カゴ</h2>
              <p>{basketCourses.length}科目 / {basketUnits}単位</p>
            </div>
            <button
              type="button"
              className="basket-clear-button"
              disabled={isSaving}
              onClick={() => void clearBasket()}
            >
              クリア
            </button>
          </div>

          <ul className="basket-list">
            {basketCourses.map((course) => (
              <li key={course.id}>
                <span>{course.name}</span>
                <span>{course.units}単位</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="basket-register-button"
            disabled={isSaving}
            onClick={() => {
              if (window.confirm(`${basketCourses.length}科目を履修登録しますか？`)) {
                void submitBasket()
              }
            }}
          >
            履修登録
          </button>
        </aside>
      )}
    </main>
  );
}
