'use strict';

/**
 * Express application factory for the security-hardened Hao-Backprop test
 * fixture.
 *
 * Builds and returns a fully configured Express application instance. The
 * factory pattern (vs a module-level `const app = express()` with side-
 * effectful registrations) is essential because:
 *
 *   1. TESTABILITY — `tests/security.test.js` and `tests/routes.test.js`
 *      construct multiple isolated app instances with different `config`
 *      shapes (e.g., a low `RATE_LIMIT_MAX` to exercise 429 behavior
 *      without waiting for production thresholds) and bind each to an
 *      ephemeral port via `http.createServer(app).listen(0)`. A
 *      module-level app would force test parallelism off and tie tests
 *      to a fixed configuration.
 *
 *   2. LISTENER PARITY — `server.js` (root) calls `createApp(config)`
 *      ONCE and shares the resulting `app` instance with BOTH the
 *      plain-HTTP listener (`http.createServer(app)`) and the optional
 *      HTTPS listener (`https.createServer(tlsOptions, app)`). A single
 *      factory output guarantees identical middleware behavior and
 *      identical route semantics across both transports (per AAP §0.3.5).
 *
 *   3. ENCAPSULATION — all middleware composition, route mounting, and
 *      error-handling registration is contained in this one file so the
 *      security posture is auditable in a single location (per AAP
 *      §0.3.3, "New Components Introduced: Express application instance").
 *
 * Per AAP §0.1.5, this module — together with its sibling middleware and
 * route modules — supersedes the prior architectural decisions recorded
 * in [blitzy/documentation/Technical Specifications.md:§5.3.1] (single-
 * file Universal Responder) and §5.3.6 (ADR-001..ADR-005) for the new
 * security-hardened scope.
 *
 * Consumer contract (per AAP §0.6.3):
 *   server.js:
 *     const { createApp } = require('./src/app');
 *   tests/security.test.js, tests/routes.test.js:
 *     const { createApp } = require('../src/app');
 *
 * @module src/app
 */

// =============================================================================
// Required imports (in canonical AAP §0.6.3 order).
// =============================================================================
// The four imports below constitute the complete and exclusive dependency
// surface of this module. Per AAP §0.7.1, this file MUST NOT read
// process.env directly, MUST NOT register helmet/cors/body-parsers/
// rate-limit directly (those are encapsulated by applySecurity), and MUST
// NOT define route handlers (those live in ./routes). All env-driven
// configuration is supplied via the `config` argument passed to
// createApp(config).
const express = require('express');
const { applySecurity } = require('./middleware/security');
const errorHandler = require('./middleware/errorHandler');
const routes = require('./routes');

/**
 * Catch-all 404 handler. Returns a structured JSON body for any request
 * that no upstream route matched.
 *
 * Express invokes this middleware in the natural order of the chain when
 * neither the global security middleware nor the routes router produced
 * a response (i.e., the request method/path combination matched no
 * router entry and no thrown error). Sending a structured JSON body
 * lets clients reliably distinguish "route not found" from network-level
 * failures and from server-side errors handled by the terminal error
 * handler.
 *
 * Placement: registered AFTER the routes router and BEFORE the terminal
 * error handler. This ordering is load-bearing (per AAP §0.3.8): if the
 * 404 handler were registered before the routes router, all requests
 * would short-circuit to 404 and no route would ever match. If it were
 * registered after the error handler, errors thrown by upstream
 * middleware would route through this 404 instead of the error handler,
 * masking the real failure.
 *
 * The `next` parameter is named `_next` to signal it is intentionally
 * unused; this is a defensive convention for linters that flag unused
 * parameters. The parameter MUST be declared so the function's arity
 * matches the 3-argument shape Express recognizes as a regular (non-
 * error) middleware — declaring 4 parameters would cause Express to
 * treat this as an error handler and skip it on normal request flow.
 *
 * Per AAP §0.3.8: "404 handler: a final non-error middleware after the
 * routes catches unmatched requests and returns 404 with `{ error: 'Not
 * Found' }`. This sits before the error handler."
 *
 * @param {import('express').Request}      req   The Express request object.
 * @param {import('express').Response}     res   The Express response object.
 * @param {import('express').NextFunction} _next Intentionally unused; declared to preserve middleware arity.
 * @returns {void}
 */
function notFoundHandler(req, res, _next) {
  res.status(404).json({ error: 'Not Found' });
}

