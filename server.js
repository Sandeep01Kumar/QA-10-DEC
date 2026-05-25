'use strict';

/**
 * server.js — Express bootstrap entry point.
 *
 * This file is a thin, side-effect-only bootstrap module that:
 *
 *   1. Loads `.env` into process.env via dotenv (MUST be the FIRST
 *      executable statement so subsequent requires see populated env).
 *   2. Imports the Node.js built-ins (`http`, `https`, `fs`).
 *   3. Imports the Express application factory (`createApp` from
 *      ./src/app) and the frozen configuration object (`config` from
 *      ./src/config).
 *   4. Constructs a SINGLE Express app instance via `createApp(config)`
 *      and shares it across BOTH the plain-HTTP and (optional) HTTPS
 *      listeners. Sharing the same app guarantees identical middleware
 *      behavior and identical route semantics across both transports
 *      (per AAP §0.3.5 "Listener parity").
 *   5. Starts the plain-HTTP listener UNCONDITIONALLY on
 *      config.http.host:config.http.port (defaults 127.0.0.1:3000 per
 *      AAP §0.7.1 backward-compatibility requirement).
 *   6. Starts the HTTPS listener CONDITIONALLY when
 *      config.https.enabled === true, after synchronously reading the
 *      TLS key+cert files from config.https.keyPath and
 *      config.https.certPath. If either read fails, the process exits
 *      with a non-zero code and a descriptive stderr message — silent
 *      fall-through to HTTP-only is forbidden (AAP §0.7.1 "Fail fast on
 *      HTTPS misconfiguration").
 *   7. Registers SIGTERM and SIGINT handlers that gracefully close all
 *      bound listeners, allowing in-flight requests to drain before the
 *      process exits (AAP §0.3.8 "Graceful shutdown").
 *
 * This file deliberately does NOT:
 *   - Hardcode any host/port literal — all binding values come from
 *     `config` (which materializes the env-driven schema documented in
 *     AAP §0.3.6).
 *   - Define route handlers — those live in src/routes/index.js, mounted
 *     by src/app.js.
 *   - Define or register middleware — that responsibility belongs to
 *     src/middleware/security.js (composed by src/app.js).
 *   - Read process.env directly — src/config/index.js is the sole
 *     consumer of process.env and produces the frozen `config` object.
 *   - Import any of the six new runtime dependencies (express, helmet,
 *     cors, express-rate-limit, express-validator) — they are
 *     encapsulated by src/app.js and src/middleware/security.js.
 *
 * Per AAP §0.7.2, the CommonJS module system is retained throughout (no
 * ESM). The file is run directly via `node server.js` or `npm start`.
 *
 * Per AAP §0.1.5, this implementation supersedes the prior fixture
 * recorded at [blitzy/documentation/Technical Specifications.md:§2.4.1,
 * §5.3.6] (FROZEN single-file zero-dep server). The supersession is
 * documented in README.md and SECURITY.md.
 *
 * @module server
 */

// =============================================================================
// Step 1 — Load environment variables BEFORE any module that reads them.
// =============================================================================
// dotenv must run FIRST so that the require('./src/config') call below
// sees a populated process.env. If this line moved below the
// require('./src/config') line, src/config/index.js would observe an
// empty process.env (modulo whatever the shell exported) and silently
// resolve all 15 documented env keys to their hard-coded defaults — a
// classic-and-easy-to-miss configuration footgun. The dotenv.config()
// call is idempotent, so src/config/index.js's defensive secondary call
// to dotenv.config() does not cause double-loading or any side effects.
// (Per AAP §0.6.3 and §0.1.4: dotenv MUST be loaded as the first
// executable statement of server.js.)
require('dotenv').config();

// =============================================================================
// Step 2 — Node.js built-in module imports.
// =============================================================================
// http  — used to construct the plain-HTTP listener (the canonical
//         backward-compatible transport defaulting to 127.0.0.1:3000).
// https — used to construct the TLS-terminating HTTPS listener when
//         config.https.enabled is true. Both servers share the same
//         Express `app` so behavior is identical across transports.
// fs    — used via fs.readFileSync to synchronously load the TLS
//         key/cert material at startup. Synchronous I/O is acceptable
//         here because it runs exactly once, before the listeners
//         start, and a failure to read cert material is a fatal
//         misconfiguration that must abort startup.
const http = require('http');
const https = require('https');
const fs = require('fs');

