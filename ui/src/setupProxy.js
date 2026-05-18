const { createProxyMiddleware } = require("http-proxy-middleware");
const { execSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

/**
 * Elementum Mobius proxy.
 *
 * Routes the Conductor UI's /api/* calls to the authenticated Mobius proxy at
 *   https://app.<env>.elementum.io/api/v1/conductor-proxy/api/*
 *
 *   MOBIUS_ENV               — one of: local, dev, stage, prod, prod-eu. Selects a built-in URL.
 *
 * Auth cookie resolution (in order):
 *   1. MOBIUS_AUTH_COOKIE env var (one-shot override).
 *   2. ~/.mobius-proxy/<env>.cookie (created on first run, persisted across restarts).
 *   3. Interactive prompt with hidden input — pasted value is saved to the file above.
 *
 * On 401 from upstream, the cached file is deleted and a message asks the user to restart.
 * Restart triggers the prompt again. SSO flows work as-is: log into the env in your browser,
 * copy the sid_<env> cookie from devtools, paste once per session lifetime.
 */

const COOKIE_DIR = path.join(os.homedir(), ".mobius-proxy");

function cookieFilePath(envKey) {
  return path.join(COOKIE_DIR, `${envKey}.cookie`);
}

function promptCookieSync(envKey, cookieName) {
  process.stderr.write(`[setupProxy] No cached cookie for env "${envKey}". `);
  process.stderr.write(`Paste the ${cookieName} value (input hidden): `);
  // `read -s` disables echo for sensitive input; envKey/cookieName are not interpolated.
  const out = execSync(`read -s val && printf %s "$val"`, {
    shell: "/bin/bash",
    stdio: ["inherit", "pipe", "inherit"],
  }).toString();
  process.stderr.write("\n");
  return out.trim();
}

function loadCookie(envKey, cookieName) {
  if (process.env.MOBIUS_AUTH_COOKIE) {
    return process.env.MOBIUS_AUTH_COOKIE;
  }
  const file = cookieFilePath(envKey);
  if (fs.existsSync(file)) {
    return fs.readFileSync(file, "utf8").trim();
  }
  const value = promptCookieSync(envKey, cookieName);
  if (!value) {
    throw new Error("[setupProxy] empty cookie value");
  }
  fs.mkdirSync(COOKIE_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, value, { mode: 0o600 });
  // eslint-disable-next-line no-console
  console.log(`[setupProxy] saved cookie to ${file} (reused on subsequent starts)`);
  return value;
}

function invalidateCookie(envKey) {
  const file = cookieFilePath(envKey);
  if (fs.existsSync(file)) {
    fs.unlinkSync(file);
    // eslint-disable-next-line no-console
    console.error(`[setupProxy] removed expired cookie at ${file} — restart yarn start to re-prompt`);
  }
}

const ENV_INFO = {
  local: { url: "http://admin.local.elementum.io:8800", cookieName: "sid_wakanda" },
  dev: { url: "https://admin.dev.elementum.io", cookieName: "sid_dev" },
  stage: { url: "https://admin.stage.elementum.io", cookieName: "sid_stage" },
  prod: { url: "https://admin.elementum.io", cookieName: "sid_prod" },
  "prod-eu": { url: "https://admin.prod-eu.elementum.io", cookieName: "sid_prod" },
};

function resolveTarget() {
  if (process.env.MOBIUS_ENV) {
    const envKey = process.env.MOBIUS_ENV;
    const info = ENV_INFO[envKey];
    if (!info) {
      throw new Error(
        `MOBIUS_ENV must be one of: ${Object.keys(ENV_INFO).join(", ")} (got "${envKey}")`
      );
    }
    return { target: info.url, mode: "mobius", cookieName: info.cookieName, envKey };
  }
  throw new Error("MOBIUS_ENV is required");
}

module.exports = function (app) {
  const { target, mode, cookieName, envKey } = resolveTarget();

  if (mode === "upstream") {
    // Unchanged upstream behavior: direct unauthenticated Conductor.
    app.use(
      "/api",
      createProxyMiddleware({
        target,
        changeOrigin: true,
      })
    );
    return;
  }

  const cookieValue = loadCookie(envKey, cookieName);

  // eslint-disable-next-line no-console
  console.log(`[setupProxy] routing /api/* to ${target}/api/v1/conductor-proxy/api/* with cookie ${cookieName}`);

  app.use(
    "/api",
    createProxyMiddleware({
      target,
      changeOrigin: true,
      logLevel: "debug",
      pathRewrite: { "^/api": "/api/v1/conductor-proxy/api" },
      onProxyReq: (proxyReq, req) => {
        proxyReq.setHeader("Cookie", `${cookieName}=${cookieValue}`);
        // eslint-disable-next-line no-console
        console.log(`[proxy →] ${req.method} ${req.originalUrl} -> ${target}${proxyReq.path}`);
      },
      onProxyRes: (proxyRes, req) => {
        delete proxyRes.headers["set-cookie"];
        if (proxyRes.statusCode === 401) {
          invalidateCookie(envKey);
        }
        // eslint-disable-next-line no-console
        console.log(`[proxy ←] ${req.method} ${req.originalUrl} ${proxyRes.statusCode}`);
      },
      onError: (err, _req, res) => {
        // eslint-disable-next-line no-console
        console.error(`[proxy ✗] ${err.message}`);
        res.statusCode = 502;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ error: "proxy_error", message: err.message }));
      },
    })
  );
};
