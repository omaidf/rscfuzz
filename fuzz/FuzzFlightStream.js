// fuzz/FuzzFlightStream.js
//
// Fuzzer for streaming Flight protocol
// Target: decodeReplyFromAsyncIterable()

const { decodeReplyFromAsyncIterable } = require("react-server-dom-webpack/server.node");

// Snapshot for sanitizer checks
const ORIGINAL_PROTO_KEYS = new Set(Object.getOwnPropertyNames(Object.prototype));

/**
 * Split data into async chunks with variable boundaries
 */
async function* toChunks(data) {
  const numChunks = (data[0] % 5) + 1;
  const content = data.slice(1);
  const size = Math.max(1, Math.ceil(content.length / numChunks));
  
  for (let i = 0; i < content.length; i += size) {
    yield content.slice(i, i + size);
  }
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
  if (name === 'TypeError' && msg.includes('arrayBuffer')) return true;
  if (name === 'TypeError' && stack.includes('parseTypedArray')) return true;
  if (name === 'TypeError' && stack.includes('parseBlob')) return true;
  
  return false;
}

/**
 * Fuzz target
 */
module.exports.fuzz = async function(data) {
  if (!data || data.length < 3 || data.length > 4096) return;
  
  try {
    await decodeReplyFromAsyncIterable(toChunks(data), null);
    checkSanitizers();
  } catch (err) {
    checkSanitizers();
    if (!isExpectedError(err)) throw err;
  }
};
