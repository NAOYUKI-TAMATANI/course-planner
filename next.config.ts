import type { NextConfig } from "next";

// Electronに同梱できるよう、画面を静的ファイルとしてoutへ書き出す。
const nextConfig: NextConfig = {
  output: "export",
};

export default nextConfig;
