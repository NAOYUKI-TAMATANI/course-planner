import type { Metadata } from "next";
import type { ReactNode } from "react";
import AppHeader from "@/components/AppHeader";
// アプリ全体に共通の見た目を読み込む。
import "./globals.css";
import { PlannerProvider } from "@/components/PlannerProvider";

// HTMLのタイトルと、アプリの説明文を設定する。
export const metadata: Metadata = {
  title: "履修管理アプリ",
  description: "履修登録・成績・卒業要件の進捗を管理するアプリ",
};

type RootLayoutProps = {
  children: ReactNode;
};

// 共通ヘッダーと、各ページの内容（children）を配置する。
export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="ja">
      <body>
        {/* 履修データと操作関数を、ヘッダーと各ページで共有する。 */}
        <PlannerProvider>
          <AppHeader />
          {children}
        </PlannerProvider>
      </body>
    </html>
  );
}
