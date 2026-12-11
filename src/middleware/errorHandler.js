'use strict';

/**
 * Terminal error-handler middleware (Express 4-arg signature).
 *
 * Registered LAST in the middleware chain (per AAP §0.3.4) so that all
 * errors thrown by preceding middleware, validators, and route handlers
 * are funneled here. Produces consistent JSON error responses with a
 * production gate that suppresses stack traces from ALL production
 * responses (4xx and 5xx) and additionally suppresses internal details
 * (err.message) from production 5xx responses.
 *
 * Realizes AAP §0.3.8 (Critical Implementation Details — Error-handler
 * verbosity) and AAP §0.7.1 ("Do not leak stack traces in production").
 *
 * Per AAP §0.1.5, this module supersedes the prior ADR-005 declaration of
 * "no application-level error handling" recorded in
 * [blitzy/documentation/Technical Specifications.md:§5.3.6].
 *
 * Error sources that flow through this handler:
 *   1. Errors thrown synchronously inside route handlers (Express auto-
 *      converts thrown errors to next(err) calls in synchronous handlers).
 *   2. Errors passed to next(err) by any preceding middleware or route.
 *   3. Body-parser errors that bubble up from express.json() or
 *      express.urlencoded() — e.g., 413 Payload Too Large, 400 entity
 *      parse failures. These set err.status (not err.statusCode), which is
 *      why the status resolution checks both fields.
 *
 * Express recognizes this function as an error handler ONLY because it is
 * declared with FOUR parameters. Express's middleware dispatcher inspects
 * fn.length: a function with arity 4 is invoked via next(err); a function
 * with arity 3 is invoked via next() (regular middleware) and would never
 * receive errors. The arity IS the API contract — there is no decorator
 * or flag. (See https://expressjs.com/en/guide/error-handling.html.)
 *
 * IMPORTANT: This handler reads process.env.NODE_ENV directly (NOT via
 * src/config) because the error handler must remain operable even if
 * config module-load failed. This is the ONE permitted exception to the
 * "no direct process.env access" architectural rule — if requiring
 * ../config here re-threw the same error that aborted config loading, the
 * operator would lose the ability to see WHY the process is failing.
 *
 * Consumer contract (per AAP §0.6.3):
 *   src/app.js:
 *     const errorHandler = require('./middleware/errorHandler');
 *     // ...inside createApp(config):
 *     app.use(errorHandler);  // MUST be the last middleware
 *
 * The module export is a single function value (default-style export).
 * Wrapping it in { errorHandler } would break the consumer's app.use(...)
 * call with TypeError: app.use() requires a middleware function.
 *
 * @module src/middleware/errorHandler
 */

/**
 * Express error-handler middleware. Translates any error reaching the end
 * of the Express middleware chain into a structured JSON response.
 *
 * Behavior summary:
 *   - If response headers were already sent (the response stream was
 *     partially flushed before the error), delegate to Express's default
 *     error handler by calling next(err). Express's default handler closes
 *     the connection cleanly — attempting to write a second response would
 *     trigger "headers already sent" warnings and corrupt the wire format.
 *   - Otherwise, resolve the HTTP status from err.statusCode (modern
 *     convention), then err.status (body-parser and older libraries),
 *     defaulting to 500 for unknown error shapes.
 *   - In production (NODE_ENV === 'production') for 5xx errors, send a
 *     generic { error: 'Internal Server Error' } body. This prevents
 *     information disclosure via error messages (internal class names,
 *     file paths, library versions, database error details, secret
 *     filenames, etc.) — a well-documented vulnerability class.
 *   - In production for 4xx errors, send a body containing err.message
 *     (so the client can correct their request) but DELIBERATELY OMIT
 *     err.stack. Stack traces leak internal file paths, function names,
 *     and library versions even on client-error responses (e.g., 400
 *     responses produced by malformed JSON body-parser failures), so they
 *     MUST NOT appear in any production response — 4xx or 5xx. This is a
 *     hard requirement of AAP §0.7.1 ("Do not leak stack traces in
 *     production: the error handler MUST suppress err.stack from response
 *     bodies when NODE_ENV === 'production'").
 *   - In non-production (development, test, staging, undefined), send a
 *     verbose body containing both err.message and err.stack to aid
 *     debugging. Stack traces are an operator/developer aid and are
 *     acceptable only when NODE_ENV !== 'production'.
 *
 * The response uses res.status(...).json(...), which automatically sets
 * Content-Type: application/json; charset=utf-8 (see AAP §0.4.1).
 *
 * After sending the response, the handler returns without calling
 * next(err) again. This handler is the terminal middleware in the chain
 * (per AAP §0.3.4) — there is no further error handler to invoke.
 *
 * The `next` parameter is declared but only consumed by the headers-
 * already-sent guard. Its declaration is mandatory: it raises the
 * function's arity to 4, which is how Express recognizes this as an
 * error handler.
 *
 * @param {Error}                err  The error object passed via next(err) or thrown by a sync handler.
 * @param {express.Request}      req  The Express request object.
 * @param {express.Response}     res  The Express response object.
 * @param {express.NextFunction} next Express's next() callback. Used only when headers have already been sent.
 * @returns {void}
 */
