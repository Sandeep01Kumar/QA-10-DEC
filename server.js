const http = require('http');

const MIN_PORT = 1024;
const MAX_PORT = 65535;
const DEFAULT_PORT = 3000;
const CONTENT_TYPE = 'text/plain';

const ROUTES = {
  'GET /hello': { statusCode: 200, body: 'Hello world' },
};

const DEFAULT_ROUTE = { statusCode: 404, body: 'Not Found' };

let server;

// Turns the raw PORT value into a usable port number, or throws with the message to print.
function resolvePort(rawValue) {
  if (rawValue === undefined) {
    return DEFAULT_PORT;
  }

  // Digits only, because parseInt would accept '3000abc' as the port 3000.
  const trimmedValue = rawValue.trim();
  const port = Number(trimmedValue);
  if (!/^[0-9]+$/.test(trimmedValue) || !Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    throw new Error(`Invalid PORT "${rawValue}": expected an integer between 1024 and 65535. Set PORT to a value in that range, or unset it to use the default port 3000.`);
  }

  return port;
}

// Supplies the ISO-8601 timestamp field of a request log line.
function formatTimestamp() {
  return new Date().toISOString();
}

// Writes one request record to stdout.
function logRequest(method, pathname) {
  console.log(`${formatTimestamp()} ${method} ${pathname}`);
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

// Builds the HTTP server and attaches the bind-failure handler before it listens.
function createServer(port) {
  const createdServer = http.createServer(handleRequest);

  createdServer.on('error', (error) => handleServerError(error, port));

  return createdServer;
}

// Reports a bind failure on stderr, naming the port that could not be bound.
function handleServerError(error, port) {
  if (error.code === 'EADDRINUSE') {
    console.error(`Cannot start server: port ${port} is already in use. Stop the process using that port, or set PORT to a free port between 1024 and 65535.`);
  } else if (error.code === 'EACCES') {
    console.error(`Cannot start server: permission denied binding port ${port}. Ports below 1024 are privileged; set PORT to a value between 1024 and 65535.`);
  } else {
    console.error(`Cannot start server: ${error.message}`);
  }

  process.exitCode = 1;
}

// Closes the server on SIGINT so the port is released and the exit status stays 0.
function shutdown() {
  console.log('Received SIGINT, shutting down server');
  server.close(() => {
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
  server.listen(port);
  process.on('SIGINT', shutdown);
}

start();
