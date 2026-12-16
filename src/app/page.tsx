"use client";

import { useState } from "react";
import { usePlanner } from "@/components/PlannerProvider";
import { getCourseRestriction } from "@/lib/course-eligibility";
import GraduationProgressPanel from "@/components/GraduationProgressPanel";

// 科目区分の絞り込みボタンに表示する選択肢。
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

// 履修登録画面。科目の絞り込みと、履修カゴへの追加・登録を扱う。
export default function RegistrationPage() {
  const { snapshot, isLoading, error, isSaving, actionError, toggleBasketCourse, submitBasket, clearBasket } = usePlanner();
  const catalog = snapshot?.catalog ?? [];

  // 履修中の科目IDをまとめ、画面からの重複登録を防ぐ。
  const registeredCourseIds = new Set(
    snapshot?.currentEnrollments.map((enrollment) => enrollment.courseId) ?? [],
  );

  // カゴの科目情報をそろえ、科目一覧と合計単位の表示に使う。
  const basketCourses = (snapshot?.basketCourseIds ?? [])
    .map((courseId) => catalog.find((course) => course.id === courseId))
    .filter((course) => course !== undefined);

  const basketUnits = basketCourses.reduce(
    (total, course) => total + course.units,
    0,
  );

  // 選択した学年・科目区分・検索語を、画面内の状態として保持する。
  const [selectedYear, setSelectedYear] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState("すべて");
  const [searchText, setSearchText] = useState("");

  // 在籍期間終了後は、進捗と成績確認の案内を表示する。
  if (snapshot && snapshot.currentTerm.closedAt !== null) {
    return (
      <main className="registration-page">
        <GraduationProgressPanel
          graduation={snapshot.graduationRequirements}
          progress={snapshot.graduationProgress}
          acquiredEnrollments={snapshot.acquiredEnrollments}
        />
        <section className="catalog-panel">
          <h1>在籍期間が終了しました</h1>
          <p>
            取得済みの科目や成績は、成績管理画面で確認できます。
            成績訂正やバックアップも引き続き利用できます。
          </p>
          {actionError && <p role="alert">{actionError}</p>}
        </section>
      </main>
    );
  }

  // 検索語を整え、年次・開講Q・前提科目などの受講条件を満たす候補を抽出する。
  const normalizedSearch = searchText.normalize("NFKC").trim().toLowerCase();
  const eligibleCourses =
    snapshot === null
      ? []
      : catalog.filter(
        (course) => getCourseRestriction(course.id, snapshot) === null,
      );

  // 受講可能な候補を、学年・科目区分・科目名でさらに絞り込む。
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

      // 科目名も同じルールで正規化してから部分一致で検索する。
      const matchesSearch = course.name
        .normalize("NFKC")
        .toLowerCase()
        .includes(normalizedSearch);

      return matchesYear && matchesCategory && matchesSearch;
    });

  return (
    <main className="registration-page">
      {/* 卒業要件と確定済みの取得単位から、進捗表を表示する。 */}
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

        <div className="year-filter">
          <span id="year-filter-label">学年</span>
          <div
            className="year-filter-options"
            role="group"
            aria-labelledby="year-filter-label">
            {["all", "1", "2", "3", "4",].map((year) => (
              <button
                key={year}
                type="button"
                className="year-filter-button"
                aria-pressed={selectedYear === year}
                onClick={() => setSelectedYear(year)}
              >
                {year === "all" ? "すべて" : `${year}年次`}
              </button>
            ))}
          </div>
        </div>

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

        {/* 読み込み状況と、データ取得・操作時のエラーを表示する。 */}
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

        {/* 科目カードと、カゴの選択状態に応じたボタンを表示する。 */}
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

      {/* カゴに科目がある場合に、科目数・合計単位と登録操作を表示する。 */}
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
              // 確認で了承された場合だけ、カゴの科目を履修登録する。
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