function errorHandler(err, req, res, next) {
  // Defensive: if response headers have already been written to the wire,
  // we cannot send a fresh response on the same exchange. Delegate to
  // Express's default error handler, which closes the connection cleanly
  // and logs to stderr. (Per AAP §0.3.8 and folder spec.)
  if (res.headersSent) {
    return next(err);
  }

  // Status resolution: err.statusCode (modern convention used by
  // http-errors and most handcoded errors) -> err.status (used by Express
  // body-parser for 400 entity.parse.failed and 413 entity.too.large) ->
  // default 500. The fallthrough ensures body-parser errors propagate
  // with their original semantics rather than being squashed to 500.
  // (Per AAP §0.3.8 and §0.4.1.)
  const status = err.statusCode || err.status || 500;

  // Production gate. Strict equality on the exact lowercase literal
  // 'production' — anything else (undefined, 'development', 'test',
  // 'staging', 'PRODUCTION' with different casing) falls through to the
  // verbose response. This handler reads process.env.NODE_ENV directly
  // (NOT via src/config) so it remains operable even if config module
  // loading threw at startup. (Per folder spec — the ONE permitted
  // exception to the "no direct process.env access" rule.)
  const isProduction = process.env.NODE_ENV === 'production';

  // Production branch — stack traces are NEVER included in any production
  // response body (4xx or 5xx). This realizes the AAP §0.7.1 hard rule
  // "Do not leak stack traces in production: the error handler MUST
  // suppress err.stack from response bodies when NODE_ENV === 'production'".
  // Stack traces leak internal file paths, function/module names, and
  // library versions, and are equally inappropriate on 400 responses
  // (e.g., a malformed-JSON body-parser failure) as on 500 responses.
  if (isProduction) {
    // 5xx in production: generic body with no message at all. The
    // upstream error may contain internal-only context (ORM error
    // shapes, secret filenames, internal hostnames) that must not
    // reach the client. The generic body short-circuits any such leak.
    if (status >= 500) {
      return res.status(status).json({ error: 'Internal Server Error' });
    }
    // 4xx in production: client-useful err.message is allowed because
    // it tells the client how to correct their request (e.g.,
    // "Unexpected token in JSON at position 5", "Validation failed").
    // The fallback 'Error' covers errors constructed without a message
    // (e.g., `throw new Error()` with no argument, or non-Error objects
    // passed to next()). The `stack` field is OMITTED — that is the
    // entire point of this branch.
    return res.status(status).json({ error: err.message || 'Error' });
  }

  // Non-production branch — verbose response including err.stack to aid
  // operator/developer debugging. This branch is taken when NODE_ENV is
  // 'development', 'test', 'staging', undefined, or any value other than
  // the exact lowercase literal 'production'.
  //
  // err.message falls back to 'Error' when the error was constructed
  // without a message. err.stack may be undefined for certain error
  // types; JSON.stringify silently omits undefined fields, so this is
  // safe.
  return res.status(status).json({
    error: err.message || 'Error',
    stack: err.stack,
  });
}

// Default-style CommonJS export. The exported value is the function
// itself, NOT a named-export wrapper. This shape is REQUIRED by the
// src/app.js consumer:
//   const errorHandler = require('./middleware/errorHandler');
//   app.use(errorHandler);
// Wrapping with module.exports = { errorHandler } would make the consumer
// receive an object, and app.use() would throw
// "TypeError: app.use() requires a middleware function".
module.exports = errorHandler;
