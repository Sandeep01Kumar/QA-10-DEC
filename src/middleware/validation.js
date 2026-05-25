'use strict';

/**
 * Input validation middleware.
 *
 * Provides reusable express-validator chains and a centralized validation-
 * error handler for the security-hardened Express build. Realizes AAP
 * requirement R-2 (input validation) as documented in
 * [Agent Action Plan §0.1.1].
 *
 * Architecture rationale (per AAP §0.3.3 — Validation middleware rationale):
 * the chains describe WHAT counts as a valid request (declarative,
 * unit-testable in isolation), while the centralized error handler decides
 * the response shape on failure (imperative). This separation keeps both
 * pieces reusable across any future validated routes — additional validator
 * chains can adopt the same `handleValidationErrors` helper without
 * duplicating the 400-response shape.
 *
 * Middleware ordering (per AAP §0.3.4): per-route validation runs inside the
 * Express Router stack, after the global helmet/cors/body-parser/rate-limit
 * chain but before the route handler. The canonical wiring for the example
 * POST /echo route is:
 *
 *   router.post('/echo', echoValidator, handleValidationErrors, handler);
 *
 * The `echoValidator` array is spread across middleware slots, each chain
 * recording errors onto `req` for later inspection. The `handleValidationErrors`
 * middleware then aggregates the recorded errors via `validationResult(req)`
 * and either short-circuits with a 400 response or invokes `next()` to
 * proceed to the route handler.
 *
 * Per AAP §0.1.5, this module — together with its sibling security and
 * error-handler middleware — supersedes the prior tech-spec declaration of
 * "no application-level input validation" implied by the original 14-line
 * raw-http fixture and the [tech-spec:§6.4] "Security architecture — Not
 * Applicable" posture.
 *
 * Consumer contract (per AAP §0.6.3 — src/routes/index.js):
 *   const { echoValidator, handleValidationErrors } = require('../middleware/validation');
 *   router.post('/echo', echoValidator, handleValidationErrors, (req, res) => {
 *     res.json({ echoed: req.body.message });
 *   });
 *
 * @module src/middleware/validation
 */

// The single permitted import for this module. `body` constructs validation
// chains targeting `req.body.<field>`; `validationResult` is the aggregator
// that surfaces errors recorded by preceding chains. No other express-
// validator helpers (`query`, `param`, `header`, `cookie`, `check`) are
// imported because the AAP-specified `echoValidator` only validates the
// JSON request body. Future routes that need additional locations can add
// their own validator modules without expanding this surface.
const { body, validationResult } = require('express-validator');

/**
 * Validation chain for POST /echo.
 *
 * An ARRAY containing a single express-validator chain (per AAP §0.4.1 —
 * verbatim contract). The array form is the idiomatic express-validator
 * pattern: Express treats each array element as a separate middleware in
 * the route's middleware stack, and the array can be extended with more
 * chains in the future without changing the consumer's route-registration
 * call signature.
 *
 * Validation and sanitization applied to `req.body.message`:
 *
 *   1. `.isString()` — assert the value is a string. Rejects non-string
 *      inputs (numbers, booleans, objects, arrays, null/undefined). The
 *      assertion runs BEFORE any sanitizer, because sanitizers like
 *      `.trim()` only make sense on strings.
 *
 *   2. `.trim()` — sanitizer that strips leading and trailing whitespace.
 *      MUTATES `req.body.message` in place (express-validator design). The
 *      route handler reads the trimmed value when echoing it back. Placed
 *      BEFORE `.notEmpty()` so that whitespace-only inputs like `'   '`
 *      are reduced to `''` and correctly rejected by `.notEmpty()`.
 *
 *   3. `.notEmpty()` — assert the (now-trimmed) value has length > 0.
 *      Catches both empty strings and whitespace-only inputs after the
 *      preceding `.trim()` sanitizer.
 *
 *   4. `.isLength({ max: 256 })` — assert the value is at most 256
 *      characters long. No `min` is specified because `.notEmpty()`
 *      already enforces length >= 1. The 256-character cap mitigates
 *      denial-of-service via oversized echo payloads while leaving ample
 *      room for typical test messages.
 *
 * Each validator is paired with a `.withMessage(...)` override producing a
 * client-friendly error message. These messages appear as the `msg` field
 * of the error objects in the 400 response body produced by
 * `handleValidationErrors`.
 *
 * Per AAP §0.4.1 — verbatim contract:
 *   echoValidator = [body('message').isString().trim().notEmpty().isLength({ max: 256 })]
 *
 * @type {Array<import('express-validator').ValidationChain>}
 */
