/**
 * Sends unhandled server errors to Sentry when SENTRY_DSN is set. Uses Sentry's plain
 * HTTP envelope API, so no SDK is needed. Does nothing when the DSN is empty or in tests.
 */
function parseDsn(dsn) {
  try {
    const url = new URL(dsn);
    const projectId = url.pathname.replace(/^\/+/, "");
    if (!url.username || !projectId) return null;
    return { key: url.username, endpoint: `${url.protocol}//${url.host}/api/${projectId}/envelope/` };
  } catch {
    return null;
  }
}

function reportError(error, context = {}) {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn || process.env.NODE_ENV === "test") return;
  const parsed = parseDsn(dsn);
  if (!parsed) return;

  const eventId = require("crypto").randomUUID().replace(/-/g, "");
  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "node",
    level: "error",
    environment: process.env.NODE_ENV || "development",
    exception: { values: [{ type: error?.name || "Error", value: String(error?.message || error), stacktrace: { frames: String(error?.stack || "").split("\n").slice(1, 30).map((line) => ({ filename: line.trim() })).reverse() } }] },
    request: context.method ? { method: context.method, url: context.url } : undefined,
  };
  const body = [JSON.stringify({ event_id: eventId, dsn }), JSON.stringify({ type: "event" }), JSON.stringify(event)].join("\n");
  fetch(parsed.endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-sentry-envelope", "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${parsed.key}, sentry_client=ecom-backend/1.0` },
    body,
  }).catch(() => {});
}

module.exports = { reportError };
