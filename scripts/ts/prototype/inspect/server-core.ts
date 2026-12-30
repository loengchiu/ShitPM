/**
 * 只读本地静态预览服务与路由规范化核心（迁自 scripts/prototype-inspect.mjs）。
 */

import { createReadStream, existsSync, realpathSync, stat } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, resolve } from "node:path";
import { isJunctionOrSymlink, resolveWithinRoot, toPosixPath } from "../../lib/index.ts";

const MIME_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".jsx": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

export interface StartedStaticServer {
  readonly server: Server;
  readonly baseUrl: string;
}

export function startStaticServer(rootDir: string): Promise<StartedStaticServer> {
  const resolvedRoot = resolve(rootDir);
  return new Promise((resolvePromise, reject) => {
    const server = createServer((req, res) => {
      let reqPath: string;
      try {
        reqPath = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
      } catch {
        res.writeHead(400);
        res.end("Bad Request");
        return;
      }
      if (reqPath === "/") reqPath = "/index.html";
      const relPath = reqPath.replace(/^\/+/, "");
      const logicalCheck = resolveWithinRoot(resolvedRoot, relPath, {
        allowRoot: false,
        checkRealpath: false,
      });
      if (!logicalCheck.ok) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      const realCheck = resolveWithinRoot(resolvedRoot, relPath, {
        allowRoot: false,
        checkRealpath: true,
      });
      let targetPath = logicalCheck.data.absolute;
      if (!realCheck.ok) {
        // 仅放行项目显式挂载的 vendor/tone 目录联接/软链，且严格校验目标仍在该联接真实根内
        const relPosix = toPosixPath(relPath);
        const vendorLink = join(resolvedRoot, "vendor", "tone");
        let allowedVendor = false;
        if (relPosix.startsWith("vendor/tone/") && existsSync(vendorLink) && isJunctionOrSymlink(vendorLink)) {
          try {
            const vendorRealRoot = realpathSync(vendorLink);
            const subRel = relPosix.slice("vendor/tone/".length);
            const vendorCheck = resolveWithinRoot(vendorRealRoot, subRel, {
              allowRoot: false,
              checkRealpath: true,
            });
            if (vendorCheck.ok) {
              targetPath = vendorCheck.data.absolute;
              allowedVendor = true;
            }
          } catch {
            allowedVendor = false;
          }
        }
        if (!allowedVendor) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
      } else {
        targetPath = realCheck.data.absolute;
      }
      stat(targetPath, (err, info) => {
        if (err || !info.isFile()) {
          if (err && err.code === "ENOENT" && reqPath === "/mark/notes.md") {
            res.writeHead(204, { "Cache-Control": "no-store" });
            res.end();
            return;
          }
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not Found");
          return;
        }
        const contentType = MIME_TYPES[extname(targetPath).toLowerCase()] ?? "application/octet-stream";
        const stream = createReadStream(targetPath);
        stream.once("open", () => {
          if (res.destroyed || res.headersSent) {
            if (!stream.destroyed) stream.destroy();
            return;
          }
          res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store" });
          stream.pipe(res);
        });
        stream.once("error", () => {
          if (!res.destroyed) {
            if (!res.headersSent) {
              res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
              res.end("Internal Server Error");
            } else {
              res.destroy();
            }
          }
        });
        res.once("close", () => {
          if (!stream.destroyed) stream.destroy();
        });
      });
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = addr !== null && typeof addr === "object" ? addr.port : 0;
      resolvePromise({ server, baseUrl: `http://127.0.0.1:${port}/` });
    });
  });
}

export function normalizeBaseUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`--base-url 不是合法 URL: ${raw}`);
  }
  if (!["127.0.0.1", "localhost"].includes(parsed.hostname)) {
    throw new Error(`--base-url 仅允许本机地址（127.0.0.1 / localhost），收到: ${parsed.hostname}`);
  }
  if (!parsed.pathname.endsWith("/")) parsed.pathname += "/";
  return parsed.href;
}

export function normalizeRoutePath(rawPath: string): { readonly fullPath: string; readonly pathOnly: string } {
  const clean = (rawPath || "").replace(/^#/, "").trim();
  if (!clean) return { fullPath: "/", pathOnly: "/" };
  const withSlash = clean.startsWith("/") ? clean : `/${clean}`;
  const qIndex = withSlash.indexOf("?");
  return {
    fullPath: withSlash,
    pathOnly: qIndex === -1 ? withSlash : withSlash.slice(0, qIndex) || "/",
  };
}

export function sanitizeFileSlug(text: string): string {
  return (
    String(text || "root")
      .replace(/^#?\/?/, "")
      .replace(/[^A-Za-z0-9\u4e00-\u9fff_-]+/g, "_")
      .replace(/^_+|_+$/g, "") || "home"
  );
}
