#!/usr/bin/env node
// scripts/triageCrashes.js
//
// Crash triage script - analyze and prioritize crash artifacts
// Run: node --conditions react-server scripts/triageCrashes.js

const fs = require('fs');
const path = require('path');
const { decodeReply } = require('react-server-dom-webpack/server.node');

const CRASHES_DIR = path.resolve(__dirname, '../crashes');

// =============================================================================
// SIGNAL CLASSIFICATION
// =============================================================================

const SIGNAL = {
  CRITICAL: 'CRITICAL',  // Confirmed vulnerability
  HIGH: 'HIGH',          // Likely vulnerability
  MEDIUM: 'MEDIUM',      // Unexpected behavior worth investigating
  LOW: 'LOW',            // Expected errors, parse failures
  NOISE: 'NOISE',        // Filtered out
};

const COLORS = {
  CRITICAL: '\x1b[91m',  // Bright red
  HIGH: '\x1b[93m',      // Yellow
  MEDIUM: '\x1b[96m',    // Cyan
  LOW: '\x1b[90m',       // Gray
  NOISE: '\x1b[90m',     // Gray
  RESET: '\x1b[0m',
};

/**
 * Classify an error by signal level
 */
function classifyError(err, input) {
  if (!err) return { signal: SIGNAL.NOISE, reason: 'No error' };
  
  const name = err.name || '';
  const msg = err.message || '';
  const stack = err.stack || '';
  
  // CRITICAL: Property traversal in getOutlinedModel
  if (name === 'TypeError' && 
      msg.includes('Cannot read properties of undefined') &&
      stack.includes('getOutlinedModel')) {
    return {
      signal: SIGNAL.CRITICAL,
      reason: 'Property traversal vulnerability (getOutlinedModel)',
    };
  }
  
  // CRITICAL: Prototype pollution indicators
  if (msg.toLowerCase().includes('prototype pollution') ||
      (stack.includes('__proto__') && name !== 'SyntaxError')) {
    return {
      signal: SIGNAL.CRITICAL,
      reason: 'Potential prototype pollution',
    };
  }
  
  // HIGH: Other TypeErrors in core parsing (not expected locations)
  if (name === 'TypeError') {
    const expectedLocations = [
      'parseTypedArray',
      'parseBlob', 
      'FormData',
      'arrayBuffer',
    ];
    const isExpected = expectedLocations.some(loc => 
      stack.includes(loc) || msg.includes(loc)
    );
    
    if (!isExpected) {
      return {
        signal: SIGNAL.HIGH,
        reason: `Unexpected TypeError in parsing: ${msg.slice(0, 50)}`,
      };
    }
  }
  
  // HIGH: RangeError (potential DoS via stack overflow)
  if (name === 'RangeError' && msg.includes('call stack')) {
    return {
      signal: SIGNAL.HIGH,
      reason: 'Stack overflow - potential DoS',
    };
  }
  
  // MEDIUM: Assertion failures
  if (msg.includes('assert') || msg.includes('invariant')) {
    return {
      signal: SIGNAL.MEDIUM,
      reason: 'Assertion/invariant failure',
    };
  }
  
  // MEDIUM: Unexpected ReferenceError
  if (name === 'ReferenceError') {
    return {
      signal: SIGNAL.MEDIUM,
      reason: 'Unexpected ReferenceError',
    };
  }
  
  // LOW: Expected parse errors
  if (name === 'SyntaxError') {
    return { signal: SIGNAL.LOW, reason: 'JSON parse error (expected)' };
  }
  
  if (msg.includes('Connection closed')) {
    return { signal: SIGNAL.LOW, reason: 'Incomplete input (expected)' };
  }
  
  if (msg.includes('not a function') || msg.includes('is not iterable')) {
    return { signal: SIGNAL.LOW, reason: 'Type coercion error (expected)' };
  }
  
  // MEDIUM: Unknown errors
  return {
    signal: SIGNAL.MEDIUM,
    reason: `Unknown error: ${name}`,
  };
}

/**
 * Generate a signature for deduplication
 */
function getStackSignature(err) {
  if (!err || !err.stack) return 'no-stack';
  
  // Extract first 3 meaningful stack frames
  const frames = err.stack
    .split('\n')
    .filter(line => line.includes('at ') && !line.includes('node_modules'))
    .slice(0, 3)
    .map(line => {
      // Extract function name and line number
      const match = line.match(/at\s+(\S+)/);
      return match ? match[1] : 'unknown';
    })
    .join('->');
  
  return `${err.name}:${frames}` || `${err.name}:${err.message.slice(0, 30)}`;
}

/**
 * Replay a crash and capture the error
 */
