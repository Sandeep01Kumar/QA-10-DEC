'use strict';

/**
 * Route registry for the security-hardened Express build.
 *
 * Mounts the two AAP-mandated routes on a single `express.Router()`
 * instance and exports the configured router as the module's default-style
 * value so that `src/app.js` can `app.use(routes)` it without any further
 * wrapping or destructuring.
 *
 * Routes:
 *   - GET /      — CRITICAL backward-compatibility route. Preserves the
 *                  canonical `Hello, World!\n` response from the original
 *                  raw-`http` server (see source server.js L6-L10) so that
 *                  the Backprop integration test fixture's existing
 *                  consumer contract documented in
 *                  [blitzy/documentation/Technical Specifications.md:§3.4.2]
 *                  continues to be honored byte-for-byte.
 *   - POST /echo — example validated route demonstrating the
 *                  express-validator pipeline. Realizes AAP requirement
 *                  R-2 (input validation) by composing `echoValidator`
 *                  (validation chains) with `handleValidationErrors`
 *                  (400-response handler) ahead of the route handler.
 *
 * Middleware ordering (per AAP §0.3.4): this router is mounted by
 * `src/app.js` AFTER the global security middleware chain (helmet → cors
 * → body parsers → rate-limit) and BEFORE the 404 catcher and the
 * terminal error handler. Per-route validation runs INSIDE this router's
 * stack, ahead of the route handler, courtesy of express-validator's
 * chainable middleware design.
 *
 * Consumer contract (per AAP §0.6.3 and Phase 10 of the file
 * specification) — NON-NEGOTIABLE:
 *   src/app.js:
 *     const routes = require('./routes');
 *     // ... inside createApp(config):
 *     app.use(routes);
 *
 * Per AAP §0.1.5, this module — together with its sibling app factory,
 * security middleware, validation middleware, and error handler —
 * supersedes the prior `[blitzy/documentation/Technical Specifications.md:§5.3.1]`
 * "single-file Universal Responder" posture in favor of a modular,
 * router-mounted Express application that preserves the canonical
 * response surface.
 *
 * @module src/routes
 */

// Express provides the `Router()` factory used to construct the modular,
// mountable middleware/handler chain. Declared as a runtime dependency
// in package.json at ^4.21.2 (installed at 4.22.2 per the lockfile).
const express = require('express');

// Reusable validation surface for POST /echo. Per the validation
// middleware module (sibling — src/middleware/validation.js), the export
// shape is the named object `{ echoValidator, handleValidationErrors }`:
//
//   - `echoValidator` is an ARRAY of express-validator chains that
//     validate and sanitize `req.body.message` (isString, trim, notEmpty,
//     isLength max=256). Express spreads array elements across middleware
//     slots when the array is passed as a single argument to a route
//     registration call.
//
//   - `handleValidationErrors` is a 3-argument Express middleware that
//     inspects `validationResult(req)` and either returns HTTP 400 with
//     `{ errors: [...] }` on failure or invokes `next()` on success.
//
// Importing the abstractions (rather than depending on `express-validator`
// directly) keeps validation policy centralized in the validation module
// and keeps this route registry focused on wiring.
const {
  echoValidator,
  handleValidationErrors,
} = require('../middleware/validation');

/**
 * The lone Router instance for this module.
 *
 * `express.Router()` produces a "mini-app" — itself a function that
 * doubles as middleware — capable of routing requests by method and
 * path. The instance is mounted at the application root by
 * `src/app.js` (`app.use(router)`), so the routes registered below
 * are reachable at their declared paths verbatim.
 *
 * The binding is `const` because the router is never replaced; only
 * its internal handler stack grows via `router.get(...)` /
 * `router.post(...)` calls.
 *
 * @type {import('express').Router}
 */
const router = express.Router();

