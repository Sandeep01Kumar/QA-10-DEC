# 1. Executive Summary

## 1.1 Project Overview

`nodejs-tutorial-hello-world` is a three-file, framework-free Node.js HTTP server showing, in one readable file, how a request travels from socket to response through the built-in `http` module: one route answers, one catch-all refuses, one console line per request, one validated port, one clean shutdown. It replaces a 342-byte placeholder that answered every request on a hard-coded `127.0.0.1:3000` and logged nothing. Its audience is a beginner reading the code and a reviewer running the documented commands; its value is a reference implementation with nothing between the request and the code that answers it. Scope is `server.js`, `package.json` and `README.md`: no dependencies, no build step, no test framework, no container.

## 1.2 Completion Status

```mermaid
pie title Project Hours Delivered
    "Completed Work" : 62
    "Remaining Work" : 3.5
```

**95% complete** — 62 ÷ 65.5 × 100 = 94.66, reported as 95. Color key: Completed work Dark Blue `#5B39F3`; Remaining work White `#FFFFFF`. All 28 requirements are implemented and 25 of 25 acceptance gates observed passing; the 3.5 remaining hours are verification depth, not code.

| Metric | Value |
|---|---|
| Total Hours | 65.5 |
| Completed Hours (Baseline: Human with agentic-assist) | 62 |
| Remaining Hours | 3.5 |

## 1.3 Key Accomplishments

- **`GET /hello` answers exactly once** — 200, `text/plain`, 11-byte `Hello world`, no chunked framing.
- **Default-deny routing on method and pathname** — every other delivered request answers a 9-byte `404`, with no `405`.
- **One request record per request** — ISO-8601 timestamp, method, pathname; written before routing.
- **Validated configuration** — default `3000`, `PORT` override, strict `1024`–`65535` enforced before any bind.
- **Failure and lifecycle handling that names what happened** — `EADDRINUSE` with the attempted port; `SIGINT` releases the port in 7 ms and exits `0`.
- **Zero dependencies** — one `require('http')`, seven manifest fields, no lockfile, no build step.

## 1.4 Critical Unresolved Issues

Five open items remain; none is an unmet acceptance gate and none blocks release.

| Issue | Impact | Owner | ETA |
|---|---|---|---|
| The `EACCES` bind branch and the post-bind `Server error:` branch exist but no run has reached either live | Two diagnostics are verified by inspection only | Engineering | Next session (1.5 h) |
| The declared floor (Node 18.0.0–18.1.0, where `closeAllConnections` is absent) was shape-tested, not run on a real install | The expected 5 s keep-alive wait there is reasoned, not measured | QA | Before pinning 18.x (2.0 h) |
| A `SIGINT` in the ~2–28 ms before Node runs its first statement exits `130` with no output | Accepted residual: no statement of the file runs in that window | None | Closed as accepted |
| Two reachable stderr families — `Server error:`, `Cannot close server:` — are not in the README | A debugging reader meets unexplained text | Documentation | Optional |
| On the repeated-interrupt path the exit waits for stdout to drain | A pipe whose reader never drains keeps the process alive; a terminal drains continuously | Operations | Closed as accepted |

## 1.5 Access Issues

No access issues identified: no credential, third-party service or elevated privilege is required.

## 1.6 Recommended Next Steps

1. **[High]** Exercise the `EACCES` and post-bind `Server error:` branches against a live process and record both lines.
2. **[Medium]** Run the documented battery on Node 18.0.0 and 18.1.0 to measure the close timing and the escalation there.
3. **[Low]** Pin the runtime to Node 18.2.0 or newer, so the connection drop is immediate rather than waiting 5 s.
4. **[Low]** Bind to loopback or add a proxy if it is ever exposed beyond a lesson.

# 2. Project Hours Breakdown

## 2.1 Completed Work Detail

