// fuzz/FuzzClientStream.js
//
// Fuzzer for client-side Flight deserialization
// Tests createFromReadableStream() - malicious server response scenario

const { createFromReadableStream } = require("react-server-dom-webpack/client.node");

// Snapshot for sanitizer checks
const ORIGINAL_PROTO_KEYS = new Set(Object.getOwnPropertyNames(Object.prototype));

/**
 * Create a ReadableStream from fuzz data
 */
function createStream(data) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(data);
      controller.close();
    }
  });
}

/**
 * Check for prototype pollution
 */
function checkSanitizers() {
  const currentKeys = Object.getOwnPropertyNames(Object.prototype);
  for (const key of currentKeys) {
    if (!ORIGINAL_PROTO_KEYS.has(key)) {
      throw new Error(`SECURITY: Prototype pollution detected - new key: ${key}`);
    }
  }
}

/**
 * Determine if error is expected
 */
function isExpectedError(err) {
  const name = err.name || '';
  const msg = err.message || '';
  const stack = err.stack || '';
  
  if (name === 'SyntaxError') return true;
  if (msg.includes('Connection closed')) return true;
  
  // Client needs module map to resolve components - expected to fail
  if (name === 'TypeError' && stack.includes('resolveClientReference')) return true;
  if (name === 'TypeError' && msg.includes('Cannot read properties of null')) {
    if (stack.includes('resolveClientReference')) return true;
  }
  
  // Missing chunk data
  if (name === 'TypeError' && msg.includes('arrayBuffer')) return true;
  
  return false;
}

/**
 * Fuzz target
 */
module.exports.fuzz = async function(data) {
  if (!data || data.length < 2 || data.length > 4096) return;
  
  const stream = createStream(data);
  
  try {
    const result = createFromReadableStream(stream, { moduleMap: null });
    if (result && typeof result.then === 'function') {
      await result;
    }
    checkSanitizers();
  } catch (err) {
    checkSanitizers();
    if (!isExpectedError(err)) throw err;
  }
};
