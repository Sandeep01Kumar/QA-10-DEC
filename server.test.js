/**
 * Comprehensive Test Suite for server.js
 * 
 * Tests all production-ready features:
 * - Basic HTTP response functionality
 * - Different path handling
 * - EADDRINUSE error handling
 * - Environment variable configuration
 * - Graceful shutdown via SIGTERM
 * - Graceful shutdown via SIGINT
 */

const http = require('http');
const { spawn } = require('child_process');
const assert = require('assert');

// Test configuration
const DEFAULT_PORT = 3000;
const DEFAULT_HOST = '127.0.0.1';
const TEST_TIMEOUT = 10000;

// Track test results
let testsRun = 0;
let testsPassed = 0;
let testsFailed = 0;

/**
 * Helper function to make HTTP requests
 * @param {string} host - Target host
 * @param {number} port - Target port
 * @param {string} path - Request path
 * @returns {Promise<{statusCode: number, body: string}>}
 */
function makeRequest(host, port, path = '/') {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: host,
      port: port,
      path: path,
      method: 'GET',
      timeout: 5000
    };

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        resolve({ statusCode: res.statusCode, body: body });
      });
    });

    req.on('error', (err) => reject(err));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    req.end();
  });
}

/**
 * Helper function to start a server and wait for it to be ready
 * @param {object} env - Environment variables
 * @returns {Promise<{process: ChildProcess, port: number}>}
 */
function startServer(env = {}) {
  return new Promise((resolve, reject) => {
    const serverEnv = { ...process.env, ...env };
    const serverProcess = spawn('node', ['server.js'], {
      cwd: process.cwd(),
      env: serverEnv,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    const port = parseInt(env.PORT, 10) || DEFAULT_PORT;

    serverProcess.stdout.on('data', (data) => {
      stdout += data.toString();
      if (stdout.includes('Server running at')) {
        resolve({ process: serverProcess, port: port, stdout: stdout });
      }
    });

    serverProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    serverProcess.on('error', (err) => {
      reject(new Error(`Failed to start server: ${err.message}`));
    });

    // Timeout after 5 seconds
    setTimeout(() => {
      if (!stdout.includes('Server running at')) {
        serverProcess.kill();
        reject(new Error('Server did not start within timeout'));
      }
    }, 5000);
  });
}

/**
 * Run a single test
 * @param {string} name - Test name
 * @param {Function} testFn - Test function
 */
async function runTest(name, testFn) {
  testsRun++;
  try {
    await testFn();
    testsPassed++;
    console.log(`✓ ${name}`);
  } catch (err) {
    testsFailed++;
    console.log(`✗ ${name}`);
    console.log(`  Error: ${err.message}`);
  }
}

/**
 * Test 1: Server responds with 200 OK
 */
async function testBasicResponse() {
  const server = await startServer();
  try {
    const response = await makeRequest(DEFAULT_HOST, server.port);
    assert.strictEqual(response.statusCode, 200, 'Expected status code 200');
    assert.strictEqual(response.body.trim(), 'Hello, World!', 'Expected "Hello, World!" response');
  } finally {
    server.process.kill('SIGTERM');
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}

/**
 * Test 2: Server handles different paths
 */
async function testDifferentPaths() {
  const server = await startServer();
  try {
    const paths = ['/', '/test', '/api/v1/resource', '/some/nested/path'];
    for (const path of paths) {
      const response = await makeRequest(DEFAULT_HOST, server.port, path);
      assert.strictEqual(response.statusCode, 200, `Expected 200 for path ${path}`);
    }
  } finally {
    server.process.kill('SIGTERM');
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}

/**
 * Test 3: EADDRINUSE handled gracefully
 */
async function testEADDRINUSE() {
  // Start first server
  const server1 = await startServer();
  
  try {
    // Try to start second server on same port
    const server2Process = spawn('node', ['server.js'], {
      cwd: process.cwd(),
      env: { ...process.env, PORT: DEFAULT_PORT.toString() },
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stderr = '';
    server2Process.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    // Wait for second server to exit
    const exitCode = await new Promise((resolve) => {
      server2Process.on('close', (code) => resolve(code));
      // Timeout
      setTimeout(() => {
        server2Process.kill();
        resolve(null);
      }, 5000);
    });

    assert.strictEqual(exitCode, 1, 'Expected exit code 1 for EADDRINUSE');
  } finally {
    server1.process.kill('SIGTERM');
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}

/**
 * Test 4: Environment variable configuration
 */
async function testEnvironmentVariables() {
  const customPort = 4567;
  const server = await startServer({ PORT: customPort.toString() });
  
  try {
    const response = await makeRequest(DEFAULT_HOST, customPort);
    assert.strictEqual(response.statusCode, 200, 'Expected 200 on custom port');
    assert.ok(server.stdout.includes(`${customPort}`), `Expected port ${customPort} in startup message`);
  } finally {
    server.process.kill('SIGTERM');
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}

/**
 * Test 5: Graceful shutdown via SIGTERM
 */
async function testSIGTERM() {
  const server = await startServer();
  
  let stdout = '';
  server.process.stdout.on('data', (data) => {
    stdout += data.toString();
  });

  server.process.kill('SIGTERM');
  
  const exitCode = await new Promise((resolve) => {
    server.process.on('close', (code) => resolve(code));
    setTimeout(() => resolve(null), 5000);
  });

  // Wait a bit for stdout to be captured
  await new Promise(resolve => setTimeout(resolve, 200));

  assert.strictEqual(exitCode, 0, 'Expected exit code 0 for SIGTERM');
  assert.ok(stdout.includes('SIGTERM received'), 'Expected SIGTERM message in output');
  assert.ok(stdout.includes('graceful shutdown') || stdout.includes('closed successfully'), 'Expected shutdown message');
}

/**
 * Test 6: Graceful shutdown via SIGINT
 */
async function testSIGINT() {
  const server = await startServer();
  
  let stdout = '';
  server.process.stdout.on('data', (data) => {
    stdout += data.toString();
  });

  server.process.kill('SIGINT');
  
  const exitCode = await new Promise((resolve) => {
    server.process.on('close', (code) => resolve(code));
    setTimeout(() => resolve(null), 5000);
  });

  // Wait a bit for stdout to be captured
  await new Promise(resolve => setTimeout(resolve, 200));

  assert.strictEqual(exitCode, 0, 'Expected exit code 0 for SIGINT');
  assert.ok(stdout.includes('SIGINT received'), 'Expected SIGINT message in output');
  assert.ok(stdout.includes('graceful shutdown') || stdout.includes('closed successfully'), 'Expected shutdown message');
}

/**
 * Main test runner
 */
async function runAllTests() {
  console.log('Starting server.js test suite...\n');

  await runTest('Server responds with 200 OK', testBasicResponse);
  await runTest('Server handles different paths', testDifferentPaths);
  await runTest('EADDRINUSE handled gracefully', testEADDRINUSE);
  await runTest('Environment variable configuration', testEnvironmentVariables);
  await runTest('Graceful shutdown via SIGTERM', testSIGTERM);
  await runTest('Graceful shutdown via SIGINT', testSIGINT);

  console.log('\n==================================================');
  console.log(`Test Results: ${testsPassed} passed, ${testsFailed} failed`);
  console.log('==================================================');

  // Exit with appropriate code
  process.exit(testsFailed > 0 ? 1 : 0);
}

// Run tests
runAllTests().catch((err) => {
  console.error('Test suite failed:', err.message);
  process.exit(1);
});