async function replayCrash(filepath) {
  const content = fs.readFileSync(filepath);
  const input = content.toString('utf8');
  
  // Build FormData with base chunks (same as fuzzer)
  const fd = new FormData();
  fd.append('1', '{}');
  fd.append('2', '[]');
  fd.append('3', '{"a":1}');
  fd.append('4', '{"a":{"b":2}}');
  fd.append('5', '{"a":{"b":{"c":3}}}');
  fd.append('0', input);
  
  try {
    await decodeReply(fd);
    return { error: null, input };
  } catch (err) {
    return { error: err, input };
  }
}

/**
 * Main triage function
 */
async function triageCrashes() {
  console.log('=' .repeat(70));
  console.log('CRASH TRIAGE REPORT');
  console.log('='.repeat(70));
  console.log();
  
  // Find all crash files
  const files = fs.readdirSync(CRASHES_DIR)
    .filter(f => f.startsWith('crash-') || f.startsWith('timeout-') || f.startsWith('oom-'))
    .map(f => path.join(CRASHES_DIR, f));
  
  if (files.length === 0) {
    console.log('No crash files found in crashes/');
    return;
  }
  
  console.log(`Found ${files.length} crash file(s)\n`);
  
  // Analyze each crash
  const results = [];
  const signatures = new Map();  // For deduplication
  
  for (const filepath of files) {
    const filename = path.basename(filepath);
    const { error, input } = await replayCrash(filepath);
    const classification = classifyError(error, input);
    const signature = getStackSignature(error);
    
    // Track duplicates
    if (!signatures.has(signature)) {
      signatures.set(signature, []);
    }
    signatures.get(signature).push(filename);
    
    results.push({
      filename,
      filepath,
      input,
      error,
      classification,
      signature,
    });
  }
  
  // Sort by signal level
  const signalOrder = [SIGNAL.CRITICAL, SIGNAL.HIGH, SIGNAL.MEDIUM, SIGNAL.LOW, SIGNAL.NOISE];
  results.sort((a, b) => {
    return signalOrder.indexOf(a.classification.signal) - signalOrder.indexOf(b.classification.signal);
  });
  
  // Print results grouped by signal
  const grouped = {};
  for (const r of results) {
    const sig = r.classification.signal;
    if (!grouped[sig]) grouped[sig] = [];
    grouped[sig].push(r);
  }
  
  for (const signal of signalOrder) {
    if (!grouped[signal] || grouped[signal].length === 0) continue;
    
    const color = COLORS[signal];
    console.log(`${color}[${ signal}] ${grouped[signal].length} crash(es)${COLORS.RESET}`);
    console.log('-'.repeat(70));
    
    for (const r of grouped[signal]) {
      const dupes = signatures.get(r.signature);
      const dupeNote = dupes.length > 1 ? ` (${dupes.length} similar)` : '';
      
      console.log(`  File: ${r.filename}${dupeNote}`);
      console.log(`  Input: ${JSON.stringify(r.input.slice(0, 60))}${r.input.length > 60 ? '...' : ''}`);
      console.log(`  Reason: ${r.classification.reason}`);
      if (r.error) {
        console.log(`  Error: ${r.error.name}: ${r.error.message.slice(0, 60)}`);
      }
      console.log();
    }
  }
  
  // Summary
  console.log('='.repeat(70));
  console.log('SUMMARY');
  console.log('='.repeat(70));
  console.log(`Total crashes: ${results.length}`);
  console.log(`Unique signatures: ${signatures.size}`);
  console.log();
  
  for (const signal of signalOrder) {
    if (!grouped[signal]) continue;
    const color = COLORS[signal];
    console.log(`  ${color}${signal}${COLORS.RESET}: ${grouped[signal].length}`);
  }
  
  // Action items
  const criticalCount = (grouped[SIGNAL.CRITICAL] || []).length;
  const highCount = (grouped[SIGNAL.HIGH] || []).length;
  
  if (criticalCount > 0 || highCount > 0) {
    console.log();
    console.log('='.repeat(70));
    console.log('ACTION REQUIRED');
    console.log('='.repeat(70));
    
    if (criticalCount > 0) {
      console.log(`${COLORS.CRITICAL}⚠ ${criticalCount} CRITICAL issue(s) found!${COLORS.RESET}`);
      console.log('  These are confirmed or likely vulnerabilities.');
      console.log('  Review immediately and report if in production code.');
    }
    
    if (highCount > 0) {
      console.log(`${COLORS.HIGH}⚡ ${highCount} HIGH signal issue(s) found.${COLORS.RESET}`);
      console.log('  These warrant investigation.');
    }
  }
  
  console.log();
}

// Run
triageCrashes().catch(console.error);