| Component | Hours | Description |
|---|---|---|
| HTTP routing and response writing — `server.js` (`ROUTES`, `DEFAULT_ROUTE`, `resolveRoute`, `sendText`, `handleRequest`) | 10 | The two response contracts and every matching rule behind them: method plus pathname lookup with no `405`, query ignored for matching and stripped from the record, no trailing-slash normalisation, case-sensitive and exact-path comparison only, dot segments resolved by the parser, percent-encoding preserved, and the parse-failure fallback that answers the `404` contract instead of throwing. One `Content-Type` header and a single `res.end()` so the runtime computes `Content-Length` and never chunks. |
| Port resolution and configuration diagnostics — `server.js` (`resolvePort`) | 9 | Absent `PORT` yields `3000`; a present value is trimmed, must be digits only and must fall in `1024`–`65535`, checked before any bind. Rejection writes one actionable stderr line, escapes control characters in the echoed value, bounds it while naming its true length, and exits `1`. Message text is built from the module's own bounds, so a future range change cannot leave the diagnostics stale. |
| Request logging — `server.js` (`formatTimestamp`, `logRequest`) | 6 | One record per delivered request, emitted before the routing decision: ISO-8601 UTC timestamp, uppercase method, parsed pathname, three space-separated fields and no literal brackets. The query string is omitted; a target the URL parser rejects is logged raw so the line is never blank; C0 and DEL characters are percent-escaped so a record cannot be forged or split. |
| Process lifecycle — `server.js` (`start`, `createServer`, `handleServerError`, `shutdown`) | 14 | Startup line from the `'listening'` event carrying the bound port; bind failures classified as `EADDRINUSE`, `EACCES` or other, each with a stderr line naming the attempted port and exit `1`; post-bind runtime errors reported as such without faking a failed start; `SIGINT` shutdown with a re-entry latch, a guarded connection drain, close-error reporting, and a flush-safe forced exit on a repeated interrupt that preserves any status already recorded. |
| Manifest rewrite and dependency removal — `package.json` | 2 | The seven specified fields with their exact values — name, version, description, `main` `server.js`, `scripts.start` `node server.js`, `engines.node` `>=18.0.0`, five keywords — and no dependency, devDependency, `test` script, `type` or `private` key. The zero-package lockfile that recorded the old project identity was removed so the repository holds exactly three files. |
| Documentation — `README.md` | 8 | The eight content areas — purpose, prerequisites, installation, execution, configuration, testing, expected output, shutdown — with the `curl` example, the startup line, the request-record shape, both response blocks with the real runtime header order, both stderr messages with exit `1`, the CTRL+C pair, the forced-interrupt paragraph and the Node 18.2.0 scoping of the connection drop. |
| Verification executed against the live process | 9 | The plan's readiness battery run as documented commands: the routing matrix, the log record, the configuration and bind-failure matrices, the shutdown and interruption paths, both entry paths, and the latency, concurrency and memory instruments. |
| Static compliance passes | 4 | Style and naming read against the file, the fourteen-comment budget, the placeholder sweep, the prohibition audit (no framework, dynamic evaluation, filesystem, outbound request or persistence), and documentation-to-code consistency on every quoted literal. |
| **Total** | **62** | |

## 2.2 Remaining Work Detail

| Category | Hours | Priority |
|---|---|---|
| Exercise the two failure branches no run has reached ([FR-8] the `EACCES` bind branch and the post-bind `Server error:` branch) against a live process, and record the outcome | 1.5 | High |
| Run the documented command battery on the declared runtime floor — Node 18.0.0 and 18.1.0, where `closeAllConnections` is absent — and record the shutdown timing ([FR-7]) | 2.0 | Medium |
| **Total** | **3.5** | |

# 3. Test Results

No test framework, test file or `test` script exists in this project, and none may: the plan forbids a dependency, so `npm test` exits non-zero on npm's own missing-script error by design. Verification is the documented command battery run against the live process, exactly as the README tells a reader to run it. The totals below are from a full run on Node v22.23.5: **77 checks executed, 77 passed, 0 failed.**

| Area / Category | Framework | Tests | Passed | Failed | Coverage | What This Proves |
|---|---|---|---|---|---|---|
| Static, manifest and startup gates | `node --check`, `node -p`, `grep`, shell | 14 | 14 | 0 | n/a — no instrumentation (syntax, manifest values, one import, no placeholders, three tracked files, configured startup) | The three files are syntactically valid, the manifest carries exactly its seven specified values with no dependency key, and the process starts on the port it reports with an empty stderr |
| Response contracts and matching rules (E1–E4) | `curl`, raw TCP sockets | 23 | 23 | 0 | n/a — every contract row exercised live | `/hello` answers 200 with `text/plain`, an 11-byte body and no chunked framing, while every other request the parser delivers answers a 9-byte `404` — including method mismatches, a trailing slash, case variants, a longer path, percent-encoding and a 3,001-character target |
| Request log record (R2) | `curl`, `grep -E` | 6 | 6 | 0 | n/a — 21 of 21 emitted records inspected | Every record after the startup line is a three-field `<ISO-8601> <METHOD> <pathname>` line with no literal brackets, the query string is dropped, 404s and non-GET requests are logged, and an unparseable target is logged raw |
| Port configuration and diagnostics (FR-3, FR-4, R5) | shell, `node` | 9 | 9 | 0 | n/a — nine rejection classes plus the override | The default, the override and the `1024`–`65535` range behave as documented; every rejected value exits `1` with one actionable stderr line and nothing on stdout |
| Bind-failure diagnostics (FR-8, R4) | shell, `curl` | 3 | 3 | 0 | n/a — live occupied-port start | A start against an occupied port is refused with the attempted port named, exit `1`, no startup line, and the running holder keeps serving |
| Lifecycle and shutdown (FR-7, R3) | shell, `node` | 8 | 8 | 0 | n/a — graceful, repeated-interrupt and held-connection paths | `SIGINT` prints both lines, drops an idle keep-alive socket and releases the port in 7 ms against the 5 s keep-alive window, exiting `0`; with the drain API absent and a connection held mid-request, a second interrupt prints the forced line and exits `0` |
| Non-functional budgets | `curl -w`, `node` `http.get`, `ps` | 3 | 3 | 0 | n/a — loopback measurement | `/hello` averages 0.52 ms over 100 sequential requests, 50 concurrent requests all return 200 in 17 ms, and RSS moves 59,268 → 60,652 kB across 1,000 requests |
| Entry paths and documented-output agreement | `npm start`, `curl`, `grep` | 11 | 11 | 0 | n/a — both entry paths and every quoted literal | `npm start` runs the same program, prints the same application lines and releases the port, and every startup line, body, message and command in the README matches what the running server produces |