const echoValidator = [
  body('message')
    .isString()
    .withMessage('message must be a string')
    .trim()
    .notEmpty()
    .withMessage('message must not be empty')
    .isLength({ max: 256 })
    .withMessage('message must be at most 256 characters'),
];

/**
 * Centralized validation-error handler.
 *
 * A standard 3-argument Express middleware. Inspects the aggregated
 * validation result attached to `req` by preceding validator chains and
 * decides the response:
 *
 *   - If `result.isEmpty()` is true (no errors), invoke `next()` to proceed
 *     to the next middleware in the route's stack — typically the route
 *     handler itself.
 *
 *   - If errors are present, respond with HTTP 400 (Bad Request) and a
 *     JSON body of shape `{ errors: <array> }`, where each array entry
 *     is one error object produced by express-validator. Do NOT call
 *     `next()` in this branch — the response is terminated, and invoking
 *     `next()` would forward the request to the error handler and risk
 *     "headers already sent" warnings.
 *
 * Why a separate handler instead of using `next(err)`?
 * Validation failures are an EXPECTED, structured outcome of client
 * requests — not unexpected/thrown errors. Routing them through the
 * generic error handler (which is designed for `throw` and crash paths)
 * would conflate the two concerns and yield a less informative response
 * body. By terminating with a structured 400 here, the API contract for
 * validation failures stays stable and machine-readable.
 *
 * Why HTTP 400?
 * RFC 7231 defines 400 (Bad Request) as the status for requests the
 * server cannot process due to perceived client error. The AAP (§0.1.1
 * R-2) explicitly mandates 400 for validation failures. Some APIs use
 * 422 (Unprocessable Entity) for semantic-vs-syntactic errors, but the
 * AAP's choice of 400 is honored here.
 *
 * Response body shape:
 *   {
 *     "errors": [
 *       {
 *         "type": "field",
 *         "value": <offending value>,
 *         "msg": <error message>,
 *         "path": "message",
 *         "location": "body"
 *       },
 *       ...
 *     ]
 *   }
 *
 * The `errors` wrapper key is plural so clients can iterate; the value is
 * an array (potentially containing multiple errors if multiple validator
 * chains failed). The per-error fields are produced by express-validator's
 * `result.array()` method without modification — no extra metadata is
 * wrapped around them, in keeping with the AAP's directive to "keep the
 * response body shape minimal".
 *
 * The response uses `res.status(400).json(...)`, which automatically sets
 * `Content-Type: application/json; charset=utf-8`. helmet has already
 * applied the security headers earlier in the middleware chain (per AAP
 * §0.3.4), so this handler does not need to set any additional headers.
 *
 * @param {import('express').Request}      req  The Express request object.
 *                                              Validator chains have already
 *                                              run and recorded any errors.
 * @param {import('express').Response}     res  The Express response object.
 * @param {import('express').NextFunction} next Express's next() callback.
 *                                              Invoked only when validation
 *                                              passed.
 * @returns {void}
 */
function handleValidationErrors(req, res, next) {
  // Aggregate any errors recorded by preceding validator chains. Each
  // chain attaches its findings to `req` via an internal private property
  // for the result aggregator to find — there is no public way to inspect
  // errors per-chain, which is why this helper exists.
  const result = validationResult(req);

  // Happy path — no errors recorded. Proceed to the next middleware (the
  // route handler) without modifying the response. `return next()` is used
  // so any callers that wrap this middleware get an obvious sentinel; the
  // returned value is otherwise ignored by Express's dispatcher.
  if (result.isEmpty()) {
    return next();
  }

  // Failure path — at least one validator chain failed. Serialize the
  // errors via `result.array()` (the express-validator API) and respond
  // with HTTP 400 plus the structured JSON body. The `return` prevents
  // any future code added below from running after the response has been
  // sent. Note that `next()` is intentionally NOT called here — the
  // response is terminated.
  return res.status(400).json({ errors: result.array() });
}

// Named-export object containing EXACTLY the two members required by the
// consumer contract (per AAP §0.6.3 and Phase 9 of the file specification).
// The consumer (src/routes/index.js) destructures both names:
//   const { echoValidator, handleValidationErrors } = require('../middleware/validation');
// Adding or removing exports here breaks that destructured import.
module.exports = { echoValidator, handleValidationErrors };
