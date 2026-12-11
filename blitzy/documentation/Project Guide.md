# Blitzy Project Guide — `hao-backprop-test` Security Hardening

---

## 1. Executive Summary

### 1.1 Project Overview

The `hao-backprop-test` project transforms a 14-line zero-dependency raw-`http` Node.js fixture (returning `Hello, World!\n` on `127.0.0.1:3000`) into a security-hardened Express 4.x application implementing seven discrete security capabilities — security headers (helmet), input validation (express-validator), rate limiting (express-rate-limit), HTTPS support, CORS policies (cors), dependency modernization, and helmet adoption — while preserving byte-for-byte the canonical `Hello, World!\n` response on `GET /` for backward compatibility with the Backprop integration test fixture's existing consumers. The target user is the Backprop integration platform; secondary users are operators deploying the fixture in CI or staging environments.

### 1.2 Completion Status

```mermaid
%%{init: {'theme':'base','themeVariables':{'pie1':'#5B39F3','pie2':'#FFFFFF','pieStrokeColor':'#B23AF2','pieStrokeWidth':'2px','pieTitleTextSize':'18px','pieSectionTextSize':'14px'}}}%%
pie title Project Completion — 79.9%
    "Completed (Dark Blue #5B39F3)" : 67.5
    "Remaining (White #FFFFFF)" : 17.0
```

| Metric | Hours |
|--------|-------|
| **Total Project Hours** | **84.5** |
| Completed Hours (Blitzy autonomous agents — AI) | 67.5 |
| Completed Hours (Manual) | 0.0 |
| Remaining Hours | 17.0 |
| **Completion %** | **79.9%** |

> Calculation: `67.5 / (67.5 + 17.0) × 100 = 79.9%`. Completion is measured exclusively against AAP-scoped deliverables (R-1 through R-7 + §0.3 implementation details) and path-to-production activities required to deploy the AAP deliverables (production TLS, production CORS origins, reverse-proxy posture, deployment automation, observability hookup, post-deploy smoke test).

### 1.3 Key Accomplishments

- ✅ **All seven AAP requirements (R-1 through R-7) fully implemented** and verified via tests + runtime smoke tests
- ✅ **Backward compatibility preserved**: `GET /` on the default plain-HTTP listener returns the exact 14-byte `Hello, World!\n` body (`text/plain; charset=utf-8`, status 200), verified by a dedicated test and by `curl | wc -c`
- ✅ **Loopback default preserved**: `HOST=127.0.0.1`, `PORT=3000` defaults match the original fixture
- ✅ **HTTPS opt-in with fail-fast**: `HTTPS_ENABLED=true` starts both listeners sharing one Express app; missing certs cause `process.exit(1)` with a descriptive stderr message
- ✅ **`X-Powered-By` removed** (helmet default + `app.disable('x-powered-by')` defense-in-depth)
- ✅ **RFC-draft `RateLimit-*` headers emitted**, legacy `X-RateLimit-*` suppressed
- ✅ **Canonical middleware ordering** (helmet → cors → body parsers → rate-limit → routes → 404 → error handler)
- ✅ **Production stack-trace suppression** via `NODE_ENV=production` gate
- ✅ **Graceful shutdown** on `SIGTERM`/`SIGINT` with idempotency guard and 10-second `.unref()`'d safety timer
- ✅ **CWE-601 open-redirect mitigation**: forceHttps redirect uses trusted config host/port, never `req.headers.host`
- ✅ **CORS wildcard + credentials rejected at config load**
- ✅ **15 environment variables** documented in `.env.example` with safe defaults
- ✅ **`tests/`** suite using Node.js built-in `node:test` runner: **10/10 pass in ~210ms** (no external test framework dependency)
- ✅ **6 runtime dependencies** installed cleanly — **0 high, 0 critical vulnerabilities** per `npm audit`
- ✅ **Documentation surface**: `README.md` (172 lines), `SECURITY.md` (633 lines), `certs/README.md` (290 lines)
- ✅ **Historical artifacts preserved unchanged** (`docs/visual-audit-report.md`, `blitzy/documentation/*.md`)

### 1.4 Critical Unresolved Issues

| Issue | Impact | Owner | ETA |
|-------|--------|-------|-----|
| _None — all in-AAP-scope work is complete and validated; only operator-driven path-to-production tasks remain (see §2.2 and §8)._ | — | — | — |

### 1.5 Access Issues

| System/Resource | Type of Access | Issue Description | Resolution Status | Owner |
|-----------------|----------------|-------------------|-------------------|-------|
| _None — no external systems are integrated. The project is a self-contained Node.js fixture with no third-party API calls, no database connection, and no cloud service integration._ | — | — | — | — |

**No access issues identified.**

### 1.6 Recommended Next Steps

1. **[High]** Operator-supply production TLS certificates and set `HTTPS_KEY_PATH` / `HTTPS_CERT_PATH` env vars (the repository ships self-signed dev certs in `certs/server.{key,crt}` for development only) — *3.0h*
2. **[High]** Configure production `CORS_ORIGINS` env var with the comma-separated list of authorized client origins (current default `http://localhost:3000` is dev-only) — *1.0h*
3. **[High]** Front the server with a reverse proxy (nginx, AWS ALB, CloudFront) and validate `TRUST_PROXY=true` end-to-end so rate-limit accounting correctly attributes requests to the originating client IP — *3.0h*
4. **[Medium]** Establish a process supervisor (systemd unit or pm2) to manage the Node.js process lifecycle in production — *4.0h*
5. **[Medium]** Tune `RATE_LIMIT_WINDOW_MS` and `RATE_LIMIT_MAX` for actual production traffic patterns (defaults are dev-appropriate at 100 req/15 min) — *1.5h*

---

## 2. Project Hours Breakdown

### 2.1 Completed Work Detail

