'use strict';

/**
 * Route smoke tests including the CRITICAL backward-compatibility check.
 *
 * Per AAP §0.7.1 and §0.7.3 (quality gate "The canonical GET /
 * backward-compatibility test passes"), this file's MOST CRITICAL
 * responsibility is the byte-for-byte verification that GET / over
 * plain HTTP continues to return:
 *
 *   - HTTP status:    200 (OK)
 *   - Content-Type:   text/plain (Express may append `; charset=utf-8`
 *                     — the assertion uses `.startsWith('text/plain')`
 *                     to tolerate the charset suffix).
 *   - Response body:  exactly the 14 bytes `Hello, World!\n`.
 *
 * This contract preserves the integration with the Backprop integration
 * test fixture documented in
 * [blitzy/documentation/Technical Specifications.md:§3.4.2]. If this
 * test ever fails, the production system has broken its commitment to
 * the existing external consumer — per AAP §0.7.1 this contract is
 * INVIOLATE.
 *
 * Beyond the backward-compatibility check, this file covers the routes
 * listed in AAP §0.4.1 / §0.4.2 for `src/routes/index.js`:
 *
 *   - POST /echo with valid JSON body → 200 + JSON {echoed: <message>}
 *     (validates the `express-validator` happy path).
 *   - POST /echo with empty body → 400 + JSON {errors: [...]}
 *     (validates the `notEmpty()` chain in echoValidator).
 *   - POST /echo with EXACTLY 256-character message → 200 + JSON
 *     {echoed: <256-char message>} (validates the positive boundary
 *     of the `isLength({ max: 256 })` chain — the exact-max value is
 *     accepted, NOT rejected, because `max: 256` is INCLUSIVE).
 *   - POST /echo with oversized message (257 chars) → 400 + JSON
 *     {errors: [...]} (validates the negative boundary of the
 *     `isLength({ max: 256 })` chain — one char past the maximum
 *     is rejected).
 *   - GET /nonexistent → 404 + JSON {error: 'Not Found'} (validates
 *     the notFoundHandler in src/app.js).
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
 * @module tests/routes.test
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
// - `node:assert` — Strict assertion library: strictEqual, deepStrictEqual,
//                   ok, match. Used to verify HTTP status codes, header
//                   presence/values, response body equality (including
//                   the byte-exact `Hello, World!\n` canonical response),
//                   and parsed JSON structures.
// - `node:http`   — http.request() for issuing test requests AND
//                   http.createServer(app) for wrapping the in-process
//                   Express app on an ephemeral port. Body chunks are
//                   collected via res.on('data', ...) and concatenated
//                   into a UTF-8 string for assertion against the
//                   canonical 14-byte response.
// - `createApp`   — Named export from src/app.js per the verified
//                   `module.exports = { createApp };` contract in
//                   src/app.js:L244. The factory takes a frozen config
//                   object and returns a fully-wired Express
//                   Application instance. Used here to build a fresh
//                   in-process app for each test so listener leaks
//                   cannot bleed between tests.
// - `config`      — Default-style export from src/config/index.js per
//                   the verified `module.exports = deepFreeze(config);`
//                   contract in src/config/index.js:L337. Provides the
//                   frozen default configuration. The default settings
//                   are correct for these route tests: rate-limit
//                   max=100 (well above the four request counts here),
//                   bodyLimit='10kb' (well above the 257-byte oversize
//                   test payload), trustProxy=false (irrelevant on
//                   loopback), nodeEnv='development' (irrelevant for
//                   route happy/sad paths).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createApp } = require('../src/app');
const config = require('../src/config');

/**
 * Issue a single HTTP request against the given server and resolve with
 * the parsed response (status code, headers, and decoded body).
 *
 * This helper is intentionally duplicated in tests/security.test.js per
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
 *     ensures the correct port is used.
 *   - The host is pinned to '127.0.0.1' to match the bind address used
 *     in every `.listen(0, '127.0.0.1', ...)` call below. Reaching the
 *     server via the loopback address avoids resolving 'localhost'
 *     against /etc/hosts or DNS, which can introduce flakiness on some
 *     CI runners (IPv4-vs-IPv6 ambiguity in particular).
 *   - The response body is concatenated as a UTF-8 string via
 *     `res.setEncoding('utf8')`. This is critical for the canonical
 *     GET / test because the assertion compares the body to the
 *     literal string `'Hello, World!\n'` — without setEncoding the
 *     callback would receive Buffer chunks and string concatenation
 *     would coerce them via Buffer#toString() with the default
 *     encoding (still UTF-8 on modern Node, but explicit is safer).
 *   - `req.on('error', reject)` ensures the returned Promise rejects on
 *     socket errors (ECONNREFUSED, ETIMEDOUT, etc.); without this, a
 *     network error would silently hang the test until the test
 *     runner's default timeout fires.
 *   - When `body` is provided, it is written to the request via
 *     `req.write(body)` before `req.end()`. The caller is responsible
 *     for serializing the body (e.g., `JSON.stringify({...})`) and
 *     setting the appropriate `Content-Type` and `Content-Length`
 *     headers in the options.
 *
 * @param {import('http').Server} server   A listening server with a
 *                                          known ephemeral port.
 * @param {object} options                 Per-request options.
 * @param {string} options.method          HTTP method ('GET', 'POST',
 *                                          'OPTIONS', etc.).
 * @param {string} options.path            Request-URI path (e.g.,
 *                                          '/', '/echo', '/nonexistent').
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

/**
 * Safely parse a response body as JSON, producing a clear assertion
 * failure if the body is not valid JSON.
 *
 * `JSON.parse` throws a generic `SyntaxError` on malformed input. When
 * that happens inside a Node.js test, the failure is reported as the
 * SyntaxError stack — which obscures the real diagnostic information
 * (the test wanted JSON; what did it actually receive?). This helper
 * catches the SyntaxError and re-throws an `AssertionError` whose
 * message includes the offending body string, so the test report
 * surfaces both the expectation and the actual response payload.
 *
 * @param {string} body Raw response body, as returned by the `request`
 *                      helper above.
 * @returns {object} The parsed JSON value (object or array).
 * @throws {assert.AssertionError} If the body is not valid JSON.
 */
