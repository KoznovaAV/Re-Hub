import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const backend = process.env.BACKEND_URL ?? "http://127.0.0.1:8080";
const routes = { "/api/health": "/health", "/api/probe": "/api/probe" };
const staticPrefixes = ["/main.js", "/App.js", "/components/", "/views/", "/composables/", "/mock/", "/styles/", "/vendor/"];
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

function staticPath(pathname) {
  const path = resolve(root, `.${pathname}`);
  const prefix = root.endsWith("\\") || root.endsWith("/") ? root : `${root}/`;
  return path.startsWith(prefix) ? path : null;
}

function htmlPolicy(body, path) {
  const sources = [...body.toString("utf8").matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .filter(([, code]) => code.trim())
    .map(([, code]) => "'sha256-" + createHash("sha256").update(code.replace(/\r\n?/g, "\n")).digest("base64") + "'");
  // The main UI compiles Vue templates in the browser.
  if (path.endsWith("index.html")) sources.push("'unsafe-eval'");
  return [
    "default-src 'self'", "script-src 'self' " + sources.join(" "),
    "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "object-src 'none'",
    "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
  ].join("; ");
}

async function sendFile(response, path) {
  try {
    const body = await readFile(path);
    response.writeHead(200, {
      "Content-Type": mime[extname(path)] ?? "application/octet-stream",
      ...(path.endsWith(".html") ? { "Content-Security-Policy": htmlPolicy(body, path) } : {}),
      "Cache-Control": "no-store",
    });
    response.end(body);
  } catch {
    json(response, 404, { error: "not_found" });
  }
}

createServer(async (request, response) => {
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("X-Content-Type-Options", "nosniff");
  const url = new URL(request.url ?? "/", "http://localhost");
  const pathname = url.pathname;

  const demo = process.env.REHUB_AUTH_MODE === "demo";
  if (request.method === "GET" && pathname === "/app-config") {
    return json(response, 200, { live: process.env.REHUB_MODE !== "demo", session: !demo });
  }
  if (pathname.startsWith("/api/v1/")) {
    try {
      const reading = ["GET", "HEAD"].includes(request.method);
      const origin = request.headers.origin;
      if (!reading && origin &&
          (origin === "null" || new URL(origin).host !== request.headers.host)) {
        return json(response, 403, { message: "Запрос с другого сайта отклонён" });
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 26 * 1024 * 1024) return json(response, 413, { message: "Файл слишком большой" });
        chunks.push(chunk);
      }
      const headers = {};
      const forwarded = ["content-type", "sec-fetch-site", "cookie"];
      if (demo) forwarded.push("x-role", "x-user-id");
      for (const name of forwarded) {
        if (request.headers[name]) headers[name] = request.headers[name];
      }
      const upstream = await fetch(new URL(pathname + url.search, backend), {
        method: request.method, headers, body: reading ? undefined : Buffer.concat(chunks),
        signal: AbortSignal.timeout(60000), redirect: "error",
      });
      const body = Buffer.from(await upstream.arrayBuffer());
      const replyHeaders = { "Cache-Control": "no-store" };
      for (const name of ["content-type", "content-disposition"]) {
        const value = upstream.headers.get(name);
        if (value) replyHeaders[name] = value;
      }
      const cookies = upstream.headers.getSetCookie();
      if (cookies.length) replyHeaders["Set-Cookie"] = cookies;
      response.writeHead(upstream.status, replyHeaders);
      return response.end(body);
    } catch {
      return json(response, 502, { message: "Сервер данных недоступен" });
    }
  }
 if (request.method === "GET" && pathname === "/health") {
    return json(response, 200, { status: "ok", service: "frontend" });
  }

  if (request.method === "GET" && pathname === "/") {
    return sendFile(response, resolve(root, "index.html"));
  }

  if (request.method === "GET" && ["/study", "/study.mjs", "/study-session.mjs"].includes(pathname)) {
    return sendFile(response, resolve(root, pathname === "/study" ? "study.html" : pathname.slice(1)));
  }

  if (request.method === "GET" && pathname === "/pilot") {
    return sendFile(response, resolve(root, "pilot.html"));
  }

  if (request.method === "GET" && pathname === "/pilot-data.mjs") {
    return sendFile(response, resolve(root, "pilot-data.mjs"));
  }

  if (request.method === "GET" && staticPrefixes.some((prefix) => pathname.startsWith(prefix))) {
    const path = staticPath(pathname);
    if (!path) return json(response, 403, { error: "forbidden" });
    return sendFile(response, path);
  }

  if (pathname.startsWith("/api/")) {
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      return json(response, 405, { error: "method_not_allowed" });
    }
    if (!Object.hasOwn(routes, pathname)) return json(response, 404, { error: "not_found" });
    try {
      const upstream = await fetch(new URL(routes[pathname], backend), {
        signal: AbortSignal.timeout(3500),
        redirect: "error",
      });
      json(response, upstream.status, await upstream.json());
    } catch {
      json(response, 502, { error: "backend_unavailable" });
    }
    return;
  }

  json(response, 404, { error: "not_found" });
}).listen(Number(process.env.PORT ?? 3000), process.env.WEB_HOST ?? "127.0.0.1");
