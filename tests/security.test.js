'use strict';

/**
 * Smoke tests for the security middleware stack.
 *
 * Per AAP §0.3.4 and §0.4.1, this file verifies that the canonical
 * Express security middleware chain (helmet → cors → body parsers →
 * express-rate-limit) is correctly composed in src/middleware/security.js
 * and registered by the createApp factory in src/app.js. The tests cover
 * the four AAP-mandated quality gates from §0.7.3:
 *
 *   1. Helmet's canonical default security headers are present on
 *      every response (Content-Security-Policy, X-Content-Type-Options,
 *      X-Frame-Options, Strict-Transport-Security, Referrer-Policy,
 *      X-DNS-Prefetch-Control, Cross-Origin-Resource-Policy,
 *      Origin-Agent-Cluster, X-Permitted-Cross-Domain-Policies).
 *
 *   2. The `X-Powered-By` header is absent — verifying both helmet's
 *      default removal AND the defense-in-depth
 *      `app.disable('x-powered-by')` in src/app.js. Asserted on both
 *      200 (canonical GET /) and 404 (unmatched route) responses to
 *      prove the absence is independent of the response status class.
 *
 *   3. CORS preflight (OPTIONS) responses include the expected
 *      Access-Control-* headers and return HTTP 204 — the cors@^2.8.5
 *      library default for successful preflight per AAP §0.2.2.
 *
 *   4. The rate limiter returns HTTP 429 (Too Many Requests) when the
 *      configured `max` is exceeded, emitting RFC-draft RateLimit-*
 *      standard headers (per `standardHeaders: true`) and suppressing
 *      legacy X-RateLimit-* headers (per `legacyHeaders: false`). The
 *      429 response also carries helmet headers (proving helmet runs
 *      first) and omits X-Powered-By.
 *
 * Per AAP §0.7.1 and §0.5.2, this file uses ONLY Node.js built-ins
 * (`node:test`, `node:assert`, `node:http`) — no external test
 * framework (Jest, Mocha, Vitest, AVA, Tap) and no HTTP-assertion
 * library (supertest) are introduced. The test runner is invoked via
 * `node --test tests/` (configured as `npm test` in package.json).
 *
 * Per AAP §0.4.2, each test owns its own ephemeral-port-bound listener
 * via `http.createServer(app).listen(0, '127.0.0.1', ...)` and releases
 * it via `t.after(() => new Promise((resolve) => server.close(resolve)))`
 * — preventing listener leaks and avoiding port collisions when tests
 * run in parallel or in arbitrary order.
 *
 * @module tests/security.test
 */

// =============================================================================
// Required imports — Node.js built-ins only (per AAP §0.5.2 "NO external
// dependencies" and §0.7.1 "Use only the Node.js built-in node:test
// runner") plus the two in-process dependencies retrieved via relative
// paths from depends_on_files in the file schema.
// =============================================================================
//
// - `node:test`   — Test runner declarative API: test('name', async (t) => {...}).
//                   Provides the `t.after()` lifecycle hook used to close
//                   servers between tests.
// - `node:assert` — Strict assertion library: strictEqual, ok, match.
// - `node:http`   — http.request() for issuing test requests AND
//                   http.createServer(app) for wrapping the in-process
//                   Express app on an ephemeral port.
// - `createApp`   — Named export from src/app.js per the verified
//                   `module.exports = { createApp };` contract in
//                   src/app.js:L244. Used to build isolated app
//                   instances per test (some with the default frozen
//                   config, the rate-limit test with a custom config
//                   that overrides `max` to 2).
// - `config`      — Default-style export from src/config/index.js per
//                   the verified `module.exports = deepFreeze(config);`
//                   contract in src/config/index.js:L337. Provides the
//                   frozen default configuration used by Tests 1, 2,
//                   and 3 — relies on the default CORS allowlist
//                   (`http://localhost:3000`) for the CORS preflight
//                   test.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createApp } = require('../src/app');
const config = require('../src/config');

