/**
 * Production-Ready HTTP Server with Comprehensive Error Handling
 * 
 * This server implements:
 * - Environment variable configuration for HOST and PORT
 * - Server-level error handling (EADDRINUSE, EACCES)
 * - Graceful shutdown with SIGTERM and SIGINT handlers
 * - Global exception handlers (uncaughtException, unhandledRejection)
 * - Request-level error handling with input validation
 * - Resource cleanup during shutdown
 */

const http = require('http');

// Environment variable configuration with defaults
// Allows flexible deployment across different environments
const hostname = process.env.HOST || '127.0.0.1';
const port = parseInt(process.env.PORT, 10) || 3000;

// Shutdown state tracking to handle requests during graceful shutdown
// When true, new requests will receive 503 Service Unavailable
let isShuttingDown = false;

/**
 * Request handler with comprehensive error handling
 * Processes incoming HTTP requests with proper validation and error management
 * 
 * @param {http.IncomingMessage} req - The incoming HTTP request
 * @param {http.ServerResponse} res - The HTTP response object
 */
const requestHandler = (req, res) => {
  // Handle request stream errors (e.g., client disconnection, malformed data)
  req.on('error', (err) => {
    console.error('Request error:', err.message);
    // Only send response if headers haven't been sent yet
    if (!res.headersSent) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'text/plain');
      res.end('Bad Request\n');
    }
  });

  // Handle response stream errors (e.g., connection reset, write failures)
  res.on('error', (err) => {
    console.error('Response error:', err.message);
    // Cannot send response on error - just log it
  });

  // Check if server is shutting down - return 503 Service Unavailable
  if (isShuttingDown) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'text/plain');
    res.end('Service Unavailable - Server is shutting down\n');
    return;
  }

  // Input validation - ensure required request properties exist
  if (!req.method || !req.url) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'text/plain');
    res.end('Bad Request - Invalid request properties\n');
    return;
  }

  // Main request processing wrapped in try-catch for safety
  try {
    // Standard response for all requests
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/plain');
    res.end('Hello, World!\n');
  } catch (err) {
    // Handle any unexpected errors during request processing
    console.error('Request handler error:', err.message);
    // Only send error response if headers haven't been sent
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain');
      res.end('Internal Server Error\n');
    }
  }
};

// Create HTTP server with the request handler
const server = http.createServer(requestHandler);

/**
 * Server error event handler
 * Handles critical server errors that prevent the server from running
 * 
 * Error codes handled:
 * - EADDRINUSE: Port is already in use by another process
 * - EACCES: Permission denied (typically for ports < 1024)
 */
server.on('error', (err) => {
  switch (err.code) {
    case 'EADDRINUSE':
      // Port conflict - another process is using the port
      console.error(`Port ${port} is already in use. Please choose a different port or stop the other process.`);
      process.exit(1);
      break;
    case 'EACCES':
      // Permission denied - typically when trying to bind to privileged ports
      console.error(`Permission denied for port ${port}. Try using a port > 1024 or run with elevated privileges.`);
      process.exit(1);
      break;
    default:
      // Handle any other server errors
      console.error(`Server error: ${err.message}`);
      process.exit(1);
  }
});

/**
 * Graceful shutdown function
 * Handles clean server termination with proper resource cleanup
 * 
 * Features:
 * - Prevents accepting new connections
 * - Allows existing connections to complete
 * - Force-kills after 5-second timeout if connections don't close
 * 
 * @param {string} signal - The signal or event that triggered shutdown
 */
const gracefulShutdown = (signal) => {
  // Prevent multiple shutdown attempts
  if (isShuttingDown) {
    console.log('Shutdown already in progress...');
    return;
  }

  isShuttingDown = true;
  console.log(`${signal} received. Starting graceful shutdown...`);

  // Stop accepting new connections and close existing ones
  server.close((err) => {
    if (err) {
      console.error('Error during server close:', err.message);
      process.exit(1);
    }
    console.log('HTTP server closed successfully.');
    process.exit(0);
  });

  // Force shutdown after 5 seconds if server hasn't closed
  // This handles cases where connections are stuck or unresponsive
  const forceShutdownTimeout = setTimeout(() => {
    console.error('Forcing shutdown after timeout. Some connections may not have closed gracefully.');
    process.exit(1);
  }, 5000);

  // Ensure the timeout doesn't keep the process alive if server closes first
  forceShutdownTimeout.unref();
};

/**
 * SIGTERM signal handler
 * Triggered by: kill command, Docker stop, Kubernetes pod termination
 */
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

/**
 * SIGINT signal handler  
 * Triggered by: Ctrl+C in terminal
 */
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

/**
 * Uncaught Exception handler
 * Catches synchronous errors that weren't handled anywhere in the code
 * 
 * IMPORTANT: After logging, the process should exit as it may be in an
 * inconsistent state. Graceful shutdown is attempted first.
 */
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err.message);
  console.error(err.stack);
  gracefulShutdown('uncaughtException');
});

/**
 * Unhandled Promise Rejection handler
 * Catches rejected promises that weren't handled with .catch()
 * 
 * Starting from Node.js 15, unhandled rejections terminate the process.
 * This handler ensures consistent behavior across Node.js versions.
 */
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise);
  console.error('Reason:', reason);
  gracefulShutdown('unhandledRejection');
});

// Start the server and begin accepting connections
server.listen(port, hostname, () => {
  console.log(`Server running at http://${hostname}:${port}/`);
});