| Component | Hours | Description |
|-----------|-------|-------------|
| **[AAP R-5] `package.json` dependencies + name/version/main fix + engines pin** | 2.5 | Added 6 runtime deps with caret selectors; corrected `main` from `index.js` → `server.js`; renamed `name` from `hello_world` → `hao-backprop-test`; bumped `version` 1.0.0 → 2.0.0; added `engines.node >=20.0.0 <21.0.0`; added `scripts.start` and `scripts.test=node --test tests/` |
| **[AAP R-5] `package-lock.json` regeneration via `npm install`** | 0.5 | Auto-regenerated lockfile (lockfileVersion 3) with 76 resolved packages; `npm audit` reports 0 vulnerabilities |
| **[AAP §0.3.6] `src/config/index.js` env-driven configuration loader (337 LOC)** | 5.0 | Loads `.env` via dotenv, materializes 15 env keys into a frozen config object with safe defaults; validates `HTTPS_ENABLED=true` requires both `HTTPS_KEY_PATH` and `HTTPS_CERT_PATH`; rejects CORS wildcard + credentials at load |
| **[AAP §0.4.2] `.env.example` configuration template (134 LOC)** | 1.0 | 15 documented keys (NODE_ENV, HOST, PORT, HTTPS_*, FORCE_HTTPS, CORS_*, RATE_LIMIT_*, BODY_LIMIT, TRUST_PROXY) each with default + one-line comment |
| **[AAP §0.5.1] `.gitignore` (55 LOC)** | 0.5 | Excludes `node_modules/`, `.env*`, `certs/*.{key,crt,pem,csr,p12,pfx}`, `coverage/`, logs |
| **[AAP R-1/R-6] `src/middleware/security.js` helmet composer (400 LOC)** | 4.0 | Registers `helmet()` as FIRST middleware; full default header suite (CSP, HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, X-DNS-Prefetch-Control, Cross-Origin-Resource-Policy, Origin-Agent-Cluster, X-Permitted-Cross-Domain-Policies) applies to all responses including 4xx/5xx |
| **[AAP R-1/R-6] `app.disable('x-powered-by')` defense-in-depth in `src/app.js`** | 0.5 | Belt-and-suspenders removal of `X-Powered-By` header in case helmet is later reconfigured |
| **[AAP R-7] CORS configuration with explicit allowlist** | 2.5 | `cors()` with `origin` from env, `methods=['GET','HEAD','POST','OPTIONS']`, `allowedHeaders`, `exposedHeaders=['RateLimit-Limit','RateLimit-Remaining','RateLimit-Reset']`, `credentials` gate, `maxAge=600` |
| **[AAP R-7] `CORS_ORIGINS` parsing with wildcard+credentials rejection at config-load** | 1.5 | Comma-separated origins parsed and trimmed; structural validation rejects forbidden `'*' + credentials=true` combination at startup |
| **[AAP R-3] `express-rate-limit` composition (RFC-draft headers)** | 2.0 | `windowMs` + `max` from env; `standardHeaders:true` emits `RateLimit-Limit/Remaining/Reset`; `legacyHeaders:false` suppresses `X-RateLimit-*`; in-memory store |
| **[AAP R-2] `src/middleware/validation.js` (207 LOC)** | 3.5 | Exports `echoValidator` chain (`body('message').isString().trim().notEmpty().isLength({max:256})`) and `handleValidationErrors` aggregator returning 400 + `{errors:[...]}` on failure |
| **[AAP R-4] HTTPS listener with fs.readFileSync + fail-fast + listener parity** | 5.0 | `https.createServer(tlsOptions, app)` runs alongside HTTP listener sharing the SAME Express `app` instance; synchronous cert read; `process.exit(1)` with stderr on missing/unreadable cert files |
| **[AAP R-4] `certs/README.md` dev-cert provisioning guide (290 LOC)** | 1.5 | Documents `openssl req -x509 -newkey rsa:4096 -nodes ...` invocation, file permissions (chmod 600), gitignore patterns, production cert-supply expectation |
| **[AAP §0.3.8] Optional `FORCE_HTTPS=true` 301 redirect with CWE-601 open-redirect mitigation** | 1.5 | Redirect target constructed from TRUSTED `config.https.host`/`config.https.port` config values, NEVER from `req.headers.host` — closes open-redirect attack surface |
| **[AAP §0.3.3] `src/app.js` `createApp(config)` factory (244 LOC)** | 3.5 | Express factory pattern: `app.disable('x-powered-by')` → `applySecurity(app, config)` → `app.use(routes)` → 404 handler → 4-arg error handler; same factory used by `server.js` and by tests for in-process binding |
| **[AAP §0.3.8] `src/middleware/errorHandler.js` (180 LOC)** | 2.5 | 4-arg error handler; reads `process.env.NODE_ENV` (only permitted exception to "no direct env access" rule); production suppresses `err.stack`; 5xx scrubbed to generic `{error:'Internal Server Error'}` |
| **[AAP §0.7.1] `src/routes/index.js` (201 LOC)** | 2.5 | `GET /` returns 200 + `text/plain; charset=utf-8` + exact 14-byte `Hello, World!\n` (backward-compat critical); `POST /echo` with validator chain + handler returning `{echoed: req.body.message}` |
| **[AAP §0.3.8] `server.js` full refactor (383 LOC)** | 4.5 | dotenv-first load; HTTP listener always; HTTPS listener conditional; both share `createApp(config)`; `SIGTERM`/`SIGINT` handlers; `isShuttingDown` idempotency guard; 10-second `.unref()`'d safety timer |
| **[AAP §0.3.7] `tests/security.test.js` (639 LOC)** | 4.0 | 4 smoke tests: helmet headers, X-Powered-By absent, CORS preflight, rate-limit 429 — all using `node:test` + `node:http` against in-process Express app on ephemeral port |
| **[AAP §0.3.7] `tests/routes.test.js` (718 LOC)** | 4.5 | 6 tests including the BACKWARD-COMPAT critical `GET /` byte-exact verification; positive/negative `POST /echo` boundary tests (empty, 256-char, 257-char); 404 JSON shape |
| **[AAP §0.4.4] `README.md` rewrite (172 LOC)** | 2.5 | Operator-facing run commands (HTTP + HTTPS); env var quick reference; backward-compat note; supersession notice referencing `[tech-spec:§2.4.1, §5.3.6]`; cross-references to SECURITY.md + certs/README.md + .env.example |
| **[AAP §0.4.4] `SECURITY.md` (633 LOC)** | 5.0 | 13 sections: supersession notice, security posture overview, middleware chain, security headers (R-1/R-6), CORS posture (R-7), rate limiting (R-3), input validation (R-2), HTTPS support (R-4), error handling, env reference, threat model summary, operator hardening recommendations, reporting vulnerabilities |
| **[QA] CP1 fix: open-redirect, wildcard CORS, HTTPS validation findings** | 1.5 | Addressed first checkpoint review findings: CWE-601 mitigation in redirect, wildcard+credentials rejection at config-load, HTTPS startup validation |
| **[QA] CP2 fix: production stack leak, CORS over-permissiveness, shutdown idempotency** | 1.5 | Addressed second checkpoint review findings: production `err.stack` suppression, narrowed CORS allowlist defaults, `isShuttingDown` guard |
| **[QA] CP3 fix: final checkpoint review findings** | 1.0 | Final code-review iteration fixes |
| **[QA] `SECURITY.md` §5 CORS methods allowlist correction** | 0.5 | Documentation correction commit `2cce6df` |
| **[QA] Notional section citations clarification** | 0.5 | Documentation cleanup |
| **[Validation] `npm install` + `npm audit` (0 vulns) + `node --check` all 9 files** | 0.5 | Autonomous validation gates executed during checkpoint reviews |
| **[Validation] Runtime smoke testing (HTTP, HTTPS, fail-fast, prod mode, graceful shutdown)** | 1.0 | End-to-end curl-based verification of all critical paths |
| **[Validation] 10/10 `npm test` execution and verification** | 0.5 | Test suite executed and confirmed passing in ~210ms |
| **Total Completed** | **67.5** | |

### 2.2 Remaining Work Detail