/**
 * Issue a single HTTP request against the given server and resolve with
 * the parsed response (status code, headers, and decoded body).
 *
 * This helper is intentionally duplicated in tests/routes.test.js per
 * the AAP §0.7.1 self-contained-test-file convention: each test file
 * stands alone, with no shared test-helper module. Duplication is
 * acceptable because the helper is small (~25 lines), stable (no
 * planned evolution), and the alternative — a shared helper in
 * tests/_helpers.js — would expand the test surface beyond the AAP §0.4
 * enumeration that lists only `tests/security.test.js` and
 * `tests/routes.test.js`.
 *
 * Design notes:
 *   - The server's listening port is read from `server.address().port`
 *     at REQUEST TIME (not at helper-construction time). Because each
 *     test binds via `.listen(0, ...)`, the ephemeral port is unknown
 *     until the listen callback fires; reading it at request time
 *     ensures the correct port is used even if multiple tests run
 *     concurrently with different bindings.
 *   - The host is pinned to '127.0.0.1' to match the bind address used
 *     in every `.listen(0, '127.0.0.1', ...)` call below. Reaching the
 *     server via the loopback address avoids resolving 'localhost'
 *     against /etc/hosts or DNS, which can introduce flakiness on some
 *     CI runners (IPv4-vs-IPv6 ambiguity in particular).
 *   - The response body is concatenated as a UTF-8 string. None of the
 *     four tests in this file inspects the body — they all assert on
 *     status and headers — but the body is captured anyway for parity
 *     with tests/routes.test.js and to keep the helper general-purpose.
 *   - `req.on('error', reject)` ensures the returned Promise rejects on
 *     socket errors (ECONNREFUSED, ETIMEDOUT, etc.); without this, a
 *     network error would silently hang the test until the test
 *     runner's default timeout fires.
 *
 * @param {import('http').Server} server   A listening server with a
 *                                          known ephemeral port.
 * @param {object} options                 Per-request options.
 * @param {string} options.method          HTTP method ('GET', 'POST',
 *                                          'OPTIONS', etc.).
 * @param {string} options.path            Request-URI path (e.g.,
 *                                          '/', '/echo').
 * @param {object} [options.headers]       Optional request headers.
 * @param {string} [body]                  Optional request body (UTF-8
 *                                          string). Written before
 *                                          `req.end()`.
 * @returns {Promise<{statusCode: number, headers: object, body: string}>}
 *          Resolves to the response status, headers (lowercased keys
 *          by Node's HTTP normalization), and decoded body.
 */
function request(server, options, body) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: options.method,
        path: options.path,
        headers: options.headers || {},
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          resolve({ statusCode: res.statusCode, headers: res.headers, body: data });
        });
      }
    );
    req.on('error', reject);
    if (body) {
      req.write(body);
    }
    req.end();
  });
}