/**
 * Build a configured Express application instance.
 *
 * The same `app` instance is shared by both the plain-HTTP listener and
 * the (optional) HTTPS listener in `server.js`, ensuring identical
 * middleware behavior across transports (AAP §0.3.5). Tests bind the
 * returned `app` to ephemeral ports via `http.createServer(app).listen(0)`.
 *
 * Middleware composition (per AAP §0.3.4 canonical ordering — LOAD-
 * BEARING; reordering produces measurable correctness regressions):
 *
 *   1. helmet()             — security headers (FIRST, so headers apply
 *                             to ALL responses including 4xx/5xx/429/400).
 *   2. cors()               — CORS preflight short-circuit (OPTIONS).
 *   3. express.json()       — JSON body parser with size limit.
 *   4. express.urlencoded() — form-encoded body parser with size limit.
 *   5. rateLimit(...)       — request-rate cap, emitting RFC-draft
 *                             RateLimit-* headers.
 *   --- steps 1–5 are applied by applySecurity(app, config) ---
 *   6. routes               — application router (GET /, POST /echo).
 *   7. notFoundHandler      — catch-all 404 (non-error middleware).
 *   8. errorHandler         — terminal 4-arg error handler (MUST be last).
 *
 * Per AAP §0.3.4 (with explicit table):
 *   - helmet FIRST so security headers apply to error responses,
 *     rate-limit rejections (429), validation failures (400). If helmet
 *     were registered AFTER rate-limit, a 429 response would lack
 *     security headers.
 *   - cors SECOND so preflight OPTIONS requests short-circuit before
 *     body parsing or rate-limit accounting.
 *   - body parsers BEFORE rate-limit so per-request accounting reflects
 *     parsed requests.
 *   - rate-limit BEFORE routes so 429 short-circuits route logic.
 *   - routes BEFORE 404 so unmatched requests fall through to the 404
 *     handler.
 *   - 404 BEFORE errorHandler so unmatched requests get a proper JSON
 *     404 response; errors thrown by routes still fall through to
 *     errorHandler.
 *   - errorHandler LAST — Express recognizes it only because it has 4
 *     arguments AND is registered after all other middleware.
 *
 * @param {object} config The frozen config object exported by ./config.
 *   Direct reads:
 *     - config.trustProxy (boolean) — drives `app.set('trust proxy', 1)`.
 *   Forwarded to applySecurity(app, config) and consumed there:
 *     - config.cors.{origin,credentials}
 *     - config.rateLimit.{windowMs,max}
 *     - config.bodyLimit
 *     - config.forceHttps
 *     - config.https.{host,port}
 * @returns {import('express').Application} A fully configured Express app.
 */
function createApp(config) {
  const app = express();

  // Defense in depth (per AAP §0.3.8 "Defense-in-depth for X-Powered-By"
  // and §0.7.1 "Remove the X-Powered-By header"). Helmet's default
  // configuration already removes the X-Powered-By header, but we ALSO
  // disable it here at the Express level in case helmet is later
  // reconfigured (e.g., a future operator passing
  // `helmet({ hidePoweredBy: false })`) — without this defensive call,
  // such a reconfiguration would silently re-introduce the header and
  // expose the framework identity to scanners. The cost is one boolean
  // assignment at app construction; the benefit is a hard guarantee that
  // no response ever carries the header.
  app.disable('x-powered-by');

  // Reverse-proxy posture (per AAP §0.3.8 "trust proxy posture"). When
  // running behind a trusted reverse proxy (nginx, AWS ALB, CloudFront,
  // etc.), the proxy strips the client TCP connection and presents its
  // own to the Node process. By default Express's `req.ip` would reflect
  // the proxy's address, not the original client's. Setting
  // `app.set('trust proxy', 1)` instructs Express to honor the first
  // entry in the `X-Forwarded-For` header chain as the true client IP,
  // making `req.ip` (and therefore express-rate-limit's default
  // keyGenerator) attribute requests to real clients instead of the
  // proxy IP.
  //
  // The default is FALSE (operator opts in via TRUST_PROXY=true env
  // var) because trusting `X-Forwarded-*` headers without an actual
  // reverse proxy in front would let any client forge their apparent IP,
  // bypassing rate-limit enforcement. This is a deliberate failsafe.
  //
  // The `config && config.trustProxy` guard is defensive: it lets
  // `createApp(undefined)` complete without throwing, which is useful
  // for ad-hoc smoke tests. In production, src/config/index.js always
  // produces a complete config object with `trustProxy: false` as the
  // documented default.
  if (config && config.trustProxy) {
    app.set('trust proxy', 1);
  }

  // Security middleware chain — registers helmet, cors, express.json,
  // express.urlencoded, and express-rate-limit on `app` in the canonical
  // AAP §0.3.4 order. This single call covers middlewares 1–5 of the
  // chain. See src/middleware/security.js for the full step-by-step
  // composition with inline rationale for each registration.
  applySecurity(app, config);

  // Application routes (mounted AFTER the security middleware so every
  // route response carries helmet headers, CORS headers, and is subject
  // to rate-limit accounting). The routes module exports an
  // `express.Router()` with:
  //   - GET /      — canonical `Hello, World!\n` response (BACKWARD-
  //                  COMPATIBLE per AAP §0.7.1 and [server.js:L6-L10]).
  //   - POST /echo — example validated route demonstrating R-2.
  app.use(routes);

  // 404 handler — registered AFTER routes (so unmatched requests fall
  // through) and BEFORE the error handler (so the 404 response is
  // produced by the dedicated handler rather than being misclassified
  // as an error). The non-error 3-arg signature is preserved.
  app.use(notFoundHandler);

  // Error handler — MUST be the LAST middleware registered. Express
  // recognizes error-handler middleware by its 4-argument signature
  // `(err, req, res, next)` — registration order is what determines
  // that errors thrown by upstream middleware are routed here. See
  // src/middleware/errorHandler.js for the full behavior contract
  // (status resolution, production stack-trace suppression, headers-
  // already-sent delegation).
  app.use(errorHandler);

  return app;
}

// =============================================================================
// Module export — named-export object containing the single createApp
// factory (per the cross-file contract documented in AAP §0.6.3).
// =============================================================================
// The consumers in server.js and the test files destructure the named
// export:
//
//   server.js:                const { createApp } = require('./src/app');
//   tests/security.test.js:   const { createApp } = require('../src/app');
//   tests/routes.test.js:     const { createApp } = require('../src/app');
//
// Therefore the export MUST be `module.exports = { createApp };` (object
// literal containing the function under the `createApp` key). Using
// `module.exports = createApp` (default-function export) would make
// `const { createApp } = require('./src/app')` resolve `createApp` to
// undefined, breaking every consumer with `TypeError: createApp is not
// a function` on the next call.
module.exports = { createApp };