| Category | Hours | Priority |
|----------|-------|----------|
| **[Path-to-production] Provision production TLS certificates from CA / ACME** — Generate or obtain CA-signed certs (Let's Encrypt, internal PKI, or commercial CA), install on the production host, point `HTTPS_KEY_PATH`/`HTTPS_CERT_PATH` env vars at the paths, verify chain validity and expiration monitoring. The repository ships only self-signed dev certs (`certs/server.{key,crt}`, gitignored) suitable for `localhost` development. | 3.0 | High |
| **[Path-to-production] Configure production `CORS_ORIGINS` env var** — Replace the dev default `http://localhost:3000` with the comma-separated list of actual frontend origins authorized to call this service. Validate at deploy time that no wildcard is set alongside `CORS_CREDENTIALS=true` (rejected by config loader). | 1.0 | High |
| **[Path-to-production] Reverse-proxy (nginx / AWS ALB / CloudFront) front-end with `TRUST_PROXY=true` validation** — Configure reverse proxy to forward `X-Forwarded-For` and `X-Forwarded-Proto`; set `TRUST_PROXY=true` in the application env; end-to-end verify that rate-limit accounting attributes requests to the originating client IP, not the proxy IP. | 3.0 | High |
| **[Path-to-production] Process supervisor / deployment automation (systemd unit or pm2 ecosystem file)** — Author the supervisor configuration that launches `npm start` under a non-root user, restarts on crash, captures stdout/stderr to log files, and handles graceful shutdown via `SIGTERM` signal forwarding. | 4.0 | Medium |
| **[Path-to-production] Production rate-limit tuning** (`RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX`) — Profile actual production traffic patterns and adjust the rate-limit window and per-window cap accordingly (current defaults 900000ms / 100 req are dev-appropriate). Optionally add per-route overrides if certain endpoints warrant differing thresholds. | 1.5 | Medium |
| **[Path-to-production] Wire `console.log` / `console.error` to a structured logging backend** — Pipe stdout/stderr to syslog, Cloud Logging, ELK, or a similar destination (operator choice; not in AAP scope). Optionally add request-correlation IDs and structured JSON logging via a thin adapter. | 2.5 | Low |
| **[Path-to-production] Production environment end-to-end smoke test post-deploy** — Run a scripted curl-based verification against the production endpoint covering `GET /` backward-compat, `POST /echo` validation, OPTIONS preflight, and rate-limit threshold. Capture as an automated post-deploy gate. | 2.0 | Low |
| **Total Remaining** | **17.0** | |

### 2.3 Total Project Hours

| Category | Hours |
|----------|-------|
| Section 2.1 Completed Total | 67.5 |
| Section 2.2 Remaining Total | 17.0 |
| **Total Project Hours** | **84.5** |

*Cross-check: 67.5 + 17.0 = 84.5 ✓ (matches Section 1.2 Total Project Hours)*

---

## 3. Test Results

All tests below originate from Blitzy's autonomous validation logs for this project. The suite uses the Node.js built-in `node:test` runner (Node.js v20.20.2) and the built-in `node:http` client — **zero external test-framework dependencies**. Tests are executed via the project's `npm test` script (`node --test tests/`).

### 3.1 Test Execution Summary

| Test Category | Framework | Total Tests | Passed | Failed | Coverage % | Notes |
|---------------|-----------|-------------|--------|--------|------------|-------|
| Unit + Integration (Routes) | `node:test` + `node:http` | 6 | 6 | 0 | All 2 routes (`GET /`, `POST /echo`) + 404 handler covered | `tests/routes.test.js` (718 LOC); includes byte-exact backward-compat assertion |
| Unit + Integration (Security) | `node:test` + `node:http` | 4 | 4 | 0 | helmet headers, X-Powered-By absence, CORS preflight, rate-limit 429 covered | `tests/security.test.js` (639 LOC) |
| **Total** | — | **10** | **10** | **0** | All 7 AAP requirements have verifying tests | Suite duration ~210ms |

### 3.2 Individual Test Inventory

| # | Test File | Test Name | Status | Duration | Validates |
|---|-----------|-----------|--------|----------|-----------|
| 1 | `tests/routes.test.js` | `GET / returns canonical Hello, World! response (backward-compat)` | ✅ PASS | ~25ms | Status 200, `Content-Type: text/plain`, exact 14-byte body `Hello, World!\n`; backward-compat per AAP §0.7.1 |
| 2 | `tests/routes.test.js` | `POST /echo with valid body returns 200 and echoed message` | ✅ PASS | ~14ms | R-2: `POST /echo {"message":"..."}` returns `{echoed: "..."}` |
| 3 | `tests/routes.test.js` | `POST /echo with empty body returns 400 and errors array` | ✅ PASS | ~5ms | R-2: validation rejects empty `body.message` with structured `{errors:[...]}` (negative-boundary test) |
| 4 | `tests/routes.test.js` | `POST /echo with EXACTLY 256-character message returns 200` | ✅ PASS | ~4ms | R-2: validator `isLength({max:256})` accepts the boundary value (positive-boundary test) |
| 5 | `tests/routes.test.js` | `POST /echo with oversized message returns 400 and errors array` | ✅ PASS | ~4ms | R-2: validator rejects 257-char body with structured errors (negative-boundary test) |
| 6 | `tests/routes.test.js` | `GET /nonexistent returns 404 with JSON Not Found body` | ✅ PASS | ~3ms | 404 handler returns `Content-Type: application/json` with `{"error":"Not Found"}` |
| 7 | `tests/security.test.js` | `Helmet sets canonical security headers on GET /` | ✅ PASS | ~24ms | R-1/R-6: presence of CSP, HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, X-DNS-Prefetch-Control, Cross-Origin-Resource-Policy, Origin-Agent-Cluster, X-Permitted-Cross-Domain-Policies |
| 8 | `tests/security.test.js` | `X-Powered-By header is absent on 200 and 404 responses` | ✅ PASS | ~7ms | R-1/R-6 defense-in-depth: helmet removal + `app.disable('x-powered-by')` belt-and-suspenders |
| 9 | `tests/security.test.js` | `CORS preflight returns 204 with Access-Control-* headers` | ✅ PASS | ~3ms | R-7: `OPTIONS /` returns 204 with `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods`, `Access-Control-Allow-Headers`, `Access-Control-Max-Age` |
| 10 | `tests/security.test.js` | `Rate limit returns 429 after exceeding configured max` | ✅ PASS | ~6ms | R-3: low-`max` test-scoped config triggers 429; verifies `RateLimit-*` headers present; legacy `X-RateLimit-*` absent; helmet headers still applied to 429 response |

### 3.3 Test Suite TAP Output Summary

```
1..10
# tests 10
# suites 0
# pass 10
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 209.056605
```

### 3.4 Coverage Notes

- **Coverage tooling**: not introduced (explicitly out of scope per AAP §0.5.2 — no `c8`, `istanbul`, or `nyc` dev dependency)
- **Functional coverage**: every route in `src/routes/index.js` is exercised; every middleware in `src/middleware/security.js` (helmet, CORS, rate-limit) has at least one direct test; the 4-arg error handler is exercised indirectly through 400/404 path tests; the validation middleware is exercised through positive and negative `POST /echo` cases
- **AAP requirement coverage**: R-1 → tests 7, 8, 10; R-2 → tests 2, 3, 4, 5; R-3 → test 10; R-4 → runtime validation (§4); R-5 → `npm install` + `npm audit`; R-6 → tests 7, 8; R-7 → test 9; backward-compatibility → test 1

---

## 4. Runtime Validation & UI Verification

### 4.1 Runtime Health — HTTP Listener (default mode)

| Capability | Status | Evidence |
|------------|--------|----------|
| HTTP listener binds `127.0.0.1:3000` | ✅ Operational | `npm start` emits `HTTP listening on http://127.0.0.1:3000/` |
| `GET /` returns canonical response | ✅ Operational | `curl -sD - http://127.0.0.1:3000/` → status 200, `Content-Type: text/plain; charset=utf-8`, body `Hello, World!\n` (`curl -s ... \| wc -c` returns **14**) |
| `POST /echo` valid path | ✅ Operational | `curl -X POST -H 'Content-Type: application/json' -d '{"message":"hi"}' http://127.0.0.1:3000/echo` → 200 + `{"echoed":"hi"}` |
| `POST /echo` invalid path (empty) | ✅ Operational | `curl -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:3000/echo` → 400 + `{"errors":[...]}` |
| `OPTIONS /` preflight | ✅ Operational | Returns 204 with `Access-Control-Allow-Origin: http://localhost:3000`, `Access-Control-Allow-Methods: GET,HEAD,POST,OPTIONS`, `Access-Control-Allow-Headers: Content-Type,Authorization,Accept,Origin,X-Requested-With`, `Access-Control-Max-Age: 600`, `Access-Control-Expose-Headers: RateLimit-Limit,RateLimit-Remaining,RateLimit-Reset` |
| `GET /nonexistent` → 404 | ✅ Operational | 404 with `Content-Type: application/json` and `{"error":"Not Found"}` |
| Helmet headers on every response | ✅ Operational | CSP, HSTS, X-Content-Type-Options: nosniff, X-Frame-Options: SAMEORIGIN, Referrer-Policy: no-referrer, X-DNS-Prefetch-Control: off, Cross-Origin-Resource-Policy: same-origin, Origin-Agent-Cluster: ?1, X-Permitted-Cross-Domain-Policies: none, X-XSS-Protection: 0, Cross-Origin-Opener-Policy: same-origin, X-Download-Options: noopen — all present on 200, 400, 404, and 429 responses |
| `X-Powered-By` absent | ✅ Operational | Header absent on every response (helmet default + `app.disable('x-powered-by')`) |
| Legacy `X-RateLimit-*` suppressed | ✅ Operational | Only RFC-draft `RateLimit-Limit: 100`, `RateLimit-Remaining: 99`, `RateLimit-Reset: 900`, `RateLimit-Policy: 100;w=900` are emitted |

### 4.2 Runtime Health — HTTPS Listener (opt-in via `HTTPS_ENABLED=true`)

| Capability | Status | Evidence |
|------------|--------|----------|
| Both HTTP and HTTPS listeners start | ✅ Operational | Startup log: `HTTP listening on http://127.0.0.1:3000/` AND `HTTPS listening on https://127.0.0.1:3443/` |
| HTTPS request succeeds (dev cert) | ✅ Operational | `curl --insecure https://127.0.0.1:3443/` returns the same canonical 14-byte body with all security headers |
| Listener parity (same Express app) | ✅ Operational | Both HTTP and HTTPS responses carry identical security header suites; same handlers serve both transports |
| Fail-fast on missing cert paths | ✅ Operational | `HTTPS_KEY_PATH=/nonexistent/path.key HTTPS_CERT_PATH=/nonexistent/path.crt npm start` → process exits with code 1, stderr emits `[server] Failed to load TLS material from /nonexistent/path.key and/or /nonexistent/path.crt: ENOENT: no such file or directory, open '/nonexistent/path.key'` |

### 4.3 Production-Mode Behavior

| Capability | Status | Evidence |
|------------|--------|----------|
| Production stack-trace suppression | ✅ Operational | `NODE_ENV=production` + malformed JSON `POST /echo` → 400 with `{"error":"Expected property name or '}' in JSON at position 2"}` — **no `stack` field, no internal details leaked** |
| Production 5xx scrubbing | ✅ Operational | Per `src/middleware/errorHandler.js`: 5xx responses in production return generic `{"error":"Internal Server Error"}` |

### 4.4 Graceful Shutdown

| Capability | Status | Evidence |
|------------|--------|----------|
| `SIGTERM` triggers `server.close()` on all listeners | ✅ Operational | Log: `[server] Received SIGTERM, closing listeners...` → `[server] All listeners closed. Exiting.` — process exits with code 0 |
| `SIGINT` triggers same path | ✅ Operational | Log: `[server] Received SIGINT, closing listeners...` → `[server] All listeners closed. Exiting.` |
| Idempotency guard (`isShuttingDown`) prevents duplicate close attempts | ✅ Operational | Repeated signals during shutdown are short-circuited; no double-close errors |
| 10-second safety timer (`.unref()`'d) forces exit if drain stalls | ✅ Operational | Implemented in `server.js`; timer does not itself block the event loop |

### 4.5 UI Verification

**Not applicable** — this is a server-side HTTP fixture with no browser-rendered UI surface. The canonical `GET /` response is `text/plain`, not HTML. Per AAP §0.3.3 ("User Interface Design — Not applicable") and per the historical `docs/visual-audit-report.md` baseline declaring a "Zero-State" UI surface, no UI artifacts are introduced by this security work.

---

## 5. Compliance & Quality Review

### 5.1 AAP Requirement Compliance Matrix

| AAP Req | Requirement | Status | Evidence — Files | Evidence — Tests | Notes |
|---------|-------------|--------|------------------|------------------|-------|
| **R-1** | Security headers | ✅ Pass | `src/middleware/security.js` step 1 (`app.use(helmet())`); `src/app.js` (`app.disable('x-powered-by')`) | Tests 7, 8 | helmet is FIRST middleware; full default header suite present on all responses including 4xx/5xx; X-Powered-By absent |
| **R-2** | Input validation | ✅ Pass | `src/middleware/validation.js` (echoValidator + handleValidationErrors); `src/routes/index.js` (POST /echo binding) | Tests 2, 3, 4, 5 | `body('message').isString().trim().notEmpty().isLength({max:256})`; returns 400 + structured `{errors:[...]}` |
| **R-3** | Rate limiting | ✅ Pass | `src/middleware/security.js` step 6 | Test 10 | `windowMs` + `max` from env; `standardHeaders:true` emits RFC-draft `RateLimit-*`; `legacyHeaders:false` suppresses `X-RateLimit-*` |
| **R-4** | HTTPS support | ✅ Pass | `server.js` (conditional HTTPS listener); `src/config/index.js` (HTTPS validation); `certs/README.md` (dev-cert guide) | Runtime validation §4.2 | Opt-in via `HTTPS_ENABLED=true`; listener parity (same Express app); fail-fast on missing certs; CWE-601 mitigation in optional FORCE_HTTPS redirect |
| **R-5** | Update dependencies | ✅ Pass | `package.json` (6 deps); `package-lock.json` (76 packages, lockfileVersion 3) | `npm install` clean, `npm audit` → 0 vulns | All 6 deps caret-pinned; `name`/`version`/`main`/`engines` corrected per AAP §0.4.3 |
| **R-6** | Add helmet.js | ✅ Pass | Same as R-1 — helmet IS the realization of the security-headers requirement | Tests 7, 8 | Defense-in-depth via `app.disable('x-powered-by')` |
| **R-7** | CORS policies | ✅ Pass | `src/middleware/security.js` step 3; `src/config/index.js` (CORS_ORIGINS parsing + wildcard+credentials rejection) | Test 9 | Origin allowlist from env, explicit methods/allowedHeaders/exposedHeaders, credentials gate, maxAge=600 |

### 5.2 Backward Compatibility (per AAP §0.7.1 CRITICAL directive)

| Contract | Status | Evidence |
|----------|--------|----------|
| `GET /` returns exact 14-byte `Hello, World!\n` | ✅ Pass | Test 1 asserts `body === 'Hello, World!\n'`; `curl -s http://127.0.0.1:3000/ \| wc -c` returns 14 |
| `Content-Type: text/plain; charset=utf-8` preserved | ✅ Pass | Test 1 + runtime verification |
| HTTP status 200 preserved | ✅ Pass | Test 1 + runtime verification |
| Default plain-HTTP listener binds `127.0.0.1:3000` | ✅ Pass | Default config values from `src/config/index.js` |
| HTTPS support is OPT-IN (default `false`) | ✅ Pass | `HTTPS_ENABLED` default `false`; existing operator workflows undisrupted |

### 5.3 Critical Implementation Details (per AAP §0.3.8)

| Detail | Implementation | Status |
|--------|----------------|--------|
| Defense-in-depth for `X-Powered-By` | Both helmet default removal AND `app.disable('x-powered-by')` in `src/app.js` | ✅ |
| `standardHeaders:true` + `legacyHeaders:false` in rate-limit | Explicit config in `src/middleware/security.js` step 6 | ✅ |
| Production stack-trace suppression | `process.env.NODE_ENV === 'production'` gate in `src/middleware/errorHandler.js` | ✅ |
| 404 handler returns JSON `{error:'Not Found'}` | Implemented in `src/app.js` after route registration | ✅ |
| `trust proxy` default `false` | Per `src/config/index.js`; `TRUST_PROXY=true` opt-in only | ✅ |
| Body-parser `10kb` default | Configurable via `BODY_LIMIT` env; 413 on oversized payload | ✅ |
| CORS wildcard + credentials rejection | Structural validation in `src/config/index.js` at load time | ✅ |
| Graceful shutdown (`SIGTERM`/`SIGINT`) | `server.js` handlers with `isShuttingDown` idempotency guard | ✅ |

### 5.4 Quality Gates Summary

| Gate | Status | Detail |
|------|--------|--------|
| **Dependency installation** | ✅ Pass | `npm install` resolves 76 packages cleanly; `npm audit` reports 0 high / 0 critical vulnerabilities |
| **Syntax compilation** | ✅ Pass | All 9 `.js` files pass `node --check` (server.js + 6 src/ files + 2 test files) |
| **Unit + integration tests** | ✅ Pass | `npm test` → 10/10 pass in ~210ms; 0 failures, 0 skipped, 0 todo |
| **Backward-compat critical** | ✅ Pass | Byte-exact 14-byte canonical response verified |
| **Runtime HTTP smoke** | ✅ Pass | All endpoints verified via curl on `127.0.0.1:3000` |
| **Runtime HTTPS smoke** | ✅ Pass | HTTPS_ENABLED=true with dev certs verified end-to-end |
| **HTTPS fail-fast** | ✅ Pass | Missing cert paths → exit code 1 + descriptive stderr |
| **Production mode** | ✅ Pass | `NODE_ENV=production` suppresses stack traces |
| **Graceful shutdown** | ✅ Pass | SIGTERM/SIGINT close all listeners, idempotency guard prevents duplicate close |
| **Scope compliance** | ✅ Pass | Historical artifacts (`docs/`, `blitzy/`) untouched per AAP §0.5.2; no out-of-scope dependencies introduced |

### 5.5 AAP Scope Adherence (Explicitly Out-of-Scope items honored — AAP §0.5.2)

| Out-of-Scope Item | Honored? | Notes |
|-------------------|----------|-------|
| Authentication / Authorization (passport, JWT, OAuth) | ✅ Yes | Not introduced |
| Distributed rate-limit stores (Redis, Memcached) | ✅ Yes | In-memory store only |
| Production cert management automation (ACME, Vault) | ✅ Yes | Only dev-cert guidance + operator-supplied path support |
| Logging / observability backends (pino, winston, OpenTelemetry) | ✅ Yes | Only `console.log`/`console.error` |
| Distributed tracing | ✅ Yes | Not introduced |
| Containerization (Dockerfile, k8s) | ✅ Yes | Not introduced |
| CI/CD pipelines (GitHub Actions, GitLab CI) | ✅ Yes | Not introduced |
| Persistence layer (any DB, ORM) | ✅ Yes | Not introduced |
| Caching tier | ✅ Yes | Not introduced |
| Message brokers (Kafka, RabbitMQ) | ✅ Yes | Not introduced |
| API documentation generators (Swagger, OpenAPI) | ✅ Yes | Not introduced |
| TypeScript migration | ✅ Yes | Plain JavaScript / CommonJS retained |
| Linting / formatting tooling (ESLint, Prettier) | ✅ Yes | Not introduced |
| Historical docs (`docs/`, `blitzy/documentation/`) | ✅ Yes | Preserved byte-for-byte unchanged |
| Dev dependencies | ✅ Yes | None added — tests use Node.js built-in `node:test` |

---

## 6. Risk Assessment

| Risk | Category | Severity | Probability | Mitigation | Status |
|------|----------|----------|-------------|------------|--------|
| Production deploys could reuse the self-signed `certs/server.{key,crt}` dev certs if operator forgets to override `HTTPS_KEY_PATH` / `HTTPS_CERT_PATH` | Security | High | Medium | Add a runbook check + a startup warning that detects `subject=/CN=localhost` and emits a stderr warning when `NODE_ENV=production`; document explicitly in `SECURITY.md` §HTTPS Support and `README.md` | Open — operator task |
| Production `CORS_ORIGINS` left at dev default `http://localhost:3000` would block actual production frontends | Integration | High | Low | Documented in `README.md` and `.env.example` with explicit operator-action call-out; future enhancement: emit a warning when `NODE_ENV=production` and `CORS_ORIGINS` matches the dev default | Open — operator task |
| Rate-limit accounting attributes requests to the proxy IP instead of client IP when deployed behind a reverse proxy without `TRUST_PROXY=true` | Operational | Medium | Medium | Document the requirement in `SECURITY.md` (Operator Hardening Recommendations) and in `.env.example`; require end-to-end validation post-deploy that `RateLimit-Remaining` decrements correctly across distinct client IPs | Open — operator task |
| In-memory rate-limit store does not coordinate across multiple Node.js process replicas; horizontal scaling would weaken the rate limit | Operational | Medium | Low | Explicitly out of AAP scope (§0.5.2) — Redis/Memcached adapters available as separate packages; documented as a future enhancement in `SECURITY.md` | Accepted — by design |
| Operator misconfigures `CORS_ORIGINS='*'` alongside `CORS_CREDENTIALS=true` | Security | Medium | Low | Structural validation in `src/config/index.js` rejects this combination at config load; process exits with descriptive error before listener binds | Mitigated — config-load guard |
| Stack traces leak in dev mode if `NODE_ENV` is not set to `production` in production deploys | Security | Medium | Low | `src/middleware/errorHandler.js` gates verbosity on `process.env.NODE_ENV === 'production'`; `.env.example` documents the requirement; production deploys must set `NODE_ENV=production` explicitly | Mitigated — gated by env |
| Body-parser DoS via oversized payloads | Security | Low | Low | `BODY_LIMIT=10kb` default in both `express.json` and `express.urlencoded`; produces 413 Payload Too Large on oversized; configurable via env | Mitigated — body limit |
| Validation bypass via prototype pollution in urlencoded parser | Security | Low | Low | `express.urlencoded({extended: false})` uses Node's built-in `querystring` parser instead of `qs` (no prototype-pollution attack surface) | Mitigated — extended:false |
| `FORCE_HTTPS=true` 301 redirect open-redirect (CWE-601) | Security | High | None observed | Redirect target constructed from TRUSTED `config.https.host`/`config.https.port`, never from `req.headers.host` | Mitigated — trusted config |
| `SIGTERM`/`SIGINT` spam during shutdown causes duplicate `server.close()` calls | Operational | Low | Low | `isShuttingDown` boolean guard in `server.js` short-circuits repeated signals | Mitigated — idempotency guard |
| Shutdown drain stalls indefinitely (e.g., a hung keep-alive socket) | Operational | Low | Low | 10-second `.unref()`'d safety timer forces process exit; `.unref()` ensures the timer itself does not block the event loop | Mitigated — safety timer |
| 6 transitive packages introduce unknown future CVEs | Security | Medium | Medium | `npm audit` currently reports 0 vulnerabilities; operator should re-run `npm audit` on each deploy; consider adding `npm audit --audit-level=high` as a CI gate | Open — ongoing monitoring |
| Helmet's default CSP policy (`default-src 'self'`) may be too restrictive for some client integrations | Integration | Low | Low | If a client legitimately needs to load external assets via this endpoint, the CSP policy in `src/middleware/security.js` can be customized; current behavior is documented in `SECURITY.md` §Security Headers | Documented — operator-configurable |
| Production-mode 5xx scrubbing might hide useful debugging information from logs | Operational | Low | Medium | Generic `{error:'Internal Server Error'}` is sent in the response; full `err.message` and `err.stack` are still logged to stderr via `console.error` for operator inspection | Mitigated — stderr retains detail |
| Node.js v21+ unsupported by `engines.node` pin | Operational | Low | Low | `package.json` `engines.node` pins to `>=20.0.0 <21.0.0`; npm emits an EBADENGINE warning if Node.js v21+ is used; documented in README.md | Mitigated — explicit engines |

### 6.1 Risk Severity Distribution

- **High severity**: 3 open (operator-task; production TLS, production CORS, reverse-proxy posture) + 1 mitigated (CWE-601 open redirect)
- **Medium severity**: 5 (1 mitigated, 1 accepted, 2 open ongoing, 1 mitigated by env gate)
- **Low severity**: 7 (all mitigated)

---

## 7. Visual Project Status

### 7.1 Project Completion Pie Chart

```mermaid
%%{init: {'theme':'base','themeVariables':{'pie1':'#5B39F3','pie2':'#FFFFFF','pieStrokeColor':'#B23AF2','pieStrokeWidth':'2px','pieTitleTextSize':'18px','pieSectionTextSize':'14px'}}}%%
pie title Project Hours Breakdown — 79.9% Complete
    "Completed Work" : 67.5
    "Remaining Work" : 17.0
```

**Legend**:
- Dark Blue (#5B39F3) — Completed (67.5h)
- White (#FFFFFF) — Remaining (17.0h)

> *Cross-section integrity check*: "Remaining Work" value (17.0) matches Section 1.2 "Remaining Hours" (17.0) and Section 2.2 "Total Remaining" (17.0) ✓

### 7.2 Remaining Work by Priority

```mermaid
%%{init: {'theme':'base','themeVariables':{'pie1':'#B23AF2','pie2':'#5B39F3','pie3':'#A8FDD9','pieStrokeColor':'#B23AF2','pieStrokeWidth':'2px','pieTitleTextSize':'18px','pieSectionTextSize':'14px'}}}%%
pie title Remaining Work by Priority (17.0h total)
    "High (7.0h)" : 7.0
    "Medium (5.5h)" : 5.5
    "Low (4.5h)" : 4.5
```

**Priority distribution**:
- **High (7.0h)** — Production TLS certs (3.0h) + Production CORS_ORIGINS (1.0h) + Reverse-proxy posture (3.0h)
- **Medium (5.5h)** — Process supervisor (4.0h) + Rate-limit tuning (1.5h)
- **Low (4.5h)** — Logging backend (2.5h) + Post-deploy smoke test (2.0h)
- **Total**: 7.0 + 5.5 + 4.5 = **17.0h** ✓

### 7.3 AAP Requirement Completion Status

```mermaid
%%{init: {'theme':'base','themeVariables':{'pie1':'#5B39F3','pie2':'#FFFFFF','pieStrokeColor':'#B23AF2','pieStrokeWidth':'2px','pieTitleTextSize':'18px','pieSectionTextSize':'14px'}}}%%
pie title AAP Requirements R-1 through R-7 — 7/7 Completed
    "Completed (7 requirements)" : 7
    "Not Started" : 0
```

**Status**: 7/7 AAP requirements (R-1 Security headers, R-2 Input validation, R-3 Rate limiting, R-4 HTTPS support, R-5 Update dependencies, R-6 Add helmet.js, R-7 Configure CORS policies) are fully implemented, tested, and runtime-validated.

---

## 8. Summary & Recommendations

### 8.1 Achievements

The project is **79.9% complete** against the full AAP-scoped + path-to-production work universe. All seven explicit AAP requirements (R-1 through R-7) are fully implemented, tested via the in-process `node:test` suite (10/10 pass), and verified via end-to-end curl-based runtime smoke testing. The canonical `GET /` backward-compatibility contract is preserved byte-for-byte (exact 14-byte `Hello, World!\n` response, `text/plain`, status 200) as required by AAP §0.7.1. The codebase compiles cleanly (`node --check` passes on all 9 `.js` files), reports zero `npm audit` vulnerabilities across 76 resolved packages, and the working tree is committed cleanly on the `blitzy-18a13d61-4528-411e-9bed-22e1863fb067` branch through commit `2cce6df`.

The architectural refactor from the 14-line raw-`http` fixture to a layered Express application introduces the canonical security middleware ordering (helmet → cors → body parsers → rate-limit → routes → 404 → error handler) and externalizes 15 configuration values through `dotenv`, while explicitly preserving the loopback default (`127.0.0.1:3000`) for backward compatibility with existing operator workflows.

### 8.2 Remaining Gaps

The 17.0h remaining work consists entirely of operator-driven path-to-production activities that lie outside the autonomous-agent scope by their nature: production TLS certificate provisioning (operator must supply their own CA-signed certs), production CORS_ORIGINS configuration (operator must enumerate their actual frontend origins), reverse-proxy validation (requires the operator's actual proxy stack), process supervisor authoring (operator's choice of systemd vs pm2 vs k8s), production rate-limit tuning (requires actual traffic profile), observability backend integration (operator's choice of logging destination), and post-deploy smoke testing (operator's deploy pipeline).

These items were explicitly placed out of AAP scope per §0.5.2 but are necessary path-to-production steps; they remain represented in Section 2.2 for completeness.

### 8.3 Critical Path to Production

1. **First**: provision and install production TLS certificates; set `HTTPS_KEY_PATH` and `HTTPS_CERT_PATH` environment variables; verify HTTPS listener starts cleanly
2. **Next**: configure production `CORS_ORIGINS` with the actual frontend origin list; verify wildcard + credentials rejection still applies
3. **Next**: front the server with a reverse proxy; set `TRUST_PROXY=true`; verify end-to-end that `RateLimit-Remaining` decrements correctly per client IP (not per proxy IP)
4. **Next**: author the process supervisor configuration (systemd or pm2); verify `SIGTERM` is forwarded correctly to the Node.js process for graceful shutdown
5. **Next**: tune `RATE_LIMIT_WINDOW_MS` and `RATE_LIMIT_MAX` based on the observed production traffic profile
6. **Next**: wire `console.log`/`console.error` into the operator's structured logging backend
7. **Final**: execute the post-deploy end-to-end smoke test covering canonical `GET /`, `POST /echo` validation, CORS preflight, and rate-limit threshold

### 8.4 Success Metrics

| Metric | Target | Actual | Status |
|--------|--------|--------|--------|
| AAP requirements R-1..R-7 implemented | 7/7 | 7/7 | ✅ |
| Backward-compatibility (`GET /` 14-byte canonical response) | Byte-exact | Byte-exact (verified via `wc -c`) | ✅ |
| Tests passing | 100% | 10/10 (100%) | ✅ |
| Compilation errors | 0 | 0 | ✅ |
| `npm audit` high/critical vulnerabilities | 0 | 0 | ✅ |
| HTTPS opt-in with fail-fast | Yes | Yes | ✅ |
| Historical artifacts preserved unchanged | Yes | Yes | ✅ |
| Production stack-trace suppression | Yes | Yes (verified) | ✅ |
| Out-of-scope dependencies introduced | 0 | 0 | ✅ |
| Documentation completeness | Operator-runnable | README + SECURITY + certs/README all present | ✅ |

### 8.5 Production Readiness Assessment

**Code-level production readiness: HIGH.** The codebase implements all seven AAP security requirements, passes all quality gates, and exhibits the defensive patterns required for production deployment (fail-fast HTTPS startup, idempotent graceful shutdown, production-mode error suppression, CWE-601 open-redirect mitigation, CORS wildcard+credentials rejection at load, defense-in-depth `X-Powered-By` removal).

**Deployment-level production readiness: PENDING OPERATOR ACTION.** The 17.0h remaining work involves operator-specific configuration choices (TLS authority, CORS origin list, reverse-proxy stack, process supervisor) that cannot be authored autonomously. With those tasks completed, the project will be ready for production deployment.

---

## 9. Development Guide

### 9.1 System Prerequisites

| Component | Required Version | Verification Command | Expected Output |
|-----------|------------------|----------------------|-----------------|
| Node.js | `>=20.0.0 <21.0.0` (per `package.json` `engines.node`) | `node --version` | `v20.x.y` (e.g., `v20.20.2`) |
| npm | 10.x or 11.x | `npm --version` | `10.x.y` or `11.x.y` (e.g., `11.1.0`) |
| OpenSSL | Any current version (for dev cert generation; only needed if running HTTPS locally) | `openssl version` | `OpenSSL 3.x.y ...` |
| Operating system | Linux, macOS, or Windows with POSIX-compatible shell | — | — |
| Hardware | 512MB RAM, 100MB disk for `node_modules/` | — | — |

### 9.2 Environment Setup

#### Step 1 — Clone the repository and check out the branch

```bash
git clone <repository-url>
cd hao-backprop-test
git checkout blitzy-18a13d61-4528-411e-9bed-22e1863fb067
```

#### Step 2 — Create your `.env` file from the documented template

```bash
cp .env.example .env
```

The `.env` file is gitignored. Edit it to override any default; the supplied defaults are sufficient for local development.

#### Step 3 — Review the 15 configuration keys

See Appendix E for the full reference. Key dev-relevant defaults:
- `NODE_ENV=development` (error responses include stack traces for debugging)
- `HOST=127.0.0.1`, `PORT=3000` (preserves original fixture binding)
- `HTTPS_ENABLED=false` (default plain-HTTP only)
- `CORS_ORIGINS=http://localhost:3000` (dev origin)
- `RATE_LIMIT_WINDOW_MS=900000`, `RATE_LIMIT_MAX=100` (100 req per 15 minutes per client)

### 9.3 Dependency Installation

#### Step 1 — Install runtime dependencies

```bash
npm install
```

**Expected output**: resolution of 76 packages (the 6 direct deps from `package.json` plus their transitive dependencies). `package-lock.json` is created/updated. **0 vulnerabilities reported.**

#### Step 2 — Verify no audit findings

```bash
npm audit
```

**Expected output**: `found 0 vulnerabilities`.

#### Step 3 — Verify syntax compiles cleanly (optional sanity check)

```bash
for f in server.js src/app.js src/config/index.js src/middleware/*.js src/routes/*.js tests/*.js; do node --check "$f" && echo "OK: $f"; done
```

**Expected output**: 9 `OK:` lines, one per `.js` file.

### 9.4 Running the Test Suite

```bash
npm test
```

**Expected output** (full TAP-formatted output, abbreviated below):
```
TAP version 13
# Subtest: GET / returns canonical Hello, World! response (backward-compat)
ok 1 - GET / returns canonical Hello, World! response (backward-compat)
...
ok 10 - Rate limit returns 429 after exceeding configured max
1..10
# tests 10
# pass 10
# fail 0
# duration_ms ~210
```

### 9.5 Application Startup

#### Mode 1 — HTTP only (default, preserves original fixture behavior)

```bash
npm start
```

**Expected startup log**:
```
HTTP listening on http://127.0.0.1:3000/
```

#### Mode 2 — HTTP + HTTPS (opt-in)

**First, generate a self-signed dev certificate** (only required once; resulting files are gitignored):

```bash
mkdir -p certs
openssl req -x509 -newkey rsa:4096 -nodes \
  -keyout certs/server.key \
  -out certs/server.crt \
  -days 365 \
  -subj "/CN=localhost"
chmod 600 certs/server.key
```

**Then start with HTTPS enabled**:

```bash
HTTPS_ENABLED=true npm start
```

**Expected startup log** (both listeners):
```
HTTP listening on http://127.0.0.1:3000/
HTTPS listening on https://127.0.0.1:3443/
```

#### Mode 3 — Production-mode error handling

```bash
NODE_ENV=production npm start
```

Stack traces are suppressed in all error responses; 5xx responses return generic `{error:'Internal Server Error'}`.

### 9.6 Verification Steps

#### Verify backward-compatibility canonical response

```bash
curl -s http://127.0.0.1:3000/ | wc -c
```

**Expected output**: `14` (the exact byte count of `Hello, World!\n`).

#### Verify response headers

```bash
curl -sI http://127.0.0.1:3000/
```

**Expected headers present** (selected highlights):
- `HTTP/1.1 200 OK`
- `Content-Type: text/plain; charset=utf-8`
- `Content-Length: 14`
- `Content-Security-Policy: default-src 'self'; ...`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: SAMEORIGIN`
- `Referrer-Policy: no-referrer`
- `Cross-Origin-Resource-Policy: same-origin`
- `Origin-Agent-Cluster: ?1`
- `X-Permitted-Cross-Domain-Policies: none`
- `RateLimit-Limit: 100`
- `RateLimit-Remaining: 99`
- `RateLimit-Reset: 900`
- `RateLimit-Policy: 100;w=900`
- `Access-Control-Expose-Headers: RateLimit-Limit,RateLimit-Remaining,RateLimit-Reset`

**Expected headers ABSENT** (verify by their absence in `curl -sI` output):
- `X-Powered-By` (helmet default + `app.disable('x-powered-by')` defense-in-depth)
- `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` (legacy, suppressed by `legacyHeaders:false`)

#### Verify CORS preflight

```bash
curl -sI -X OPTIONS http://127.0.0.1:3000/ \
  -H 'Origin: http://localhost:3000' \
  -H 'Access-Control-Request-Method: POST'
```

**Expected output**: `HTTP/1.1 204 No Content` with `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods: GET,HEAD,POST,OPTIONS`, `Access-Control-Allow-Headers`, `Access-Control-Max-Age: 600`.

#### Verify `POST /echo` happy path

```bash
curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"message":"hi there"}' http://127.0.0.1:3000/echo
```

**Expected output**: `{"echoed":"hi there"}` (HTTP 200).

#### Verify `POST /echo` validation rejection

```bash
curl -s -X POST -H 'Content-Type: application/json' \
  -d '{}' http://127.0.0.1:3000/echo
```

**Expected output**: HTTP 400 with structured `errors` array.

#### Verify 404 path

```bash
curl -s -o /dev/null -w "%{http_code} %{content_type}\n" http://127.0.0.1:3000/nonexistent
```

**Expected output**: `404 application/json; charset=utf-8`.

#### Verify HTTPS (when `HTTPS_ENABLED=true`)

```bash
curl --insecure -s https://127.0.0.1:3443/ | wc -c
```

**Expected output**: `14`. The `--insecure` flag is required because the dev cert is self-signed; production deploys with CA-signed certs should drop `--insecure`.

#### Verify HTTPS fail-fast

```bash
HTTPS_ENABLED=true \
  HTTPS_KEY_PATH=/nonexistent/path.key \
  HTTPS_CERT_PATH=/nonexistent/path.crt \
  npm start
```

**Expected output**: process exits with code 1; stderr emits a descriptive error referencing `ENOENT: no such file or directory`.

### 9.7 Graceful Shutdown

Send `SIGINT` (Ctrl+C in foreground) or `SIGTERM` (kill signal). Expected log sequence:
```
[server] Received SIGINT, closing listeners...
[server] All listeners closed. Exiting.
```

Process exits with code 0. The `isShuttingDown` idempotency guard handles repeated signals safely. A 10-second `.unref()`'d safety timer forces exit if drain stalls.

### 9.8 Common Issues and Resolutions

| Symptom | Cause | Resolution |
|---------|-------|------------|
| `npm install` reports vulnerabilities | Dependency tree has accumulated CVEs since the lockfile was authored | Run `npm audit fix`; if breaking changes are required, review and update affected dependency major versions |
| `Error: listen EADDRINUSE: address already in use 127.0.0.1:3000` | Another process is bound to port 3000 | Either stop the conflicting process (`lsof -i :3000`) or override the port via `PORT=3001 npm start` |
| Startup error `ENOENT: no such file or directory, open './certs/server.key'` | `HTTPS_ENABLED=true` but cert paths missing | Generate dev certs per §9.5 Mode 2 OR set `HTTPS_ENABLED=false` to disable HTTPS |
| `RateLimit-Remaining` does not decrement across distinct client IPs when behind a reverse proxy | `TRUST_PROXY=false` (default); Express does not honor `X-Forwarded-For` | Set `TRUST_PROXY=true` AND confirm reverse proxy forwards `X-Forwarded-For` |
| 403 from CORS on browser fetch | Client origin not in `CORS_ORIGINS` allowlist | Add the origin to the comma-separated `CORS_ORIGINS` env value and restart |
| Process exits immediately with `Configuration error: CORS_ORIGINS='*' is incompatible with CORS_CREDENTIALS=true` | Forbidden combination | Either set explicit origins (recommended) OR set `CORS_CREDENTIALS=false` |
| 413 Payload Too Large on `POST /echo` | Body exceeds `BODY_LIMIT` (default 10kb) | Increase `BODY_LIMIT` env var (e.g., `BODY_LIMIT=100kb`) or reduce payload size |
| Stack traces appearing in production response bodies | `NODE_ENV` not set to `production` | Set `NODE_ENV=production` in the production environment |
| `npm WARN EBADENGINE` on Node.js v21+ | `engines.node` pinned to `<21.0.0` | Downgrade to Node.js v20.x OR (advanced) update `engines.node` in `package.json` after verifying compatibility |

---

## 10. Appendices

### Appendix A — Command Reference

| Command | Purpose |
|---------|---------|
| `npm install` | Install runtime dependencies; generate `node_modules/` and `package-lock.json` |
| `npm audit` | Report vulnerabilities in dependency tree |
| `npm test` | Run the `node:test` suite (`node --test tests/`) |
| `npm start` | Launch the server (`node server.js`) — HTTP only by default |
| `HTTPS_ENABLED=true npm start` | Launch with HTTPS listener in addition to HTTP listener |
| `NODE_ENV=production npm start` | Launch with production-mode error handling (no stack traces) |
| `node --check <file.js>` | Verify syntax of a single `.js` file without executing |
| `curl -s http://127.0.0.1:3000/` | Smoke-test the canonical `GET /` endpoint |
| `curl -sI http://127.0.0.1:3000/` | Inspect response headers |
| `curl -s -X POST -H 'Content-Type: application/json' -d '{"message":"hi"}' http://127.0.0.1:3000/echo` | Smoke-test `POST /echo` with valid body |
| `curl -sI -X OPTIONS http://127.0.0.1:3000/ -H 'Origin: http://localhost:3000' -H 'Access-Control-Request-Method: POST'` | Smoke-test CORS preflight |
| `openssl req -x509 -newkey rsa:4096 -nodes -keyout certs/server.key -out certs/server.crt -days 365 -subj "/CN=localhost"` | Generate self-signed dev TLS certificate |

### Appendix B — Port Reference

| Port | Protocol | Default Binding | Purpose | Environment Override |
|------|----------|-----------------|---------|----------------------|
| 3000 | HTTP | `127.0.0.1` | Plain-HTTP listener (always on) | `PORT`, `HOST` |
| 3443 | HTTPS | `127.0.0.1` | HTTPS listener (opt-in via `HTTPS_ENABLED=true`) | `HTTPS_PORT`, `HTTPS_HOST` |

### Appendix C — Key File Locations

| Path | Role | LOC |
|------|------|-----|
| `server.js` | Bootstrap entry point: dotenv load → `createApp(config)` → HTTP + (conditional) HTTPS listeners → graceful shutdown handlers | 383 |
| `src/app.js` | Express application factory `createApp(config)`; middleware ordering + 404 + error handler | 244 |
| `src/config/index.js` | Env-driven configuration loader; 15 keys; freeze + validation; `dotenv` first call | 337 |
| `src/middleware/security.js` | helmet + cors + body parsers + rate-limit composer; canonical ordering | 400 |
| `src/middleware/validation.js` | `express-validator` chains (`echoValidator`) + `handleValidationErrors` aggregator | 207 |
| `src/middleware/errorHandler.js` | 4-arg Express error handler; production stack suppression; 5xx scrubbing | 180 |
| `src/routes/index.js` | Router: `GET /` (canonical) + `POST /echo` (validator-protected) | 201 |
| `tests/security.test.js` | 4 security smoke tests (helmet, X-Powered-By, CORS preflight, rate-limit 429) | 639 |
| `tests/routes.test.js` | 6 route tests including backward-compat byte-exact assertion | 718 |
| `.env.example` | Documented template enumerating 15 env keys with safe defaults | 134 |
| `.gitignore` | Excludes `node_modules/`, `.env*`, `certs/*.{key,crt,pem,csr,p12,pfx}`, `coverage/`, logs | 55 |
| `package.json` | Manifest: name, version, deps, scripts, engines | — |
| `package-lock.json` | npm lockfile (lockfileVersion 3, 76 packages) | — |
| `README.md` | Operator-facing run commands, env var reference, supersession notice | 172 |
| `SECURITY.md` | Security architecture (13 sections), threat model, header reference, operator hardening recommendations | 633 |
| `certs/README.md` | TLS provisioning guide (dev cert via openssl; production operator-supplied) | 290 |
| `certs/server.crt`, `certs/server.key` | Dev TLS certificate and private key (gitignored; for local HTTPS testing only) | binary |
| `docs/visual-audit-report.md` | Historical Zero-State visual audit (preserved unchanged) | — |
| `blitzy/documentation/Project Guide.md` | Historical project guide (preserved unchanged) | — |
| `blitzy/documentation/Technical Specifications.md` | Historical tech spec (preserved unchanged; superseded for new scope by this AAP) | — |

### Appendix D — Technology Versions

| Technology | Version | Source |
|------------|---------|--------|
| Node.js (runtime) | v20.20.2 (engines: `>=20.0.0 <21.0.0`) | `package.json` `engines.node` |
| npm | 11.1.0 (10.x also supported) | `npm --version` |
| `express` | `^4.21.2` (resolved 4.22.2) | `package.json` `dependencies` |
| `helmet` | `^8.1.0` (resolved 8.2.0) | `package.json` `dependencies` |
| `cors` | `^2.8.5` (resolved 2.8.6) | `package.json` `dependencies` |
| `express-rate-limit` | `^7.5.0` (resolved 7.5.1) | `package.json` `dependencies` |
| `express-validator` | `^7.2.1` (resolved 7.3.2) | `package.json` `dependencies` |
| `dotenv` | `^16.4.7` (resolved 16.6.1) | `package.json` `dependencies` |
| Module system | CommonJS | `package.json` (no `"type":"module"`) |
| Test runner | `node:test` (built-in to Node.js v20.x) | — |
| TLS cert format (dev) | PEM (RSA 4096-bit, self-signed, `CN=localhost`) | `openssl` invocation in `certs/README.md` |
| Lockfile version | 3 (npm 7+) | `package-lock.json` `lockfileVersion` |

### Appendix E — Environment Variable Reference

The 15 documented configuration keys in `.env.example`. All have safe defaults; production deploys are expected to override at minimum `NODE_ENV`, `CORS_ORIGINS`, `HTTPS_ENABLED`, and the `HTTPS_*` cert paths.

| Env Var | Default | Description |
|---------|---------|-------------|
| `NODE_ENV` | `development` | Selects error-handler verbosity. `production` suppresses stack traces; 5xx returns generic `{"error":"Internal Server Error"}` |
| `HOST` | `127.0.0.1` | Plain-HTTP listener bind host. Defaults to loopback for backward compatibility |
| `PORT` | `3000` | Plain-HTTP listener bind port. Preserves original fixture default |
| `HTTPS_ENABLED` | `false` | When `true`, additionally start an HTTPS listener. Opt-in to preserve backward compatibility |
| `HTTPS_HOST` | `127.0.0.1` | HTTPS listener bind host |
| `HTTPS_PORT` | `3443` | HTTPS listener bind port |
| `HTTPS_KEY_PATH` | `./certs/server.key` | TLS private-key file path (read synchronously at startup; fail-fast on error) |
| `HTTPS_CERT_PATH` | `./certs/server.crt` | TLS certificate file path |
| `FORCE_HTTPS` | `false` | When `true`, plain-HTTP listener `301`-redirects to the HTTPS URL. Default `false` to preserve plain-HTTP backward compatibility |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated allowed origins. May be `*` for wildcard (incompatible with `CORS_CREDENTIALS=true`) |
| `CORS_CREDENTIALS` | `false` | Whether to set `Access-Control-Allow-Credentials: true`. Forbidden in combination with wildcard origin |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Rate-limit window in milliseconds (default 15 minutes) |
| `RATE_LIMIT_MAX` | `100` | Max requests per window per client |
| `BODY_LIMIT` | `10kb` | Maximum request body size for JSON and urlencoded parsers (DoS mitigation) |
| `TRUST_PROXY` | `false` | Whether Express should trust `X-Forwarded-*` headers. Set `true` ONLY behind a reverse proxy you trust |

### Appendix F — Developer Tools Guide

| Tool / Command | Use Case |
|----------------|----------|
| `node --check <file>` | Verify a `.js` file's syntax without executing |
| `node --test tests/` | Run the test suite (equivalent to `npm test`) |
| `node --test --test-reporter=tap tests/` | Run tests with explicit TAP reporter (default) |
| `node --inspect server.js` | Launch the server with Chrome DevTools debugger attached |
| `curl -v http://127.0.0.1:3000/` | Verbose curl request showing full request/response cycle |
| `lsof -i :3000` | Identify which process is bound to port 3000 (useful when EADDRINUSE) |
| `openssl x509 -in certs/server.crt -noout -text` | Inspect dev TLS certificate contents (subject, dates, key size) |
| `openssl x509 -in certs/server.crt -noout -enddate` | Check certificate expiration date |
| `git log --oneline blitzy-18a13d61-4528-411e-9bed-22e1863fb067` | View full commit history on the security-hardening branch (20 commits) |
| `git diff --stat origin/18-May...HEAD` | Diffstat against the base branch (16 files, +5526 / −21) |

### Appendix G — Glossary

| Term | Definition |
|------|------------|
| **AAP** | Agent Action Plan — the verbatim work order and supplemental technical interpretation governing this implementation |
| **Canonical response** | The exact 14-byte `Hello, World!\n` body, `text/plain; charset=utf-8` content type, status 200 — preserved on `GET /` over plain HTTP for backward compatibility with the Backprop integration test fixture's existing consumers |
| **Listener parity** | Both HTTP and HTTPS listeners share the same Express `app` instance, ensuring identical middleware behavior and route semantics across both transports |
| **Fail-fast** | When `HTTPS_ENABLED=true` and the TLS material cannot be read, the process exits with code 1 immediately rather than falling through to HTTP-only |
| **CWE-601** | Common Weakness Enumeration #601 — Open Redirect. Mitigated in the optional `FORCE_HTTPS=true` redirect by constructing the redirect target from TRUSTED config values, never from `req.headers.host` |
| **RFC-draft `RateLimit-*` headers** | The IETF draft (`draft-ietf-httpapi-ratelimit-headers`) standard rate-limit response headers (`RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`) emitted by `express-rate-limit` when `standardHeaders:true` |
| **Legacy `X-RateLimit-*` headers** | The older non-standard `X-RateLimit-Limit/Remaining/Reset` headers. Suppressed in this build via `legacyHeaders:false` |
| **Idempotency guard** | The `isShuttingDown` boolean flag in `server.js` that short-circuits repeated `SIGTERM`/`SIGINT` signals during shutdown, preventing duplicate `server.close()` calls |
| **Defense-in-depth (`X-Powered-By`)** | Both helmet's default removal AND an explicit `app.disable('x-powered-by')` call in `src/app.js` — belt-and-suspenders in case helmet is later reconfigured |
| **Listener** | A bound TCP socket (HTTP listener at `127.0.0.1:3000`, HTTPS listener at `127.0.0.1:3443`) created by `http.createServer(app).listen(...)` or `https.createServer(tlsOptions, app).listen(...)` |
| **Supersession** | The explicit rescission of the prior governing constraints (C-001 zero-deps, FROZEN, LOOPBACK, NO-CONFIG) and ADRs (ADR-001 through ADR-005) declared in `blitzy/documentation/Technical Specifications.md` §2.4.1 and §5.3.6 for the scope of this work order. The historical tech spec is preserved unchanged as a record of the prior posture. |
| **Path-to-production** | Standard operator-driven activities required to deploy the AAP deliverables (production TLS provisioning, production CORS configuration, reverse-proxy posture, process supervisor, observability hookup, post-deploy smoke test) that are necessary for production rollout but lie outside autonomous-agent reach |