// =============================================================================
// Test 1: Helmet sets the canonical default security headers on GET /.
// =============================================================================
// Verifies AAP §0.7.3 quality gate "Helmet headers are present on all
// routes under test". Each assertion targets a specific helmet v8.x
// default that AAP §0.0.2.2 documents as part of the curated suite:
//
//   - Content-Security-Policy: default-src 'self'; ...
//        AAP R-1 explicitly names CSP as part of the required curated
//        security-header suite. Helmet v8.x's default CSP policy is
//        applied as-is (no override in src/middleware/security.js L143);
//        the canonical default emits `default-src 'self'` along with
//        a curated set of related directives. CSP is the SINGLE MOST
//        IMPACTFUL header in the suite: it mitigates a broad class of
//        XSS and data-injection attacks by constraining where the
//        browser may load scripts, styles, frames, and other resources.
//        Asserting CSP presence + the canonical `default-src 'self'`
//        substring catches the most common regression
//        — `helmet({ contentSecurityPolicy: false })` — which would
//        suppress the entire CSP header.
//
//   - X-Content-Type-Options: nosniff
//        Prevents MIME-sniffing-based content-type confusion attacks
//        (browsers must respect the declared Content-Type).
//
//   - X-Frame-Options: SAMEORIGIN
//        Prevents click-jacking via cross-origin <iframe> embeds.
//
//   - Strict-Transport-Security: max-age=...
//        Asserts presence + that the value contains the `max-age=`
//        directive (the canonical HSTS attribute). The exact max-age
//        and the presence of `includeSubDomains` / `preload` flags can
//        vary across helmet minor releases, so the assertion uses
//        `assert.match()` against the `max-age=` substring rather than
//        a strict equality check (per AAP §0.7.1 "Don't assume header
//        values match strictly across helmet versions").
//
//   - Referrer-Policy: no-referrer
//        Suppresses the Referer header in outbound cross-origin
//        navigations and requests, preventing URL leakage.
//
//   - X-DNS-Prefetch-Control: off
//        Disables browser-initiated DNS prefetching, reducing the
//        visible-request footprint.
//
//   - Cross-Origin-Resource-Policy: same-origin
//        Restricts cross-origin requests for this resource.
//
//   - Origin-Agent-Cluster: ?1
//        Opts the response into the Origin-Agent-Cluster mechanism,
//        which isolates the page's agent cluster from cross-origin
//        siblings (a defense-in-depth measure against Spectre-class
//        side-channels).
//
//   - X-Permitted-Cross-Domain-Policies: none
//        Forbids legacy Flash/PDF cross-domain policy files from
//        granting access (a historical XSS vector).
//
// Implementation pattern (shared by all four tests):
//   1. Build the Express app: createApp(<config>).
//   2. Wrap with http.createServer(app).
//   3. Bind to ephemeral port 0 on 127.0.0.1.
//   4. Register the t.after() cleanup hook to close the listener.
//   5. Issue the request and assert against the response.
//
// The ephemeral-port binding (.listen(0, '127.0.0.1', ...)) lets tests
// run without coordinating on a fixed port; Node assigns an unused
// port and exposes it via server.address().port.
test('Helmet sets canonical security headers on GET /', async (t) => {
  // Build the app using the default frozen config. This test does not
  // exercise rate-limiting, so the default `max: 100` is plenty for a
  // single request.
  const app = createApp(config);

  // Bind to an ephemeral port. The Promise resolves once the listener
  // is actively accepting connections (the listen callback fires).
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });

  // Release the listener after the test completes (whether it passes
  // or fails) to prevent process hang and listener leaks. The
  // server.close() callback fires once all sockets are closed; the
  // Promise wrapping ensures the test runner waits for full shutdown
  // before reporting the test as finished.
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // Issue the canonical request.
  const res = await request(server, { method: 'GET', path: '/' });

  // Sanity check: the canonical GET / route returns 200.
  assert.strictEqual(res.statusCode, 200);

  // Helmet default headers — each verified with the value that
  // helmet v8.x's default configuration produces (per AAP §0.2.2
  // web search citations).

  // Content-Security-Policy: helmet v8.x default policy starts with
  // `default-src 'self'` and continues with a curated set of
  // directives (`base-uri 'self'`, `font-src 'self' https: data:`,
  // `form-action 'self'`, `frame-ancestors 'self'`, `img-src 'self'
  // data:`, `object-src 'none'`, `script-src 'self'`,
  // `script-src-attr 'none'`, `style-src 'self' https: 'unsafe-inline'`,
  // `upgrade-insecure-requests`). AAP R-1 explicitly names CSP as part
  // of the required curated security-header suite, so this assertion
  // is mandatory to catch the most common regression
  // (`helmet({ contentSecurityPolicy: false })`).
  //
  // Two-step verification:
  //   1. Presence — `assert.ok(res.headers['content-security-policy'])`
  //      throws if the header is missing (undefined is falsy). The
  //      explanatory message identifies the AAP requirement that
  //      mandates the header so future maintainers understand the
  //      regression severity if this assertion ever fires.
  //   2. Content — `assert.match(..., /default-src 'self'/)` is
  //      tolerant of helmet version-to-version evolution of the
  //      remaining directives (e.g., new directives added, existing
  //      directives' source lists adjusted). A full-string equality
  //      check would be brittle; a regex against the canonical
  //      `default-src 'self'` substring locks in the most security-
  //      relevant directive without coupling the test to the full
  //      policy literal.
  assert.ok(
    res.headers['content-security-policy'],
    'Expected Content-Security-Policy header to be present (R-1 mandate)'
  );
  assert.match(
    res.headers['content-security-policy'],
    /default-src 'self'/
  );

  // X-Content-Type-Options: prevents MIME sniffing. Single canonical value.
  assert.strictEqual(res.headers['x-content-type-options'], 'nosniff');

  // X-Frame-Options: prevents click-jacking. Single canonical value.
  assert.strictEqual(res.headers['x-frame-options'], 'SAMEORIGIN');

  // Strict-Transport-Security: presence-only check first, then a partial
  // match for the canonical `max-age=` directive. This tolerates helmet
  // version variation in the exact max-age value and the presence of
  // `includeSubDomains` / `preload` flags.
  assert.ok(res.headers['strict-transport-security']);
  assert.match(res.headers['strict-transport-security'], /max-age=/);

  // Referrer-Policy: suppresses Referer on cross-origin navigation.
  assert.strictEqual(res.headers['referrer-policy'], 'no-referrer');

  // X-DNS-Prefetch-Control: disables DNS prefetch.
  assert.strictEqual(res.headers['x-dns-prefetch-control'], 'off');

  // Cross-Origin-Resource-Policy: same-origin isolation.
  assert.strictEqual(res.headers['cross-origin-resource-policy'], 'same-origin');

  // Origin-Agent-Cluster: opt into agent-cluster isolation. The
  // structured-headers value `?1` encodes boolean true.
  assert.strictEqual(res.headers['origin-agent-cluster'], '?1');

  // X-Permitted-Cross-Domain-Policies: forbids legacy Flash/PDF
  // cross-domain access.
  assert.strictEqual(res.headers['x-permitted-cross-domain-policies'], 'none');
});

