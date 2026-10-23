"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export default function AppHeader() {
  const pathName = usePathname();

  return (
    <header className="app-header">
      <div className="app-name">履修管理アプリ</div>

      <p className="current-term">
        現在の学期：1年次 / Q1
      </p>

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