**Not Covered** — delivered behaviour that no test or command exercises, and what a human should check before release:

- **The `EACCES` bind branch** (`server.js:106-107`). It cannot be produced here: the `1024`–`65535` validation refuses every privileged port before a bind is attempted, and the host runs as `root`. A non-root run against a port below `1024`, bypassing the range check, is what would reach it.
- **The post-bind `Server error:` branch** (`server.js:99-102`). No accept-time error can be forced on this host; a descriptor-limit sweep crashes the runtime itself. Reaching it needs a gradually exhausted descriptor limit or a fault-injected socket.
- **A real Node 18.0.0 or 18.1.0 runtime.** Only v22.23.5 is installed. The branch where `closeAllConnections` is absent was exercised by deleting it in-process and holding a connection mid-request — the same code path, not the same runtime. The 5 s keep-alive wait that those versions impose is expected, not measured.
- **The control-character escaping in the log record** (`server.js:44`). Unreachable from the network: the HTTP parser answers `400` to a target carrying a control byte before the handler runs, and the WHATWG parser percent-encodes C0 inside a pathname. The escaping is defence in depth.
- **A `SIGINT` delivered in the ~2–28 ms before Node executes its first statement.** The process exits `130` with no output; this is the runtime's own signal disposition, and no line of `server.js` runs in that window.

# 4. Runtime Validation & UI Verification

The deliverable has no rendered surface — no markup, stylesheet or client-side code — so there is nothing to verify visually. What was driven at runtime is the process itself and its only external interface, HTTP/1.1 over a socket.

- ✅ **Startup** — `node server.js` on an explicit port prints `Server listening on port <port>` once, binds the port it names, and writes nothing to stderr.
- ✅ **`GET /hello` over a real HTTP client** — `curl -i` returns `HTTP/1.1 200 OK`, `Content-Type: text/plain`, `Content-Length: 11`, and an 11-byte `Hello world` body with no trailing newline.
- ✅ **404 catch-all** — `/invalid`, `POST`/`PUT`/`DELETE`/`PATCH`/`OPTIONS /hello`, `/hello/`, `/Hello`, `/hello/world`, `/hel%6Co` and a 3,001-character target all return `404 Not Found` with a 9-byte body; no `405` appears anywhere.
- ✅ **Parser-level classes** — `HEAD /hello` returns `404` with `Content-Type` and zero body bytes on the wire; `CONNECT` is closed with no reply; a target the parser rejects is answered `400` by the runtime and never logged.
- ✅ **Request logging** — every delivered request produces one `<ISO-8601 UTC> <METHOD> <pathname>` line before its response; the query string never appears; an unparseable target is logged raw.
- ✅ **Configuration and its rejections** — a `PORT` override binds and serves; `abc`, `1023`, `65536`, `0`, `3000abc`, `0x1F90`, a 21-digit value and an empty value each exit `1` with the documented stderr line and no listener.
- ✅ **Occupied port** — a second instance on a bound port exits `1`, names the attempted port, prints no startup line, and leaves the first instance serving `200`.
- ✅ **CTRL+C** — both shutdown lines in order, an idle keep-alive socket dropped, the port released, and exit status `0` in 7 ms.
- ✅ **Repeated CTRL+C on a stuck close** — with the drain API absent and a connection held mid-request, the second interrupt prints `Forced shutdown, exiting` after the queued output and exits `0`, with stderr empty and the port released.
- ⚠ **`npm start`** — runs the same program and prints the same application lines, but the shell reports `130` because npm is the foreground process that receives the interrupt; the README states this distinction.

There are no external integrations to exercise: the process makes no outbound request, reads no file, calls no service and stores nothing.

**Never exercised at runtime.** The `EACCES` bind branch and the post-bind `Server error:` branch were reached by no live run — the port range refuses privileged ports before any bind, so the first cannot occur here, and no accept-time error can be forced, so the second cannot either; both exist in `server.js:99-107` and were verified by reading. A real Node 18.0.0 or 18.1.0 installation was not available, so that runtime's expected 5 s keep-alive wait is reasoned and shape-tested rather than measured. The log record's control-character escaping is unreachable from the network and was exercised only in-process.

# 5. Compliance & Quality Review

## 5.1 Compliance Matrix