// =============================================================================
// Step 3 — Application code imports.
// =============================================================================
// createApp — named export from src/app.js. The factory takes the
//             frozen `config` object and returns a fully-configured
//             Express application instance with the canonical
//             middleware chain (helmet → cors → body parsers →
//             rate-limit → routes → 404 handler → error handler)
//             already registered. Per src/app.js, the export shape is
//             `module.exports = { createApp }`, so destructuring is
//             REQUIRED to access the factory function.
// config    — default-style export from src/config/index.js. The
//             configuration loader's module.exports is the frozen
//             config object DIRECTLY (NOT wrapped inside { config }),
//             so `require('./src/config')` binds `config` to that
//             frozen object. The shape includes:
//               config.http.{host,port}           — plain-HTTP listener
//               config.https.{enabled,host,port,
//                             keyPath,certPath}  — HTTPS listener
//               (plus other fields consumed inside src/app.js)
const { createApp } = require('./src/app');
const config = require('./src/config');

// =============================================================================
// Step 4 — Build the Express application instance.
// =============================================================================
// A single shared `app` is constructed exactly ONCE and passed to both
// http.createServer(app) and (conditionally) https.createServer(tls, app).
// This guarantees listener parity — every middleware (security headers,
// CORS, rate limit, body parsing, validation, error handling) and every
// route behaves identically over both transports (per AAP §0.3.5).
const app = createApp(config);

// =============================================================================
// Step 5 — Track bound listeners for graceful-shutdown processing.
// =============================================================================
// The `listeners` array accumulates every Server object returned by
// http.createServer(...).listen(...) and https.createServer(...).listen(...).
// The SIGTERM/SIGINT handlers iterate this array and call .close() on
// each entry so in-flight requests drain before the process exits.
// (Per AAP §0.3.8 "Graceful shutdown".)
const listeners = [];

// =============================================================================
// Step 6 — Start the plain-HTTP listener (always).
// =============================================================================
// The plain-HTTP listener binds UNCONDITIONALLY on every startup. The
// defaults (127.0.0.1:3000) come from config.http and preserve the
// behavior of the original frozen fixture (per AAP §0.7.1 "Preserve
// loopback default for the plain-HTTP listener"). Operators may
// override via the HOST and PORT environment variables.
//
// The readiness log line — one per bound listener — uses the canonical
// format from AAP §0.3.2: `HTTP listening on http://<host>:<port>/`.
// This format is identical in spirit to the original L13 readiness
// line (`Server running at http://<host>:<port>/`) but is rephrased to
// distinguish HTTP-vs-HTTPS in environments where both are bound.
const httpServer = http.createServer(app).listen(
  config.http.port,
  config.http.host,
  () => {
    console.log(
      `HTTP listening on http://${config.http.host}:${config.http.port}/`
    );
  }
);
listeners.push(httpServer);

// =============================================================================
// Step 7 — Start the HTTPS listener (conditionally).
// =============================================================================
// HTTPS is OPT-IN via the HTTPS_ENABLED environment variable (parsed
// into config.https.enabled by src/config/index.js). When disabled
// (the default), this block is skipped entirely and the process runs
// HTTP-only, preserving backward compatibility with existing operator
// workflows (per AAP §0.3.5).
//
// When enabled, the listener is constructed in three steps:
//
//   (a) Synchronously read the TLS private key and certificate from
//       the filesystem. fs.readFileSync is appropriate here because
//       this code runs exactly once, BEFORE the listener starts
//       accepting connections — there is no event-loop contention to
//       worry about. The synchronous form also yields a thrown Error
//       on read failure, which we catch and convert into a fail-fast
//       process exit.
//
//   (b) Wrap the read in a try/catch so that any I/O failure (missing
//       file, permission denied, malformed path) results in a clean
//       fail-fast: a descriptive error written to stderr followed by
//       process.exit(1). Silent fall-through to HTTP-only is FORBIDDEN
//       (AAP §0.7.1 "Fail fast on HTTPS misconfiguration"). The
//       stderr message includes BOTH paths so the operator can see
//       which file(s) were attempted — Node's fs error message
//       includes the offending path too, but echoing both paths makes
//       the diagnosis self-contained.
//
//   (c) Construct the HTTPS server with https.createServer(tlsOptions,
//       app) — passing the SAME `app` instance used by the HTTP
//       server above. Bind on config.https.host:config.https.port
//       (defaults 127.0.0.1:3443). Log readiness in the canonical
//       format.
if (config.https.enabled) {
  // (a)+(b) — Load TLS material with fail-fast semantics.
  let tlsOptions;
  try {
    tlsOptions = {
      key: fs.readFileSync(config.https.keyPath),
      cert: fs.readFileSync(config.https.certPath),
    };
  } catch (err) {
    // Write a descriptive error to stderr. The error message includes
    // both configured paths (not just the failing one) so the operator
    // sees the complete configuration surface for HTTPS at the moment
    // of failure — saves a round-trip to the docs to figure out
    // which env var to fix.
    console.error(
      `[server] Failed to load TLS material from ${config.https.keyPath} ` +
        `and/or ${config.https.certPath}: ${err.message}`
    );
    // Non-zero exit code so process supervisors (systemd, k8s liveness
    // probes, npm-script wrappers) observe the failure. process.exit(1)
    // is preferred over `throw err` because the latter would produce a
    // confusing unhandled-exception stack trace at the top level of
    // server.js, obscuring the actual root cause (cert misconfiguration).
    process.exit(1);
  }

  // (c) — Construct and bind the HTTPS listener. Use the same `app`
  // instance for listener parity.
  const httpsServer = https.createServer(tlsOptions, app).listen(
    config.https.port,
    config.https.host,
    () => {
      console.log(
        `HTTPS listening on https://${config.https.host}:${config.https.port}/`
      );
    }
  );
  listeners.push(httpsServer);
}

