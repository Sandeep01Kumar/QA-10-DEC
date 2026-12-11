# hao-backprop-test

A security-hardened Express HTTP integration test fixture for the Backprop platform that preserves the canonical `GET /` "Hello, World!" response contract while layering helmet-based security headers, CORS, input validation, rate limiting, HTTPS support, and externalized configuration on top of the original raw-`http` baseline.

---

## Overview

This repository previously consisted of a deliberately minimal 14-line raw-`http`-module fixture bound to `127.0.0.1:3000` that returned `Hello, World!\n` to every request. It has been refactored into a layered Express application that introduces the following seven security capabilities while keeping the canonical `GET /` response byte-for-byte identical for backward compatibility with the Backprop integration platform's existing consumer:

- **R-1 — Security headers** delivered via [`helmet`](https://www.npmjs.com/package/helmet): Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, X-DNS-Prefetch-Control, Cross-Origin-Resource-Policy, Origin-Agent-Cluster, and removal of `X-Powered-By`.
- **R-2 — Input validation** via [`express-validator`](https://www.npmjs.com/package/express-validator) chains that inspect, sanitize, and reject malformed `req.body`, `req.query`, `req.params`, and `req.headers`, returning HTTP `400` with structured validation-error details.
- **R-3 — Rate limiting** via [`express-rate-limit`](https://www.npmjs.com/package/express-rate-limit) with configurable per-client request caps, HTTP `429` on excess, and RFC-draft `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` response headers.
- **R-4 — HTTPS support** via the Node.js built-in [`node:https`](https://nodejs.org/api/https.html) module: a TLS-terminating HTTPS listener can run alongside the plain-HTTP listener, with certificate paths supplied via environment variables.
- **R-5 — Dependency updates**: six runtime dependencies introduced at pinned, caret-selector current-stable versions (`express`, `helmet`, `cors`, `express-rate-limit`, `express-validator`, `dotenv`).
- **R-6 — `helmet.js` adoption**: `helmet` is registered as the first middleware in the chain so its headers apply to every response, including 4xx, 5xx, and 429 rejections.
- **R-7 — CORS configuration** via [`cors`](https://www.npmjs.com/package/cors) with allowlisted origins, explicit `methods` and `allowedHeaders`, opt-in `credentials`, and automatic preflight (`OPTIONS`) handling — all driven by environment variables.

For the full security architecture, threat model, and header reference, see [`SECURITY.md`](SECURITY.md).

---

## Quick Start

### HTTP-only mode (default, backward compatible)

```bash
npm install
npm start
# Server listens on http://127.0.0.1:3000 by default
# GET / returns "Hello, World!\n" (text/plain, 14 bytes)
```

This mode preserves the original fixture behavior: `GET /` on `http://127.0.0.1:3000/` returns the exact 14-byte `Hello, World!\n` response with `Content-Type: text/plain` and HTTP status `200`. No further configuration is required for backward-compatible operation.

### HTTPS-enabled mode

```bash
# 1. Generate dev certificates (see certs/README.md)
openssl req -x509 -newkey rsa:4096 -nodes -keyout certs/server.key -out certs/server.crt -days 365 -subj "/CN=localhost"

# 2. Copy .env.example to .env and set HTTPS_ENABLED=true
cp .env.example .env
# Edit .env to set HTTPS_ENABLED=true

# 3. Start the server
npm start
# Server listens on http://127.0.0.1:3000 AND https://127.0.0.1:3443
```

Both listeners share the same Express application instance, so middleware behavior and route semantics are identical across transports. If `HTTPS_ENABLED=true` and either certificate file cannot be read, the server fails fast and exits with a non-zero status (silent fall-through to HTTP-only is forbidden).

---

## Run Commands

| Command | Description |
|---------|-------------|
| `npm install` | Install the six runtime dependencies declared in `package.json` and regenerate `node_modules/`. |
| `npm start` | Runs `node server.js`, which bootstraps the Express application and binds the configured listener(s). |
| `npm test` | Runs `node --test tests/`, which executes the smoke-test suite under the Node.js built-in test runner. |

No build step is required — the codebase is plain CommonJS JavaScript that runs directly under Node.js v20.x.

---

## Environment Variables

Configuration is externalized via [`dotenv`](https://www.npmjs.com/package/dotenv). [`.env.example`](.env.example) is the **source of truth** for the supported keys and is committed to the repository as a documented template. The `.env` file itself is gitignored — operators copy `.env.example` to `.env` and edit it locally:

```bash
cp .env.example .env
```

All 15 supported configuration keys are listed below. Every key has a safe default sufficient for local development. Production deployments are expected to override at minimum `NODE_ENV`, `CORS_ORIGINS`, `HTTPS_ENABLED`, `HTTPS_KEY_PATH`, and `HTTPS_CERT_PATH`.

| Variable | Default | Purpose |
|----------|---------|---------|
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

---

## Dev Certificate Workflow

For local HTTPS development, generate a self-signed certificate pair using `openssl` — see [`certs/README.md`](certs/README.md) for the full command, expected file layout, and gotchas. Production deployments supply operator-managed certificates by setting the `HTTPS_KEY_PATH` and `HTTPS_CERT_PATH` environment variables to point at the operator-provisioned key and certificate files; no automatic certificate provisioning (Let's Encrypt / ACME, Vault, automatic rotation) is provided by this fixture.

The `certs/` directory is gitignored except for `certs/README.md` — `*.key`, `*.crt`, `*.pem`, `*.csr`, `*.p12`, and `*.pfx` material is never committed.

---

## Security Architecture

The security posture is anchored by an industry-standard Express middleware chain — `helmet` → `cors` → body parsers (with size limit) → `express-rate-limit` → routes → error handler — so that security headers apply to every response (including error responses and `429` rate-limit rejections), CORS preflights short-circuit before downstream accounting, body-parser size limits mitigate oversized-payload DoS, and rate-limit decisions short-circuit route logic. The `X-Powered-By` header is removed both by `helmet` defaults and by `app.disable('x-powered-by')` in `src/app.js` for defense in depth. Error responses are JSON-shaped; stack traces are suppressed in `production` to prevent information disclosure.

For the full security architecture documentation — including the complete header reference, threat model, configuration matrix, and out-of-scope items — see [`SECURITY.md`](SECURITY.md).

---

## Testing

Tests use the Node.js built-in [`node:test`](https://nodejs.org/api/test.html) runner — **no external test framework dependency is required**, and there are zero `devDependencies` in `package.json`. Tests import the Express `createApp` factory from `src/app.js` and bind it to an ephemeral port via `http.createServer(app).listen(0)`, avoiding interference between tests and reliance on fixed ports.

Invoke the suite with:

```bash
npm test
# equivalent to: node --test tests/
```

The suite consists of two files:

- [`tests/security.test.js`](tests/security.test.js) — verifies the presence of canonical helmet headers, the absence of `X-Powered-By`, the shape of CORS preflight (`OPTIONS`) responses, and that the rate-limit middleware returns `429` after the configured threshold.
- [`tests/routes.test.js`](tests/routes.test.js) — includes the **backward-compatibility test** for the canonical `GET /` response (HTTP `200`, `Content-Type: text/plain`, body exactly `Hello, World!\n`), valid and invalid `POST /echo` coverage, and the `404` response for unknown routes.

---

## Routes

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/` | Returns `Hello, World!\n` (`text/plain`, HTTP `200`) — preserves the canonical backward-compatible response. |
| `POST` | `/echo` | Validates `req.body.message` (string, trimmed, non-empty, max length `256`) and echoes it back as JSON `{ "echoed": "..." }`. Invalid input returns HTTP `400` with structured validation errors. |

Unknown routes return HTTP `404` with a JSON `{ "error": "Not Found" }` body. All responses carry the canonical helmet security-header suite.

---

## Backward Compatibility Note (CRITICAL)

This implementation **preserves** the canonical response contract documented in [`blitzy/documentation/Technical Specifications.md:§3.4.2`](blitzy/documentation/Technical%20Specifications.md) for the Backprop integration platform:

- `GET /` on the default plain-HTTP listener returns HTTP status `200`, `Content-Type: text/plain`, and exactly the 14-byte body `Hello, World!\n`.
- The default plain-HTTP listener binds `HOST=127.0.0.1` and `PORT=3000` — unchanged from the prior fixture.
- HTTPS support is **opt-in** via `HTTPS_ENABLED=false` (default). Operators that previously relied on plain-HTTP behavior on `127.0.0.1:3000` are not disrupted.

A dedicated test in [`tests/routes.test.js`](tests/routes.test.js) verifies the byte-for-byte response contract on every test run.

---

## Supersession Notice

This implementation **supersedes**, for the scope of this work order, the constraint declarations recorded in:

- [`blitzy/documentation/Technical Specifications.md:§2.4.1`](blitzy/documentation/Technical%20Specifications.md) — governing constraints **C-001** (zero external npm dependencies), **FROZEN** (root source files byte-for-byte immutable), **LOOPBACK** (`127.0.0.1`-only binding via hardcoded literal), and **NO-CONFIG** (no environment variables, no `.env` files).
- [`blitzy/documentation/Technical Specifications.md:§5.3.6`](blitzy/documentation/Technical%20Specifications.md) — architectural decision records **ADR-001** through **ADR-005** (single-file monolithic implementation, zero external dependencies, loopback-only binding, no external configuration, no application-level error handling).

> **Note on section citations.** The section numbers cited above (`§2.4.1`, `§5.3.6`, and `§3.4.2` earlier in this document) are **notional citations** to a logical tech-spec hierarchy and follow the same notional-citation convention used inside the historical [`blitzy/documentation/Technical Specifications.md`](blitzy/documentation/Technical%20Specifications.md) itself (which cites, for example, `[tech-spec:§3.1.1]` and `[tech-spec:§1.3.2]`). The physical heading structure of that document uses an alternative AAP-style layout (`# 0. Agent Action Plan` with `## 0.1` through `## 0.9` subsections), so a literal `grep` for the notional section markers will not return matches against the file. The constraint, ADR, and contract content referenced here is discussed inline within the `0.x` AAP sections of that document — particularly under `## 0.1 Intent Clarification` (for C-001 and the frozen-fixture posture), `## 0.5 File Transformation Mapping` and `## 0.6 Scope Boundaries` (for the LOOPBACK/NO-CONFIG/zero-deps boundaries), and `## 0.8 Rules and Special Instructions` (for the operational constraints recorded as ADR-001..ADR-005).

The original tech specification is **preserved unchanged as a historical record** of the prior architectural posture (in compliance with the R-PRESERVE-HISTORY rule). Where this README and the prior tech specification conflict, this README is authoritative for the current build.

The prior `README.md`'s `Do not touch!` directive is **explicitly rescinded** for the scope of this work order. Modifications to root source files, the `package.json` manifest, and the lockfile were required to deliver the seven security capabilities enumerated above.

---

## License and Author

- **License**: MIT — see `package.json` for the canonical license declaration.
- **Author**: hxu