// =============================================================================
// Test 2: X-Powered-By header is absent on both 200 and 404 responses.
// =============================================================================
// Verifies AAP §0.7.3 quality gate "X-Powered-By is absent from all
// responses" AND the AAP §0.3.8 defense-in-depth contract:
//
//   - Helmet's default configuration removes X-Powered-By (helmet's
//     `hidePoweredBy` middleware is enabled by default).
//   - src/app.js also calls `app.disable('x-powered-by')` at the
//     Express level. Either mechanism alone would suffice, but both
//     are applied to ensure the header is never emitted even if a
//     future operator passes `helmet({ hidePoweredBy: false })`.
//
// The test asserts absence on TWO response classes:
//
//   - 200 OK     — the canonical happy-path GET / response.
//   - 404 Not Found — produced by the notFoundHandler in src/app.js for
//                     any unmatched path. Asserting absence here proves
//                     that the helmet/disable removal happens BEFORE
//                     the 404 handler in the middleware chain — i.e.,
//                     that helmet's header manipulation applies to the
//                     404 path as well, consistent with the AAP §0.3.4
//                     "helmet FIRST" ordering rationale.
//
// Both `undefined` checks use strictEqual against `undefined` (rather
// than `assert.ok(!header)`) so a regression where the header is set
// to the empty string would still fail the test (an empty string is
// truthy in `assert.ok(!'')` semantics — actually it's falsy, but
// strictEqual to undefined is the precise contract: the key should
// not exist in the response headers object at all).
test('X-Powered-By header is absent on 200 and 404 responses', async (t) => {
  const app = createApp(config);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // 200 OK path: canonical GET / route. Establishes the baseline that
  // X-Powered-By is suppressed on success responses.
  const ok = await request(server, { method: 'GET', path: '/' });
  assert.strictEqual(ok.statusCode, 200);
  assert.strictEqual(ok.headers['x-powered-by'], undefined);

  // 404 Not Found path: any path not matched by the routes router falls
  // through to the notFoundHandler in src/app.js, which produces a JSON
  // 404 response. Asserting absence here proves helmet's header
  // manipulation applies to 404 responses (helmet runs FIRST in the
  // middleware chain per AAP §0.3.4).
  const notFound = await request(server, { method: 'GET', path: '/nonexistent' });
  assert.strictEqual(notFound.statusCode, 404);
  assert.strictEqual(notFound.headers['x-powered-by'], undefined);
});