function parseJsonBody(body) {
  try {
    return JSON.parse(body);
  } catch (err) {
    assert.fail(
      `Expected response body to be valid JSON but JSON.parse threw: ${err.message}. ` +
        `Body was: ${JSON.stringify(body)}`
    );
    // assert.fail throws — the next line is unreachable, but included
    // so linters that can't follow throw semantics don't complain about
    // a missing return path.
    return undefined;
  }
}

// =============================================================================
// Test 1: CRITICAL backward-compatibility — GET / returns the canonical
//         14-byte `Hello, World!\n` response.
// =============================================================================
// Verifies the AAP §0.7.3 quality gate "The canonical GET /
// backward-compatibility test passes (status 200, Content-Type:
// text/plain, body exactly `Hello, World!\n`)". This is the SINGLE
// MOST CRITICAL test in the entire test suite because:
//
//   - It guarantees the Backprop integration test fixture's existing
//     external consumer contract documented in
//     [blitzy/documentation/Technical Specifications.md:§3.4.2]
//     continues to be honored.
//   - It guarantees that the architectural refactor from raw `http` to
//     Express did not introduce any subtle response-shape regression
//     (extra whitespace, wrong charset, wrong status code, JSON wrapping).
//   - It guarantees that the response body is precisely 14 bytes in
//     UTF-8 — matching the byte length of the original
//     `res.end('Hello, World!\n')` write in the source server.js L9.
//
// Assertions (per the agent prompt, Phase D, Test 1):
//
//   1. `res.statusCode === 200`
//        The route handler in src/routes/index.js L136 calls
//        `res.status(200)` explicitly; this assertion locks in that
//        exact status.
//
//   2. `res.headers['content-type'].startsWith('text/plain')`
//        The route handler sets `Content-Type: text/plain`; Express
//        adds `; charset=utf-8` because the body is a string. The
//        `startsWith` form tolerates the charset suffix while still
//        rejecting any other content type (e.g., text/html, application/json).
//
//   3. `res.body === 'Hello, World!\n'`
//        EXACT string equality — whitespace, casing, punctuation, and
//        the trailing newline must all be preserved verbatim. The
//        helper's `res.setEncoding('utf8')` guarantees `res.body` is a
//        UTF-8-decoded JavaScript string; any byte-level corruption
//        (encoding mismatch, double-encoding) would produce a string
//        whose `===` comparison fails.
//
//   4. `Buffer.byteLength(res.body, 'utf-8') === 14`
//        Defense in depth: explicitly checks the UTF-8 byte length so
//        that any future regression that produced a visually-identical
//        but byte-different response (e.g., CRLF line ending, a stray
//        zero-width space, a non-ASCII Hello variant) would fail this
//        assertion even if the `===` check accidentally passed. The
//        14-byte length comes from the original
//        `[server.js:L1-L14]` source-branch implementation.
test('GET / returns canonical Hello, World! response (backward-compat)', async (t) => {
  // Build the app using the default frozen config. This route has no
  // input validation and does not exercise rate-limiting / CORS, so
  // any config shape that satisfies createApp's contract is fine.
  const app = createApp(config);

  // Bind to an ephemeral port on the loopback interface. The Promise
  // resolves once the listener is actively accepting connections (the
  // `listen` callback fires). Awaiting here guarantees that the next
  // `request(server, ...)` call sees a fully-bound listener.
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });

  // Release the listener after this test completes (whether it passes
  // or fails). The `t.after()` hook runs in the test runner's teardown
  // phase, and the Promise wrapping ensures the runner waits for full
  // shutdown before reporting the test as finished. Without this, the
  // Node process would hang at the end of the test file because of an
  // unclosed listener.
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // Issue the canonical request. No headers, no body — GET / accepts
  // no client input.
  const res = await request(server, { method: 'GET', path: '/' });

  // Assertion 1: HTTP status code MUST be exactly 200.
  assert.strictEqual(res.statusCode, 200);

  // Assertion 2: Content-Type starts with `text/plain`. Using
  // `startsWith` instead of `===` tolerates Express's automatic
  // charset suffix (typically `; charset=utf-8` for string bodies).
  assert.ok(
    res.headers['content-type'],
    'Expected Content-Type header to be present on GET /'
  );
  assert.ok(
    res.headers['content-type'].startsWith('text/plain'),
    `Expected Content-Type to start with 'text/plain' but was: ${res.headers['content-type']}`
  );

  // Assertion 3: response body is EXACTLY the canonical 14-byte string.
  // Strict equality — every byte must match, including the trailing \n.
  assert.strictEqual(res.body, 'Hello, World!\n');

  // Assertion 4: UTF-8 byte length is EXACTLY 14. Defense in depth
  // against visually-identical-but-byte-different regressions.
  assert.strictEqual(Buffer.byteLength(res.body, 'utf-8'), 14);
});