// =============================================================================
// Step 8 — Graceful-shutdown handlers (SIGTERM, SIGINT).
// =============================================================================
// Per AAP §0.3.8 "Graceful shutdown": when the process receives a
// termination signal, it must call .close() on each bound listener to
// allow in-flight HTTP requests to complete before the process exits.
// .close() on a Node http.Server stops accepting new connections but
// keeps the process alive until all existing keep-alive connections
// are drained or the explicit timeout fires.
//
// Two signals are handled:
//   - SIGTERM: the canonical "please shut down" signal sent by process
//              supervisors (systemd, k8s pod termination, docker stop).
//   - SIGINT:  the keyboard-interrupt signal (Ctrl+C in a foreground
//              terminal).
//
// Both signals route through the SAME shutdown(signal) function for
// behavioral consistency. The function:
//
//   1. Logs a single readability line identifying the received signal.
//   2. If no listeners are bound (which can happen only in a
//      degenerate path where step 6's listen() callback hasn't fired
//      yet but the signal arrives first), immediately exits with code
//      0 — there is nothing to drain.
//   3. Otherwise, iterates the listeners array calling .close() on
//      each. .close()'s callback fires when that listener has drained.
//      A countdown of `remaining` listeners ensures process.exit(0) is
//      called exactly once, after the LAST listener drains.
//   4. Arms a 10-second safety net via setTimeout. If the listeners
//      haven't drained within 10 seconds (e.g., a hung keep-alive
//      connection that never closes), the safety net forces a
//      non-zero exit with a clear stderr message. .unref() is called
//      on the timer handle so this watchdog does NOT itself keep the
//      process alive — once all listeners drain, the timer is the
//      ONLY remaining handle and the process can exit cleanly.
//
// The safety net's 10-second budget is a conventional choice: long
// enough to drain typical short HTTP requests, short enough to satisfy
// most process supervisors' kill-grace windows (k8s defaults to 30s).
function shutdown(signal) {
  console.log(`[server] Received ${signal}, closing listeners...`);

  // Handle the degenerate "no listeners yet" path. This can occur if
  // the operator sends SIGINT during the brief window between server.js
  // starting and listen() succeeding. Without this guard, the for-loop
  // below would never execute and the process would hang waiting for
  // a callback that never fires.
  let remaining = listeners.length;
  if (remaining === 0) {
    process.exit(0);
  }

  // Iterate every bound listener and call .close() on each. Each
  // .close() callback decrements `remaining`; when the counter hits
  // zero, all listeners have drained and the process exits cleanly.
  // Using a for-of loop (vs forEach) preserves the lexical `this`
  // binding and reads more naturally; both forms are equivalent here.
  for (const listener of listeners) {
    listener.close(() => {
      remaining -= 1;
      if (remaining === 0) {
        console.log('[server] All listeners closed. Exiting.');
        process.exit(0);
      }
    });
  }

  // Safety net — force exit if listeners don't drain within 10 seconds.
  // setTimeout returns a Timeout handle whose default behavior is to
  // keep the event loop alive until the timer fires. .unref() opts
  // OUT of that behavior so this timer does NOT prevent process exit
  // on its own — once all listeners drain and process.exit(0) runs in
  // the .close() callback, the unref'd timer is discarded.
  setTimeout(() => {
    console.error('[server] Listeners did not close in time; forcing exit.');
    process.exit(1);
  }, 10000).unref();
}

// Wire the signal handlers. Each handler invokes shutdown(signal) so
// the operator can correlate the stderr/stdout log lines with the
// originating signal. process.on() returns the EventEmitter and is
// idempotent for these signals, so registering once at startup is
// sufficient — no cleanup or unregistration is required.
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
