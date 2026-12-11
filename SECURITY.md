# Security Policy

This document describes the security architecture, controls, configuration
surface, and threat model of the `hao-backprop-test` HTTP application. It
is the authoritative reference for security reviewers, operators, and
developers who need to understand which protections are implemented, how
they are wired together in the Express middleware chain, how to harden a
production deployment, and which threats are explicitly out of scope for
this work order. The document is paired with [`.env.example`](.env.example)
(the configuration template), [`README.md`](README.md) (the operator-facing
quick-start), and [`certs/README.md`](certs/README.md) (the TLS material
provisioning guide).

---

## 1. Supersession Notice

The security architecture documented in this file **supersedes** the prior
declaration in [`blitzy/documentation/Technical Specifications.md:§6.4`](blitzy/documentation/Technical%20Specifications.md)
that the system's security architecture was "Not Applicable". That earlier
declaration described the original frozen-fixture posture of a 14-line raw
`http`-module server bound only to the loopback interface with no
authentication, no authorization, no rate limiting, no input validation,
no HTTPS support, and zero npm dependencies. Under this work order, those
constraints (recorded as C-001, FROZEN, LOOPBACK, NO-CONFIG, and
ADR-001..ADR-005 in [`blitzy/documentation/Technical Specifications.md:§2.4.1, §5.3.6`](blitzy/documentation/Technical%20Specifications.md))
are rescinded for the new scope.

> **Note on section citations.** The section markers cited in this
> document (`§6.4`, `§2.4.1`, `§5.3.6`) are **notional citations** to a
> logical tech-spec hierarchy and follow the same notional-citation
> convention used inside the historical
> [`blitzy/documentation/Technical Specifications.md`](blitzy/documentation/Technical%20Specifications.md)
> itself (which uses citations such as `[tech-spec:§3.1.1]` and
> `[tech-spec:§1.3.2]`). The physical heading structure of that document
> uses an alternative AAP-style layout (`# 0. Agent Action Plan` with
> `## 0.1` through `## 0.9` subsections), so a literal text search for
> the notional section markers will not return matches against the file
> body. The referenced content lives inline within the `0.x` AAP
> sections — specifically `## 0.1 Intent Clarification` (the
> zero-dependency / frozen / loopback / NO-CONFIG posture), `## 0.5 File
> Transformation Mapping` and `## 0.6 Scope Boundaries` (the
> constraint-to-deliverable mapping that records the operational ADRs),
> and `## 0.8 Rules and Special Instructions` (the rule-set that codifies
> the security-architecture-Not-Applicable posture). The historical
> document is preserved unchanged as a record of that prior posture in
> compliance with the **R-PRESERVE-HISTORY** rule; the notional citations
> above are retained verbatim to satisfy the literal mandate of the
> Agent Action Plan that authored this work order.

The prior technical specification is **preserved unchanged as a historical
record** of the previous architectural posture. Where this document and
the prior tech specification conflict, this document is authoritative for
the current security architecture.

---

## 2. Security Posture Overview

Seven discrete security capabilities (R-1 through R-7) are implemented.
The table below maps each requirement to its concrete realization and the
library that delivers it.