// =============================================================================
// Test 2: POST /echo with a valid JSON body returns 200 + { echoed }.
// =============================================================================
// Verifies the happy path of the AAP §0.1.4 R-2 (input validation)
// demonstration route. The `echoValidator` chain in
// src/middleware/validation.js accepts a string `message` field
// matching all of:
//
//   - `.isString()`       — value is a string (not a number/object/etc).
//   - `.trim()`           — sanitizer; mutates `req.body.message` in
//                           place to strip leading/trailing whitespace.
//   - `.notEmpty()`       — value (after trim) has length > 0.
//   - `.isLength({ max: 256 })` — value is at most 256 chars long.
//
// For a body of `{"message":"hello"}` all four constraints pass:
//   - 'hello' is a string.
//   - Trim is a no-op (no leading/trailing whitespace).
//   - Length 5 > 0, so notEmpty passes.
//   - Length 5 ≤ 256, so isLength passes.
//
// The route handler in src/routes/index.js L191-193 then responds:
//
//   res.status(200).json({ echoed: req.body.message });
//
// The expected response body is therefore `{"echoed":"hello"}` (the
// trimmed value, which equals the original 'hello' here).
//
// Assertions:
//   - status === 200.
//   - response body parses to JSON.
//   - parsed body deeply equals `{ echoed: 'hello' }` (verifying both
//     the shape AND that no extra fields are present).
test('POST /echo with valid body returns 200 and echoed message', async (t) => {
  const app = createApp(config);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // Serialize the JSON payload. `Buffer.byteLength(body)` produces the
  // exact byte count of the UTF-8 encoded string — required for the
  // `Content-Length` header so the body parser knows how many bytes to
  // expect. Although Node's HTTP client would set Transfer-Encoding:
  // chunked in the absence of Content-Length, body parsers behave
  // more predictably when Content-Length is provided explicitly.
  const body = JSON.stringify({ message: 'hello' });
  const res = await request(
    server,
    {
      method: 'POST',
      path: '/echo',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    },
    body
  );

  // Happy-path status code.
  assert.strictEqual(res.statusCode, 200);

  // Parse the response body as JSON. The `parseJsonBody` helper
  // produces a clear assertion-error message if the body isn't valid
  // JSON (e.g., if the route handler ever regressed to plain-text).
  const parsed = parseJsonBody(res.body);

  // Deep-strict equality: the parsed object MUST equal exactly
  // `{ echoed: 'hello' }` — no extra fields, no missing fields, no
  // nested envelope. This locks in the AAP §0.4.1 response shape
  // contract verbatim: "returning JSON { echoed: req.body.message }".
  assert.deepStrictEqual(parsed, { echoed: 'hello' });
});

