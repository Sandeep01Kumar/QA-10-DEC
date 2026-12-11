# Technical Specification

# 0. Agent Action Plan

## 0.1 Intent Clarification

### 0.1.1 Core Objective

Based on the provided requirements, the Blitzy platform understands that the objective is to **transform the `hao-backprop-test` repository from a deliberately minimal, zero-dependency, raw-Node.js HTTP fixture (a single 14-line `server.js` that returns `Hello, World!\n` to every request on `127.0.0.1:3000`) into a security-hardened, Express-based HTTP application** that implements seven explicit security capabilities while preserving the canonical `Hello, World!` response semantics on `GET /` for backwards compatibility with the Backprop integration test fixture's existing consumers documented in `[tech-spec:§3.4.2]`.

The user's verbatim work order is:

> "Implement security headers, input validation, rate limiting, and HTTPS support. Update dependencies, add helmet.js for security middleware, and configure proper CORS policies."

This work order enumerates seven discrete requirements, each restated below with enhanced technical precision:

- **Requirement R-1 — Security headers**: Apply a curated suite of HTTP response security headers (Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, X-DNS-Prefetch-Control, Cross-Origin-Resource-Policy, Origin-Agent-Cluster, and the removal of `X-Powered-By`) to every HTTP response — including error responses — emitted by the application.
- **Requirement R-2 — Input validation**: Establish a request-validation pipeline that inspects, sanitizes, and rejects malformed `req.body`, `req.query`, `req.params`, and `req.headers` values for any route that accepts client-supplied data, returning HTTP 400 with structured validation-error details when validation fails.
- **Requirement R-3 — Rate limiting**: Apply a configurable, per-client request-rate cap that returns HTTP 429 (Too Many Requests) when exceeded, emitting RFC-draft standard rate-limit response headers (`RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`).
- **Requirement R-4 — HTTPS support**: Provision a TLS-terminating HTTPS listener that can run alongside (or in place of) the plain-HTTP listener, with certificate paths supplied via environment variables and dev-cert generation guidance documented for the operator.
- **Requirement R-5 — Update dependencies**: Introduce the npm packages required to implement R-1, R-2, R-3, R-6, and R-7 (`express`, `helmet`, `cors`, `express-rate-limit`, `express-validator`, `dotenv`) at pinned, current-stable major versions compatible with Node.js v20.x.
- **Requirement R-6 — Add helmet.js**: Adopt `helmet` as the canonical security-headers middleware (the concrete realization of R-1).
- **Requirement R-7 — Configure proper CORS policies**: Apply a CORS middleware that allows-list origins from configuration, restricts permitted methods and headers, opts in or out of credential transmission, and handles preflight (`OPTIONS`) requests deterministically.

### 0.1.2 Task Categorization

- **Primary task type**: Security enhancement
- **Secondary aspects**: Dependency management; architectural refactor (raw `http` module → Express middleware chain); configuration management (NO-CONFIG → `dotenv`-based env config); quality and testing infrastructure (no tests → smoke tests for new security middleware)
- **Scope classification**: Cross-cutting change AND infrastructure change — every root source file (`server.js`, `package.json`, `package-lock.json`, `README.md`) is touched; new `src/`, `tests/`, and `certs/` directories are introduced; a TLS-terminating HTTPS listener is added; an env-based configuration surface is established.

### 0.1.3 Special Instructions and Constraints

- **CRITICAL directive — preserve canonical response**: The 14-byte `Hello, World!\n` body with `Content-Type: text/plain` and HTTP status `200` MUST continue to be the response to `GET /` on the default plain-HTTP listener. This preserves backward compatibility with the inbound contract recorded in `[tech-spec:§3.4.2]` for the Backprop integration platform, which is the system's documented external consumer.
- **CRITICAL directive — preserve loopback default**: The plain-HTTP listener MUST default to binding `127.0.0.1` (loopback) — matching the original LOOPBACK constraint default — so that the security-hardened build remains drop-in compatible with existing operator workflows. The host is operator-overridable via the `HOST` environment variable.
- **Methodological requirement**: Follow industry-standard Express middleware ordering (helmet → cors → body parsers with size limit → rate-limit → routes → error handler) so that security headers apply to all responses and rate-limit decisions short-circuit route logic.
- **Web search requirements documented**: Best-practice references were consulted for `helmet` v8.x, `express-rate-limit` v7.x (RFC-draft `RateLimit-*` headers), `cors` v2.8.5, `express-validator` v7.x, and `dotenv` v16.x configuration loading. Findings are captured in §0.2.2.

### 0.1.4 Technical Interpretation

These seven requirements translate into the following technical implementation strategy:

- **To achieve security headers (R-1, R-6)**, install `helmet@^8.1.0` and apply it as the first middleware in the Express chain in `src/middleware/security.js` so that every response — including 4xx and 5xx errors — carries the canonical security-header suite. Additionally call `app.disable('x-powered-by')` in `src/app.js` for defense in depth.
- **To achieve input validation (R-2)**, install `express-validator@^7.2.1` and create reusable validation chains in `src/middleware/validation.js`. Introduce one example validated route (`POST /echo`) demonstrating the validation pipeline against `req.body.message`; the canonical `GET /` route remains validation-free because its handler accepts no input.
- **To achieve rate limiting (R-3)**, install `express-rate-limit@^7.5.0` and configure it with `windowMs` and `max` sourced from environment variables, with `standardHeaders: true` and `legacyHeaders: false` so that RFC-draft `RateLimit-*` headers are emitted and legacy `X-RateLimit-*` headers are suppressed.
- **To achieve HTTPS support (R-4)**, refactor `server.js` to load TLS key and certificate files from paths in `process.env.HTTPS_KEY_PATH` and `process.env.HTTPS_CERT_PATH`, construct an `https.createServer(tlsOptions, app)` listener on the configured `HTTPS_PORT` (default `3443`), and run it alongside the existing plain-HTTP listener. Both listeners share the same Express app instance for behavioral parity. `certs/README.md` documents dev-cert generation via `openssl`.
- **To achieve dependency updates (R-5)**, modify `package.json` to declare the six new runtime dependencies with caret version ranges (`^4.21.2`, `^8.1.0`, `^2.8.5`, `^7.5.0`, `^7.2.1`, `^16.4.7`), correct the broken `main: "index.js"` entry to `main: "server.js"`, align the package `name` with the repository folder name (`hao-backprop-test`), and pin Node.js engines to `>=20.0.0 <21.0.0`. Regenerate `package-lock.json` via `npm install`.
- **To achieve helmet.js adoption (R-6)**, see R-1 above — `helmet` IS the realization of the security-headers requirement.
- **To achieve proper CORS configuration (R-7)**, install `cors@^2.8.5` and configure it in `src/middleware/security.js` with `origin` parsed from the comma-separated `CORS_ORIGINS` environment variable (defaulting to `http://localhost:3000` for dev), explicit `methods` and `allowedHeaders` allowlists, and `credentials` from the `CORS_CREDENTIALS` env var.

### 0.1.5 Authorized Scope Expansion

The Blitzy platform notes that the user's prompt **explicitly authorizes a scope expansion** that supersedes the four governing constraints and five Architectural Decision Records previously declared in the tech specification at `[tech-spec:§2.4.1]` and `[tech-spec:§5.3.6]`:

