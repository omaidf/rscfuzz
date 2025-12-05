// fuzz/FuzzFlightProtocol.js
//
// Fuzzer for React Server Components Flight protocol
// Fuzzes both chunk content AND payload

const { decodeReply } = require("react-server-dom-webpack/server.node");

// Snapshot for sanitizer checks
const ORIGINAL_PROTO_KEYS = new Set(Object.getOwnPropertyNames(Object.prototype));

/**
 * Build FormData from fuzz input
 * Format: byte 0 = num chunks (1-5), rest split between chunks and payload
 */
function buildFormData(data) {
  const numChunks = (data[0] % 5) + 1;
  const content = data.slice(1);
  
  if (content.length < numChunks + 1) return null;
  
  const partSize = Math.floor(content.length / (numChunks + 1));
  const fd = new FormData();
  
  for (let i = 0; i < numChunks; i++) {
    let chunk = content.slice(i * partSize, (i + 1) * partSize).toString('utf8');
    if (!chunk || chunk.trim() === '') chunk = '{}';
    fd.append(String(i + 1), chunk);
  }
  
  const payload = content.slice(numChunks * partSize).toString('utf8');
  if (!payload) return null;
  fd.append('0', payload);
  
  return fd;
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
 * Determine if error is expected (benign parsing failure)
 * Be specific: check error type AND location
 */
function isExpectedError(err) {
  const name = err.name || '';
  const msg = err.message || '';
  const stack = err.stack || '';
  
  // JSON parse errors from malformed input - expected
  if (name === 'SyntaxError') return true;
  
  // Incomplete/truncated stream - expected  
  if (msg.includes('Connection closed')) return true;
  
  // Missing blob data - expected (we don't provide blobs)
  if (name === 'TypeError' && msg.includes('arrayBuffer')) return true;
  
  // Reference to non-existent typed array/blob - expected
  if (name === 'TypeError' && stack.includes('parseTypedArray')) return true;
  if (name === 'TypeError' && stack.includes('parseBlob')) return true;
  
  return false;
}

/**
 * Fuzz target
 */
module.exports.fuzz = async function(data) {
  if (!data || data.length < 5 || data.length > 4096) return;
  
  const fd = buildFormData(data);
  if (!fd) return;
  
  try {
    await decodeReply(fd);
    checkSanitizers();
  } catch (err) {
    checkSanitizers();  // Check even on error
    if (!isExpectedError(err)) throw err;
  }
};
