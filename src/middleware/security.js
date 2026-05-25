'use strict';

/**
 * Security middleware composer.
 *
 * Centralizes the canonical Express security middleware chain in
 * load-bearing order (per AAP §0.3.4). Reordering produces measurable
 * correctness regressions — each step's position is a deliberate design
 * decision documented inline below.
 *
 * Realizes AAP requirements:
 *   R-1 (security headers)  — helmet() applied as the first middleware so
 *                             that the curated header suite (CSP, HSTS,
 *                             X-Content-Type-Options, X-Frame-Options,
 *                             Referrer-Policy, X-DNS-Prefetch-Control,
 *                             Cross-Origin-Resource-Policy,
 *                             Origin-Agent-Cluster, and removal of
 *                             X-Powered-By) covers ALL responses, including
 *                             4xx/5xx errors, 429 rate-limit rejections,
 *                             and 400 validation failures.
 *   R-3 (rate limiting)     — express-rate-limit with standardHeaders:true
 *                             and legacyHeaders:false to emit only the
 *                             RFC-draft RateLimit-Limit / RateLimit-Remaining
 *                             / RateLimit-Reset headers (suppressing the
 *                             deprecated X-RateLimit-* headers).
 *   R-6 (helmet adoption)   — same as R-1.
 *   R-7 (CORS)              — cors() with explicit origin/methods/
 *                             allowedHeaders/exposedHeaders allowlists; the
 *                             RFC-draft RateLimit-* headers are added to
 *                             exposedHeaders so cross-origin clients can
 *                             read rate-limit state.
 *
 * Per AAP §0.1.5, this module supersedes the prior tech-spec declarations
 * of [tech-spec:§6.4] ("Security architecture — Not Applicable") and the
 * ADR-005 absence of application-level error handling for the new scope.
 *
 * Consumer contract (per AAP §0.6.3 and cross-folder coordination with
 * src/app.js):
 *   src/app.js:
 *     const { applySecurity } = require('./middleware/security');
 *     // ...inside createApp(config):
 *     applySecurity(app, config);
 *
 * @module src/middleware/security
 */

// =============================================================================
// Required imports (in canonical AAP §0.6.3 order).
// =============================================================================
// Each import is intentionally minimal — this module does NOT depend on
// src/config (config is passed as a function argument, NOT read directly
// from process.env) and does NOT depend on sibling middleware modules.
// Cross-file coupling is limited to the named-export contract documented at
// the bottom of this file.
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');

/**
 * Register the canonical security middleware chain on the given Express app.
 *
 * Middleware order (per AAP §0.3.4 — LOAD-BEARING; reordering breaks
 * correctness):
 *
 *   1. helmet                  — security headers applied BEFORE any other
 *                                middleware so that the header suite covers
 *                                every response, including 4xx, 5xx, 429,
 *                                and CORS-rejected preflights.
 *
 *   2. (optional) HTTPS redirect when config.forceHttps === true — placed
 *                                AFTER helmet so the 301 redirect response
 *                                still carries helmet headers, and BEFORE
 *                                cors so the redirect short-circuits before
 *                                CORS accounting.
 *
 *   3. cors                    — CORS preflight (OPTIONS) responses
 *                                short-circuit BEFORE body parsing or
 *                                rate-limit accounting; otherwise preflight
 *                                requests count against the limit and can
 *                                break browser-based clients.
 *
 *   4. express.json            — JSON body parser with size limit. Required
 *                                before any validator that reads req.body.
 *                                The `limit` option mitigates DoS via
 *                                oversized payloads (413 Payload Too Large).
 *
 *   5. express.urlencoded      — application/x-www-form-urlencoded parser.
 *                                `extended: false` uses the built-in
 *                                querystring library (instead of qs), which
 *                                rejects deeply nested objects that could
 *                                enable prototype-pollution-style attacks.
 *
 *   6. express-rate-limit      — per-client request-rate cap with RFC-draft
 *                                RateLimit-* response headers. Placed AFTER
 *                                body parsing so per-request accounting
 *                                reflects parsed requests, and BEFORE route
 *                                handlers so 429 short-circuits route logic.
 *
 * @param {import('express').Application} app    The Express app to mount middleware on.
 * @param {object} config                        The frozen config object from src/config.
 *   Required fields:
 *     - config.cors.origin       (string|string[])
 *                                              — CORS allowlist; passed verbatim to cors().
 *                                                When the string '*', cors() emits
 *                                                `Access-Control-Allow-Origin: *` (wildcard).
 *                                                When a string[], cors() performs exact-match
 *                                                origin checking against the allowlist.
 *     - config.cors.credentials  (boolean)    — Access-Control-Allow-Credentials posture.
 *                                                The wildcard ('*') + credentials=true
 *                                                combination is rejected at config-load time
 *                                                by src/config/index.js (never reaches here).
 *     - config.bodyLimit         (string)     — Body-parser size limit, e.g. '10kb'.
 *     - config.rateLimit.windowMs (number)    — Rate-limit window in milliseconds.
 *     - config.rateLimit.max     (number)     — Max requests per window per client.
 *   Optional fields:
 *     - config.forceHttps        (boolean)    — When true, install HTTPS redirect middleware.
 *     - config.https.host        (string)     — Target host for the HTTPS redirect (TRUSTED
 *                                                — used verbatim in the redirect Location to
 *                                                prevent CWE-601 open redirect via the
 *                                                request Host header).
 *     - config.https.port        (number)     — Target port for the HTTPS redirect.
 * @returns {void}
 */