| # | Deliverable / Standard | Status | Evidence |
|---|---|---|---|
| 1 | Three-file deliverable set, no extra artefacts (0.9.1, 0.11.1) | ✅ PASS | `git ls-files` lists exactly `server.js`, `package.json`, `README.md`; no lockfile, `node_modules`, test file, CI definition, container or `.gitignore` |
| 2 | Response contracts E1–E4 (0.7) | ✅ PASS | 23 live checks: 200 with an 11-byte `Hello world`; 404 with a 9-byte `Not Found` for every parser-delivered request, including `POST /hello` |
| 3 | Port configuration and validation (FR-3, FR-4, R5) | ✅ PASS | Default, override and nine rejection classes, each with the documented stderr line and exit `1` |
| 4 | Startup line and request logging (FR-5, FR-6, R1, R2) | ✅ PASS | Startup line from `'listening'` with the bound port; 21 of 21 records well-formed |
| 5 | Shutdown, exit status and interruption (FR-7, R3) | ✅ PASS | Two lines, drained connection, exit `0` in 7 ms; forced escalation on a held close also exits `0` |
| 6 | Bind-failure handling (FR-8, R4) | ✅ PASS (with a coverage caveat) | `EADDRINUSE` exercised live; `EACCES` and the post-bind class verified by reading only |
| 7 | Manifest metadata (FR-9, 0.11.1) | ✅ PASS | Seven fields with their exact values, no dependency or `test` key |
| 8 | Documentation completeness and accuracy (FR-10, 0.9.2) | ✅ PASS | Eight content areas; every quoted literal matches live output, including the differing shell status of the two entry paths |
| 9 | Dependency and prohibition set (0.5, 0.10.3) | ✅ PASS | One `require('http')`, no dependency keys, no `eval`/`fs`/`os`/outbound request, no persistence, input read only from the pathname |
| 10 | Code quality, style and comment budget (0.14.1, 0.14.2) | ✅ PASS | Ten single-concern functions, purpose-stating names, consistent formatting, exactly fourteen comments, no dead code |
| 11 | Non-functional budgets (0.8 rows 9–13) | ✅ PASS | 0.52 ms mean over 100 requests, 50 concurrent served, RSS stable across 1,000 requests |
| 12 | User-specified rules | ✅ PASS | Both rules were supplied with a name and no text, so neither states an obligation and nothing can depart from either |

## 5.2 AAP & Rule Divergences and Gaps

No departure from a user-specified rule exists: both rules arrive with a name and no text, so no clause exists to breach. Eleven divergences from the plan's own specification are recorded below; each was a deliberate decision taken during delivery, and none blocks release.

| # | What the AAP/Rule Required | What Was Delivered Instead | Why It Diverged | Impact | Remediation |
|---|---|---|---|---|---|
| D1 | 0.6.1's unit list plus 0.10.3's "the only mutable state is the server object" | A module-level `server` binding, a `shuttingDown` latch, and a per-server `listening` boolean (`server.js:15-16, 84`) | A parameterless `shutdown()` must reach the server object; idempotent shutdown and post-bind error classification each need one bit of lifecycle state | No request data is held and nothing is persisted | None — revisit only if a stricter reading is preferred |
| D2 | 0.6.1's `createServer()` and `handleServerError(error)` signatures | `createServer(port)` and `handleServerError(error, port, isListening)` (`server.js:82, 95`) | R4 requires the bind-failure message to name the attempted port, and 0.6.1 provides no channel for it | None | None |
| D3 | 0.6.1 enumerates six module constants | Seven, adding `MAX_SHOWN_PORT_LENGTH` (`server.js:6`) | The echoed `PORT` value must be bounded, and the bound needs one named source | None | None |
| D4 | 0.4.3 and R4 enumerate the stderr families: configuration and bind failures | Two further families exist — `Server error: <description>` for a post-bind error and `Cannot close server: <message>` for a failed close (`server.js:100, 132`) | R4 governs bind failures only; a post-bind error must not be reported as a failed start, and a failed close must not be swallowed | Reachable only on abnormal paths; the README does not enumerate them, so a debugging reader meets text the tutorial never mentions | Optional: add both lines to the README's error section, or leave the catalogue as the eight planned content areas define it |
| D5 | 0.6.1 lists `start()`'s steps in the order resolve, build, listen, log, register the signal handler | `SIGINT` is registered before `listen()` (`server.js:161-162`) | The handler must exist before the socket can bind or fail; 0.6.1 states responsibilities, not a fixed sequence | None observable — the startup line still comes from `'listening'` with the resolved port | None |
| D6 | 0.10.1 and 0.14.1 fix the CTRL+C output at two lines | A third shutdown-related line, `Forced shutdown, exiting`, exists on the repeated-interrupt path (`server.js:124`) | The escalation needs a visible final line, and that line's write is what makes the exit flush-safe; R3 leaves the message set an open choice | The specified CTRL+C sequence still prints exactly two lines | None |
| D7 | R3 rejects `process.exit()` in the same tick as a queued `console.log`, and the graceful path honours that | The repeated-interrupt path calls `process.exit()` from a stdout write callback (`server.js:124`) | On Node 18.0.0/18.1.0 a held connection keeps the close pending and a second interrupt is the operator's only way out; exiting from the write callback proves the queue drained, and R3 names the exit mechanism an open choice | A pipe whose reader never drains keeps the process alive on that path | None — the alternative is silent loss of queued output |
| D8 | E1's illustrative header list names `Date`, `Connection` and `Content-Length` | The README's response blocks show the real runtime order — `Content-Type`, `Date`, `Connection`, `Keep-Alive`, `Content-Length` — and include `Keep-Alive: timeout=5` | FR-10 requires documented output to equal a live `curl -i` run | A reader comparing against E1's enumeration sees one extra runtime header | None — the blocks are marked as varying per run and per connection where they do |
| D9 | 0.8's examples are written for port `3000` | Every documented example is written for `3000`, but no run bound `3000` here | The host shares ports with many concurrent checkouts; equivalence was proven on a private port with the port substituted, and `resolvePort` was evaluated directly for the default | A reader on a host where `3000` is taken must change the URLs; the Configuration section covers the override | None |
| D10 | 0.6.1 annotates `handleServerError` as `-> never` | It sets `process.exitCode = 1` and returns (`server.js:112`) | R4 requires the message to be flushed before the process ends, which a forced exit would truncate | None | None — 0.6.1's annotation and R4 conflict; R4 governs |
| D11 | The supplied seed README carried a "Do not touch!" directive | `README.md` at that path was rewritten to the requested content | The request names that exact path as a deliverable and fixes its content; 0.13 rules that the request governs where both fall on one path | None — sanctioned by the plan | None |

