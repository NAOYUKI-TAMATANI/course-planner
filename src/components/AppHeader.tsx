"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePlanner } from "@/components/PlannerProvider";

// 全画面共通のヘッダー。現在の学期と画面切替メニューを表示する。
export default function AppHeader() {
  // 表示中のURLを取得し、選択中のメニューの判定に使う。
  const pathName = usePathname();
  // 共通の履修データから、現在の年次とQを読み取る。
  const { snapshot } = usePlanner();
  const currentTerm = snapshot?.currentTerm;

  return (
    <header className="app-header">
      <div className="app-name">履修管理アプリ</div>

      {/* 在籍終了後は、終了状態と最終学期を表示する。 */}
      <p className="current-term">
        {currentTerm && currentTerm.closedAt !== null
          ? "在籍期間終了："
          : "現在の学期："}
        {currentTerm
          ? `${currentTerm.yearLevel}年次 / Q${currentTerm.quarter}`
          : "-"
        }
      </p>

      {/* 選択中のメニューを強調し、読み上げでも現在の画面を伝える。 */}
      <nav aria-label="メインメニュー">
        <ul className="nav-list">
          <li>
            <Link
              href="/"
              className={pathName === "/" ? "active" : ""}
              aria-current={pathName === "/" ? "page" : undefined}
            >
              履修登録
            </Link>
          </li>

          <li>
            <Link
              href="/grades"
              className={pathName === "/grades" ? "active" : ""}
              aria-current={pathName === "/grades" ? "page" : undefined}
            >
              成績管理
            </Link>
          </li>

          <li>
            <Link
              href="/settings"
              className={pathName === "/settings" ? "active" : ""}
              aria-current={pathName === "/settings" ? "page" : undefined}
            >
              設定
            </Link>
          </li>
        </ul>
      </nav>
    </header>
  )
}