function applySecurity(app, config) {
  // ---------------------------------------------------------------------------
  // Step 1: helmet — security headers FIRST.
  // ---------------------------------------------------------------------------
  // Registering helmet as the very first middleware guarantees that its
  // curated header suite applies to EVERY response, including ones produced
  // by downstream short-circuits (CORS preflight rejections, 413 body-parser
  // failures, 429 rate-limit rejections, 400 validation failures, and any
  // 4xx/5xx response from the route handlers or the terminal error handler).
  //
  // Default policy is used intentionally — helmet's defaults already include
  // the curated suite enumerated in AAP §0.2.2 (Content-Security-Policy,
  // Strict-Transport-Security, X-Content-Type-Options, X-Frame-Options,
  // Referrer-Policy, X-DNS-Prefetch-Control, X-Download-Options,
  // X-Permitted-Cross-Domain-Policies, Cross-Origin-Resource-Policy,
  // Origin-Agent-Cluster, and removal of X-Powered-By). Passing options
  // is intentionally avoided to keep the security posture aligned with
  // upstream helmet defaults as they evolve.
  app.use(helmet());

  // ---------------------------------------------------------------------------
  // Step 2: Optional HTTPS redirect (AAP §0.3.5).
  // ---------------------------------------------------------------------------
  // When config.forceHttps is true, the HTTP listener performs a 301
  // (Moved Permanently) redirect to the HTTPS URL for any non-secure
  // request. Default is opt-in (false) to preserve the AAP §0.7.1
  // backward-compatibility commitment that `GET /` on the plain-HTTP
  // listener returns `Hello, World!\n`.
  //
  // Placement rationale:
  //   - AFTER helmet so the 301 response carries helmet's security headers.
  //   - BEFORE cors so the redirect short-circuits before CORS accounting
  //     (a 301 to a different scheme requires the client to follow the
  //     redirect; CORS would compute against the wrong origin for the
  //     redirected request anyway).
  //
  // req.secure semantics:
  //   - true  → request arrived on the HTTPS listener (TLS-terminated by
  //             https.createServer), OR
  //   - true  → request arrived on the HTTP listener with a trusted
  //             X-Forwarded-Proto: https header (only honored when
  //             app.set('trust proxy', 1) is set in src/app.js based on
  //             config.trustProxy).
  //   - false → plain-HTTP request without trusted forwarded headers.
  //
  // SECURITY — CWE-601 Open Redirect mitigation (AAP §0.7.1 "no security
  // vulnerabilities" quality gate):
  //   The redirect target host and port are derived EXCLUSIVELY from
  //   trusted server-side configuration (config.https.host /
  //   config.https.port), NOT from the request's `Host` header. A
  //   malicious client controls `req.headers.host` and can supply any
  //   value (e.g., `Host: evil.example:1234`). Reflecting that value
  //   into the `Location` header of a 301 response would let an attacker
  //   deliver a link that initially hits this trusted origin yet
  //   transparently bounces victims to an attacker-controlled host —
  //   the canonical CWE-601 open-redirect pattern. By pinning the
  //   redirect target to the configured HTTPS listener address, the
  //   `Location` header is always anchored to a host the operator
  //   explicitly authorized via the HTTPS_HOST env var. Only the
  //   request path (req.originalUrl) — which is internal to the
  //   application surface and validated by Express's URL parser — is
  //   propagated through to the redirected URL.
  //
  // The port segment is omitted when targeting the default HTTPS port
  // (443) to produce a clean canonical URL.
  if (config && config.forceHttps) {
    // Resolve the trusted redirect target ONCE, outside the request
    // handler, so the per-request hot path performs no untrusted-input
    // lookups. The fallback to '127.0.0.1' / 3443 covers a defensive
    // configuration shape where config.https is missing entirely, but
    // is not expected in practice because src/config/index.js always
    // populates these fields with documented defaults.
    const trustedHost = (config.https && config.https.host) || '127.0.0.1';
    const trustedPort = (config.https && config.https.port) || 3443;
    const trustedPortSegment = trustedPort === 443 ? '' : `:${trustedPort}`;
    app.use((req, res, next) => {
      if (req.secure) {
        return next();
      }
      return res.redirect(
        301,
        `https://${trustedHost}${trustedPortSegment}${req.originalUrl}`
      );
    });
  }

  // ---------------------------------------------------------------------------
  // Step 3: cors — preflight short-circuit + origin/methods/headers allowlist.
  // ---------------------------------------------------------------------------
  // The cors middleware handles two distinct request flows:
  //   1. Simple/actual requests — adds the appropriate
  //      Access-Control-Allow-* response headers based on the request's
  //      Origin header and the allowlist.
  //   2. Preflight (OPTIONS) requests — short-circuits with a 204 response
  //      carrying the negotiated Access-Control-Allow-Methods /
  //      Access-Control-Allow-Headers / Access-Control-Max-Age headers.
  //
  // Configuration:
  //   - origin:         taken from config.cors.origin, produced by
  //                     parseCorsOrigins() in src/config/index.js. It is
  //                     EITHER:
  //                       • the literal string '*' (when CORS_ORIGINS=*),
  //                         which makes cors() emit
  //                         `Access-Control-Allow-Origin: *` (the wildcard
  //                         sentinel — accepts ANY browser origin), OR
  //                       • a non-empty string[] of explicit origins,
  //                         which makes cors() perform exact-match origin
  //                         checking (origins NOT in the list receive NO
  //                         Access-Control-Allow-Origin header).
  //                     The cors library accepts string|array|function|
  //                     RegExp here; using string-or-string[] exclusively
  //                     covers the two intentional postures (wildcard /
  //                     exact allowlist) exposed via the CORS_ORIGINS env
  //                     var. The dangerous '*' + credentials=true
  //                     combination is rejected at config-load time by
  //                     src/config/index.js (see the structural-validation
  //                     block in that file), so it never reaches here.
  //   - methods:        explicit allowlist restricted to the HTTP verbs
  //                     this app actually exposes via mounted routes:
  //                       • GET     — the canonical GET / handler in
  //                                   src/routes/index.js L135.
  //                       • HEAD    — Express auto-generates a HEAD
  //                                   handler for every GET route; the
  //                                   handler runs the route stack but
  //                                   suppresses the response body.
  //                       • POST    — the POST /echo handler in
  //                                   src/routes/index.js L191.
  //                       • OPTIONS — required for CORS preflight; the
  //                                   cors middleware itself answers
  //                                   preflight requests using exactly
  //                                   this allowlist.
  //                     The cors library would default to
  //                     'GET,HEAD,PUT,PATCH,POST,DELETE' if omitted —
  //                     which would advertise PUT, PATCH, and DELETE
  //                     verbs that NO route in this application
  //                     implements. Restricting the allowlist to the
  //                     four verbs the app actually serves realizes AAP
  //                     requirement R-7 ("configure proper CORS
  //                     policies") and avoids advertising endpoints
  //                     that do not exist (a CORS-policy posture
  //                     violation flagged by CP2 review). When new
  //                     routes are added that introduce additional
  //                     verbs (e.g., PUT, DELETE), this list MUST be
  //                     extended in lock-step so that the CORS
  //                     allowlist continues to mirror the implemented
  //                     surface — never the other way around.
  //   - allowedHeaders: covers typical safe request headers. Clients that
  //                     need to send unlisted headers (e.g., custom
  //                     `X-API-Key`) must be added here AND coordinated
  //                     with the operator's security review.
  //   - exposedHeaders: includes the RFC-draft RateLimit-* headers so that
  //                     cross-origin JavaScript clients can read rate-limit
  //                     state via fetch().headers.get('RateLimit-Remaining').
  //                     Without this, browsers expose only the CORS-
  //                     safelisted response headers and the rate-limit
  //                     headers would be invisible to client code.
  //   - credentials:    taken from config.cors.credentials. The '*' +
  //                     credentials=true combination is forbidden by the
  //                     CORS specification and rejected at config-load
  //                     time in src/config/index.js, so any value reaching
  //                     this middleware is internally consistent.
  //   - maxAge: 600     — caches preflight responses for 10 minutes,
  //                     reducing the per-request preflight overhead for
  //                     latency-sensitive applications.
  app.use(cors({
    origin: config.cors.origin,
    methods: ['GET', 'HEAD', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'Origin', 'X-Requested-With'],
    exposedHeaders: ['RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset'],
    credentials: config.cors.credentials,
    maxAge: 600,
  }));

  // ---------------------------------------------------------------------------
  // Step 4: express.json — JSON body parser with size limit (DoS mitigation).
  // ---------------------------------------------------------------------------
  // Parses requests with Content-Type: application/json (and its variants)
  // into req.body for downstream validators and route handlers. The `limit`
  // option, sourced from config.bodyLimit (default '10kb'), causes oversized
  // requests to fail with a 413 Payload Too Large error that propagates to
  // the terminal error handler (src/middleware/errorHandler.js), which
  // converts it to a structured JSON response.
  //
  // Placement BEFORE rate-limit is intentional (per AAP §0.3.4) so that
  // per-request rate-limit accounting reflects the parsed request and runs
  // AFTER body-parser failures have terminated oversized requests cleanly.
  // (Note: helmet still runs first, so 413 responses carry security headers.)
  app.use(express.json({ limit: config.bodyLimit }));

  // ---------------------------------------------------------------------------
  // Step 5: express.urlencoded — form-encoded body parser with size limit.
  // ---------------------------------------------------------------------------
  // Parses requests with Content-Type: application/x-www-form-urlencoded
  // (typical HTML form submissions and some legacy API clients) into
  // req.body.
  //
  // `extended: false` is MANDATORY per AAP §0.3.4. It selects the built-in
  // Node.js `querystring` library instead of the `qs` library. The
  // querystring parser produces a FLAT object (`a=1&b=2` → `{a:'1', b:'2'}`),
  // which is sufficient for this app's needs. The `qs` library used by
  // `extended: true` supports deeply nested objects (`a[b][c]=1`) and
  // arrays (`a[]=1&a[]=2`), an expressiveness that can enable prototype-
  // pollution-style attacks against careless downstream consumers. The
  // safer querystring parser is the right default for an API that does
  // not need nested form data.
  //
  // The same body-size limit applies (config.bodyLimit), with the same
  // DoS-mitigation rationale.
  app.use(express.urlencoded({ extended: false, limit: config.bodyLimit }));

  // ---------------------------------------------------------------------------
  // Step 6: express-rate-limit — per-client request-rate cap.
  // ---------------------------------------------------------------------------
  // Caps the number of requests per client (by req.ip, the default
  // keyGenerator) per rolling window. When the cap is exceeded, the
  // middleware responds with HTTP 429 (Too Many Requests) carrying the
  // RFC-draft RateLimit-* headers and (per the v7 default) no body content.
  //
  // Configuration:
  //   - windowMs:        config.rateLimit.windowMs (default 900000 ms =
  //                      15 minutes per AAP §0.3.6).
  //   - max:             config.rateLimit.max (default 100 per AAP §0.3.6).
  //   - standardHeaders: true emits the RFC-draft (RFC 9239 — currently
  //                      in IETF Last Call) `RateLimit-Limit`,
  //                      `RateLimit-Remaining`, and `RateLimit-Reset`
  //                      response headers on every request (accepted and
  //                      rejected), allowing clients to observe rate-limit
  //                      state proactively.
  //   - legacyHeaders:   false SUPPRESSES the deprecated `X-RateLimit-*`
  //                      headers that some security scanners flag as
  //                      information disclosure.
  //
  // Defaults NOT overridden (intentional per AAP §0.5.2 and §0.7.1):
  //   - store          — default in-memory MemoryStore. Distributed stores
  //                      (Redis, Memcached) are out of scope; the
  //                      in-process default is appropriate for a single-
  //                      process deployment.
  //   - keyGenerator   — default uses req.ip. When TRUST_PROXY=true is set
  //                      and src/app.js calls app.set('trust proxy', 1),
  //                      req.ip reflects the X-Forwarded-For client
  //                      address, giving correct rate-limit attribution
  //                      behind a reverse proxy without any custom logic
  //                      here.
  //   - handler        — default sends 429 with the RateLimit-* headers.
  //                      Helmet's headers still apply because helmet runs
  //                      first in the chain.
  //
  // Placement LAST among security middleware (and BEFORE route handlers)
  // is intentional (per AAP §0.3.4) so that 429 short-circuits route logic
  // for rate-limited clients while still benefiting from helmet headers
  // and CORS allowlist enforcement on every response.
  app.use(rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.max,
    standardHeaders: true,
    legacyHeaders: false,
  }));
}

// =============================================================================
// Module export — named-export object containing the single applySecurity
// function (per the cross-file contract verified against src/app.js).
// =============================================================================
// The consumer in src/app.js destructures the named export:
//
//   const { applySecurity } = require('./middleware/security');
//
// Therefore the export MUST be `module.exports = { applySecurity };` (object
// literal containing the function under the `applySecurity` key). Using
// `module.exports = applySecurity` (default-function export) would break
// the destructured import with `applySecurity` resolving to undefined.
//
// Per AAP §0.4.2, the only exposed surface of this module is the single
// `applySecurity` function — no helper utilities (e.g., the inline forceHttps
// redirect closure) are exported separately.
module.exports = { applySecurity };