/**
 * GET / — canonical Hello World response (CRITICAL backward-compatibility).
 *
 * Preserves the byte-for-byte response signature from the original raw-
 * `http` server. The contract is:
 *
 *   - HTTP status: 200 (OK)
 *   - Response header: Content-Type starts with `text/plain`. Express
 *     automatically appends `; charset=utf-8` because the body is a UTF-8
 *     string; this is acceptable and matches the AAP validation expectation.
 *   - Response body: exactly the 14 bytes `H e l l o ,   W o r l d ! \n`.
 *
 * Per AAP §0.7.1 (task-specific rule): "Preserve the canonical response on
 * GET / over plain HTTP: every request to GET / on the default plain-HTTP
 * listener MUST return HTTP 200, Content-Type: text/plain, and the exact
 * 14-byte body `Hello, World!\n`." This contract is INVIOLATE — any
 * change here breaks the Backprop integration fixture's existing
 * consumer contract.
 *
 * Implementation notes:
 *   - `res.status(200)` is called explicitly even though 200 is Express's
 *     default. The explicit call mirrors the original `res.statusCode = 200`
 *     line from `server.js` L7 and makes the contract self-documenting.
 *   - `res.set('Content-Type', 'text/plain')` is called BEFORE `res.send`
 *     so that Express does not default the type to `text/html` based on
 *     the body string. (Express's default text/html charset rule for
 *     string bodies would silently swap the type if Content-Type were
 *     left unset prior to `res.send`.)
 *   - `res.send('Hello, World!\n')` is the AAP-specified write API. With
 *     a STRING argument, `res.send` sends the raw string bytes (no JSON
 *     wrapping), sets Content-Length automatically, and ends the
 *     response. Passing an object/array to `res.send` would trigger
 *     automatic JSON serialization — see Phase 8 of the file
 *     specification for the explicit prohibition.
 *
 * The handler is intentionally validation-free because GET / accepts no
 * client input (no body, no query params consumed, no path params).
 *
 * @param {import('express').Request}  req  The Express request object.
 * @param {import('express').Response} res  The Express response object.
 * @returns {void}
 */
router.get('/', (req, res) => {
  res.status(200);
  res.set('Content-Type', 'text/plain');
  res.send('Hello, World!\n');
});

/**
 * POST /echo — example validated route (R-2 demonstration).
 *
 * Demonstrates the express-validator pipeline composed in canonical
 * order:
 *
 *   1. `echoValidator` — an ARRAY of validation chains for
 *      `req.body.message`. Express receives the array and spreads its
 *      elements across the route's middleware slots. Each chain runs in
 *      order, recording any findings onto `req` for the aggregator.
 *
 *   2. `handleValidationErrors` — the centralized aggregator. If any
 *      chain recorded errors, it responds with HTTP 400 and a JSON body
 *      of shape `{ errors: [...] }` and the route handler is NOT
 *      invoked. If no errors were recorded, it calls `next()` to advance
 *      to the route handler.
 *
 *   3. The route handler — runs only when validation passed. It echoes
 *      the (now-trimmed, by virtue of the `.trim()` sanitizer in the
 *      validator chain) message value back to the caller.
 *
 * Behavior contract:
 *   - Valid request `{ "message": "hello" }` → 200 + JSON
 *     `{ "echoed": "hello" }`.
 *   - Missing / empty / non-string / oversized `message` → 400 + JSON
 *     `{ "errors": [...] }` (produced by `handleValidationErrors`).
 *   - Body larger than `BODY_LIMIT` (10kb default) → 413 Payload Too
 *     Large (produced by express.json() body parser → routed to the
 *     terminal error handler).
 *   - Malformed JSON or wrong Content-Type → 400 (same path).
 *
 * Response shape rationale (per AAP §0.4.1): "POST /echo using
 * echoValidator + handleValidationErrors then returning JSON
 * `{ echoed: req.body.message }`." The shape is intentionally minimal
 * — no envelope, no metadata, no client info. `res.json(...)`
 * automatically sets `Content-Type: application/json; charset=utf-8`.
 *
 * Why `req.body.message` (and not the original raw value)?
 * The `.trim()` sanitizer in the validator chain mutates
 * `req.body.message` in place to the trimmed value (express-validator's
 * design). Echoing `req.body.message` therefore returns the value the
 * server actually accepted, providing the client with explicit feedback
 * on the sanitization that occurred.
 *
 * @param {import('express').Request}  req  The Express request object.
 *                                          `req.body.message` is the
 *                                          trimmed, validated message.
 * @param {import('express').Response} res  The Express response object.
 * @returns {void}
 */
router.post('/echo', echoValidator, handleValidationErrors, (req, res) => {
  res.status(200).json({ echoed: req.body.message });
});

// Default-style export — the Router instance itself. The consumer
// (src/app.js) does `const routes = require('./routes'); app.use(routes);`.
// Wrapping the export in `{ router }` would break that call because
// Express's `app.use(...)` requires a function-typed middleware argument,
// not a plain object. Per AAP §0.6.3 and Phase 10 of the file
// specification, this contract is NON-NEGOTIABLE.
module.exports = router;
