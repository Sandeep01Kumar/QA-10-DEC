'use strict';

/**
 * Environment-driven configuration loader for hao-backprop-test.
 *
 * Single source of truth for all environment-derived settings. Reads from
 * process.env (with safe defaults), validates the HTTPS configuration shape,
 * and exports a deeply-frozen object that all downstream modules consume.
 *
 * Consumers (per AAP §0.6.3):
 *   - server.js                            const config = require('./src/config');
 *   - src/app.js                           receives via createApp(config) argument
 *   - src/middleware/security.js           receives via applySecurity(app, config)
 *   - src/middleware/errorHandler.js       may access config.nodeEnv
 *   - tests/*.test.js                      may require('../src/config')
 *
 * Configuration schema (per AAP §0.3.6 — 15 keys):
 *   NODE_ENV, HOST, PORT, HTTPS_ENABLED, HTTPS_HOST, HTTPS_PORT,
 *   HTTPS_KEY_PATH, HTTPS_CERT_PATH, FORCE_HTTPS, CORS_ORIGINS,
 *   CORS_CREDENTIALS, RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX, BODY_LIMIT,
 *   TRUST_PROXY
 *
 * Per AAP §0.1.5, this module supersedes the prior NO-CONFIG governing
 * constraint declared in
 * [blitzy/documentation/Technical Specifications.md:§2.4.1].
 *
 * @module src/config
 */

// Load .env into process.env. dotenv is idempotent — safe even though
// server.js also calls dotenv.config() before requiring this module. The
// defensive double-call ensures env loading happens even when tests require
// this module directly without going through server.js (e.g., the
// `node --test tests/` invocation reaches this file via
// `require('../src/config')` from tests/security.test.js).
require('dotenv').config();

/**
 * Recursively freeze an object so that nested objects are also immutable.
 *
 * Object.freeze() is shallow by default; this helper produces deep
 * immutability so that, for example, `config.http.port = 9999` cannot
 * silently mutate shared state visible to ALL downstream consumers
 * (server.js, src/app.js, src/middleware/security.js, every test).
 *
 * Traverses only direct own-property values; the function is a structural
 * tree freeze (not a graph freeze), which is sufficient because the config
 * tree is acyclic and built from plain object literals + primitives + a
 * single string array.
 *
 * @param {object} o - The object to deep-freeze.
 * @returns {object} The same object reference, now deeply frozen.
 */
function deepFreeze(o) {
  Object.values(o).forEach((v) => {
    if (v && typeof v === 'object' && !Object.isFrozen(v)) {
      deepFreeze(v);
    }
  });
  return Object.freeze(o);
}