None of the eleven blocks release. Ten are settled outright by the plan or by a higher-ranked statement inside it; D4 leaves an optional documentation choice, and D7 a trade-off the operator of a piped instance should know. Those two are set out below.

**D4 — the two undocumented diagnostics.** Both new stderr families are reachable and neither is mentioned in the README. That is consistent with the plan, which scopes the documentation to eight content areas and does not ask for an exhaustive error catalogue; it also means a reader who hits `Cannot close server: Server is not running.` while debugging an abnormal close meets a message the tutorial never explains. Adding two lines under the existing error examples in the README closes the gap at negligible cost, and leaving them out keeps the documentation focused. The decision is a documentation one and changes no behaviour.

**D7 — the flush-safe forced exit.** On the repeated-interrupt path the process exits only after the queued output has been written, which is why 2,000 queued records reach a slow pipe intact. The cost is that a pipe whose reader neither drains nor closes will keep the process alive where an immediate exit would not. A terminal drains continuously, so the situation needs an unusual consumer; the alternative — exiting in the same tick — loses output silently. Operators piping the server's stdout into a program that may stop reading should know the trade-off was made deliberately.

# 6. Risk Assessment

| Risk | Category | Severity | Probability | Mitigation | Status |
|---|---|---|---|---|---|
| The listener binds every interface with no authentication, so any peer that can route to the host reaches both fixed responses | Security | Medium | Medium | Bind to loopback (`listen(port, '127.0.0.1')`) or front the service with a proxy wherever it is exposed beyond a lesson | Accepted by design |
| A `SIGINT` delivered in the ~2–28 ms before Node executes its first statement ends the process with status `130` and no output | Operational | Low | Low | Signal only after the startup line appears; a supervisor should gate readiness on the listening port | Accepted residual |
| `engines.node` admits end-of-life Node 18 lines, and on 18.0.0/18.1.0 the graceful close waits out the 5 s keep-alive timeout before exiting | Operational | Low | Medium | Run Node 18.2.0 or newer; the README documents the difference, and a second CTRL+C forces the close | Open, documented |
| No `SIGTERM` handler: a supervisor's conventional stop signal ends the process without the shutdown lines or a reported close | Operational | Low | High under container tooling | Send `SIGINT`, or trap `SIGTERM` at the deployment layer | Out of scope by design |
| Connection capacity and log volume are proportional to what a client chooses to send: no rate limiting or connection caps, and one stdout line per request | Security | Low | Medium | Default runtime header and keep-alive timeouts are the only guard; apply proxy-level limits if the service is ever exposed | Accepted by design |
| Console-only observability: a closed stdout consumer can surface as a stream error that ends the process, and liveness is inferable only from the port | Operational | Low | Low | Supervise with automatic restart and ship stdout to a collector | Accepted by design |
| The pre-18.2 shutdown path is shape-tested rather than measured on a real install, so a runtime-specific difference would not yet have shown | Technical | Low | Low | Run the documented battery on Node 18.0.0 and 18.1.0 | Open — remaining work |
| Client-visible gaps a strict consumer may trip on: `HEAD` responses carry no `Content-Length`, no `X-Content-Type-Options` header is sent, and a browser document load logs one `404` for `/favicon.ico` | Integration | Low | Low | Only relevant if a new route ever returns attacker-influenced content or a client size-checks with `HEAD`; the two fixed `text/plain` bodies need neither | Accepted |

# 7. Visual Project Status

Project hours, as carried in Sections 1.2 and 2.2. Color key: Completed work Dark Blue `#5B39F3`; Remaining work White `#FFFFFF`. Centre label: **95% complete**.

```mermaid
pie title Project Hours Breakdown
    "Completed Work" : 62
    "Remaining Work" : 3.5
```

How the 3.5 remaining hours are distributed by priority:

```mermaid
pie title Remaining Hours By Priority
    "High priority" : 1.5
    "Medium priority" : 2.0
```

