"use strict";

const http = require("node:http");
const { createReadStream } = require("node:fs");
const { stat } = require("node:fs/promises");
const path = require("node:path");

const ROOT = __dirname;
const MAX_BODY_BYTES = 10_000;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_CLEANUP_MS = 60 * 1000;
const ALLOWED_ROOTS = new Set(["css", "js", "assets"]);
const CONTENT_TYPES = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".pdf", "application/pdf"],
  [".svg", "image/svg+xml"],
  [".txt", "text/plain; charset=utf-8"],
]);

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(payload));
}

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJsonBody(request) {
  const chunks = [];
  let bytes = 0;

  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) {
      throw new RequestError(413, "Message is too large.");
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RequestError(400, "Invalid request body.");
  }
}

function validateContact(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new RequestError(400, "Please submit a valid message.");
  }

  const fields = ["name", "email", "subject", "message"];
  const values = {};
  for (const field of fields) {
    if (typeof body[field] !== "string") {
      throw new RequestError(400, "Please complete all contact fields.");
    }
    values[field] = body[field].trim();
  }

  if (typeof body.website === "string" && body.website.trim()) {
    return null;
  }

  const limits = { name: 100, email: 254, subject: 150, message: 5000 };
  for (const field of fields) {
    if (!values[field] || values[field].length > limits[field]) {
      throw new RequestError(400, `Please check the ${field} field.`);
    }
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
    throw new RequestError(400, "Please enter a valid email address.");
  }

  if (/[\r\n]/.test(values.name + values.email + values.subject)) {
    throw new RequestError(400, "Please remove line breaks from the contact fields.");
  }

  return values;
}

function getClientAddress(request) {
  const forwardedFor = request.headers["x-forwarded-for"];
  if (typeof forwardedFor === "string" && forwardedFor.trim()) {
    return forwardedFor.split(",")[0].trim();
  }
  return request.socket.remoteAddress || "unknown";
}

function createServer(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const rateLimits = new Map();
  let lastCleanup = Date.now();

  async function handleContact(request, response) {
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST");
      sendJson(response, 405, { error: "Method not allowed." });
      return;
    }

    const origin = request.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== request.headers.host) {
          sendJson(response, 403, { error: "This request is not allowed." });
          return;
        }
      } catch {
        sendJson(response, 403, { error: "This request is not allowed." });
        return;
      }
    }

    if (!request.headers["content-type"]?.startsWith("application/json")) {
      sendJson(response, 415, { error: "Please submit the form as JSON." });
      return;
    }

    const declaredLength = Number(request.headers["content-length"]);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      request.resume();
      sendJson(response, 413, { error: "Message is too large." });
      return;
    }

    let body;
    let values;
    try {
      body = await readJsonBody(request);
      values = validateContact(body);
    } catch (error) {
      if (error instanceof RequestError) {
        sendJson(response, error.status, { error: error.message });
        return;
      }
      sendJson(response, 400, { error: "Could not read the message." });
      return;
    }

    if (values === null) {
      sendJson(response, 200, { ok: true });
      return;
    }

    const now = Date.now();
    if (now - lastCleanup > RATE_LIMIT_CLEANUP_MS) {
      for (const [address, entry] of rateLimits) {
        if (entry.resetAt <= now) rateLimits.delete(address);
      }
      lastCleanup = now;
    }

    const address = getClientAddress(request);
    const currentLimit = rateLimits.get(address);
    if (currentLimit && currentLimit.resetAt > now && currentLimit.count >= RATE_LIMIT_MAX) {
      response.setHeader("Retry-After", String(Math.ceil((currentLimit.resetAt - now) / 1000)));
      sendJson(response, 429, { error: "Too many messages. Please try again later." });
      return;
    }

    if (!env.RESEND_API_KEY) {
      sendJson(response, 503, { error: "Message delivery is not configured yet. Please email me directly." });
      return;
    }

    rateLimits.set(address, currentLimit && currentLimit.resetAt > now
      ? { count: currentLimit.count + 1, resetAt: currentLimit.resetAt }
      : { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });

    const destination = env.CONTACT_EMAIL || "bhavyadave37@gmail.com";
    const sender = env.EMAIL_FROM || "Portfolio Contact <onboarding@resend.dev>";
    const text = [
      `Name: ${values.name}`,
      `Email: ${values.email}`,
      "",
      values.message,
    ].join("\n");

    let providerResponse;
    try {
      providerResponse = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: sender,
          to: [destination],
          reply_to: values.email,
          subject: values.subject,
          text,
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      sendJson(response, 502, { error: "Email delivery is temporarily unavailable. Please try again later." });
      return;
    }

    if (!providerResponse.ok) {
      console.error(`Resend request failed with status ${providerResponse.status}.`);
      sendJson(response, 502, { error: "Email delivery failed. Please email me directly instead." });
      return;
    }

    sendJson(response, 200, { ok: true });
  }

  async function handleStatic(request, response, pathname) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader("Allow", "GET, HEAD");
      sendJson(response, 405, { error: "Method not allowed." });
      return;
    }

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(pathname);
    } catch {
      sendJson(response, 400, { error: "Invalid path." });
      return;
    }

    const relativePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
    const pathSegments = relativePath.split(/[\\/]/);
    const firstPathSegment = pathSegments[0];
    if (relativePath !== "index.html" && !ALLOWED_ROOTS.has(firstPathSegment)) {
      sendJson(response, 404, { error: "Not found." });
      return;
    }
    if (pathSegments.some((segment) => segment.startsWith("."))) {
      sendJson(response, 404, { error: "Not found." });
      return;
    }

    const filePath = path.resolve(ROOT, relativePath);
    const relativeToRoot = path.relative(ROOT, filePath);
    const resolvedRoot = relativeToRoot.split(path.sep)[0];
    if (
      relativeToRoot.startsWith("..")
      || path.isAbsolute(relativeToRoot)
      || (relativeToRoot !== "index.html" && !ALLOWED_ROOTS.has(resolvedRoot))
    ) {
      sendJson(response, 404, { error: "Not found." });
      return;
    }

    try {
      const fileInfo = await stat(filePath);
      if (!fileInfo.isFile()) {
        sendJson(response, 404, { error: "Not found." });
        return;
      }

      response.writeHead(200, {
        "Content-Type": CONTENT_TYPES.get(path.extname(filePath).toLowerCase()) || "application/octet-stream",
        "Content-Length": fileInfo.size,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": filePath.endsWith(".pdf") ? "public, max-age=3600" : "no-cache",
      });
      if (request.method === "HEAD") {
        response.end();
        return;
      }
      createReadStream(filePath).pipe(response);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") {
        sendJson(response, 404, { error: "Not found." });
        return;
      }
      console.error("Static file read failed.");
      sendJson(response, 500, { error: "Could not load this page." });
    }
  }

  return http.createServer((request, response) => {
    let pathname;
    try {
      pathname = new URL(request.url, "http://localhost").pathname;
    } catch {
      sendJson(response, 400, { error: "Invalid request URL." });
      return;
    }

    if (pathname === "/api/health") {
      if (request.method !== "GET") {
        response.setHeader("Allow", "GET");
        sendJson(response, 405, { error: "Method not allowed." });
        return;
      }
      sendJson(response, 200, { ok: true });
      return;
    }

    if (pathname === "/api/contact") {
      void handleContact(request, response);
      return;
    }

    void handleStatic(request, response, pathname);
  });
}

if (require.main === module) {
  const server = createServer();
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, "0.0.0.0", () => {
    console.log(`Portfolio server listening on port ${port}.`);
  });
}

module.exports = { createServer };
