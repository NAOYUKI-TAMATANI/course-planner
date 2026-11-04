import type { Metadata } from "next";
import type { ReactNode } from "react";
import AppHeader from "@/components/AppHeader";
import "./globals.css";
import { PlannerProvider } from "@/components/PlannerProvider";

export const metadata: Metadata = {
  title: "履修管理アプリ",
  description: "履修登録・成績・卒業要件の進捗を管理するアプリ",
};

type RootLayoutProps = {
  children: ReactNode;
};

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="ja">
      <body>
        <PlannerProvider>
          <AppHeader />
          {children}
        </PlannerProvider>
      </body>
    </html>
  );
}