| Requirement | Realization | Library |
|-------------|-------------|---------|
| **R-1: Security Headers** | All responses (including 4xx, 5xx, and 429) carry the canonical security-header suite (CSP, HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Cross-Origin-Resource-Policy, Origin-Agent-Cluster, and removal of `X-Powered-By`). | [`helmet@^8.1.0`](https://www.npmjs.com/package/helmet) |
| **R-2: Input Validation** | Per-route chainable validators on `req.body`, `req.query`, `req.params`, and `req.headers`. Validation failures return HTTP `400 Bad Request` with a structured `{ "errors": [...] }` payload. | [`express-validator@^7.2.1`](https://www.npmjs.com/package/express-validator) |
| **R-3: Rate Limiting** | Per-client request cap; HTTP `429 Too Many Requests` on excess. Emits RFC-draft `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` headers. | [`express-rate-limit@^7.5.0`](https://www.npmjs.com/package/express-rate-limit) |
| **R-4: HTTPS Support** | Opt-in TLS-terminating listener alongside the plain-HTTP listener. Both share the same Express app instance. Cert paths are operator-supplied via environment variables. | [`node:https`](https://nodejs.org/api/https.html) (Node.js built-in) |
| **R-5: Dependency Updates** | Six runtime dependencies declared at pinned current-stable major versions in `package.json`, with the lockfile regenerated via `npm install`. | [`npm`](https://docs.npmjs.com/) |
| **R-6: helmet.js** | Direct realization of R-1 — `helmet` is the canonical security-headers middleware and is registered first in the chain. | [`helmet@^8.1.0`](https://www.npmjs.com/package/helmet) |
| **R-7: CORS Configuration** | Explicit allowlists for `origin`, `methods`, `allowedHeaders`, and `exposedHeaders`; `credentials` opt-in; automatic preflight (`OPTIONS`) handling. | [`cors@^2.8.5`](https://www.npmjs.com/package/cors) |

---

## 3. Middleware Chain and Ordering

The Express middleware chain is composed in a canonical, load-bearing
order. Each position is deliberately chosen so that security headers
apply to **every** response, preflight requests short-circuit before any
expensive work, rate-limit decisions short-circuit route logic, and
errors are formatted consistently.

### 3.1 Order Diagram

```mermaid
flowchart LR
    Req[HTTP Request] --> Helmet[1. helmet]
    Helmet --> CORS[2. cors]
    CORS --> JsonBody[3. express.json - size limited]
    JsonBody --> UrlEncoded[4. express.urlencoded - size limited]
    UrlEncoded --> RateLimit[5. express-rate-limit]
    RateLimit --> Routes[6. routes + per-route validators]
    Routes --> NotFound[7. 404 handler]
    NotFound --> ErrHandler[8. error handler - 4 arg]
    Routes -.thrown.-> ErrHandler
    ErrHandler --> Resp[HTTP Response]
```

### 3.2 Order Rationale

| Order | Middleware | Why this position is load-bearing |
|-------|------------|-----------------------------------|
| 1 | `helmet()` | Security headers must apply to **every** response, including 4xx error responses, 5xx server errors, and 429 rate-limit rejections. Placing helmet first guarantees coverage regardless of downstream short-circuiting. |
| 2 | `cors()` | CORS preflight (`OPTIONS`) responses must short-circuit before body parsing or rate-limit accounting so that browsers receive a fast, correct preflight answer without incurring downstream cost. |
| 3 | `express.json({ limit: BODY_LIMIT })` | Required before validators can read `req.body`. The `limit` option mitigates DoS via oversized JSON payloads. |
| 4 | `express.urlencoded({ extended: false, limit: BODY_LIMIT })` | Same DoS mitigation for form-encoded payloads. `extended: false` selects the safer `querystring` parser (no prototype-pollution risk via the `qs` library). |
| 5 | `express-rate-limit` | Placed **after** body parsing so per-request accounting reflects fully parsed requests, and **before** route handlers so that 429 short-circuits route logic without invoking handlers. |
| 6 | Routes router | Actual request handlers. Per-route validation chains (e.g., `body('message').isString().trim().notEmpty().isLength({ max: 256 })`) run as part of the router stack and short-circuit to the error pipeline on failure. |
| 7 | 404 handler | A final non-error middleware after the routes catches unmatched requests and returns `404 Not Found` with `{ "error": "Not Found" }`. It sits before the error handler so unmatched routes are not treated as thrown errors. |
| 8 | Error handler | Must be the **last** middleware and must have the 4-argument signature `(err, req, res, next)` to be recognized by Express as an error handler. Produces consistent JSON error bodies and suppresses stack traces in production. |

Reordering this chain produces measurable correctness regressions. For
example, placing `helmet()` after `express-rate-limit` would cause 429
responses to omit the security-header suite; placing `cors()` after the
body parsers would force preflight requests to pay for body parsing they
do not need.

---

## 4. Security Headers (R-1 / R-6)

The `helmet@^8.1.0` middleware applies a curated suite of HTTP response
security headers to every response. The default suite includes:

- **`Content-Security-Policy`** — sensible default policy that restricts
  the sources from which scripts, styles, images, and other resources may
  be loaded. Mitigates reflected XSS and resource-injection attacks.
- **`Strict-Transport-Security` (HSTS)** — instructs compliant browsers
  to refuse non-HTTPS connections to this origin for the configured
  `max-age`. Mitigates protocol-downgrade and SSL-stripping attacks.
- **`X-Content-Type-Options: nosniff`** — prevents browsers from
  MIME-sniffing the response body, which mitigates attacks that rely on
  the browser misinterpreting a payload's content type.
- **`X-Frame-Options: SAMEORIGIN`** — restricts which origins may embed
  this resource in a frame. Mitigates clickjacking. The
  `Content-Security-Policy` `frame-ancestors` directive provides
  defense-in-depth for the same threat class.
- **`Referrer-Policy: no-referrer`** — suppresses the `Referer` header
  on outbound navigations, preventing information leakage of the request
  URL to third parties.
- **`X-DNS-Prefetch-Control: off`** — disables browser-initiated
  speculative DNS prefetch, reducing the amount of metadata leaked to
  external resolvers.
- **`X-Download-Options: noopen`** — instructs legacy IE to not open
  downloaded files in the context of the site (defensive header for
  older clients).
- **`X-Permitted-Cross-Domain-Policies: none`** — disables legacy Adobe
  Flash and PDF cross-domain policy loading.
- **`Cross-Origin-Resource-Policy: same-origin`** — prevents this
  resource from being loaded by cross-origin documents, mitigating
  Spectre-class side-channel attacks.
- **`Origin-Agent-Cluster: ?1`** — opts the document into an
  origin-keyed agent cluster, providing stronger isolation between
  same-site origins.
- **`X-Powered-By`** — **removed**. By default, Express advertises
  itself in this header, which is a low-value information disclosure
  that aids attacker fingerprinting. helmet strips this header
  automatically, and `src/app.js` additionally calls
  `app.disable('x-powered-by')` as defense-in-depth (so the header
  remains absent even if helmet is later reconfigured).

helmet may add or refine headers in future minor and patch releases. For
the authoritative current list, consult the
[`helmet@^8.1.0`](https://www.npmjs.com/package/helmet) documentation.
The application accepts helmet's defaults as the baseline and does not
disable any of them.

---

## 5. CORS Posture (R-7)

Cross-Origin Resource Sharing is configured by the
[`cors@^2.8.5`](https://www.npmjs.com/package/cors) middleware. The
configuration is driven by environment variables so that the same code
artifact can run in development, staging, and production without
modification.

| `cors` option | Source | Notes |
|---------------|--------|-------|
| `origin` | `CORS_ORIGINS` env var (comma-separated allowlist; default `http://localhost:3000`) | Each entry is trimmed at parse time. Supports two modes — an explicit exact-match allowlist (recommended) and the literal `*` wildcard (development / public read-only APIs). See §5.1 for the full contract. |
| `methods` | Explicit allowlist `GET,HEAD,POST,OPTIONS` | Restricts which HTTP methods are permitted cross-origin. Only the methods actually served by mounted routes (`GET /`, `POST /echo`, plus `HEAD` automatically generated by Express for every `GET` handler and `OPTIONS` answered by the `cors` middleware itself for preflight) are advertised; `PUT`, `PATCH`, and `DELETE` are intentionally excluded to avoid advertising endpoints that do not exist. When new routes are added that introduce additional verbs, this allowlist MUST be extended in lock-step. See `src/middleware/security.js` for the load-bearing rationale. |
| `allowedHeaders` | Explicit allowlist `Content-Type,Authorization,Accept,Origin,X-Requested-With` | Restricts which request headers a cross-origin client may send. |
| `exposedHeaders` | `RateLimit-Limit,RateLimit-Remaining,RateLimit-Reset` | Allows cross-origin JavaScript to read the rate-limit headers via `fetch` responses. |
| `credentials` | `CORS_CREDENTIALS` env var (default `false`) | When `true`, sets `Access-Control-Allow-Credentials: true` on responses, permitting cookies and HTTP auth on cross-origin requests. Incompatible with the `*` wildcard origin — see §5.2. |
| `maxAge` | `600` seconds | Preflight cache duration; reduces the number of preflight `OPTIONS` round-trips browsers make. |

Preflight (`OPTIONS`) requests are handled automatically by the `cors`
middleware and short-circuit before reaching body parsing or
rate-limiting.

### 5.1 `CORS_ORIGINS` Parsing Contract

The `CORS_ORIGINS` env var is parsed by
[`parseCorsOrigins()`](src/config/index.js) into one of two distinct
runtime postures. The posture determines exactly which value is handed
to the `cors` middleware and therefore how cross-origin requests are
treated by the browser:

| Mode | Trigger | Value passed to `cors().origin` | Browser-observable effect |
|------|---------|---------------------------------|--------------------------|
| **Explicit allowlist** (recommended) | Any value other than the single literal `*` (e.g., `https://app.example.com`; `https://a.com,https://b.com`) | A trimmed, non-empty `string[]` of explicit origins | The browser receives `Access-Control-Allow-Origin: <request-origin>` ONLY when the request's `Origin` header is an exact match for one of the listed entries. Non-matching origins receive no `Access-Control-Allow-Origin` header and are blocked. |
| **Wildcard** | The single literal `*` (no other origins on the same line) | The string `'*'` (NOT the array `['*']`) | The browser receives `Access-Control-Allow-Origin: *` for every request, regardless of the request's `Origin`. |

The distinction between the string `'*'` and the array `['*']` matters:
the `cors` library treats only the string `'*'` as the wildcard sentinel.
The single-element array `['*']` is treated as an ordinary exact-match
allowlist, which means an arbitrary browser origin will fail the
exact-match check and receive no `Access-Control-Allow-Origin` header.
For this reason, `parseCorsOrigins()` deliberately collapses the
`CORS_ORIGINS=*` input to the string `'*'` rather than the array
`['*']`.

Mixed inputs such as `CORS_ORIGINS=https://a.com,*` are NOT treated as
wildcard. The `*` entry is left in the resulting array and never matches
any real `Origin` header, so the effective allowlist becomes just the
non-wildcard entries. Operators who want wildcard behavior must use the
single-character form `CORS_ORIGINS=*` on its own.

### 5.2 Wildcard + Credentials Are Rejected at Startup

When `CORS_ORIGINS=*` (wildcard) is combined with `CORS_CREDENTIALS=true`,
the application throws at config-load time and `server.js` exits with a
non-zero status. The CORS specification forbids credentialed requests
against a wildcard origin (the browser refuses to attach cookies and
Authorization headers when the response carries
`Access-Control-Allow-Origin: *`), so this combination is unworkable
even before runtime traffic. The early rejection produces a clearer
operator error than the alternative — a silently broken cross-origin
auth flow detected only at request time.

The error message points the operator at the two valid resolutions:
either set `CORS_CREDENTIALS=false` (wildcard with no credentials) or
enumerate exact origins (explicit allowlist with credentials).

### 5.3 Production CORS Guidance

- **Prefer an explicit allowlist over the wildcard in production.**
  Enumerate the exact origins (including scheme and any non-default
  port) of the legitimate clients that should access this server.
- **Use the wildcard (`CORS_ORIGINS=*`) only for development or for
  intentional public read-only APIs.** Even then, set
  `CORS_CREDENTIALS=false` so no cookies / Authorization headers are
  exposed to cross-origin readers.
- **Re-evaluate `allowedHeaders` and `exposedHeaders`** when introducing
  new request or response headers; do not silently expand the allowlists
  for headers no client actually needs.

---

## 6. Rate Limiting (R-3)

Per-client request-rate enforcement is provided by
[`express-rate-limit@^7.5.0`](https://www.npmjs.com/package/express-rate-limit).
The middleware is configured as follows:

- **`windowMs`** — driven by `RATE_LIMIT_WINDOW_MS` env var. Default
  `900000` ms (15 minutes).
- **`max`** — driven by `RATE_LIMIT_MAX` env var. Default `100`
  requests per window per client.
- **`standardHeaders: true`** — emits the RFC-draft
  `RateLimit-Limit`, `RateLimit-Remaining`, and `RateLimit-Reset`
  response headers so that clients can react to rate-limit state.
- **`legacyHeaders: false`** — suppresses the legacy `X-RateLimit-*`
  headers, which some security scanners flag and which duplicate
  information already carried by the standard headers.
- **Exceedance response** — when a client exceeds the threshold within
  the window, the middleware short-circuits with HTTP `429 Too Many
  Requests` and continues to emit the `RateLimit-*` headers indicating
  when the limit will reset.
- **Storage** — **in-memory only**. The default `MemoryStore` keeps
  rate-limit state per process. Distributed stores such as Redis or
  Memcached are explicitly **out of scope** for this work order (see
  §11, "Threats Explicitly Out of Scope", below).

### 6.1 Production Rate-Limit Guidance

- **Behind a reverse proxy** (nginx, ALB, CloudFront, Cloud Load
  Balancer, etc.), set `TRUST_PROXY=true` so Express trusts the
  `X-Forwarded-*` headers and `req.ip` reflects the original client
  address. Without this, rate-limit accounting will attribute all
  requests to the proxy's IP and the limit will misbehave.
- **Multi-replica deployments** must understand that rate-limit state
  is **per-replica**, not global. With N replicas, a client can
  effectively make N × `RATE_LIMIT_MAX` requests per window before being
  throttled. Operators who need globally accurate accounting must
  introduce a distributed store (out of scope here) or perform
  rate-limiting at a shared layer (e.g., the reverse proxy).
- **Tuning** — choose `RATE_LIMIT_WINDOW_MS` and `RATE_LIMIT_MAX` to fit
  legitimate traffic patterns. Monitor 429 response rates via external
  infrastructure (proxy access logs, cloud-provider monitoring) since
  this application does not ship an observability backend.

---

## 7. Input Validation (R-2)

Input validation is implemented with
[`express-validator@^7.2.1`](https://www.npmjs.com/package/express-validator)
and follows a pattern that keeps route handlers thin and validation
rules unit-testable.

- **Pattern** — chainable validators are declared per-route in
  `src/middleware/validation.js`, then applied to the route definition
  in `src/routes/index.js`. A shared `handleValidationErrors` helper
  inspects `validationResult(req)` and short-circuits with HTTP `400` on
  failure.
- **Example** — `POST /echo` uses the chain
  `body('message').isString().trim().notEmpty().isLength({ max: 256 })`,
  which requires the request body to contain a `message` field that is
  a non-empty string of at most 256 characters after trimming.
- **Failure response** — HTTP `400 Bad Request` with a structured
  payload of the form `{ "errors": [{ "type": "field", "msg": "...",
  "path": "message", "location": "body" }, ...] }`. The payload format
  is produced by `validationResult(req).array()`.
- **Canonical `GET /` route** — has no validators because it accepts no
  client-supplied input. This preserves the byte-for-byte original
  response (`200`, `Content-Type: text/plain`, body `Hello, World!\n`)
  for backward compatibility with the Backprop integration consumer.
- **Body size limit** — `BODY_LIMIT` env var (default `10kb`) is
  applied to both `express.json()` and `express.urlencoded()` parsers.
  Oversized requests result in HTTP `413 Payload Too Large` produced by
  the body-parser middleware, which the error handler then converts to
  a structured JSON response.

---

## 8. HTTPS Support (R-4)

HTTPS is opt-in and is implemented using the Node.js built-in
[`node:https`](https://nodejs.org/api/https.html) module. When enabled,
the HTTPS listener runs **alongside** the plain-HTTP listener and both
listeners share the **same Express app instance** so that middleware
behavior and route semantics are identical across both transports.

### 8.1 Configuration

| Env Var | Default | Purpose |
|---------|---------|---------|
| `HTTPS_ENABLED` | `false` | When `true`, start the HTTPS listener. |
| `HTTPS_HOST` | `127.0.0.1` | HTTPS listener bind host. |
| `HTTPS_PORT` | `3443` | HTTPS listener bind port. |
| `HTTPS_KEY_PATH` | `./certs/server.key` | TLS private-key file path. |
| `HTTPS_CERT_PATH` | `./certs/server.crt` | TLS certificate file path. |
| `FORCE_HTTPS` | `false` | When `true`, the HTTP listener performs a `301` redirect to the HTTPS URL for any non-secure request. |

### 8.2 Fail-Fast Semantics

When `HTTPS_ENABLED=true`, `server.js` reads the TLS material
synchronously at startup via `fs.readFileSync`. If either
`HTTPS_KEY_PATH` or `HTTPS_CERT_PATH` cannot be read (file not found,
permission denied, etc.), the process **exits with a non-zero status
and a descriptive error on stderr**. Silent fall-through to HTTP-only
mode is forbidden, ensuring operators detect misconfigurations
immediately.

### 8.3 Development Certificates

A self-signed development certificate may be generated with:

```bash
openssl req -x509 -newkey rsa:4096 -nodes \
  -keyout certs/server.key \
  -out certs/server.crt \
  -days 365 \
  -subj "/CN=localhost"
```

See [`certs/README.md`](certs/README.md) for the full provisioning
workflow. The generated `.key` and `.crt` files are gitignored (via
[`.gitignore`](.gitignore)) and must **never** be committed.

### 8.4 Production Certificates

Production deployments are expected to supply real, CA-signed
certificates (for example via Let's Encrypt / ACME, an internal PKI,
or a cloud-provider managed cert) and point `HTTPS_KEY_PATH` and
`HTTPS_CERT_PATH` at those files. Automated certificate provisioning
and rotation tooling is **out of scope** for this work order.

---

## 9. Error Handling

The error handler is the **last** middleware in the chain and uses the
Express 4-argument signature `(err, req, res, next)`, which is required
for Express to recognize it as an error handler.

- **Status determination** — the handler reads `err.statusCode || 500`
  to determine the response status. Errors thrown by body-parser
  (`413 Payload Too Large`, `400 Bad Request` for malformed JSON) and
  by `cors` (`500` on bad origin) flow through this same handler.
- **Content type** — responses are always `Content-Type:
  application/json` so that machine consumers receive a parsable error
  payload.
- **Development mode** (`NODE_ENV=development`) — the response body
  includes `err.stack` to aid local debugging.
- **Production mode** (`NODE_ENV=production`) — for 5xx responses the
  body is the generic `{ "error": "Internal Server Error" }`. Stack
  traces, error messages, file paths, and other internal details are
  **never** included in production responses. This prevents
  information disclosure to attackers.
- **404 handler** — sits **before** the error handler. It is a normal
  (not error) middleware that catches unmatched requests and returns
  HTTP `404 Not Found` with `{ "error": "Not Found" }`. Unmatched
  routes are deliberately not modeled as thrown errors.

The helmet security-header suite applies to **every** response produced
by both the 404 handler and the error handler, because helmet is
registered first in the chain (see §3).

---

## 10. Environment Variables Reference

All environment-driven configuration is documented in
[`.env.example`](.env.example). The table below reproduces the full
schema for convenience.

| Variable | Default | Purpose |
|----------|---------|---------|
| `NODE_ENV` | `development` | Selects error-handler verbosity (production suppresses stack traces and detailed error messages). |
| `HOST` | `127.0.0.1` | Plain-HTTP listener bind host. Loopback is the default for backward compatibility with the prior fixture. |
| `PORT` | `3000` | Plain-HTTP listener bind port. |
| `HTTPS_ENABLED` | `false` | When `true`, also start an HTTPS listener. |
| `HTTPS_HOST` | `127.0.0.1` | HTTPS listener bind host. |
| `HTTPS_PORT` | `3443` | HTTPS listener bind port. |
| `HTTPS_KEY_PATH` | `./certs/server.key` | TLS private-key path. |
| `HTTPS_CERT_PATH` | `./certs/server.crt` | TLS certificate path. |
| `FORCE_HTTPS` | `false` | When `true`, the HTTP listener `301`-redirects to the HTTPS URL. |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated allowed origins (explicit allowlist), OR the single literal `*` for wildcard mode. Parsing contract is fully documented in §5.1. |
| `CORS_CREDENTIALS` | `false` | Whether to set `Access-Control-Allow-Credentials: true`. Incompatible with `CORS_ORIGINS=*`; the combination is rejected at startup (see §5.2). |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Rate-limit window in milliseconds (default 15 minutes). |
| `RATE_LIMIT_MAX` | `100` | Maximum requests per window per client. |
| `BODY_LIMIT` | `10kb` | Maximum request body size for the JSON and urlencoded parsers. |
| `TRUST_PROXY` | `false` | Whether Express should trust `X-Forwarded-*` headers. Set `true` only when actually behind a trusted reverse proxy. |

All values have defaults sufficient for local development. Production
deployments are expected to override at minimum `NODE_ENV`,
`CORS_ORIGINS`, `HTTPS_ENABLED`, `HTTPS_KEY_PATH`, `HTTPS_CERT_PATH`,
and (when behind a proxy) `TRUST_PROXY`.

---

## 11. Threat Model Summary

### 11.1 Threats Mitigated

| Threat | Mitigation |
|--------|------------|
| **Clickjacking** (UI redress) | `X-Frame-Options: SAMEORIGIN` and `Content-Security-Policy: frame-ancestors` directive (via helmet). |
| **MIME-sniffing attacks** | `X-Content-Type-Options: nosniff` (via helmet). |
| **Protocol downgrade / SSL stripping (MITM)** | `Strict-Transport-Security` (HSTS) header instructs compliant browsers to refuse non-HTTPS connections (via helmet). |
| **XSS via reflected content** | `Content-Security-Policy` baseline policy restricts script, style, and resource sources (via helmet). |
| **CORS abuse / unauthorized cross-origin access** | Explicit `origin` allowlist via `CORS_ORIGINS` (§5.1); explicit `methods` and `allowedHeaders` allowlists (via `cors`); incompatible `CORS_ORIGINS=*` + `CORS_CREDENTIALS=true` combination is rejected at startup (§5.2). |
| **Brute-force / DoS via request volume** | Rate-limit returning `429 Too Many Requests` after `RATE_LIMIT_MAX` requests per `RATE_LIMIT_WINDOW_MS` window per client (via `express-rate-limit`). |
| **DoS via oversized request payloads** | `BODY_LIMIT` constraint on both `express.json` and `express.urlencoded` parsers; oversized requests are rejected with HTTP `413 Payload Too Large`. |
| **Information disclosure via fingerprinting** | `X-Powered-By` header removed (via helmet AND `app.disable('x-powered-by')`); production error responses are sanitized to a generic 5xx payload. |
| **Information disclosure via error responses** | Production mode (`NODE_ENV=production`) suppresses `err.stack`, error messages, and other internal details. |
| **Plain-text credential exfiltration** | HTTPS support via opt-in `HTTPS_ENABLED=true`; optional `FORCE_HTTPS=true` redirects HTTP requests to HTTPS. |
| **Side-channel resource leaks** | `Cross-Origin-Resource-Policy: same-origin` and `Origin-Agent-Cluster: ?1` (via helmet) help mitigate Spectre-class attacks. |
| **Malformed input** | Per-route validators via `express-validator` reject ill-formed requests with HTTP `400` and a structured error payload. |
| **Referrer leakage** | `Referrer-Policy: no-referrer` (via helmet) prevents the request URL from being leaked to third parties on outbound navigations. |

### 11.2 Threats Explicitly Out of Scope

The following threat classes and capabilities are **explicitly out of
scope** for this work order. Operators requiring these protections must
introduce them externally (for example, at an upstream reverse proxy,
WAF, identity provider, or observability stack):

- **Authentication and Authorization** — no auth provider, no user
  identity, no session management, no JWT issuance/validation, no
  OAuth/OIDC flow, no RBAC/ABAC engine, no API key management.
- **Audit logging / structured request logging** — no `pino`,
  `winston`, `bunyan`, or equivalent. Only `console.log` readiness
  lines and `console.error` development-mode error logging are
  emitted.
- **Observability backends** — no OpenTelemetry SDK, no Prometheus
  client, no Datadog or other APM agent, no distributed tracing.
  Operators are expected to use external infrastructure (proxy logs,
  cloud-provider monitoring) for visibility into 429 rates, latency,
  and error trends.
- **Distributed rate-limit coordination** — only the in-memory
  `MemoryStore` is used. Redis, Memcached, and other distributed
  stores are not configured. With multiple replicas, rate-limit
  accounting is per-replica.
- **Mutual TLS (mTLS)** — only server-side TLS is supported. Client
  certificates are not requested or validated.
- **WAF / IDS / IPS integration** — no payload-deep inspection, no
  attack-signature matching beyond what `express-validator` and the
  body-size limit provide.
- **Persistent storage attacks** — there is no database, no ORM, no
  migration tooling. SQL injection, NoSQL injection, and ORM-bypass
  attack surfaces simply do not exist in this application.
- **Caching / replay attacks at a shared cache** — there is no
  in-memory or distributed cache tier.
- **Message-broker abuse** — no Kafka, RabbitMQ, SQS, NATS, or
  equivalent.
- **Automated certificate management** — no ACME / Let's Encrypt
  client integration, no Vault integration, no automatic rotation.
  Operators provision certs out-of-band.
- **Alternative TLS material formats** — only PEM-encoded `.key` and
  `.crt` files via filesystem paths. PKCS#12 (`.p12` / `.pfx`)
  archives and in-memory cert injection are not supported.
- **Multi-tenant rate-limit keying** — rate-limit keys are derived
  from `req.ip` only. Per-user, per-tenant, or per-API-key
  rate-limiting is not implemented.
- **IP allowlist / denylist** — no built-in IP-based access control
  beyond the loopback default binding.
- **Future capabilities** explicitly deferred: API versioning, audit
  logging, structured request-correlation IDs, distributed tracing,
  CSRF tokens (the API is JSON-only and stateless, so CSRF is not
  applicable in the absence of session cookies).

---

## 12. Operator Hardening Recommendations

The following recommendations describe how to harden a production
deployment of this application beyond the safe defaults. Each
recommendation maps to one or more configuration values in
[`.env.example`](.env.example).

1. **Set `NODE_ENV=production`** in all non-development environments.
   This activates production-mode error-handler behavior (suppression
   of stack traces and detailed error messages) and may also affect
   the behavior of underlying libraries that read `NODE_ENV`.

2. **Use a strong `CORS_ORIGINS` allowlist.** Enumerate exact
   production origins (the explicit-allowlist mode documented in §5.1).
   Avoid the wildcard mode (`CORS_ORIGINS=*`) in production unless the
   service is an intentionally public read-only API. The application
   rejects the dangerous `CORS_ORIGINS=*` + `CORS_CREDENTIALS=true`
   combination at startup with a non-zero exit — see §5.2.
   Re-evaluate the allowlist whenever the front-end surface changes.

3. **Tune `RATE_LIMIT_WINDOW_MS` and `RATE_LIMIT_MAX`** to your
   traffic profile. Begin with the defaults (`900000` ms / `100`
   requests per client) and adjust based on observed legitimate
   traffic. Monitor 429 rates externally (proxy access logs, cloud
   monitoring) since observability backends are out of scope.

4. **Enable HTTPS in production** by setting `HTTPS_ENABLED=true` and
   pointing `HTTPS_KEY_PATH` / `HTTPS_CERT_PATH` at real, CA-signed
   certificates. Self-signed development certificates are appropriate
   only for local development.

5. **Set `FORCE_HTTPS=true` in production** so that any client that
   accidentally connects to the plain-HTTP listener is `301`-redirected
   to the HTTPS URL. Combined with the HSTS header from helmet, this
   produces a strong protocol-downgrade defense.

6. **Set `TRUST_PROXY=true` when behind a reverse proxy** (nginx, AWS
   ALB, CloudFront, GCP Cloud Load Balancer, etc.) so that `req.ip`
   reflects the original client IP and rate-limit accounting attributes
   requests correctly. **Do not** set this when the application is
   directly exposed to the internet — doing so allows rate-limit
   accounting to be spoofed via attacker-controlled `X-Forwarded-For`
   headers.

7. **Set `BODY_LIMIT` to the smallest value that supports legitimate
   payloads.** The default `10kb` is sufficient for typical small JSON
   payloads. Increase only as required by documented integrations;
   never raise this to accommodate exploratory or unbounded payloads.

8. **Rotate TLS certificates periodically.** Treat the
   `HTTPS_KEY_PATH` and `HTTPS_CERT_PATH` files as sensitive material;
   never commit `.key`, `.crt`, `.pem`, `.csr`, `.p12`, or `.pfx`
   files. The repository [`.gitignore`](.gitignore) enforces this
   exclusion. Automate rotation via your platform's certificate
   tooling (ACME, cloud-provider managed certs, internal PKI).

9. **Run multiple replicas only if you have an external rate-limit
   layer.** Because the in-memory store keeps rate-limit state per
   process, multi-replica deployments allow a client to make
   N × `RATE_LIMIT_MAX` requests per window. If global accuracy is
   required, rate-limit at the upstream proxy or introduce a
   distributed store (out of scope here).

10. **Restrict the bind host** (`HOST`, `HTTPS_HOST`) to the minimum
    necessary interface. The defaults of `127.0.0.1` (loopback) match
    the original fixture's posture. Bind to a routable interface only
    when the application is intended to be reachable externally, and
    pair such bindings with a reverse proxy and `TRUST_PROXY=true`.

---

## 13. Reporting Vulnerabilities

This repository is a test fixture for the Backprop integration
platform and does not maintain a published vulnerability-disclosure
channel of its own. Operators or researchers who discover a security
concern should:

1. **Avoid public disclosure** until a fix is available, in keeping
   with responsible-disclosure norms.
2. **Report the concern to the repository owner** via the project's
   standard contact channel (for example, the repository's issue
   tracker marked as a security advisory, or direct contact with the
   maintainer listed in `package.json`).
3. **Include reproduction details** sufficient to validate and
   remediate the issue: affected version, configuration, request
   sequence, observed behavior, and expected behavior.

Vulnerability reports that target out-of-scope concerns (see §11.2)
will be acknowledged but may be redirected to the appropriate
external infrastructure (reverse proxy, identity provider,
observability stack) rather than resolved within this codebase.

---

## See Also

- [`.env.example`](.env.example) — the canonical configuration
  template with all 15 environment variables.
- [`README.md`](README.md) — operator-facing quick-start, run
  commands (HTTP and HTTPS), and test invocation.
- [`certs/README.md`](certs/README.md) — TLS dev-certificate
  generation guide and production cert-supply expectations.
- [`.gitignore`](.gitignore) — enforces exclusion of `.env`, TLS
  material, `node_modules/`, and other transient artifacts from
  version control.
- [`blitzy/documentation/Technical Specifications.md`](blitzy/documentation/Technical%20Specifications.md)
  — the prior technical specification, preserved unchanged as a
  historical record. The constraint declarations at §2.4.1 and
  §5.3.6 and the "Not Applicable" security-architecture declaration
  at §6.4 are **superseded** for this work order by the current
  document. The cited section markers are notional citations
  consistent with that document's own internal notional-citation
  convention — see the disclaimer in Section 1 "Supersession Notice"
  above for the mapping to the document's physical `0.x` AAP
  sections.