// =============================================================================
// Test 3: CORS preflight (OPTIONS) returns 204 with Access-Control-* headers.
// =============================================================================
// Verifies AAP §0.7.3 quality gate "CORS preflight returns the expected
// Access-Control-* headers" AND AAP §0.3.4 ordering rationale that "CORS
// preflight (OPTIONS) responses must short-circuit before body parsing
// or rate-limit accounting".
//
// Preflight request shape (per W3C Fetch / CORS specification):
//   - Method: OPTIONS
//   - `Origin` header: the cross-origin caller's origin (here,
//     http://localhost:3000 — the SINGLE entry in the default config's
//     cors.origin allowlist per src/config/index.js parseCorsOrigins
//     of the default 'http://localhost:3000' string).
//   - `Access-Control-Request-Method`: the method the actual subsequent
//     request will use (here, GET).
//   - `Access-Control-Request-Headers`: a comma-separated list of
//     non-CORS-safelisted request headers the actual request will
//     send (here, Content-Type).
//
// Expected preflight response (per cors@^2.8.5 default behavior):
//   - Status: 204 No Content (cors library default for successful
//     preflight; cors does NOT override Express's normal response
//     codes — 204 is the canonical preflight-success code).
//   - `Access-Control-Allow-Origin`: ECHOES the request's `Origin`
//     when that origin is in the allowlist. For exact-match origins
//     (string[] allowlist), the response reflects the SINGLE
//     requesting origin verbatim — NOT the entire allowlist. This is
//     correct because the browser only needs to see whether ITS origin
//     is allowed for THIS request.
//   - `Access-Control-Allow-Methods`: the methods array configured in
//     applySecurity — per src/middleware/security.js L291, this is
//     `['GET', 'HEAD', 'POST', 'OPTIONS']`. The header value is a
//     comma-separated string; the assertions below use `assert.match`
//     against /GET/ and /POST/ to tolerate the exact serialization
//     (whitespace, ordering) the cors library produces.
//   - `Access-Control-Allow-Headers`: the allowedHeaders array
//     configured in applySecurity — per src/middleware/security.js
//     L292, this is `['Content-Type', 'Authorization', 'Accept',
//     'Origin', 'X-Requested-With']`. The assertion uses a
//     case-insensitive regex match for `Content-Type` because cors
//     preserves the case of the configured headers but HTTP header
//     name comparison is case-insensitive by RFC 7230.
test('CORS preflight returns 204 with Access-Control-* headers', async (t) => {
  const app = createApp(config);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // Construct the canonical preflight request. Header keys are mixed
  // case to match the W3C-canonical capitalization of CORS request
  // headers (Node.js normalizes them to lowercase on the wire and in
  // res.headers, but the request-side `headers` object preserves the
  // case as supplied).
  const res = await request(server, {
    method: 'OPTIONS',
    path: '/',
    headers: {
      'Origin': 'http://localhost:3000',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'Content-Type',
    },
  });

  // Status: 204 No Content (cors@^2.8.5 default for successful preflight).
  assert.strictEqual(res.statusCode, 204);

  // Access-Control-Allow-Origin: cors echoes the request Origin when
  // the allowlist contains it. Default config: cors.origin =
  // ['http://localhost:3000']. The request supplied this same origin,
  // so it is allowed and reflected.
  assert.strictEqual(res.headers['access-control-allow-origin'], 'http://localhost:3000');

  // Access-Control-Allow-Methods: present + contains GET and POST.
  // The exact value per applySecurity is the comma-joined
  // `['GET', 'HEAD', 'POST', 'OPTIONS']` array; using `assert.match`
  // tolerates the cors library's serialization (typically
  // "GET,HEAD,POST,OPTIONS" without spaces, but the test does not
  // assume that — it only requires the substring matches).
  assert.ok(res.headers['access-control-allow-methods']);
  assert.match(res.headers['access-control-allow-methods'], /GET/);
  assert.match(res.headers['access-control-allow-methods'], /POST/);

  // Access-Control-Allow-Headers: present + contains Content-Type
  // (case-insensitive). cors preserves the configured allowedHeaders
  // case (`Content-Type` in src/middleware/security.js); RFC 7230 says
  // HTTP header NAMES are case-insensitive, but the VALUE of an
  // Access-Control-Allow-Headers response header is a comma-separated
  // list of header names — also case-insensitive for the purpose of
  // browser CORS preflight evaluation.
  assert.ok(res.headers['access-control-allow-headers']);
  assert.match(res.headers['access-control-allow-headers'], /Content-Type/i);
});