| Status | Hours | Share |
|---|---|---|
| Completed — routing, configuration, logging, lifecycle, manifest, documentation, verification | 62 | 94.7% |
| Remaining — failure-branch exercise (1.5 h, High) and declared-floor runtime run (2.0 h, Medium) | 3.5 | 5.3% |
| **Total** | **65.5** | **100%** |

# 8. Summary & Recommendations

The project delivers the three files the plan specified, complete and mutually consistent. `server.js` is a single CommonJS module of ten single-concern functions: a default-deny route table keyed on method and pathname, one `Content-Type` header written with a single `res.end()` so the runtime computes the length, strict port validation before any bind, one request record per request written before routing, `EADDRINUSE` and runtime error reporting that name the attempted port, and a `SIGINT` shutdown that drains connections, reports a failed close and survives a second interrupt without losing queued output. `package.json` carries exactly its seven specified fields and no dependency key. `README.md` documents the eight content areas, both entry commands and the real output of each, with the differing shell status of `node server.js` and `npm start` stated plainly.

Verification was executed against the live process, not inferred: 77 checks, 77 passing, 0 failing, covering the response matrix, the log record, nine port-rejection classes, the occupied-port path, the graceful and forced shutdown paths, both entry commands and every literal the documentation quotes. The measured numbers are the ones a reader will reproduce: `/hello` averages 0.52 ms over 100 sequential requests, 50 concurrent requests all return `200` in 17 ms, memory moves 59,268 → 60,652 kB across 1,000 requests, and `CTRL+C` releases the port in 7 ms against a 5 s keep-alive window. All 25 acceptance gates the plan defined were observed passing.

What remains is verification depth rather than code: 3.5 hours across two items — reaching the `EACCES` and post-bind failure branches on a live process (1.5 h, High) and running the battery on the declared Node 18.0.0/18.1.0 floor (2.0 h, Medium). Two caveats are accepted and stated rather than worked around: a `SIGINT` delivered in the runtime's pre-execution window cannot be handled by any statement of the file, and two abnormal-close diagnostics are reachable but undocumented. Neither changes a specified response, and neither blocks use.

**Production readiness — 95% complete, ready for its stated purpose.** This is a teaching-grade reference implementation: it is ready to run as a local tutorial, as a baseline for comparing a framework, and as a demonstration of the request lifecycle, and it was verified to that standard end to end. It is not ready to be exposed to an untrusted network without a decision by whoever deploys it: it accepts on every interface with no authentication, and its runtime floor admits end-of-life Node 18 lines whose graceful close waits out the keep-alive timeout. Fronting it with a proxy and pinning Node 18.2.0 or newer closes both, and neither requires a code change inside the three files.

| Success Metric | Result |
|---|---|
| Requirements implemented | 28 of 28 |
| Acceptance gates observed | 25 of 25 |
| Verification checks passed | 77 of 77 |
| AAP-scoped completion | 95% (62 of 65.5 hours) |
| Third-party dependencies | 0 |
| Tracked files outside the three deliverables | 0 |
| Open items that block release | 0 |

# 9. Development Guide

## System Prerequisites

- **Node.js 18.0.0 or newer.** The manifest declares `engines.node: ">=18.0.0"` and every API the code uses exists there; the one exception, `server.closeAllConnections()`, arrived in 18.2.0 and is feature-detected, so on 18.0.0–18.1.0 the graceful close waits out the 5 s keep-alive timeout. **Node 18.2.0 or newer is recommended**; Node 18 reached end of life on 2025-04-30, so prefer a current line. Verified on v22.23.5.
- **A terminal.** No database, container, message broker or build toolchain is involved.
- **`curl`** to follow the request examples (any HTTP client works), and **`lsof`** for the port-ownership check used when stopping an instance from a script (`ss` and `netstat` are not required).

Check what is installed:

```bash
node --version
npm --version
```

## Environment Setup

There is nothing to configure before starting. The only configuration input is the `PORT` environment variable, read once at startup:

- **Unset** — the server listens on `3000`.
- **Set** — an integer from `1024` to `65535`. Anything else is rejected before a socket is opened.

No virtual environment, `.env` file or configuration file exists or is needed, and both entry commands run from the repository root:

```text
.
├── server.js
├── package.json
└── README.md
```

## Dependency Installation

There is no install step. The application imports one built-in module, `http`, and `package.json` declares no dependencies, so nothing is fetched and no `node_modules` or lockfile belongs in the tree. `npm install` reports `up to date, audited 1 package` and writes only a `package-lock.json` describing the root package — the project does not need it, so skip the command.

The whole static gate is the runtime's own syntax check, which prints nothing and exits `0`:

```bash
node --check server.js
```

## Application Startup

Start the server in the foreground with either command — both run the same file:

```bash
node server.js
```

```bash
npm start
```

By default it binds port `3000`. To choose a port, set `PORT` on the same command line:

```bash
PORT=8080 node server.js
```

The first line on stdout reports the port that actually bound:

```console
Server listening on port 8080
```

The process stays in the foreground; leave the terminal attached and use a second one for the requests below.

## Verification Steps

Request the one defined route, showing the status line and headers:

