# nodejs-tutorial-hello-world

## Purpose

`nodejs-tutorial-hello-world` is a minimal, framework-free Node.js HTTP server that shows, in a single readable file, how one request travels from socket to response through the built-in `http` module: one endpoint that answers, one catch-all that refuses everything else, one console line per request, a validated port, and a shutdown that releases the port cleanly. No framework, middleware or routing library stands between the request and the code that answers it.

## Prerequisites

- Node.js **18.0.0** or newer.
- A terminal.

Check the installed version:

```bash
node --version
```

Nothing else is required: no npm packages, no build step, no database.

## Installation

There is no install step. The project has no dependencies, so there is nothing to install and nothing to build — no `npm install`, no `node_modules`, no lockfile.

Download or clone these three files into one directory:

```text
server.js
package.json
README.md
```

Then continue with Execution.

## Execution

From that directory, start the server with either command:

```bash
node server.js
```

```bash
npm start
```

Both run the same file in the foreground — `package.json` names `server.js` as both its `main` entry and its `scripts.start` command — so the terminal stays attached to the server until you stop it as described in Shutdown. By default it listens on port `3000`.

## Configuration

The listening port is read from the `PORT` environment variable:

- **Unset** — the server uses the default port `3000`.
- **Set** — the value must be an integer between `1024` and `65535`. Override the default like this:

```bash
PORT=8080 node server.js
```

The value is validated before any socket is opened. A value that is not a whole number (`abc`), an empty value, a number outside `1024`–`65535`, or a privileged port such as `80` is rejected with an error on stderr; the process exits with status `1` and no listening socket is created.

## Testing

With the server running on the default port, open a second terminal window — the first one stays held by the server — and request the one defined route:

```bash
curl http://localhost:3000/hello
```

This prints `Hello world`, the body only the `200` route returns; add `-i` (see Expected output) to see the status line and the `Content-Type: text/plain` header. Then request a path the server does not serve:

```bash
curl http://localhost:3000/invalid
```

This prints `Not Found` and proves that every other request Node's HTTP parser delivers to the handler falls through to the `404` catch-all.

The route is keyed on the method and the exact pathname, so a query string does not affect the match — `curl 'http://localhost:3000/hello?name=ryan'` still prints `Hello world` — while `POST /hello`, `GET /hello/` and every other path print `Not Found`. Add `-i` to either command to see the status line and headers, as shown in Expected output.

## Expected output

Startup, printed to stdout once the port is bound:

```console
Server listening on port 3000
```

One line per request, printed to stdout before the response is written:

```console
2026-11-24T09:15:03.123Z GET /hello
```

The line is three fields separated by single spaces: an ISO-8601 UTC timestamp, the HTTP method, then the request pathname. A query string is not part of the pathname, so `/hello?name=ryan` is logged as `/hello`. The one exception is a request target the URL parser cannot parse: that request is still answered by the `404` catch-all, and its raw target is logged in place of the pathname, so that one line can carry a query string.

The `200` response, from `curl -i http://localhost:3000/hello`:

```console
HTTP/1.1 200 OK
Content-Type: text/plain
Date: Tue, 24 Nov 2026 09:15:03 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 11

Hello world
```

The `404` response, from `curl -i http://localhost:3000/invalid`:

```console
HTTP/1.1 404 Not Found
Content-Type: text/plain
Date: Tue, 24 Nov 2026 09:15:04 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Content-Length: 9

Not Found
```

The body is exactly `Hello world` (`Content-Length: 11`) or `Not Found` (`Content-Length: 9`), with no trailing newline, so the next shell prompt follows the text immediately. The `Date`, `Connection` and `Keep-Alive` values vary per run and per connection; only the status line, `Content-Type`, `Content-Length` and the body are fixed.

A rejected port configuration prints to stderr and exits with status `1`, with no startup line:

```console
$ PORT=abc node server.js
Invalid PORT "abc": expected an integer between 1024 and 65535. Set PORT to a value in that range, or unset it to use the default port 3000.
$ echo $?
1
```

A port that is already taken — here by a first instance still running on the default port — is reported the same way, on stderr with exit status `1` and no startup line:

```console
$ PORT=3000 node server.js
Cannot start server: port 3000 is already in use. Stop the process using that port, or set PORT to a free port between 1024 and 65535.
$ echo $?
1
```

## Shutdown

Press `CTRL+C` in the terminal running the server. The process receives `SIGINT` and prints:

```console
Received SIGINT, shutting down server
Server closed
```

The port is released immediately — open connections are dropped rather than left to time out (Node.js 18.2.0 or newer; on 18.0.0–18.1.0 the server waits out the 5 s keep-alive timeout before closing) — and the server process exits with status `0`. To confirm the exit status, press `CTRL+C` in the server's foreground shell and then run:

```bash
echo $?
```

which prints `0` when you started the server with `node server.js`. With `npm start`, npm itself is the foreground process and receives the interrupt, so the shell reports npm's status instead — `130` — even though the server prints both shutdown lines, releases the port and exits `0`.

If a connection that is still open holds the close pending, pressing `CTRL+C` again forces it: the close never completes, so no `Server closed` line appears, and the process goes from `Received SIGINT, shutting down server` straight to `Forced shutdown, exiting`. When the close had already finished and only the printed output was still being written, the forced line comes last instead, printed after the closed line. Either way the process waits until everything it has printed has been written before it exits, with status `0` — or with the non-zero status an earlier start failure recorded.
