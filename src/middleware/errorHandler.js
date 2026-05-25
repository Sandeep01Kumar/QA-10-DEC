'use strict';

/**
 * Terminal error-handler middleware (Express 4-arg signature).
 *
 * Registered LAST in the middleware chain (per AAP §0.3.4) so that all
 * errors thrown by preceding middleware, validators, and route handlers
 * are funneled here. Produces consistent JSON error responses with a
 * production gate that suppresses stack traces and internal details
 * from 5xx responses.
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
 *   - Otherwise (any 4xx error, OR any error in non-production), send a
 *     verbose body containing err.message and err.stack to aid debugging.
 *     4xx errors are CLIENT errors and the message must reach the client
 *     so they can correct their request.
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

  // Production + 5xx: generic response with no message and no stack. This
  // prevents information disclosure — error messages can leak internal
  // class names, file paths, library versions, ORM schema names, database
  // connection strings, and secret material filenames. (Per AAP §0.7.1
  // task-specific rule: "Do not leak stack traces in production".)
  if (isProduction && status >= 500) {
    return res.status(status).json({ error: 'Internal Server Error' });
  }

  // Verbose response. Used for:
  //   - All 4xx errors (in ANY environment), so the client receives the
  //     validation message they need to correct their request.
  //   - All errors in non-production, so the operator/developer can debug.
  //
  // err.message falls back to 'Error' when the error was constructed
  // without a message (e.g., `throw new Error()` with no argument, or
  // non-Error objects passed to next()). err.stack may be undefined for
  // certain error types; JSON.stringify silently omits undefined fields,
  // so this is safe.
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