| Prior Constraint / ADR | Original Disposition | Supersession Under This Work Order |
|------------------------|----------------------|-------------------------------------|
| **C-001** — Zero external npm dependencies | `dependencies` and `devDependencies` blocks must remain empty | Six runtime dependencies will be added: `express`, `helmet`, `cors`, `express-rate-limit`, `express-validator`, `dotenv` |
| **FROZEN** — Four root source files byte-for-byte immutable | `README.md`, `server.js`, `package.json`, `package-lock.json` may not change | All four files will be modified or regenerated; the README "Do not touch!" directive is rescinded for this work order |
| **LOOPBACK** — `127.0.0.1`-only binding | Listener bound to loopback only via hardcoded literal | Loopback remains the **default** for backward compatibility; production operators may override `HOST` via env var |
| **NO-CONFIG** — No environment variables, no `.env` files | `process.env` never referenced; hostname/port as JS literals | A `.env` file is introduced via `dotenv`; 15 configuration keys with safe defaults |
| **ADR-001** — Single-file monolithic implementation | All 14 lines in one `server.js` | Multi-file modular layout under `src/` (app, config, middleware/*, routes) |
| **ADR-002** — Zero external dependencies | Empty deps blocks | Six runtime dependencies declared |
| **ADR-003** — Loopback-only binding | Hardcoded `'127.0.0.1'` literal | Loopback remains default; configurable via `HOST` env var |
| **ADR-004** — No external configuration | `process.env` never read | `dotenv`-loaded env vars drive ports, CORS origins, rate-limit thresholds, HTTPS cert paths |
| **ADR-005** — No application-level error handling | No `try/catch`; no error-event listeners | Express error-handler middleware introduced; HTTPS startup failures (file-read errors) handled with fail-fast semantics |

The user's prompt is the authoritative work order for this change request. The README `Do not touch!` directive and the four governing constraints (C-001, FROZEN, LOOPBACK, NO-CONFIG) are explicitly rescinded for the scope of this implementation. The original tech specification at `blitzy/documentation/Technical Specifications.md` is preserved unchanged as a historical record of the prior architectural posture; this Agent Action Plan supersedes its constraint declarations for the new scope.


## 0.2 Repository Scope Discovery

### 0.2.1 Comprehensive File Analysis

The Blitzy platform conducted an exhaustive inventory of the repository surface. The complete state of the repository is enumerated below; every existing file and folder is accounted for, and every directory required by this work order that does not yet exist is explicitly identified as a CREATE target in §0.4.

#### Existing Root-Level Files (all four currently FROZEN; all four to be modified or regenerated)

| Path | Lines | Current Role | Disposition |
|------|-------|---------------|--------------|
| `README.md` | 2 | Project description plus `Do not touch!` directive [`README.md:L2`] | UPDATE — rewrite to document the new security posture, run commands (HTTP + HTTPS), and supersession notice |
| `package.json` | 11 | Manifest declaring `name: "hello_world"`, `version: "1.0.0"`, `main: "index.js"` (broken — actual entry is `server.js`), zero dependencies, `test` script returns exit 1 [`package.json:L2-L10`] | UPDATE — add 6 runtime deps, fix `main`, align `name`, bump `version`, add `engines`, update `test` script |
| `package-lock.json` | 13 | `lockfileVersion: 3` lock with only the root project entry; no resolved third-party packages [`package-lock.json:§packages`] | REGENERATE — produced automatically by `npm install` after `package.json` update |
| `server.js` | 14 | Raw-`http`-module server binding to hardcoded `127.0.0.1:3000`, returning `Hello, World!\n` to every request via a method/path-agnostic handler [`server.js:L1-L14`] | UPDATE — refactor into an Express bootstrap that starts HTTP and HTTPS listeners using the factory in `src/app.js` |

#### Existing Documentation Folders (NOT modified — preserved as historical records)

| Path | Role | Disposition |
|------|------|--------------|
| `docs/visual-audit-report.md` | Baseline visual audit documenting Zero-State route inventory and the five Blocker-severity findings (VAF-001..VAF-005) | REFERENCE — preserve unchanged; cited as historical baseline |
| `blitzy/documentation/Project Guide.md` | Audit-driven project guide framing the original frozen-fixture posture | REFERENCE — preserve unchanged; historical context |
| `blitzy/documentation/Technical Specifications.md` | Prior technical specification declaring C-001/FROZEN/LOOPBACK/NO-CONFIG constraints and ADR-001..ADR-005 [`blitzy/documentation/Technical Specifications.md:§2.4.1, §5.3.6`] | REFERENCE — preserve unchanged; superseded for new scope by this Agent Action Plan |

#### Required Directories and Files Not Yet Present (all CREATE targets)

| Path Pattern | Role |
|--------------|------|
| `src/app.js` | Express application factory |
| `src/config/index.js` | Environment-driven configuration loader |
| `src/middleware/security.js` | `helmet` + `cors` + body parsers + `express-rate-limit` composition |
| `src/middleware/validation.js` | `express-validator` reusable chains and error handler |
| `src/middleware/errorHandler.js` | Express error-handler middleware (4-arg) |
| `src/routes/index.js` | Route registry: canonical `GET /` plus example validated `POST /echo` |
| `tests/security.test.js` | Smoke tests for helmet headers, CORS preflight, rate-limit 429, `X-Powered-By` absence |
| `tests/routes.test.js` | Backward-compatibility test for canonical `GET /` and validator coverage for `POST /echo` |
| `certs/README.md` | Dev-cert generation guidance via `openssl` |
| `.env.example` | Documented configuration template (15 keys with safe defaults) |
| `.gitignore` | Excludes `node_modules/`, `.env`, `certs/*.key`, `certs/*.crt`, `certs/*.pem`, `coverage/` |
| `SECURITY.md` | Security-posture documentation for the new build (headers applied, rate-limit policy, CORS posture, HTTPS provisioning, env var reference) |

### 0.2.2 Web Search Research Conducted

The Blitzy platform consulted current best-practice references for each proposed middleware library to pin version selectors and verify recommended configuration shapes:

- **`helmet@^8.1.0`** — Current major; default suite includes Content-Security-Policy (with a sensible default policy), Strict-Transport-Security, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, X-DNS-Prefetch-Control, X-Download-Options, X-Permitted-Cross-Domain-Policies, Cross-Origin-Resource-Policy, Origin-Agent-Cluster, and removal of `X-Powered-By`. Best practice: register helmet as the first middleware so its headers apply to all responses including error responses.
- **`express-rate-limit@^7.5.0`** — Current major; v7 emits RFC-draft `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` headers when `standardHeaders: true` is configured, and suppresses legacy `X-RateLimit-*` headers when `legacyHeaders: false`. Defaults to an in-memory store; Redis/Memcached adapters are available as separate packages but are out of scope for this work order.
- **`cors@^2.8.5`** — Long-stable canonical Express CORS middleware; supports `origin` as string, array, function, or RegExp; supports explicit `methods`, `allowedHeaders`, `exposedHeaders`, `credentials`, and `maxAge` options; preflight (`OPTIONS`) handling is automatic.
- **`express-validator@^7.2.1`** — Current major and peer of `express@^4`; provides chainable validation/sanitization (`body()`, `query()`, `param()`, `header()`, `check()`) and `validationResult(req)` for error aggregation; best practice: separate validation chains from route handlers, and centralize the validation-result inspection in a small middleware helper.
- **`dotenv@^16.4.7`** — Current stable; loaded as early as possible (typically before any other configuration consumer) via `require('dotenv').config()`; idempotent on repeat calls.
- **`express@^4.21.2`** — Selected as the framework substrate because every other proposed middleware library is either an Express middleware (helmet, cors, express-rate-limit, express-validator) or integrates idiomatically with Express. Express 5 is also stable, but Express 4 is the most battle-tested choice with the broadest ecosystem compatibility.

### 0.2.3 Existing Infrastructure Assessment

| Aspect | Current State (per `[tech-spec:§3.1]`, `[tech-spec:§3.6]`) | Assessment |
|--------|-------------------------------------------------------------|--------------|
| Runtime | Node.js v20.x (validated v20.20.2) | Supported by all six proposed packages |
| Module system | CommonJS | Retained; all six packages publish CJS entry points |
| Package manager | npm 10.x or 11.x | Used to install new deps and regenerate `package-lock.json` |
| Build step | None | Retained — proposed packages run directly under Node.js without transpilation |
| Transpilation | None | Retained — plain JavaScript throughout |
| TypeScript | Not used | Retained — not requested by the work order |
| Testing infrastructure | None (placeholder `npm test` exits with code 1 per `[tech-spec:§3.6.6]`) | New `tests/` directory created using Node.js built-in `node:test` runner — no additional test-framework dependency required |
| CI/CD | None (per `[tech-spec:§3.6.5]`) | Out of scope for this work order; not introduced |
| Containerization | None (per `[tech-spec:§3.6.3]`) | Out of scope for this work order; not introduced |
| Lockfile format | `lockfileVersion: 3` (npm 7+) | Compatible with current npm 10.x/11.x |
| Git LFS | Required by environment per `[tech-spec:§3.6.1]` | Unaffected; this work order touches no LFS-tracked assets |


## 0.3 Implementation Design

### 0.3.1 Technical Approach

The implementation adopts a **layered, factory-based Express application** that is bootstrapped from a thin `server.js` entry point. The seven user requirements decompose into the following actions:

- **Achieve R-1 (security headers) and R-6 (helmet adoption)** by registering `helmet()` as the first middleware in the Express chain, supplemented by `app.disable('x-powered-by')` for defense in depth.
- **Achieve R-2 (input validation)** by exposing reusable `express-validator` chains and a centralized `handleValidationErrors` helper, applied per-route to any handler that accepts client-supplied data.
- **Achieve R-3 (rate limiting)** by registering `express-rate-limit` after body parsing but before route handlers, configured with `windowMs` and `max` from env vars and emitting RFC-draft standard `RateLimit-*` headers.
- **Achieve R-4 (HTTPS support)** by adding an `https.createServer(tlsOptions, app)` listener alongside the plain-HTTP listener, with TLS key/cert paths driven by `HTTPS_KEY_PATH` and `HTTPS_CERT_PATH` env vars and dev-cert generation documented in `certs/README.md`.
- **Achieve R-5 (dependency updates)** by declaring the six new runtime dependencies in `package.json` with caret version ranges and regenerating `package-lock.json` via `npm install`.
- **Achieve R-7 (CORS configuration)** by registering `cors()` after `helmet()` with `origin`, `methods`, `allowedHeaders`, and `credentials` driven by env vars.

### 0.3.2 Logical Implementation Flow

The implementation follows a `foundation → integration → quality` progression (this is a logical ordering, not a temporal schedule):

- **First, establish the configuration and module foundation** by creating `src/config/index.js` (which calls `require('dotenv').config()` and exports a frozen config object built from `process.env`), the `.env.example` template, the `.gitignore` (to keep `.env` and TLS material out of version control), and the empty `src/app.js`, `src/middleware/`, and `src/routes/` skeletons.
- **Next, integrate the security middleware stack** by implementing `src/middleware/security.js` to compose helmet + cors + body parsers + rate-limit in the canonical order, implementing `src/middleware/validation.js` and `src/middleware/errorHandler.js`, and registering the chain in `src/app.js` via an exported `createApp(config)` factory. Implement `src/routes/index.js` with the canonical `GET /` route and the example validated `POST /echo` route, then mount the router in `src/app.js`.
- **Next, integrate the HTTPS upgrade path** by refactoring `server.js` to read `HTTPS_ENABLED`, conditionally read TLS material from disk, build the Express app via the factory, and start both `http.createServer(app)` and (when enabled) `https.createServer(tlsOptions, app)` listeners. Emit a readiness log line for each bound listener.
- **Finally, ensure quality** by adding `tests/security.test.js` and `tests/routes.test.js` (using the Node.js built-in `node:test` runner against the in-process Express app), authoring `SECURITY.md` and `certs/README.md`, and rewriting `README.md` to document the new run commands, environment variables, and supersession of the prior frozen-fixture posture.

### 0.3.3 Component Impact Analysis

#### Direct Modifications Required

- **`server.js`**: complete rewrite — from raw `http.createServer` to an Express bootstrap that creates HTTP and HTTPS listeners. The hardcoded literals on `[server.js:L3-L4]` are replaced with values from `src/config/index.js`. The universal request handler on `[server.js:L6-L10]` is migrated into a route handler in `src/routes/index.js`. The `console.log` readiness line on `[server.js:L13]` is extended to log readiness for each bound listener.
- **`package.json`**: six new runtime dependencies declared; `dependencies` block introduced; `main` corrected from `index.js` to `server.js`; `name` aligned from `hello_world` to `hao-backprop-test`; `version` bumped to `2.0.0` to signal the breaking architectural change; `engines` pinned to `>=20.0.0 <21.0.0`; `scripts.test` replaced with `node --test tests/`; `scripts.start` added as `node server.js`.
- **`package-lock.json`**: regenerated entirely by `npm install` from the updated `package.json`.
- **`README.md`**: rewritten from the 2-line `Do not touch!` directive to a documentation surface that explains the new security posture, lists supported environment variables, documents the dev-cert workflow, and notes that the `[blitzy/documentation/Technical Specifications.md:§2.4.1, §5.3.6]` constraint declarations are superseded for the new scope.

#### Indirect Impacts and Dependencies

- The "FROZEN" covenant from `[tech-spec:§2.4.5]` is rescinded for this work order.
- All five ADRs (ADR-001..ADR-005) from `[tech-spec:§5.3.6]` are superseded — see §0.1.5 for the full supersession table.
- The `[tech-spec:§6.4]` Security Architecture "Not Applicable" declaration is invalidated; this Agent Action Plan establishes the new security architecture.
- The `[tech-spec:§6.6]` Testing Strategy "Not Applicable" declaration is invalidated; smoke tests are now introduced under `tests/`.
- The `[tech-spec:§3.7.1]` Transport and Protocol declaration ("TLS / HTTPS — Not used") is invalidated; HTTPS support is now opt-in via the `HTTPS_ENABLED` env var.

#### New Components Introduced

- **Express application instance** (`src/app.js`) — factory that assembles middleware + routes; rationale: separates app construction from listener bootstrap so the same `app` can be exercised by tests without binding a port.
- **Configuration loader** (`src/config/index.js`) — single source of truth for env-driven settings; rationale: avoids scattered `process.env` access and produces a frozen, validated config object.
- **Security middleware composer** (`src/middleware/security.js`) — centralizes helmet + cors + body parsers + rate-limit; rationale: enforces canonical ordering and makes the security posture auditable in one file.
- **Validation middleware** (`src/middleware/validation.js`) — reusable `express-validator` chains and a shared `handleValidationErrors` helper; rationale: keeps route handlers thin and validation rules unit-testable.
- **Error handler** (`src/middleware/errorHandler.js`) — Express 4-arg error middleware; rationale: produces consistent JSON error bodies and suppresses stack-trace leakage in production.
- **Route registry** (`src/routes/index.js`) — preserves the canonical `Hello, World!` response and demonstrates validation via `POST /echo`; rationale: backward compatibility for `GET /` while exemplifying the validation pipeline.
- **Test suite** (`tests/`) — `node:test`-based smoke tests; rationale: provides verifiable evidence that the security middleware functions as intended without introducing extra dev dependencies.
- **Certificate provisioning surface** (`certs/`) — directory containing only `README.md` (cert material itself is gitignored); rationale: documents the dev-cert workflow and the production cert-supply expectation.

#### User Interface Design

Not applicable — the work order specifies no UI changes. The Blitzy platform notes that `[tech-spec:§7]` already establishes the project's zero-UI state and that no UI artifacts are introduced by the security-stack additions. The canonical `GET /` response remains `text/plain "Hello, World!\n"`, which is not rendered as HTML.

### 0.3.4 Middleware Ordering Rationale

The Express middleware chain is composed in the following canonical order. Each step's position is load-bearing — reordering produces measurable correctness regressions:

```mermaid
flowchart LR
    Req[HTTP Request] --> Helmet[helmet]
    Helmet --> CORS[cors]
    CORS --> JsonBody[express.json size limit]
    JsonBody --> UrlEncoded[express.urlencoded size limit]
    UrlEncoded --> RateLimit[express-rate-limit]
    RateLimit --> Routes[Routes router]
    Routes --> Validator[validation chains]
    Validator --> Handler[route handler]
    Handler --> ErrHandler[errorHandler]
    Routes -.thrown.-> ErrHandler
    ErrHandler --> Resp[HTTP Response]
```

| Order | Middleware | Rationale |
|-------|------------|-----------|
| 1 | `helmet()` | Security headers must apply to **every** response, including 4xx/5xx errors and 429 rate-limit rejections. Placing helmet first guarantees coverage regardless of downstream short-circuiting. |
| 2 | `cors()` | CORS preflight (`OPTIONS`) responses must short-circuit before body parsing or rate-limit accounting. |
| 3 | `express.json({ limit: bodyLimit })` | Required before validators can read `req.body`; the `limit` option mitigates DoS via oversized payloads. |
| 4 | `express.urlencoded({ extended: false, limit: bodyLimit })` | Same DoS mitigation for form-encoded payloads; `extended: false` uses the safer `querystring` parser. |
| 5 | `express-rate-limit` | Placed after body parsing so per-request accounting reflects parsed requests; placed before route handlers so 429 short-circuits route logic; `standardHeaders: true` emits RFC-draft `RateLimit-*` headers. |
| 6 | Routes router | Actual request handlers (per-route validation chains run as part of the router stack). |
| 7 | `errorHandler` | Must be the **last** middleware and must have the 4-argument signature `(err, req, res, next)` to be recognized by Express as an error handler. |

### 0.3.5 HTTPS Provisioning Approach

- **Development**: `certs/README.md` documents the dev-cert generation command:

  `openssl req -x509 -newkey rsa:4096 -nodes -keyout certs/server.key -out certs/server.crt -days 365 -subj "/CN=localhost"`

  The resulting `certs/server.key` and `certs/server.crt` are gitignored and never committed.
- **Production**: the operator supplies certificate paths via `HTTPS_KEY_PATH` and `HTTPS_CERT_PATH` env vars (or uses the dev defaults `./certs/server.key` and `./certs/server.crt`). The server reads them synchronously at startup via `fs.readFileSync`. If `HTTPS_ENABLED=true` and either file fails to load, `server.js` exits with a non-zero status and a descriptive error on stderr (fail-fast).
- **Listener parity**: both the HTTP and HTTPS listeners share the same Express `app` instance via `http.createServer(app)` and `https.createServer(tlsOptions, app)`. This guarantees identical middleware behavior and identical route semantics across both transports.
- **Optional HTTP→HTTPS redirect**: when `FORCE_HTTPS=true`, the HTTP listener performs a `301` redirect to the HTTPS URL for any non-secure request. The redirect middleware is registered early in the chain (after helmet, before cors) and reads `req.secure` to decide whether to redirect. Default is `false` to preserve plain-HTTP backward compatibility on port `3000`.

### 0.3.6 Configuration Schema

The `.env.example` file enumerates 15 supported keys with safe defaults. The Blitzy platform notes that all values have defaults sufficient for local development; production deployments are expected to override at minimum `CORS_ORIGINS`, `HTTPS_ENABLED`, `HTTPS_KEY_PATH`, `HTTPS_CERT_PATH`, and `NODE_ENV`.

| Env Var | Default | Purpose |
|---------|---------|---------|
| `NODE_ENV` | `development` | Selects error-handler verbosity (production suppresses stack traces) |
| `HOST` | `127.0.0.1` | Plain-HTTP listener bind host; preserves loopback default for backward compatibility |
| `PORT` | `3000` | Plain-HTTP listener bind port; preserves prior default |
| `HTTPS_ENABLED` | `false` | When `true`, also start an HTTPS listener |
| `HTTPS_HOST` | `127.0.0.1` | HTTPS listener bind host |
| `HTTPS_PORT` | `3443` | HTTPS listener bind port |
| `HTTPS_KEY_PATH` | `./certs/server.key` | TLS private-key path |
| `HTTPS_CERT_PATH` | `./certs/server.crt` | TLS certificate path |
| `FORCE_HTTPS` | `false` | When `true`, the HTTP listener `301`-redirects to the HTTPS URL |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated allowed origins |
| `CORS_CREDENTIALS` | `false` | Whether to set `Access-Control-Allow-Credentials: true` |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Rate-limit window in milliseconds (15 minutes) |
| `RATE_LIMIT_MAX` | `100` | Max requests per window per client |
| `BODY_LIMIT` | `10kb` | Maximum request body size for JSON and urlencoded parsers |
| `TRUST_PROXY` | `false` | Whether Express should trust `X-Forwarded-*` headers (set `true` only behind a reverse proxy) |

### 0.3.7 Testing Approach

- **Test runner**: Node.js built-in `node:test` (available in Node.js v20.x). No additional dev dependency is required.
- **Test invocation**: `node --test tests/` — invoked via the `npm test` script.
- **Application surface under test**: tests import `createApp` from `../src/app` and bind it to an ephemeral port via `http.createServer(app).listen(0)`. After the test asserts, the listener is closed. This avoids reliance on a fixed port and avoids interference between tests.
- **`tests/security.test.js` covers**:
  - Presence of canonical helmet headers (e.g., `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Strict-Transport-Security`)
  - Absence of `X-Powered-By` header
  - CORS preflight (`OPTIONS`) returning `Access-Control-Allow-Origin` and `Access-Control-Allow-Methods`
  - Rate-limit returning `429` after the configured threshold (the test uses a low `max` value via env override and a separate app instance)
- **`tests/routes.test.js` covers**:
  - **Backward-compatibility test**: `GET /` returns `200`, `Content-Type: text/plain`, body `Hello, World!\n` (14 bytes)
  - `POST /echo` with valid body returns `200` and an echoed payload
  - `POST /echo` with missing or oversized body returns `400` with structured validation errors
  - Unknown route returns `404` with a JSON error body

### 0.3.8 Critical Implementation Details

- **Defense-in-depth for `X-Powered-By`**: helmet removes it by default, but `src/app.js` ALSO calls `app.disable('x-powered-by')` in case helmet is later reconfigured.
- **`standardHeaders` and `legacyHeaders` in `express-rate-limit`**: explicitly set `standardHeaders: true` and `legacyHeaders: false` to emit only the RFC-draft `RateLimit-*` headers and avoid leaking the legacy `X-RateLimit-*` headers that some scanners flag.
- **Error-handler verbosity**: in `development`, errors include `err.stack` in the JSON response body to aid debugging; in `production`, 5xx responses return a generic `{ "error": "Internal Server Error" }` to prevent information disclosure.
- **404 handler**: a final non-error middleware after the routes catches unmatched requests and returns `404` with `{ "error": "Not Found" }`. This sits before the error handler.
- **`trust proxy` posture**: defaults to `false`; if the operator sets `TRUST_PROXY=true`, `app.set('trust proxy', 1)` is applied so `req.ip` reflects the forwarded client address and rate-limit accounting attributes requests correctly behind a reverse proxy.
- **Body-parser size limit**: `10kb` default — sufficient for typical small JSON payloads while mitigating DoS via oversized requests; oversized requests result in a `413 Payload Too Large` produced by Express body-parser, which the error handler converts to a structured JSON response.
- **CORS origin validation**: when `CORS_ORIGINS` is parsed, each entry is trimmed; the resulting array is passed as `origin` to `cors()`. If `CORS_ORIGINS` contains the literal `*`, the `cors()` middleware treats it as wildcard; however, the AAP explicitly recommends against `*` in production when `CORS_CREDENTIALS=true` (the `cors` library will reject that combination).
- **Graceful shutdown**: `server.js` registers `SIGTERM` and `SIGINT` handlers that call `server.close()` on each bound listener, allowing in-flight requests to drain before the process exits.


## 0.4 File Transformation Mapping

### 0.4.1 File-by-File Execution Plan

The table below maps **every file** to be created, updated, regenerated, or referenced. The target file is listed first, followed by the transformation mode, the source/reference file, and the purpose. No file is left as "pending" or "to be discovered" — the inventory is exhaustive.

**Transformation Mode Legend**

- **CREATE** — Create a new file
- **UPDATE** — Modify an existing file
- **REGENERATE** — Produced automatically by tooling (`npm install`)
- **DELETE** — Remove an obsolete file (none in this work order)
- **REFERENCE** — Use as an example or historical record; do not modify

| Target File | Transformation | Source/Reference | Purpose / Changes |
|-------------|----------------|------------------|-------------------|
| `server.js` | UPDATE | `server.js` (existing) | Refactor from raw `http.createServer` to Express bootstrap. Load `dotenv` first; import `createApp` from `./src/app`; import `config` from `./src/config`; create HTTP listener via `http.createServer(app)`; if `config.https.enabled`, read TLS material via `fs.readFileSync` and create HTTPS listener via `https.createServer(tlsOptions, app)`; emit one `console.log` readiness line per bound listener; register `SIGTERM`/`SIGINT` handlers for graceful shutdown |
| `src/app.js` | CREATE | `src/middleware/security.js` (own creation) | Export `createApp(config)` factory. Inside: `const app = express(); app.disable('x-powered-by'); applySecurity(app, config); app.use(routes); app.use(notFoundHandler); app.use(errorHandler); return app;` |
| `src/config/index.js` | CREATE | `.env.example` (own creation) | Call `require('dotenv').config()`; build a config object from `process.env` with safe defaults for all 15 keys documented in §0.3.6; validate that when `https.enabled === true`, both `keyPath` and `certPath` are set; freeze and export the config object |
| `src/middleware/security.js` | CREATE | `[tech-spec:§6.4]` (superseded) | Export `applySecurity(app, config)` that registers `helmet()`, `cors({...})`, `express.json({ limit: config.bodyLimit })`, `express.urlencoded({ extended: false, limit: config.bodyLimit })`, and `rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false })` in canonical order |
| `src/middleware/validation.js` | CREATE | — | Export reusable `express-validator` chains (e.g., `echoValidator = [body('message').isString().trim().notEmpty().isLength({ max: 256 })]`) and the `handleValidationErrors(req, res, next)` helper that inspects `validationResult(req)` and returns `400` with `{ errors }` when invalid |
| `src/middleware/errorHandler.js` | CREATE | — | Export `errorHandler(err, req, res, next)` 4-arg middleware. Determine status from `err.statusCode || 500`; set `Content-Type: application/json`; in `development` include `err.stack`; in `production` send generic `{ error: 'Internal Server Error' }` for 5xx |
| `src/routes/index.js` | CREATE | `server.js` L6-L10 (REFERENCE for canonical response) | Export an `express.Router()` with: `GET /` setting `Content-Type: text/plain` and ending with body `'Hello, World!\n'` (preserves prior contract); `POST /echo` using `echoValidator` + `handleValidationErrors` then returning JSON `{ echoed: req.body.message }` |
| `.env.example` | CREATE | — | Documented template enumerating the 15 env vars from §0.3.6 with their defaults and one-line comments |
| `.gitignore` | CREATE | — | Patterns: `node_modules/`, `.env`, `.env.local`, `certs/*.key`, `certs/*.crt`, `certs/*.pem`, `coverage/`, `*.log` |
| `certs/README.md` | CREATE | — | Documents the `openssl req -x509 -newkey rsa:4096 -nodes -keyout certs/server.key -out certs/server.crt -days 365 -subj "/CN=localhost"` command and the expectation that production certs are operator-supplied |
| `tests/security.test.js` | CREATE | `src/app.js` (REFERENCE) | `node:test`-based smoke tests verifying helmet headers, absent `X-Powered-By`, CORS preflight response shape, and 429 after rate-limit threshold |
| `tests/routes.test.js` | CREATE | `src/app.js` (REFERENCE) | Backward-compatibility test for canonical `GET /` (200 / text/plain / 14-byte body) plus `POST /echo` valid/invalid coverage plus `404` for unknown routes |
| `SECURITY.md` | CREATE | — | Documents the new security posture: headers applied, rate-limit policy, CORS posture, HTTPS provisioning, env var reference, threat model summary, and supersession notice relative to `[tech-spec:§6.4]` |
| `package.json` | UPDATE | `package.json` (existing) | Add `dependencies` block with six packages at pinned versions; correct `main` from `index.js` to `server.js`; rename `name` from `hello_world` to `hao-backprop-test`; bump `version` to `2.0.0`; add `engines.node` `>=20.0.0 <21.0.0`; add `scripts.start: "node server.js"`; replace `scripts.test` with `node --test tests/` |
| `package-lock.json` | REGENERATE | `package.json` (updated) | Produced by `npm install` after `package.json` update; will record resolved versions for all six new direct deps plus transitive deps |
| `README.md` | UPDATE | `README.md` (existing) | Rewrite the 2-line stub into a documentation surface covering: project purpose; run commands (HTTP via `node server.js`; HTTPS via `HTTPS_ENABLED=true node server.js`); env var reference (link to `.env.example`); dev-cert workflow (link to `certs/README.md`); security posture (link to `SECURITY.md`); supersession notice referencing `[blitzy/documentation/Technical Specifications.md:§2.4.1, §5.3.6]` |
| `docs/visual-audit-report.md` | REFERENCE | — | Preserve unchanged as historical record of the prior Zero-State UI surface |
| `blitzy/documentation/Project Guide.md` | REFERENCE | — | Preserve unchanged as historical context |
| `blitzy/documentation/Technical Specifications.md` | REFERENCE | — | Preserve unchanged; superseded by this AAP for the new scope |

### 0.4.2 New Files Detail

- **`src/app.js`** — Express application factory
  - Content type: source
  - Based on: not based on any prior file; created from scratch using Express factory pattern
  - Key exports: `createApp(config)` returning a configured `express()` instance
  - Imports: `express`, `./middleware/security`, `./middleware/errorHandler`, `./routes`

- **`src/config/index.js`** — Configuration loader
  - Content type: source
  - Based on: `.env.example` contract
  - Key exports: a frozen object `{ http, https, cors, rateLimit, bodyLimit, forceHttps, nodeEnv, trustProxy }`
  - Imports: `dotenv` (called once via `.config()`)

- **`src/middleware/security.js`** — Security middleware composer
  - Content type: source
  - Based on: canonical helmet → cors → body parsers → rate-limit ordering
  - Key exports: `applySecurity(app, config)` (registers middleware on the passed `app`)
  - Imports: `express`, `helmet`, `cors`, `express-rate-limit`

- **`src/middleware/validation.js`** — Validation helpers
  - Content type: source
  - Based on: `express-validator` chainable API
  - Key exports: `echoValidator` (array of validation chains), `handleValidationErrors` (middleware)
  - Imports: `express-validator` (`body`, `validationResult`)

- **`src/middleware/errorHandler.js`** — Error handler
  - Content type: source
  - Based on: Express 4-arg error-handler signature
  - Key exports: default-exported `(err, req, res, next) => void`
  - Imports: `./` `../config` for environment lookup (or accepts `nodeEnv` injected via closure)

- **`src/routes/index.js`** — Route registry
  - Content type: source
  - Based on: existing `[server.js:L6-L10]` as the REFERENCE for the canonical response body and content type
  - Key exports: an `express.Router()` instance with `GET /` and `POST /echo`
  - Imports: `express`, `./../middleware/validation`

- **`tests/security.test.js`** — Security smoke tests
  - Content type: test
  - Based on: `src/app.js` REFERENCE
  - Uses: `node:test`, `node:assert`, `node:http`, and the in-process `createApp` factory

- **`tests/routes.test.js`** — Route tests including backward-compatibility
  - Content type: test
  - Based on: `[server.js:L7-L9]` REFERENCE for canonical response signature
  - Uses: `node:test`, `node:assert`, `node:http`, `createApp` factory

- **`.env.example`** — Env template
  - Content type: configuration template
  - Based on: §0.3.6 configuration schema
  - 15 keys with safe defaults and one-line comments

- **`.gitignore`** — VCS ignore patterns
  - Content type: configuration
  - Based on: standard Node.js / TLS-cert ignore conventions

- **`certs/README.md`** — Dev-cert documentation
  - Content type: documentation
  - Based on: `openssl` dev-cert generation conventions

- **`SECURITY.md`** — Security posture documentation
  - Content type: documentation
  - Based on: §0.3 Implementation Design content; supersedes `[tech-spec:§6.4]` for the new scope

### 0.4.3 Files to Modify Detail

- **`server.js`** — full rewrite
  - Lines to remove: all 14 existing lines [`server.js:L1-L14`]
  - Content to add (logical structure, not line-by-line):
    - `require('dotenv').config()`
    - Imports: `http`, `https`, `fs`, `./src/app`, `./src/config`
    - `const app = createApp(config)`
    - `const httpServer = http.createServer(app).listen(config.http.port, config.http.host, () => console.log(\`HTTP listening on http://\${config.http.host}:\${config.http.port}/\`))`
    - `if (config.https.enabled) { const tlsOptions = { key: fs.readFileSync(config.https.keyPath), cert: fs.readFileSync(config.https.certPath) }; const httpsServer = https.createServer(tlsOptions, app).listen(config.https.port, config.https.host, () => console.log(\`HTTPS listening on https://\${config.https.host}:\${config.https.port}/\`)) }`
    - Graceful-shutdown handlers for `SIGTERM` and `SIGINT`

- **`package.json`** — additive and corrective edits
  - Sections to update:
    - `"name"`: from `"hello_world"` to `"hao-backprop-test"`
    - `"version"`: from `"1.0.0"` to `"2.0.0"`
    - `"description"`: to `"Backprop integration test fixture with security middleware"`
    - `"main"`: from `"index.js"` to `"server.js"`
    - `"scripts.start"`: add `"node server.js"`
    - `"scripts.test"`: replace placeholder with `"node --test tests/"`
    - `"engines"`: add `{ "node": ">=20.0.0 <21.0.0" }`
    - `"dependencies"`: add the six packages with pinned versions (see §0.6)

- **`README.md`** — full rewrite from 2 lines to a complete operator-facing document
  - Sections to add:
    - Title and one-sentence purpose
    - Run commands (HTTP-only and HTTPS-enabled)
    - Environment variable reference (link to `.env.example`)
    - Dev-cert workflow (link to `certs/README.md`)
    - Security posture (link to `SECURITY.md`)
    - Test invocation (`npm test`)
    - Backward-compatibility note: `GET /` on the plain-HTTP listener continues to return `Hello, World!\n` exactly as before
    - Supersession notice for `[blitzy/documentation/Technical Specifications.md:§2.4.1, §5.3.6]`
  - Content to remove: the `Do not touch!` directive on `[README.md:L2]`

### 0.4.4 Configuration and Documentation Updates

- **Configuration changes**:
  - `.env.example` (new): 15 keys, all with safe defaults, ready to copy to `.env` for local override
  - `package.json` `scripts` (modified): introduces `start` and replaces the placeholder `test`
  - `package.json` `engines` (new): pins Node.js v20.x
  - Impact: `npm install` now resolves a non-trivial dependency graph; `npm start` launches the secured server; `npm test` runs the smoke tests
- **Documentation updates**:
  - `README.md` rewritten to reflect new posture
  - `SECURITY.md` created to document the new security architecture in detail
  - `certs/README.md` created to document dev-cert provisioning
  - Cross-reference updates: `README.md` links to `SECURITY.md`, `certs/README.md`, and `.env.example`

### 0.4.5 Cross-File Dependencies

| Source File | Depends On | Why |
|-------------|------------|-----|
| `server.js` | `./src/app`, `./src/config`, `dotenv`, `http`, `https`, `fs` | Bootstrap entry point |
| `src/app.js` | `express`, `./middleware/security`, `./middleware/errorHandler`, `./routes` | Express factory |
| `src/config/index.js` | `dotenv`, `process.env` | Config materialization |
| `src/middleware/security.js` | `express`, `helmet`, `cors`, `express-rate-limit` | Security composition |
| `src/middleware/validation.js` | `express-validator` | Validation chains |
| `src/middleware/errorHandler.js` | `./../config` (or injected) | Error formatting policy |
| `src/routes/index.js` | `express`, `./../middleware/validation` | Route registry |
| `tests/security.test.js` | `node:test`, `node:assert`, `node:http`, `../src/app`, `../src/config` | Smoke tests |
| `tests/routes.test.js` | `node:test`, `node:assert`, `node:http`, `../src/app` | Route tests |
| `README.md` | `SECURITY.md`, `certs/README.md`, `.env.example` | Operator-facing references |


## 0.5 Scope Boundaries

### 0.5.1 Exhaustively In Scope

The Blitzy platform commits to producing the following file changes. Wildcard patterns are used where multiple files share a single transformation purpose.

- **Server bootstrap**:
  - `server.js` (UPDATE)

- **Source code (new `src/` tree)**:
  - `src/app.js` (CREATE)
  - `src/config/index.js` (CREATE)
  - `src/middleware/*.js` (CREATE — three files: `security.js`, `validation.js`, `errorHandler.js`)
  - `src/routes/*.js` (CREATE — `index.js`; additional route files may be added as needed)
  - `src/**/*.js` (CREATE — wildcard for any additional source files needed during implementation)

- **Configuration**:
  - `package.json` (UPDATE)
  - `package-lock.json` (REGENERATE via `npm install`)
  - `.env.example` (CREATE)
  - `.gitignore` (CREATE)

- **Documentation**:
  - `README.md` (UPDATE)
  - `SECURITY.md` (CREATE)
  - `certs/README.md` (CREATE)

- **Test scripts**:
  - `tests/security.test.js` (CREATE)
  - `tests/routes.test.js` (CREATE)
  - `tests/**/*.js` (CREATE — wildcard for additional test fixtures or helpers as needed)

### 0.5.2 Explicitly Out of Scope

The Blitzy platform will NOT modify, create, or introduce the following:

- **Historical documentation** — preserved unchanged as records of the prior state:
  - `docs/visual-audit-report.md`
  - `blitzy/documentation/Project Guide.md`
  - `blitzy/documentation/Technical Specifications.md`

- **Authentication / Authorization** — neither `passport`, `jsonwebtoken`, `oauth2-server`, `oidc-provider`, `casbin`, `accesscontrol`, `@casl/ability`, nor any user identity / session abstraction is in scope. No login, registration, password storage, OAuth flow, JWT issuance/validation, or RBAC/ABAC engine.

- **Distributed rate-limit stores** — only in-memory rate limiting (the `express-rate-limit` default store). Redis, Memcached, or other distributed stores are explicitly excluded.

- **Production certificate management automation** — only dev-cert generation guidance (`certs/README.md`) and operator-supplied path support (`HTTPS_KEY_PATH`, `HTTPS_CERT_PATH`). No Let's Encrypt / ACME automation, no Vault integration, no certificate rotation tooling.

- **Logging and observability backends** — only `console.log` (readiness lines) and `console.error` (development-mode error logging). No `pino`, `winston`, `bunyan`, OpenTelemetry SDK, Prometheus client, Datadog agent, or other observability tooling.

- **Distributed tracing** — no OpenTelemetry, no W3C trace-context propagation, no Jaeger/Zipkin/Tempo integration.

- **Containerization** — no `Dockerfile`, no `docker-compose.yml`, no Kubernetes manifests, no Helm charts.

- **CI/CD pipelines** — no `.github/workflows/*.yml`, no `.gitlab-ci.yml`, no `Jenkinsfile`, no `bitbucket-pipelines.yml`, no `circleci/config.yml`.

- **Persistence layer** — no database, no ORM, no migration tooling. No SQLite, PostgreSQL, MySQL, MongoDB, Redis (as a data store), Elasticsearch, or object storage.

- **Caching tier** — no in-memory or distributed cache beyond what is intrinsic to the runtime.

- **Message brokers** — no Kafka, RabbitMQ, SQS, NATS, Pub/Sub, Redis Streams, or BullMQ.

- **API documentation generators** — no Swagger UI, no OpenAPI generator, no Redoc.

- **TypeScript migration** — the codebase remains plain JavaScript on CommonJS.

- **Linting / formatting tooling** — no ESLint, no Prettier, no editorconfig.

- **Performance optimizations** beyond the bodyLimit and rate-limit configured in §0.3.6 — no clustering, no worker threads, no compression middleware, no HTTP/2 listener, no caching headers beyond what helmet sets.

- **Refactoring** of code paths unrelated to security — the work order is strictly additive for security plus the minimum architectural refactor required to host the middleware.

- **Future enhancements explicitly deferred**: API versioning, RBAC, audit logging, structured request-correlation IDs, request tracing, mTLS, alternative cert formats (PKCS#12), automatic cert rotation, ACME client integration, multi-tenant rate-limit keying, IP allowlisting/denylisting middleware, WAF integration.


## 0.6 Dependency Inventory

### 0.6.1 Key Packages

The table below enumerates every dependency this work order will introduce. All six are runtime (`dependencies`) packages; **no** devDependencies are introduced because testing uses the Node.js built-in `node:test` runner and built-in `node:http` client. All versions are pinned with caret (`^`) version selectors to allow non-breaking minor and patch updates while preventing accidental major-version jumps.

| Registry | Package Name | Version | Purpose |
|----------|--------------|---------|---------|
| npm | `express` | `^4.21.2` | HTTP application framework; substrate for all proposed middleware libraries (helmet, cors, express-rate-limit, express-validator are Express middleware) |
| npm | `helmet` | `^8.1.0` | Security-headers middleware: CSP, HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, X-DNS-Prefetch-Control, Cross-Origin-Resource-Policy, Origin-Agent-Cluster, X-Powered-By removal |
| npm | `cors` | `^2.8.5` | Express CORS middleware with configurable origin allowlist, methods, allowedHeaders, exposedHeaders, credentials, and maxAge; preflight (`OPTIONS`) handling |
| npm | `express-rate-limit` | `^7.5.0` | In-memory request rate limiting with `windowMs` and `max` configuration; emits RFC-draft `RateLimit-*` standard headers when `standardHeaders: true` |
| npm | `express-validator` | `^7.2.1` | Chainable validation and sanitization middleware (`body()`, `query()`, `param()`, `header()`) plus `validationResult()` aggregator; peer of `express@^4` |
| npm | `dotenv` | `^16.4.7` | Loads `.env` file contents into `process.env` for configuration externalization |

### 0.6.2 Dependency Updates

- **New dependencies to add**:
  - `express@^4.21.2` — required because every other proposed middleware library is an Express middleware
  - `helmet@^8.1.0` — direct realization of R-1 (security headers) and R-6 (add helmet.js)
  - `cors@^2.8.5` — direct realization of R-7 (configure proper CORS policies)
  - `express-rate-limit@^7.5.0` — direct realization of R-3 (rate limiting)
  - `express-validator@^7.2.1` — direct realization of R-2 (input validation)
  - `dotenv@^16.4.7` — required for `HTTPS_*`, `CORS_*`, `RATE_LIMIT_*`, and other env-driven settings introduced by R-4 and the implicit configuration requirement

- **Dependencies to update**: None — the project currently declares zero dependencies, so there is no existing package to bump.

- **Dependencies to remove**: None — there are no existing dependencies to remove.

- **Dev dependencies**: None — `node:test` (built-in to Node.js v20.x) and `node:http`/`node:assert` provide the entire test surface without external test frameworks.

### 0.6.3 Import / Reference Updates

The current `server.js` imports only the Node.js built-in `http` module on `[server.js:L1]`. After this work order, the following import statements will appear across the codebase:

- **`server.js`** (after refactor):
  - `require('dotenv').config()`
  - `const http = require('http')`
  - `const https = require('https')`
  - `const fs = require('fs')`
  - `const { createApp } = require('./src/app')`
  - `const config = require('./src/config')`

- **`src/app.js`**:
  - `const express = require('express')`
  - `const { applySecurity } = require('./middleware/security')`
  - `const errorHandler = require('./middleware/errorHandler')`
  - `const routes = require('./routes')`

- **`src/config/index.js`**:
  - `require('dotenv').config()`

- **`src/middleware/security.js`**:
  - `const express = require('express')`
  - `const helmet = require('helmet')`
  - `const cors = require('cors')`
  - `const rateLimit = require('express-rate-limit')`

- **`src/middleware/validation.js`**:
  - `const { body, validationResult } = require('express-validator')`

- **`src/routes/index.js`**:
  - `const express = require('express')`
  - `const { echoValidator, handleValidationErrors } = require('../middleware/validation')`

- **`tests/security.test.js`** and **`tests/routes.test.js`**:
  - `const test = require('node:test')`
  - `const assert = require('node:assert')`
  - `const http = require('node:http')`
  - `const { createApp } = require('../src/app')`

**Import transformation rules**:

- Old (in existing `server.js`): `const http = require('http');`
- New (in refactored `server.js`): adds five additional `require` statements as enumerated above
- Apply to: `server.js` (one-time refactor), plus the new `src/**/*.js` and `tests/**/*.js` files


## 0.7 Rules and Constraints

### 0.7.1 Task-Specific Rules

The Blitzy platform enforces the following rules across the implementation. These are derived from the user's prompt (explicit and implicit), the requirement to preserve backward compatibility, and industry-standard practice.

- **Preserve the canonical response on `GET /` over plain HTTP**: every request to `GET /` on the default plain-HTTP listener MUST return HTTP `200`, `Content-Type: text/plain`, and the exact 14-byte body `Hello, World!\n`. This is verified by a dedicated test in `tests/routes.test.js`.

- **Preserve loopback default for the plain-HTTP listener**: the default `HOST` value is `127.0.0.1`. Operators may override via the `HOST` env var; the binding is no longer hardcoded.

- **Apply security headers to all responses including errors**: helmet MUST be the first middleware in the chain so its headers apply to error responses, rate-limit rejections (429), and validation failures (400) — not only to successful responses.

- **Enforce industry-standard middleware order**: helmet → cors → body parsers (with size limit) → rate-limit → routes → error handler. Tests in `tests/security.test.js` verify this order produces the expected header coverage and the expected `429` short-circuit behavior.

- **Remove the `X-Powered-By` header**: both via helmet's default behavior AND via `app.disable('x-powered-by')` in `src/app.js` for defense in depth.

- **Use RFC-draft rate-limit headers, not the legacy `X-RateLimit-*` headers**: `express-rate-limit` is configured with `standardHeaders: true, legacyHeaders: false`.

- **Externalize configuration via `dotenv`**: all environment-specific values (ports, CORS origins, rate-limit thresholds, HTTPS cert paths, NODE_ENV) MUST be read from `process.env`. No production-critical values may be hardcoded.

- **Fail fast on HTTPS misconfiguration**: when `HTTPS_ENABLED=true`, `server.js` MUST exit with a non-zero status if either `HTTPS_KEY_PATH` or `HTTPS_CERT_PATH` cannot be read. Silent fall-through to HTTP-only is forbidden.

- **Do not leak stack traces in production**: the error handler MUST suppress `err.stack` from response bodies when `NODE_ENV === 'production'`, returning generic `{ "error": "Internal Server Error" }` for 5xx.

- **Use only the Node.js built-in `node:test` runner for tests**: no Jest, Mocha, Vitest, AVA, or Tap. No supertest or other HTTP-assertion library — use `node:http` directly.

- **Gitignore TLS material**: `certs/*.key`, `certs/*.crt`, and `certs/*.pem` MUST be excluded from version control. Only `certs/README.md` is committed.

- **Gitignore `.env`**: `.env` and `.env.local` MUST be excluded from version control. Only `.env.example` is committed.

- **Preserve historical documentation**: `docs/visual-audit-report.md`, `blitzy/documentation/Project Guide.md`, and `blitzy/documentation/Technical Specifications.md` MUST NOT be modified. They are preserved as records of the prior frozen-fixture state.

- **Document supersession explicitly**: the new `README.md` and `SECURITY.md` MUST reference `[blitzy/documentation/Technical Specifications.md:§2.4.1, §5.3.6]` and explain that the prior constraints (C-001, FROZEN, LOOPBACK, NO-CONFIG) and ADRs (ADR-001..ADR-005) are superseded for this work order's scope.

### 0.7.2 Compatibility Posture

- **Node.js runtime**: pinned to `>=20.0.0 <21.0.0` via `package.json` `engines.node`. All six proposed packages support Node.js v20.x.

- **Module system**: CommonJS retained throughout. No transition to ECMAScript Modules.

- **Backward compatibility for the canonical route**: `GET /` on the default plain-HTTP listener returns the byte-for-byte identical response (status, headers, body) as the original implementation, ensuring the Backprop integration platform's existing consumer contract from `[tech-spec:§3.4.2]` continues to be honored.

- **Default port and host**: plain HTTP continues to bind `127.0.0.1:3000` by default. Operators may opt into different bindings via env vars.

- **Default HTTPS posture**: opt-in (`HTTPS_ENABLED=false` by default). Existing operator workflows that only use plain HTTP are not disrupted.

- **Lockfile version**: `package-lock.json` will be regenerated with `lockfileVersion: 3` (npm 7+ format), matching the existing format on `[package-lock.json:L2]`.

### 0.7.3 Quality Gates

The Blitzy platform commits that the implementation must satisfy the following before being considered complete:

- **All tests in `tests/` pass** under `node --test tests/` on Node.js v20.x with `npm install` having completed cleanly from the new `package.json`.
- **The canonical `GET /` backward-compatibility test passes** (status `200`, `Content-Type: text/plain`, body exactly `Hello, World!\n`).
- **Helmet headers are present** on all routes under test, including 4xx and 5xx responses.
- **`X-Powered-By` is absent** from all responses.
- **Rate-limit returns `429`** after the configured threshold within a test-scoped configuration.
- **CORS preflight** returns the expected `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods`, and (when configured) `Access-Control-Allow-Credentials` headers.
- **`server.js` starts cleanly** with `HTTPS_ENABLED=false` and emits the expected readiness line.
- **`server.js` starts cleanly** with `HTTPS_ENABLED=true` when valid cert paths are supplied; fails fast otherwise.
- **`SECURITY.md`, `README.md`, `.env.example`, and `certs/README.md`** are present and reference each other consistently.


## 0.8 Special Instructions

### 0.8.1 Special Execution Instructions

- **No CI/CD configuration to author**: the work order does not request CI/CD, and the prior `[tech-spec:§3.6.5]` confirms no CI/CD configuration exists. The Blitzy platform will not create `.github/workflows/`, `.gitlab-ci.yml`, or equivalents.

- **No containerization to author**: per the same prior baseline, no `Dockerfile`, `docker-compose.yml`, or Kubernetes manifests will be created.

- **No deployment automation**: deployment remains a foreground `node server.js` invocation (or `npm start`); no PM2, systemd unit, or process supervisor configuration is in scope.

- **Use the Node.js built-in test runner**: tests are written for `node:test` (available in Node.js v20.x). Do not introduce Jest, Mocha, Vitest, AVA, Tap, or supertest as dev dependencies.

- **Use pinned caret versions**: every dependency entry in `package.json` uses caret (`^`) selectors so that `npm install` resolves the latest non-breaking minor/patch but does not jump majors.

- **Verify package version validity**: before authoring `package.json`, the agent must confirm that each pinned version (`express@^4.21.2`, `helmet@^8.1.0`, `cors@^2.8.5`, `express-rate-limit@^7.5.0`, `express-validator@^7.2.1`, `dotenv@^16.4.7`) is a published, valid release. If any version is not available, the agent must select the closest current stable release in the same major and document the substitution in the implementation summary.

- **Run `npm install` to regenerate `package-lock.json`**: the lockfile must be the product of an actual install against the new `package.json`, not hand-authored.

- **Preserve repository structure for historical artifacts**: do not relocate, rename, or modify `docs/`, `blitzy/`, or their contents.

- **Document the supersession**: every new top-level documentation file (`README.md`, `SECURITY.md`) must explicitly reference and acknowledge the supersession of the prior tech-spec constraints.

### 0.8.2 Constraints and Boundaries

- **Technical constraints**:
  - Node.js v20.x runtime
  - CommonJS module system (no ESM)
  - Plain JavaScript (no TypeScript)
  - No transpilation step
  - No build step beyond `npm install`
  - In-memory rate-limit store only (no Redis)
  - HTTPS material supplied via filesystem paths (no in-memory cert injection, no PKCS#12 archives)

- **Process constraints**:
  - The agent must not modify `docs/`, `blitzy/`, or any other historical documentation artifact
  - The agent must not introduce dependencies beyond the six listed in §0.6
  - The agent must not introduce devDependencies (tests use Node.js built-ins)
  - The agent must not add features beyond what the user explicitly requested plus the minimum implicit requirements documented in §0.1

- **Output constraints**:
  - The `.env` file itself MUST NOT be committed (only `.env.example`)
  - TLS material (`*.key`, `*.crt`, `*.pem`) MUST NOT be committed (only `certs/README.md`)
  - `node_modules/` MUST NOT be committed (gitignored)

- **Compatibility requirements**:
  - `GET /` on the plain-HTTP listener returns byte-for-byte the original response
  - Default `HOST` is `127.0.0.1`, default `PORT` is `3000`
  - The default plain-HTTP behavior matches the prior fixture from `[tech-spec:§3.4.2]`
  - Production operators can opt into HTTPS, broader CORS, and non-loopback binding via env vars without code changes


## 0.9 References

### 0.9.1 Files Examined

The Blitzy platform examined every existing file in the repository before authoring this Agent Action Plan. Each file is cited with a path-plus-locator inline citation per the citation discipline defined in the section prompt.

- `README.md` [`README.md:L1-L2`] — the 2-line stub containing the project name and the `Do not touch!` directive that the user's prompt now supersedes
- `package.json` [`package.json:L1-L11`] — the 11-line manifest declaring zero dependencies, the broken `main: "index.js"` reference, the `hello_world` package name (vs the `hao-backprop-test` folder name), and the placeholder `test` script
- `package-lock.json` [`package-lock.json:L1-L13`] — the `lockfileVersion: 3` lockfile with only the root project entry in `packages`
- `server.js` [`server.js:L1-L14`] — the 14-line raw-`http`-module server: `require('http')` on L1, hardcoded `'127.0.0.1'` on L3, hardcoded `3000` on L4, `http.createServer` on L6, universal handler on L6-L10, `server.listen` on L12, `console.log` readiness line on L13
- `docs/visual-audit-report.md` [`docs/visual-audit-report.md:§Route Inventory, §Findings VAF-001..VAF-005`] — pre-existing visual audit documenting the Zero-State UI surface
- `blitzy/documentation/Project Guide.md` — pre-existing audit-driven project guide framing the original frozen-fixture posture
- `blitzy/documentation/Technical Specifications.md` — pre-existing technical specification (the document this Agent Action Plan supersedes for the new scope)

### 0.9.2 Tech Specification Sections Cross-Referenced

The following sections of the existing `blitzy/documentation/Technical Specifications.md` were consulted during analysis. The right-hand column indicates the supersession status under the user's authorized scope expansion.

| Section | Topic | Supersession Status |
|---------|-------|---------------------|
| [`tech-spec:§1.1`] | Executive summary; project identity | Context only — original fixture description still informs the backward-compatibility surface |
| [`tech-spec:§1.2`] | System overview | Superseded — system gains middleware chain, env-driven config, HTTPS |
| [`tech-spec:§1.3`] | Scope (UI/Testing/DevOps/Auth/Data/Routing/Config/Observability/TLS excluded) | Partially superseded — Testing, Configuration Management, and TLS/HTTPS termination are NOW IN SCOPE |
| [`tech-spec:§2.4.1`] | Governing constraints (C-001, FROZEN, LOOPBACK, NO-CONFIG) | Fully superseded for new scope — see §0.1.5 |
| [`tech-spec:§2.4.4`] | Security implications (no auth, no rate limit, no TLS) | Fully superseded — security middleware now applies |
| [`tech-spec:§3.1`] | Programming languages — JavaScript on Node.js v20.x | Retained — runtime and language unchanged |
| [`tech-spec:§3.2`] | Frameworks & libraries — "None" | Superseded — Express ^4.21.2 added |
| [`tech-spec:§3.3`] | Open-source dependencies (zero-dep policy) | Superseded — 6 new runtime deps |
| [`tech-spec:§3.4`] | Third-party services — no integrations | Unchanged — no cloud services added |
| [`tech-spec:§3.6.6`] | Test infrastructure — "None" | Superseded — `tests/` directory introduced using `node:test` |
| [`tech-spec:§3.7.1`] | Transport: HTTP/1.1 only, no TLS | Superseded — HTTPS opt-in via `HTTPS_ENABLED` |
| [`tech-spec:§3.7.2`] | Network security: loopback as sole control | Extended — loopback remains default; security middleware adds defense in depth |
| [`tech-spec:§5.1`] | High-level architecture (Universal Responder) | Superseded — replaced by Express middleware chain with preserved canonical route |
| [`tech-spec:§5.2`] | Component details (F-001..F-004) | Restructured — F-001 split into HTTP + HTTPS listeners; F-002 becomes route handler within Express chain; F-003 preserved as canonical route response; F-004 extended to log readiness for each listener |
| [`tech-spec:§5.3.1`] | Architecture style decisions (single-file, no-framework) | Superseded — modular `src/` layout with Express |
| [`tech-spec:§5.3.2`] | Communication pattern decisions | Unchanged — synchronous HTTP request/response remains the sole pattern |
| [`tech-spec:§5.3.5`] | Security mechanism selection (loopback as sole control) | Fully superseded — see §0.1.5 |
| [`tech-spec:§5.3.6`] | ADR-001..ADR-005 | All five ADRs superseded for new scope — see §0.1.5 |
| [`tech-spec:§5.3.8`] | Constraint-to-decision traceability | Superseded — new constraint posture documented in §0.7.2 |
| [`tech-spec:§6.1`] | Core services architecture ("Not Applicable") | Remains NA — no microservices introduced; still single-process |
| [`tech-spec:§6.3`] | Integration architecture ("Not Applicable") | Partially superseded — API design subsections (CORS, rate limit, validation) now apply |
| [`tech-spec:§6.4`] | Security architecture ("Not Applicable") | Fully superseded — new security architecture documented in §0.3 and `SECURITY.md` |
| [`tech-spec:§6.5`] | Monitoring and observability ("Not Applicable") | Largely unchanged — no observability backends added; only `console.log` readiness extended |
| [`tech-spec:§6.6`] | Testing strategy ("Not Applicable") | Superseded — smoke tests for security middleware introduced |

### 0.9.3 Attachments

None — the user provided no attachments. `review_attachments` returned an empty result.

### 0.9.4 Figma Screens

None — the user provided no Figma frames. No UI design system, component library, or design tokens apply to this work order, which is exclusively a server-side security enhancement.

### 0.9.5 Web Search Citations

The Blitzy platform consulted general industry knowledge of current stable major releases for the proposed middleware libraries (as documented in §0.2.2). Specific package version selectors were chosen from the current-stable major lines: `express@^4.21.2`, `helmet@^8.1.0`, `cors@^2.8.5`, `express-rate-limit@^7.5.0`, `express-validator@^7.2.1`, `dotenv@^16.4.7`. If `npm install` fails to resolve any pinned version because a newer minor has overtaken the floor, the standard remediation is to bump the patch component within the same major (e.g., `^8.1.0` → `^8.1.x`). The agent will verify each version at implementation time.