// =============================================================================
// Test 3: POST /echo with an EMPTY JSON body returns 400 + { errors }.
// =============================================================================
// Verifies the sad path where the request body is `{}` — i.e.,
// `req.body.message` is `undefined`. The `echoValidator` chain's first
// constraint, `.isString()`, fails for undefined values (express-
// validator treats `undefined` as a missing field; `.isString()`
// rejects it because there is no string to check). The
// `.withMessage('message must be a string')` override produces the
// human-readable error message.
//
// `handleValidationErrors` then aggregates the recorded errors and
// responds with HTTP 400 plus a JSON body of shape `{ errors: [...] }`
// where each entry is an error object produced by express-validator's
// `result.array()`. The exact entry shape (per express-validator
// v7.2.x) is:
//
//   {
//     "type": "field",
//     "value": <offending value, here undefined which serializes to
//              absent from the JSON output>,
//     "msg": "message must be a string",
//     "path": "message",
//     "location": "body"
//   }
//
// The test does NOT assert on the exact error message text or shape
// because that varies across express-validator minor releases; it
// asserts on the STRUCTURAL contract:
//
//   - status === 400.
//   - parsed body has an `errors` property that is an Array.
//   - the Array has at least one entry (length >= 1).
//
// This structural contract is what AAP §0.7.3 requires ("CORS preflight
// returns the expected headers" + "Rate-limit returns 429 after the
// configured threshold" + "Helmet headers are present on all routes
// under test" implies a structural rather than message-text contract
// for error responses).
test('POST /echo with empty body returns 400 and errors array', async (t) => {
  const app = createApp(config);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // Serialize the empty-object JSON body. JSON.stringify({}) yields
  // the literal string '{}' (two bytes). express.json() parses this
  // into `req.body = {}` so `req.body.message` is `undefined`.
  const body = JSON.stringify({});
  const res = await request(
    server,
    {
      method: 'POST',
      path: '/echo',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    },
    body
  );

  // Validation-failure status code per AAP §0.1.4 R-2 ("returning
  // HTTP 400 with structured validation-error details when validation
  // fails") and the explicit `res.status(400)` in
  // src/middleware/validation.js L199.
  assert.strictEqual(res.statusCode, 400);

  // Parse the body and verify the structural error contract.
  const parsed = parseJsonBody(res.body);

  // `errors` MUST be an array — the AAP §0.4.1 contract: "POST /echo
  // with missing or oversized body returns 400 with structured
  // validation errors". The handleValidationErrors helper wraps
  // `result.array()` under the `errors` key for client iteration.
  assert.ok(
    Array.isArray(parsed.errors),
    `Expected parsed.errors to be an Array but got: ${typeof parsed.errors}`
  );

  // At least one error must be present — `{}` violates `.isString()`
  // for the `message` field, so the validator chain records at least
  // one error.
  assert.ok(
    parsed.errors.length >= 1,
    `Expected at least one validation error but got: ${parsed.errors.length}`
  );
});

