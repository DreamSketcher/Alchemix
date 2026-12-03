import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const PREVIEW_DIR = __dirname;
const PORT = Number(process.env.PORT || 8000);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function safeResolve(baseDir, relPath) {
  const target = path.resolve(baseDir, relPath);
  if (!target.startsWith(baseDir + path.sep) && target !== baseDir) {
    return null;
  }
  return target;
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || "/", "http://localhost");
  const pathname = decodeURIComponent(urlObj.pathname);

  // Allow embedding in Arena preview iframe and cross-origin preview hosts cleanly.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-cache");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  let filePath = null;
  if (pathname === "/" || pathname === "/index.html") {
    filePath = path.join(PREVIEW_DIR, "index.html");
  } else if (pathname === "/icon.svg") {
    filePath = path.join(REPO_ROOT, "icon.svg");
  } else if (pathname.startsWith("/data/")) {
    filePath = safeResolve(path.join(REPO_ROOT, "data"), pathname.slice("/data/".length));
  } else {
    filePath = safeResolve(PREVIEW_DIR, pathname.slice(1));
  }

  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": contentType });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Alchemix Live Preview server listening on http://0.0.0.0:${PORT}`);
});
