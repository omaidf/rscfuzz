// fuzz/FuzzColonTraversal.js
//
// Targeted fuzzer for property path traversal ($N:path patterns)
// Fuzzes both chunks and payload, focused on colon patterns

const { decodeReply } = require("react-server-dom-webpack/server.node");

// Snapshot for sanitizer checks
const ORIGINAL_PROTO_KEYS = new Set(Object.getOwnPropertyNames(Object.prototype));

/**
 * Build FormData - splits input into chunks + payload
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
 * Fuzz target - focused on $ reference patterns
 */
module.exports.fuzz = async function(data) {
  if (!data || data.length < 5 || data.length > 1024) return;
  
  const payload = data.slice(1).toString('utf8');
  
  // Only test inputs with $ (targeted at references)
  if (!payload.includes('$')) return;
  
  const fd = buildFormData(data);
  if (!fd) return;
  
  try {
    await decodeReply(fd);
    checkSanitizers();
  } catch (err) {
    checkSanitizers();
    if (!isExpectedError(err)) throw err;
  }
};