// =============================================================================
// Test 4: POST /echo with EXACTLY 256-character message returns 200.
// =============================================================================
// Verifies the POSITIVE BOUNDARY of the `.isLength({ max: 256 })`
// constraint in src/middleware/validation.js L99-108. express-validator's
// `isLength({ max: N })` treats the maximum as INCLUSIVE — a string of
// length N PASSES and a string of length N + 1 FAILS. This test exercises
// the exact-max case (length 256) and locks in that the boundary value
// itself is accepted, NOT rejected.
//
// Pairing rationale (per checkpoint quality checklist boundary-test
// coverage requirement):
//   - Test 4 (this test):  256 chars → 200 (positive boundary, ACCEPTED).
//   - Test 5 (next test):  257 chars → 400 (negative boundary, REJECTED).
//
// Both boundary tests together prove the constraint's full edge behavior:
// the test pair fails if the limit is ever changed (e.g., to 255 or 257)
// or if the inclusivity semantics ever change.
//
// `'a'.repeat(256)` produces a 256-byte ASCII string (the character 'a'
// is one byte in UTF-8). The serialized JSON body is
// `{"message":"<256 a's>"}` which totals about 271 bytes (12 bytes of
// JSON envelope + 256 bytes of payload + the surrounding quotes/colon)
// — well under the BODY_LIMIT (10kb default), so the body parser does
// NOT reject the request with a 413 Payload Too Large. The request
// reaches the validator chain, where each constraint is checked:
//
//   - `.isString()`               → passes ('a'.repeat(256) IS a string).
//   - `.trim()`                   → no-op (no leading/trailing whitespace).
//   - `.notEmpty()`               → passes (length 256 > 0).
//   - `.isLength({ max: 256 })`   → passes (length 256 ≤ 256, INCLUSIVE).
//
// The route handler in src/routes/index.js L191-193 then responds:
//
//   res.status(200).json({ echoed: req.body.message });
//
// The expected response body is `{"echoed":"<256 a's>"}`. The
// `deepStrictEqual` assertion locks in BOTH the response shape AND the
// exact echoed value — proving the boundary value passes through the
// entire pipeline unchanged.
//
// Assertions:
//   - status === 200 (NOT 400 — this is the POSITIVE boundary).
//   - parsed body deeply equals `{ echoed: 'a'.repeat(256) }`.
test('POST /echo with EXACTLY 256-character message returns 200', async (t) => {
  const app = createApp(config);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // 256-character payload — the EXACT maximum allowed. 'a'.repeat(256)
  // is preferred over a hand-typed 256-char literal because (1) it
  // cannot be miscounted, (2) it is immediately obvious to a future
  // reader what the test exercises (boundary, exact max), and (3) it
  // pairs visually with the 257-char test below where the only
  // difference is the count.
  const boundaryMessage = 'a'.repeat(256);
  const body = JSON.stringify({ message: boundaryMessage });
  const res = await request(
    server,
    {
      method: 'POST',
      path: '/echo',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    },
    body
  );

  // Happy-path status code — the validator chain accepted the 256-char
  // value because `isLength({ max: 256 })` treats the boundary as
  // INCLUSIVE. Any regression that changed the chain to `max: 255`
  // (or that switched to an exclusive comparison) would fail this
  // assertion.
  assert.strictEqual(res.statusCode, 200);

  // Parse the response body and verify exact shape AND content.
  // deepStrictEqual confirms (1) the response is JSON, (2) the parsed
  // object has exactly one key `echoed`, and (3) the echoed value
  // equals the 256-char input verbatim. This is the strictest test of
  // the positive boundary: any byte loss, truncation, or sanitization
  // (e.g., `.trim()` accidentally stripping interior characters) would
  // produce a value of length less than 256 and the assertion would
  // fail.
  const parsed = parseJsonBody(res.body);
  assert.deepStrictEqual(parsed, { echoed: boundaryMessage });
});

