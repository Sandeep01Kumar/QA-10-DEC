const http = require('http');

const MIN_PORT = 1024;
const MAX_PORT = 65535;
const DEFAULT_PORT = 3000;
const MAX_SHOWN_PORT_LENGTH = 32;
const CONTENT_TYPE = 'text/plain';

const ROUTES = {
  'GET /hello': { statusCode: 200, body: 'Hello world' },
};

const DEFAULT_ROUTE = { statusCode: 404, body: 'Not Found' };

let server;
let shuttingDown = false;

// Turns the raw PORT value into a usable port number, or throws with the message to print.
function resolvePort(rawValue) {
  if (rawValue === undefined) {
    return DEFAULT_PORT;
  }

  // Digits only, because parseInt would accept '3000abc' as the port 3000.
  const trimmedValue = rawValue.trim();
  const port = Number(trimmedValue);
  if (!/^[0-9]+$/.test(trimmedValue) || !Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    const escapedValue = JSON.stringify(rawValue).slice(1, -1);
    const shownValue = escapedValue.length > MAX_SHOWN_PORT_LENGTH ? `${escapedValue.slice(0, MAX_SHOWN_PORT_LENGTH)}... (${escapedValue.length} characters)` : escapedValue;
    throw new Error(`Invalid PORT "${shownValue}": expected an integer between ${MIN_PORT} and ${MAX_PORT}. Set PORT to a value in that range, or unset it to use the default port ${DEFAULT_PORT}.`);
  }

  return port;
}

// Supplies the ISO-8601 timestamp field of a request log line.
function formatTimestamp() {
  return new Date().toISOString();
}

// Writes one request record to stdout with control characters escaped.
function logRequest(method, pathname) {
  const record = `${formatTimestamp()} ${method} ${pathname}`;
  console.log(record.replace(/[\u0000-\u001f\u007f]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`));
}

// Picks the response for a method and pathname, falling back to the catch-all.
function resolveRoute(method, pathname) {
  const route = ROUTES[`${method} ${pathname}`];

  return route === undefined ? DEFAULT_ROUTE : route;
}

// Writes a plain-text response: status, one header, then the body.
function sendText(res, statusCode, body) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', CONTENT_TYPE);
  // A single end() call lets Node compute Content-Length itself instead of using chunked framing.
  res.end(body);
}

// Serves one request: parse the target, log it, then route and respond.
function handleRequest(req, res) {
  let pathname;

  try {
    // The base only satisfies the parser; no connection is opened to it.
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch {
    logRequest(req.method, req.url);
    sendText(res, DEFAULT_ROUTE.statusCode, DEFAULT_ROUTE.body);
    return;
  }

  logRequest(req.method, pathname);

  const route = resolveRoute(req.method, pathname);
  sendText(res, route.statusCode, route.body);
}

// Builds the HTTP server and attaches the error handler before it listens.
function createServer(port) {
  const createdServer = http.createServer(handleRequest);
  let listening = false;

  createdServer.on('listening', () => {
    listening = true;
  });
  createdServer.on('error', (error) => handleServerError(error, port, listening));

  return createdServer;
}

// Reports a failed bind on stderr naming the port; a server error after the bind is a runtime error.
function handleServerError(error, port, isListening) {
  const code = error && error.code;
  const description = error && error.message ? error.message : String(error);

  if (isListening) {
    console.error(`Server error: ${description}`);
    return;
  }

  if (code === 'EADDRINUSE') {
    console.error(`Cannot start server: port ${port} is already in use. Stop the process using that port, or set PORT to a free port between ${MIN_PORT} and ${MAX_PORT}.`);
  } else if (code === 'EACCES') {
    console.error(`Cannot start server: permission denied binding port ${port}. Ports below ${MIN_PORT} are privileged; set PORT to a value between ${MIN_PORT} and ${MAX_PORT}.`);
  } else {
    console.error(`Cannot start server: ${description}`);
  }

  process.exitCode = 1;
}

// Closes the server on SIGINT so the port is released and the exit status stays 0; a repeated interrupt forces the close and exits once the queued output is written.
function shutdown() {
  if (shuttingDown) {
    const exitStatus = process.exitCode === undefined ? 0 : process.exitCode;

    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }

    process.nextTick(() => process.stdout.write('Forced shutdown, exiting\n', () => process.exit(exitStatus)));
    return;
  }

  shuttingDown = true;
  console.log('Received SIGINT, shutting down server');
  server.close((error) => {
    if (error) {
      console.error(`Cannot close server: ${error.message}`);
      return;
    }

    console.log('Server closed');
    process.exitCode = 0;
  });
  // Feature-detected because it arrived in Node 18.2.0 while the manifest advertises >=18.0.0.
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
}

// Reads the port from the environment, then starts the server and wires SIGINT.
function start() {
  let port;

  try {
    port = resolvePort(process.env.PORT);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  server = createServer(port);
  server.on('listening', () => {
    console.log(`Server listening on port ${port}`);
  });
  process.on('SIGINT', shutdown);
  server.listen(port);
}

start();