// =============================================================================
// Test 4: Rate limit returns 429 after exceeding the configured max.
// =============================================================================
// Verifies AAP §0.7.3 quality gate "Rate-limit returns 429 after the
// configured threshold within a test-scoped configuration" PLUS the
// secondary assertions:
//
//   - RFC-draft RateLimit-* headers present on the 429 response (per
//     `standardHeaders: true` in src/middleware/security.js L379).
//   - Legacy X-RateLimit-* headers ABSENT on the 429 response (per
//     `legacyHeaders: false` in src/middleware/security.js L380).
//   - Helmet headers APPLIED to the 429 response (proves helmet runs
//     FIRST in the chain per AAP §0.3.4 ordering).
//   - X-Powered-By ABSENT on the 429 response (proves the
//     disable/removal applies regardless of response class, consistent
//     with Test 2).
//
// The custom-config bypass technique (per AAP "Key Insights from
// Discovery" in the agent prompt): rather than mutating the module
// cache or shelling out to a child process with a lower
// RATE_LIMIT_MAX env override, the test constructs a hand-built
// custom config object and passes it directly to createApp(). This
// works because createApp accepts ANY config-shaped value (the
// function signature is `function createApp(config)` with no
// instanceof or identity check), and applySecurity reads fields from
// the passed config object directly.
//
// The custom config MUST populate EVERY nested field that
// applySecurity reads (see src/middleware/security.js header comment
// "Required fields" / "Optional fields"):
//
//   - cors.origin           — required by cors() call
//   - cors.credentials      — required by cors() call
//   - bodyLimit             — required by express.json/urlencoded
//   - rateLimit.windowMs    — required by rateLimit() call
//   - rateLimit.max         — required by rateLimit() call
//   - forceHttps            — optional; set false to skip redirect
//                             middleware registration
//   - trustProxy            — read by createApp; set false to skip
//                             app.set('trust proxy', 1)
//   - nodeEnv               — read by errorHandler; not material here
//                             but populated for completeness
//   - http.{host,port}      — not read by createApp/applySecurity but
//                             populated for shape parity with the
//                             real config
//   - https.{enabled,host,port,keyPath,certPath} — same as above
//
// The 429 short-circuit happens at the THIRD request because:
//   - Request 1: count = 1, max = 2, 1 ≤ 2 → allowed (200).
//   - Request 2: count = 2, max = 2, 2 ≤ 2 → allowed (200).
//   - Request 3: count = 3, max = 2, 3 > 2 → REJECTED (429).
//
// All three requests originate from the same loopback client IP
// (127.0.0.1), so express-rate-limit's default keyGenerator
// (req.ip) groups them under a single rate-limit key.
//
// `windowMs: 60000` (60 seconds) is comfortably larger than the
// expected runtime of three sequential HTTP requests in a Node.js
// process (well under 1 second), so the window does not reset
// between requests and no setTimeout is needed.
test('Rate limit returns 429 after exceeding configured max', async (t) => {
  // Hand-built config that matches the shape produced by
  // src/config/index.js but with rate-limit max=2 to trigger 429 on
  // the third request.
  const customConfig = {
    // errorHandler reads nodeEnv; populated for shape parity even
    // though no error path is exercised in this test.
    nodeEnv: 'test',
    // http.host/port: shape parity only — createApp does not read
    // these fields. Tests bind via .listen(0) regardless.
    http: { host: '127.0.0.1', port: 0 },
    // https.*: shape parity. forceHttps=false → no HTTPS redirect
    // middleware is registered (see applySecurity Step 2), so
    // https.host/port are not read; populated nonetheless.
    https: {
      enabled: false,
      host: '127.0.0.1',
      port: 3443,
      keyPath: '',
      certPath: '',
    },
    // forceHttps: false → applySecurity skips its conditional 301
    // redirect middleware registration.
    forceHttps: false,
    // cors.origin/credentials: an explicit allowlist consistent with
    // the default config's `http://localhost:3000` — the test's
    // requests omit Origin headers, so cors does NOT short-circuit
    // them as preflight or reject them; they fall through to the
    // body parsers and rate-limit middleware.
    cors: { origin: ['http://localhost:3000'], credentials: false },
    // rateLimit.windowMs: 60000 ms (1 minute) — much longer than the
    // total runtime of three sequential requests, so no window reset
    // occurs.
    // rateLimit.max: 2 — third request will exceed the cap.
    rateLimit: { windowMs: 60000, max: 2 },
    // bodyLimit: matches the default '10kb' for the body parsers.
    bodyLimit: '10kb',
    // trustProxy: false → createApp skips its app.set('trust proxy',
    // 1) call. The default req.ip then reflects the actual TCP peer
    // (127.0.0.1 for all three loopback requests), giving consistent
    // rate-limit attribution.
    trustProxy: false,
  };

  const app = createApp(customConfig);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // Request 1: count = 1 ≤ max = 2 → 200 OK. Confirms the canonical
  // route works under the custom config.
  const r1 = await request(server, { method: 'GET', path: '/' });
  assert.strictEqual(r1.statusCode, 200);

  // Request 2: count = 2 ≤ max = 2 → 200 OK. Confirms that the
  // boundary (count exactly equal to max) is allowed.
  const r2 = await request(server, { method: 'GET', path: '/' });
  assert.strictEqual(r2.statusCode, 200);

  // Request 3: count = 3 > max = 2 → 429 Too Many Requests. This is
  // the core assertion of the test.
  const r3 = await request(server, { method: 'GET', path: '/' });
  assert.strictEqual(r3.statusCode, 429);

  // RFC-draft RateLimit-* headers present on the 429 response (per
  // standardHeaders: true). Each header is a single-token value:
  //   - RateLimit-Limit:     the configured max (here, '2').
  //   - RateLimit-Remaining: remaining capacity in the current window
  //                          (here, '0' because the cap is exhausted).
  //                          We assert presence-not-undefined rather
  //                          than a specific value because '0' is
  //                          falsy in JavaScript and `assert.ok('0')`
  //                          would pass while a missing header would
  //                          give res.headers['ratelimit-remaining'] =
  //                          undefined which is also falsy under
  //                          !undefined but NOT under !== undefined.
  //                          The `!== undefined` check is the precise
  //                          presence assertion.
  //   - RateLimit-Reset:     seconds until the window resets. Present
  //                          on every rate-limit-aware response.
  assert.ok(r3.headers['ratelimit-limit']);
  assert.strictEqual(r3.headers['ratelimit-limit'], '2');
  assert.ok(r3.headers['ratelimit-remaining'] !== undefined);
  assert.ok(r3.headers['ratelimit-reset']);

  // Legacy X-RateLimit-* headers must be ABSENT (per
  // legacyHeaders: false in src/middleware/security.js L380). Some
  // security scanners flag the legacy headers as information
  // disclosure; their suppression is part of the AAP §0.3.8
  // "Critical Implementation Details" gate.
  assert.strictEqual(r3.headers['x-ratelimit-limit'], undefined);
  assert.strictEqual(r3.headers['x-ratelimit-remaining'], undefined);
  assert.strictEqual(r3.headers['x-ratelimit-reset'], undefined);

  // Helmet headers MUST be applied to 429 responses — proves helmet
  // runs FIRST in the chain (per AAP §0.3.4 "helmet FIRST so
  // security headers apply to error responses, rate-limit
  // rejections (429), validation failures (400)"). Asserting on
  // X-Content-Type-Options as a representative helmet header is
  // sufficient; the full helmet suite is verified by Test 1.
  assert.strictEqual(r3.headers['x-content-type-options'], 'nosniff');

  // X-Powered-By absent on 429 too — proves the disable/removal
  // applies regardless of which middleware terminates the response.
  // The rate-limit middleware writes the 429 response directly; if
  // helmet's hidePoweredBy or app.disable('x-powered-by') did not
  // apply globally, the header could leak here.
  assert.strictEqual(r3.headers['x-powered-by'], undefined);
});