// =============================================================================
// Test 5: POST /echo with an OVERSIZED message (257 chars) returns 400.
// =============================================================================
// Verifies the `.isLength({ max: 256 })` constraint at the BOUNDARY
// just past the maximum allowed length. The chain in
// src/middleware/validation.js L99-108 caps `message` at 256
// characters; a 257-character string is the minimum violation that
// proves the cap is enforced (a 256-character string would PASS the
// constraint — verified by Test 4 above — and a 1000-character string
// would also fail but provides no extra information about the
// boundary).
//
// 'a'.repeat(257) produces a 257-byte ASCII string (the character 'a'
// is one byte in UTF-8), so the request body — `{"message":"<257 a's>"}` —
// is well under the BODY_LIMIT (10kb default) and is parsed cleanly
// by express.json(). The body parser thus delegates to the validation
// chain, where `.isLength({ max: 256 })` rejects the value and
// `handleValidationErrors` produces the 400 response.
//
// The `.withMessage('message must be at most 256 characters')` override
// in the validator chain provides the human-readable error message,
// but as in Test 3 we assert on the STRUCTURAL contract only:
//
//   - status === 400.
//   - parsed body has an `errors` property that is an Array.
//
// The body is well under BODY_LIMIT specifically so the request reaches
// the validator chain (rather than being rejected by express.json's
// own `limit:` option with a 413 Payload Too Large response, which
// would route through the error handler instead of
// handleValidationErrors and would NOT have an `errors` array).
test('POST /echo with oversized message returns 400 and errors array', async (t) => {
  const app = createApp(config);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // 257-character payload — one character past the 256-char limit.
  // 'a'.repeat(257) is preferred over a hand-typed 257-char literal
  // because (1) it cannot be miscounted, (2) it is immediately obvious
  // to a future reader what the test exercises (boundary + 1), and
  // (3) the entire test file stays narrow in column width.
  const oversizedMessage = 'a'.repeat(257);
  const body = JSON.stringify({ message: oversizedMessage });
  const res = await request(
    server,
    {
      method: 'POST',
      path: '/echo',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    },
    body
  );

  // Validation-failure status code (same as Test 3) — the
  // .isLength({ max: 256 }) chain failed, handleValidationErrors
  // responded with 400.
  assert.strictEqual(res.statusCode, 400);

  const parsed = parseJsonBody(res.body);

  // `errors` MUST be an array (structural contract — same as Test 3).
  assert.ok(
    Array.isArray(parsed.errors),
    `Expected parsed.errors to be an Array but got: ${typeof parsed.errors}`
  );

  // At least one error must be present — the .isLength({ max: 256 })
  // chain records one error for the 257-character violation.
  assert.ok(
    parsed.errors.length >= 1,
    `Expected at least one validation error but got: ${parsed.errors.length}`
  );
});

// =============================================================================
// Test 6: GET /nonexistent returns 404 + JSON { error: 'Not Found' }.
// =============================================================================
// Verifies the AAP §0.3.8 contract: "404 handler: a final non-error
// middleware after the routes catches unmatched requests and returns
// 404 with `{ error: 'Not Found' }`."
//
// The notFoundHandler in src/app.js L97-99 is registered AFTER the
// routes router and BEFORE the terminal error handler. Any GET request
// to a path that the routes router does not match (anything other than
// `/` and `/echo` for the methods they support) falls through to
// notFoundHandler, which responds:
//
//   res.status(404).json({ error: 'Not Found' });
//
// `res.json(...)` automatically sets `Content-Type: application/json;
// charset=utf-8` — the assertion uses `.startsWith('application/json')`
// to tolerate the charset suffix (mirroring the GET / Content-Type
// assertion pattern in Test 1).
//
// Assertions:
//   - status === 404.
//   - Content-Type starts with 'application/json'.
//   - parsed body deeply equals `{ error: 'Not Found' }` (verifying
//     both shape AND that no extra fields are present).
//
// Note on path choice: '/nonexistent' is deliberate — it cannot
// accidentally match a future route added under src/routes/. A path
// like '/api' or '/health' could plausibly be added later and silently
// break this test; '/nonexistent' is unlikely to ever be a legitimate
// route name.
test('GET /nonexistent returns 404 with JSON Not Found body', async (t) => {
  const app = createApp(config);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // Unmatched path — routes router has no match for GET /nonexistent,
  // so the request falls through to notFoundHandler.
  const res = await request(server, { method: 'GET', path: '/nonexistent' });

  // 404 status code per the explicit `res.status(404)` in
  // src/app.js L98.
  assert.strictEqual(res.statusCode, 404);

  // Content-Type set automatically by `res.json(...)` —
  // `application/json; charset=utf-8`. The startsWith check tolerates
  // the charset suffix.
  assert.ok(
    res.headers['content-type'],
    'Expected Content-Type header to be present on 404'
  );
  assert.ok(
    res.headers['content-type'].startsWith('application/json'),
    `Expected Content-Type to start with 'application/json' but was: ${res.headers['content-type']}`
  );

  // Parse the body and verify the exact shape.
  const parsed = parseJsonBody(res.body);

  // deepStrictEqual locks in the AAP-mandated 404 response shape
  // verbatim: `{ error: 'Not Found' }`. Any extra fields would fail
  // this assertion; any deviation in the error message text would
  // also fail. This is the strictest test in the file because
  // notFoundHandler is the single line of code that produces this
  // response, and we want it to remain stable across refactors.
  assert.deepStrictEqual(parsed, { error: 'Not Found' });
});
