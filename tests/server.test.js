"use strict";

const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const { createServer } = require("../server");

const sentEmails = [];
let server;
let baseUrl;

before(async () => {
  server = createServer({
    env: {
      RESEND_API_KEY: "test-key",
      CONTACT_EMAIL: "bhavyadave37@gmail.com",
      EMAIL_FROM: "Portfolio Test <test@example.com>",
    },
    fetchImpl: async (url, options) => {
      sentEmails.push({ url, options, body: JSON.parse(options.body) });
      return { ok: true, status: 200 };
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

function sendMessage(data, headers = {}) {
  return fetch(`${baseUrl}/api/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl, ...headers },
    body: JSON.stringify(data),
  });
}

test("serves the portfolio and health check without exposing server files", async () => {
  const [page, health, hiddenServer, traversedServer] = await Promise.all([
    fetch(baseUrl),
    fetch(`${baseUrl}/api/health`),
    fetch(`${baseUrl}/server.js`),
    fetch(`${baseUrl}/assets/../server.js`),
  ]);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /text\/html/);
  assert.deepEqual(await health.json(), { ok: true });
  assert.equal(hiddenServer.status, 404);
  assert.equal(traversedServer.status, 404);
});

test("sends a validated message to the configured email with a usable reply address", async () => {
  sentEmails.length = 0;
  const response = await sendMessage({
    name: "Portfolio Visitor",
    email: "visitor@example.com",
    subject: "A project opportunity",
    message: "I would like to talk about a project.",
    website: "",
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].url, "https://api.resend.com/emails");
  assert.deepEqual(sentEmails[0].body.to, ["bhavyadave37@gmail.com"]);
  assert.equal(sentEmails[0].body.reply_to, "visitor@example.com");
  assert.equal(sentEmails[0].body.subject, "A project opportunity");
  assert.equal(
    sentEmails[0].body.text,
    "Name: Portfolio Visitor\nEmail: visitor@example.com\n\nI would like to talk about a project.",
  );
});

test("rejects invalid fields and cross-origin requests without sending mail", async () => {
  sentEmails.length = 0;
  const invalid = await sendMessage({
    name: "Visitor",
    email: "not-an-email",
    subject: "Hi",
    message: "Message",
  });
  const crossOrigin = await sendMessage({
    name: "Visitor",
    email: "visitor@example.com",
    subject: "Hi",
    message: "Message",
  }, { Origin: "https://attacker.example" });

  assert.equal(invalid.status, 400);
  assert.equal(crossOrigin.status, 403);
  assert.equal(sentEmails.length, 0);
});

test("silently accepts the honeypot without sending email", async () => {
  sentEmails.length = 0;
  const response = await sendMessage({
    name: "Bot",
    email: "bot@example.com",
    subject: "Hi",
    message: "Message",
    website: "filled by bot",
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(sentEmails.length, 0);
});

test("enforces a per-client rate limit", async () => {
  sentEmails.length = 0;
  const data = {
    name: "Rate Limit Visitor",
    email: "visitor@example.com",
    subject: "Hi",
    message: "Message",
  };
  const responses = [];
  for (let index = 0; index < 6; index += 1) {
    responses.push(await sendMessage(data, { "X-Forwarded-For": "192.0.2.45" }));
  }
  assert.deepEqual(responses.map((response) => response.status), [200, 200, 200, 200, 200, 429]);
});