```bash
curl -i http://localhost:8080/hello
```

```console
HTTP/1.1 200 OK
Content-Type: text/plain
Date: Tue, 24 Nov 2026 12:19:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 11

Hello world
```

Request a path the server does not serve:

```bash
curl -i http://localhost:8080/invalid
```

```console
HTTP/1.1 404 Not Found
Content-Type: text/plain
Date: Tue, 24 Nov 2026 12:19:00 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 9

Not Found
```

The server terminal now shows one record per request, in order:

```console
2026-11-24T12:19:00.080Z GET /hello
2026-11-24T12:19:00.087Z GET /invalid
```

Check the matching rules the routing and the record encode:

```bash
curl -s -o /dev/null -w '%{http_code}\n' 'http://localhost:8080/hello?name=ryan'   # 200 — query ignored
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:8080/hello        # 404 — method is part of the route
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/hello/               # 404 — no trailing-slash normalisation
curl -s -I http://localhost:8080/hello                                              # 404 — HEAD is not GET, and carries no body
```

Measure one response, then a concurrent batch:

```bash
curl -s -o /dev/null -w '%{time_total}\n' http://localhost:8080/hello
```

```bash
node -e "const http=require('http');const one=()=>new Promise((ok,no)=>{http.get('http://localhost:8080/hello',r=>{r.resume();r.on('end',()=>ok(r.statusCode));}).on('error',no);});const s=Date.now();Promise.all(Array.from({length:50},one)).then(c=>console.log('all_200='+c.every(x=>x===200)+' ms='+(Date.now()-s)));"
```

Expected: a single-request time well below `0.010` seconds — 0.0005 s is typical on loopback — and `all_200=true` for the batch in well under a second. The handler performs no I/O and no blocking work, so the fifty requests interleave on one event loop rather than queueing behind each other.

## Stopping The Server

Press `CTRL+C` in the terminal running it. Two lines appear and the port is released:

```console
Received SIGINT, shutting down server
Server closed
```

To stop an instance from a script, signal the process that owns the port rather than matching on process name:

```bash
kill -INT $(lsof -ti tcp:8080 -sTCP:LISTEN)
```

## Example Usage

A complete cycle in one shell, using a port above 1024 and stopping the instance by its port owner:

```bash
PORT=8080 node server.js &
curl -s http://localhost:8080/hello; echo
curl -s http://localhost:8080/invalid; echo
kill -INT $(lsof -ti tcp:8080 -sTCP:LISTEN)
```

```console
Hello world
Not Found
Received SIGINT, shutting down server
Server closed
```

Confirm the configuration guards, each of which exits `1` and prints nothing on stdout:

```bash
PORT=abc node server.js; echo "exit=$?"
```

```console
Invalid PORT "abc": expected an integer between 1024 and 65535. Set PORT to a value in that range, or unset it to use the default port 3000.
exit=1
```

```bash
PORT=8080 node server.js    # while another instance already holds 8080
```

```console
Cannot start server: port 8080 is already in use. Stop the process using that port, or set PORT to a free port between 1024 and 65535.
```

## Troubleshooting

| Symptom | Cause | Resolution |
|---|---|---|
| `Cannot start server: port 3000 is already in use. …` | Another process holds the default port — common on a shared machine | Start with an explicit `PORT`, e.g. `PORT=8080 node server.js`, and use that port in the URLs |
| `Invalid PORT "…": expected an integer between 1024 and 65535. …` | The value is not digits only, is empty, or is outside the range; privileged ports below `1024` are refused here too | Use an integer from `1024` to `65535`, or unset `PORT` to take the default |
| The shell reports `130` after `CTRL+C` under `npm start` | npm is the foreground process and receives the interrupt, so the shell reports npm's status; the server itself prints both lines, releases the port and exits `0` | Expected. Run `node server.js` when you need the shell status to be the server's own `0` |
| The startup line is preceded by npm's banner | npm prints its own `> node server.js` lines before the application's output | Expected. `node server.js` gives a clean stdout stream |
| `curl` prints only the body | The bare command omits the status line and headers | Add `-i` |
| A request that looks right answers `404` | The route is exact: `GET /hello` only. `POST`, a trailing slash, different case, a longer path or a percent-encoded character all miss | Use `GET /hello`; a query string is fine (`/hello?name=ryan` returns `200`) |
| `CTRL+C` immediately after launch prints nothing and the shell shows `130` | The signal arrived before Node executed the program's first statement | Wait for the startup line before stopping the server |
| A `curl` to `localhost` fails while the startup line says the port is bound | The server accepts on every interface; if the client resolves `localhost` to an address the host does not serve, target `127.0.0.1` explicitly | Use `http://127.0.0.1:<port>/…` |

# 10. Appendices

## A. Command Reference