// =============================================================================
// Parse the CORS_ORIGINS env var into the value passed to cors().origin.
// =============================================================================
// The `cors` middleware accepts string | string[] | RegExp | function for
// its `origin` option, and treats the literal STRING '*' (not the
// single-element array ['*']) as the wildcard "allow any origin" sentinel
// that produces `Access-Control-Allow-Origin: *` on responses. Because of
// this distinction, this parser branches on the parsed allowlist:
//
//   1. If the parsed allowlist contains a single entry equal to '*'
//      (e.g., `CORS_ORIGINS=*` or `CORS_ORIGINS=  *  `), return the
//      string '*' — the wildcard sentinel cors() expects.
//   2. Otherwise, return the cleaned, trimmed, deduplication-friendly
//      array of explicit origins.
//
// SECURITY — Wildcard + credentials rejection (AAP §0.3.8 "the cors library
// will reject" + the inconsistency captured in CR-CP1):
//   The CORS specification forbids credentialed requests against a
//   wildcard origin: a browser refuses to attach cookies / Authorization
//   headers when the response carries `Access-Control-Allow-Origin: *`.
//   The `cors` library will surface this at request time, but failing
//   fast at config-load time produces a clearer operator error and
//   prevents silently broken cross-origin auth flows from reaching
//   production. See the structural-validation block below for the
//   actual throw site.
//
// This helper is defined before the `config` object literal so the
// `cors.origin` field can call it inline with a clean expression.
//
// @param {string|undefined} raw - Raw CORS_ORIGINS env value.
// @returns {string|string[]}    - Either the wildcard sentinel '*' or a
//                                 trimmed, non-empty origins array.
function parseCorsOrigins(raw) {
  const list = (raw || 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  // Treat a single '*' entry as the wildcard sentinel. We intentionally
  // do NOT honor '*' when it appears alongside other origins (e.g.,
  // 'https://a.com,*') because that combination is semantically
  // incoherent: any non-wildcard origin in the same list would be
  // shadowed by the wildcard. In that mixed case we keep the explicit
  // allowlist semantics and drop the wildcard meaning, which is the
  // safer default.
  if (list.length === 1 && list[0] === '*') {
    return '*';
  }
  return list;
}

// =============================================================================
// Build the configuration object.
// =============================================================================
// Each field reads from process.env with a safe default. Conventions:
//   - String defaults use the `process.env.KEY || 'default'` pattern. The
//     empty string is falsy in JS, so a missing or empty env var resolves to
//     the default.
//   - Numeric env vars use `parseInt(value, 10) || defaultNumber`. The
//     explicit radix `10` is REQUIRED to avoid implementation-defined
//     parsing for leading zeros / hex prefixes. parseInt returns NaN for
//     missing/non-numeric input; NaN is falsy, so it short-circuits to the
//     default. (Note: this also means PORT=0 → default; 0 is not a
//     legitimate value for any port/window in this AAP, so this is safe.)
//   - Boolean env vars use `=== 'true'` comparison. Env vars are ALWAYS
//     strings (or undefined). Only the exact lowercase string 'true' yields
//     true; '1', 'TRUE', 'yes', 'on', '' all yield false. This is the
//     canonical dotenv boolean convention.
//   - CORS_ORIGINS is parsed via parseCorsOrigins(): split on ',', trim
//     each part, drop empty entries; if the result is the single entry
//     '*', return the wildcard sentinel string '*' instead of the array
//     ['*'] (because the `cors` library handles '*' string and ['*']
//     array differently — see parseCorsOrigins doc above).
// =============================================================================
const config = {
  // Runtime mode. Affects error-handler verbosity in
  // src/middleware/errorHandler.js (production suppresses stack traces).
  nodeEnv: process.env.NODE_ENV || 'development',

  // Plain-HTTP listener. Defaults preserve backward compatibility with the
  // original frozen fixture (HOST=127.0.0.1, PORT=3000) per AAP §0.7.2.
  http: {
    // Defaults to 127.0.0.1 (loopback) for backward compatibility with the
    // original LOOPBACK constraint. Operators may override via HOST.
    host: process.env.HOST || '127.0.0.1',
    // Defaults to 3000 to match the prior fixture.
    port: parseInt(process.env.PORT, 10) || 3000,
  },

  // HTTPS listener configuration (opt-in via HTTPS_ENABLED=true per
  // AAP §0.3.5).
  https: {
    // When true, server.js ALSO starts an HTTPS listener alongside the
    // plain-HTTP listener; both share the same Express app instance for
    // behavioral parity.
    enabled: process.env.HTTPS_ENABLED === 'true',
    host: process.env.HTTPS_HOST || '127.0.0.1',
    port: parseInt(process.env.HTTPS_PORT, 10) || 3443,
    // TLS private-key path. Default points to the dev-cert location
    // documented in certs/README.md. The cert file itself is gitignored;
    // operators generate dev certs via the `openssl req -x509 ...` command
    // in certs/README.md and supply production certs via env override.
    keyPath: process.env.HTTPS_KEY_PATH || './certs/server.key',
    // TLS certificate path. See certs/README.md for provisioning guidance.
    certPath: process.env.HTTPS_CERT_PATH || './certs/server.crt',
  },

  // Optional HTTPS-only enforcement. When true, the HTTP listener performs
  // a 301 redirect to the HTTPS URL for any non-secure request. Default
  // false preserves plain-HTTP backward compatibility on port 3000
  // (per AAP §0.3.5).
  forceHttps: process.env.FORCE_HTTPS === 'true',

  // CORS configuration (R-7). The origin value is one of:
  //   - the wildcard sentinel string '*' (when CORS_ORIGINS=* is set),
  //     which causes cors() to emit `Access-Control-Allow-Origin: *`
  //     for any origin, OR
  //   - a defensively trimmed, non-empty string[] of explicit origins,
  //     which causes cors() to perform exact-match origin checking
  //     (origins NOT in the list receive no Access-Control-Allow-Origin
  //     header and are blocked by the browser).
  // The `cors` middleware accepts string | string[] | RegExp | function
  // for `origin`; we use string-or-string[] exclusively because they
  // cover the two intentional postures (wildcard / exact allowlist)
  // exposed via the CORS_ORIGINS env var.
  cors: {
    // Default 'http://localhost:3000' supports a typical local-dev
    // frontend hitting this backend.
    origin: parseCorsOrigins(process.env.CORS_ORIGINS),
    // Access-Control-Allow-Credentials posture. When true, the wildcard
    // origin '*' is rejected at config-load time (see structural
    // validation below) — the CORS specification forbids credentialed
    // requests against a wildcard origin, and the cors library would
    // silently produce a browser-rejected response if we did not catch
    // this combination here.
    credentials: process.env.CORS_CREDENTIALS === 'true',
  },

  // Rate-limiting configuration (R-3). Backed by the in-memory store of
  // express-rate-limit; defaults to 100 requests per 15-minute window per
  // client IP. RFC-draft RateLimit-* response headers are emitted on
  // accepted and rejected requests; legacy X-RateLimit-* headers are
  // suppressed (see src/middleware/security.js).
  rateLimit: {
    // Rate-limit window in milliseconds. Default 900000 ms = 15 minutes.
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 900000,
    // Max requests per window per client. Default 100.
    max: parseInt(process.env.RATE_LIMIT_MAX, 10) || 100,
  },

  // Body-parser size limit for both express.json({ limit }) and
  // express.urlencoded({ limit }). Format like '10kb', '100kb', '1mb'
  // (express body-parser delegates to the `bytes` library for parsing).
  // Default '10kb' mitigates DoS via oversized payloads while
  // accommodating typical small JSON requests (per AAP §0.3.8).
  bodyLimit: process.env.BODY_LIMIT || '10kb',

  // Reverse-proxy posture (per AAP §0.3.8). When true, src/app.js calls
  // app.set('trust proxy', 1) so req.ip reflects the client address from
  // X-Forwarded-For and rate-limit accounting attributes requests
  // correctly behind a reverse proxy (nginx, ALB, CloudFront). Default
  // false — set to true ONLY when behind a trusted proxy, otherwise
  // attackers can spoof their apparent IP.
  trustProxy: process.env.TRUST_PROXY === 'true',
};

// =============================================================================
// Defensive structural validation.
// =============================================================================
//
// These checks throw synchronously at module-load time. Because
// server.js does `const config = require('./src/config');` at startup,
// an invalid configuration aborts the entire process with a non-zero
// exit code — the desired fail-fast behavior per AAP §0.7.1.
//
// (1) HTTPS opt-in path validation.
//
//     When HTTPS is opted-in via HTTPS_ENABLED=true, the key and
//     certificate paths MUST be non-empty strings. The `||` defaults
//     applied in the config object literal above mean that an operator
//     who sets HTTPS_KEY_PATH= or HTTPS_CERT_PATH= to the empty string
//     in their .env file silently falls back to the dev defaults
//     ('./certs/server.key', './certs/server.crt') — which is desirable
//     behavior for accidental misconfigurations (an empty value is
//     effectively "use the default") but can mask intent in cases where
//     an operator expected an explicit value to be honored.
//
//     To make the behavior explicit and auditable, this validation:
//       - First inspects the RAW process.env values for HTTPS_KEY_PATH
//         and HTTPS_CERT_PATH. If either is the literal empty string
//         (`HTTPS_KEY_PATH=` in .env with no value), we throw with a
//         specific error message so the operator is not confused by
//         silent default-fallback.
//       - Then inspects the resolved config.https.keyPath /
//         config.https.certPath fields as a STRUCTURAL belt-and-suspenders
//         check (catches a theoretical future regression where the
//         default expression is accidentally removed).
//
//     This is STRUCTURAL validation only. The actual file-read failure
//     (cert file missing on disk) is detected by server.js when it calls
//     fs.readFileSync(config.https.keyPath) — server.js handles that
//     fail-fast separately.
//
// (2) CORS wildcard + credentials combination rejection.
//
//     The CORS specification forbids credentialed requests against a
//     wildcard origin: browsers refuse to attach cookies / Authorization
//     headers when the response carries `Access-Control-Allow-Origin: *`.
//     The `cors` library will surface this at request time, but failing
//     fast at config-load time produces a clearer operator error and
//     prevents silently broken cross-origin auth flows from reaching
//     production.
// =============================================================================

// (1) HTTPS path validation.
if (config.https.enabled) {
  // Raw-value check first — catches `HTTPS_KEY_PATH=` (explicit empty
  // string) and `HTTPS_CERT_PATH=` (explicit empty string) in the
  // operator's .env file. These would otherwise silently fall through
  // to the './certs/server.*' defaults applied by the `||` expressions
  // above, contradicting the operator's apparent intent.
  if (
    process.env.HTTPS_KEY_PATH !== undefined &&
    process.env.HTTPS_KEY_PATH.length === 0
  ) {
    throw new Error(
      'Invalid configuration: HTTPS_ENABLED=true but HTTPS_KEY_PATH is set to an empty string'
    );
  }
  if (
    process.env.HTTPS_CERT_PATH !== undefined &&
    process.env.HTTPS_CERT_PATH.length === 0
  ) {
    throw new Error(
      'Invalid configuration: HTTPS_ENABLED=true but HTTPS_CERT_PATH is set to an empty string'
    );
  }
  // Resolved-value belt-and-suspenders structural check.
  if (!config.https.keyPath || typeof config.https.keyPath !== 'string') {
    throw new Error(
      'Invalid configuration: HTTPS_ENABLED=true but HTTPS_KEY_PATH is empty or invalid'
    );
  }
  if (!config.https.certPath || typeof config.https.certPath !== 'string') {
    throw new Error(
      'Invalid configuration: HTTPS_ENABLED=true but HTTPS_CERT_PATH is empty or invalid'
    );
  }
}

// (2) CORS wildcard + credentials rejection.
//     config.cors.origin is either the string '*' (wildcard) or a
//     string[] of explicit origins (per parseCorsOrigins above).
//     credentials=true alongside the wildcard '*' is a misconfiguration
//     because the CORS specification disallows the combination at the
//     browser level — there is no scenario where this configuration
//     produces working credentialed cross-origin requests.
if (config.cors.origin === '*' && config.cors.credentials === true) {
  throw new Error(
    'Invalid configuration: CORS_ORIGINS=* (wildcard) cannot be combined with ' +
      'CORS_CREDENTIALS=true. The CORS specification forbids credentialed ' +
      'requests against a wildcard origin. Either set CORS_CREDENTIALS=false ' +
      'or enumerate explicit origins (e.g., CORS_ORIGINS=https://app.example.com).'
  );
}

// =============================================================================
// Freeze deeply and export as the default-style module export.
//
// This export shape is REQUIRED so that
//   const config = require('./src/config');
// in server.js binds `config` to the frozen object DIRECTLY (NOT wrapped
// inside { config }). Any deviation breaks the cross-file contract with
// server.js, src/app.js, src/middleware/*, and tests/*.
// =============================================================================
module.exports = deepFreeze(config);
