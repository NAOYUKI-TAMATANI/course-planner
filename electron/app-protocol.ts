import { protocol } from "electron";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";

export const devServerUrl = "http://127.0.0.1:3000";
export const productionUrl = "planner://app/";

// 開発版・配布版それぞれで、アプリ自身の画面URLかを確認する。
export const isTrustedPageUrl = (value: string, staticMode: boolean): boolean => {
  try {
    const actual = new URL(value);
    const expected = new URL(staticMode ? productionUrl : devServerUrl);
    return actual.protocol === expected.protocol &&
      actual.host === expected.host &&
      actual.username === "" && actual.password === "";
  } catch {
    return false;
  }
};

// URLをout内のファイルパスに変換し、範囲外へのアクセスを拒否する。
export const resolveAppFile = (outDirectory: string, value: string): string | null => {
  if (!isTrustedPageUrl(value, true)) return null;
  try {
    const pathname = decodeURIComponent(new URL(value).pathname);
    if (pathname.includes("\\") || pathname.includes(":") || pathname.includes("\0")) return null;
    const normalized = pathname.replace(/\/+$/, "") || "/";
    const resource = normalized === "/"
      ? "/index.html"
      : extname(normalized) ? normalized : normalized + ".html";
    const root = resolve(outDirectory);
    const filePath = resolve(root, "." + resource);
    const fromRoot = relative(root, filePath);
    if (isAbsolute(fromRoot) || fromRoot === ".." || fromRoot.startsWith(".." + sep)) {
      return null;
    }
    return filePath;
  } catch {
    return null;
  }
};

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".txt": "text/x-component; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

// HTML内の埋め込みスクリプトをハッシュで許可するセキュリティ設定（CSP）を作る。
const createCsp = (html: string): string => {
  const hashes = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .filter((match) => match[1].length > 0)
    .map((match) =>
      "'sha256-" + createHash("sha256")
        .update(match[1].replace(/\r\n?/g, "\n")).digest("base64") + "'");
  return [
    "default-src 'self'",
    "script-src 'self' " + [...new Set(hashes)].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
};

// planner://へのアクセスに、配布版のHTML・CSS・画像などを返す。
export const registerAppProtocol = (outDirectory: string): void => {
  protocol.handle("planner", async (request) => {
    const filePath = resolveAppFile(outDirectory, request.url);
    if (!filePath || !["GET", "HEAD"].includes(request.method)) {
      return new Response("Forbidden", { status: 403 });
    }
    try {
      const bytes = await readFile(filePath);
      const extension = extname(filePath).toLowerCase();
      const headers: Record<string, string> = {
        "Content-Type": contentTypes[extension] ?? "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
      };
      if (extension === ".html") {
        headers["Content-Security-Policy"] = createCsp(bytes.toString("utf8"));
      }
      return new Response(
        request.method === "HEAD" ? null : new Uint8Array(bytes),
        { headers },
      );
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
};