| Purpose | Command |
|---|---|
| Syntax check (the entire static gate) | `node --check server.js` |
| Start on the default port | `node server.js` |
| Start on a chosen port | `PORT=8080 node server.js` |
| Start through the manifest | `npm start` |
| Request the defined route | `curl -i http://localhost:3000/hello` |
| Request an undefined path | `curl -i http://localhost:3000/invalid` |
| Body only | `curl -s http://localhost:3000/hello` |
| Status code only | `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/hello` |
| Response time | `curl -s -o /dev/null -w '%{time_total}\n' http://localhost:3000/hello` |
| HEAD (no body, 404) | `curl -I http://localhost:3000/hello` |
| Other methods | `curl -X POST http://localhost:3000/hello` |
| Find the process holding a port | `lsof -ti tcp:3000 -sTCP:LISTEN` |
| Stop it gracefully | `kill -INT $(lsof -ti tcp:3000 -sTCP:LISTEN)` |
| Inspect the manifest | `node -p "JSON.stringify(require('./package.json'), null, 2)"` |
| Confirm no dependencies | `npm ls --depth=0` |

## B. Port Reference

| Port | Role |
|---|---|
| `3000` | Default listening port when `PORT` is unset |
| `1024`–`65535` | The accepted range; values outside it are refused before any bind |
| below `1024` | Refused by validation, so a privileged-port bind error never arises |
| `8080` | The override used throughout the examples |

The server passes no host argument to `listen()`, so it accepts on every interface the host has, IPv4 and IPv6 alike.

## C. Key File Locations

| Path | Contents |
|---|---|
| `server.js` | The whole application: constants and the route table at the top, then `resolvePort`, `formatTimestamp`, `logRequest`, `resolveRoute`, `sendText`, `handleRequest`, `createServer`, `handleServerError`, `shutdown`, `start`, and the `start()` call at module load |
| `package.json` | Identity and entry contract: name, version, description, `main`, `scripts.start`, `engines.node`, keywords |
| `README.md` | Purpose, prerequisites, installation, execution, configuration, testing, expected output, shutdown |

Within `server.js`: the route table is at lines 9–13, port resolution and its diagnostics at 19–34, the request record at 37–45, routing at 48–52, response writing at 55–60, the request pipeline at 63–79, server construction and error classification at 82–113, shutdown at 116–143, and startup at 146–163.

## D. Technology Versions

| Component | Version | Source |
|---|---|---|
| Node.js | `>=18.0.0` declared; v22.23.5 used for every verification | `package.json` `engines.node` |
| npm | 11.21.3 (only to run `npm start`; no package is installed) | host |
| JavaScript module system | CommonJS | `server.js` |
| HTTP layer | Node's built-in `http` module — the only import | `server.js:1` |
| Third-party packages | none | `package.json` |
| Build, test and CI tooling | none by design | repository tree |

## E. Environment Variable Reference

| Variable | Required | Accepted values | Default | Effect when invalid |
|---|---|---|---|---|
| `PORT` | No | Integer `1024`–`65535`, digits only; surrounding whitespace is trimmed | `3000` | One line on stderr — `Invalid PORT "<value>": expected an integer between 1024 and 65535. Set PORT to a value in that range, or unset it to use the default port 3000.` — exit status `1`, no socket opened |
| `NODE_ENV`, `HOST` and every other variable | Not read | — | — | No effect; `PORT` is the only variable the program reads |

An empty value is invalid rather than absent, because an operator who set it meant to set it. A zero-padded value such as `03000` is accepted and reported as `3000`.

## F. Developer Tools Guide

| Task | Tool | Note |
|---|---|---|
| Syntax checking | `node --check server.js` | The only static gate; no linter, formatter or type checker exists, and adding one would break the zero-dependency rule |
| Manual request testing | `curl` | `-i` for headers, `-s -o /dev/null -w` for a single metric |
| Load or concurrency probing | a `node -e` script using `http.get` and `Promise.all` | Keeps the probe dependency-free and measures in-process timing with `process.hrtime.bigint()` |
| Finding and stopping an instance | `lsof -ti tcp:<port> -sTCP:LISTEN` | Signal the port owner; matching on the process name targets unrelated Node processes on a shared host |
| Reading the request log | the server's own stdout | Console output is the entire observability surface — there is no log file, metric endpoint or health route |
| Restarting during development | start the process again | No watcher is included or recommended; a restart is a `CTRL+C` and a new command |

## G. Glossary

| Term | Meaning here |
|---|---|
| **AAP** | The technical specification this project was measured against |
| **Catch-all** | The single default-deny route that answers `404 Not Found` to every request the route table does not match |
| **Route key** | The `<METHOD> <pathname>` string used for the exact table lookup, e.g. `GET /hello` |
| **Request record** | The one-line stdout entry per request: ISO-8601 UTC timestamp, method, pathname |
| **Keep-alive** | The HTTP/1.1 behaviour that holds a connection open between requests; the shutdown path drops such sockets so the close does not wait out the 5 s timeout |
| **Drain** | The `server.closeAllConnections()` call, feature-detected for Node 18.0.0/18.1.0, that closes open connections when the server closes |
| **Forced exit** | The repeated-interrupt path that ends a shutdown whose close is held pending, after queued output has been written |
| **Exit status** | The value the shell reports from the process: `0` for a clean shutdown, `1` for a configuration or bind failure, `130` when npm is the interrupted foreground process |
