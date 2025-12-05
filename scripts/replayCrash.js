#!/usr/bin/env node
// scripts/replayCrash.js
//
// Replay a crash file to see full error output
// Usage: npm run crash:replay <crash-file>

const fs = require('fs');
const path = require('path');
const { decodeReply } = require('react-server-dom-webpack/server.node');

const CRASHES_DIR = path.resolve(__dirname, '../crashes');

async function replayCrash(filepath) {
  console.log('='.repeat(70));
  console.log('CRASH REPLAY');
  console.log('='.repeat(70));
  console.log(`File: ${filepath}\n`);
  
  const content = fs.readFileSync(filepath);
  const input = content.toString('utf8');
  
  console.log(`Size: ${content.length} bytes`);
  console.log(`Input: ${JSON.stringify(input.slice(0, 80))}${input.length > 80 ? '...' : ''}`);
  console.log(`Hex: ${content.toString('hex').slice(0, 40)}...`);
  console.log('\n' + '-'.repeat(70) + '\n');
  
  // Build FormData (same as fuzzer)
  const fd = new FormData();
  fd.append('1', '{}');
  fd.append('2', '[]');
  fd.append('3', '{"a":1}');
  fd.append('4', '{"a":{"b":2}}');
  fd.append('5', '{"a":{"b":{"c":3}}}');
  fd.append('0', input);
  
  try {
    const result = await decodeReply(fd);
    console.log('✅ No crash - execution succeeded');
    console.log('Result:', result);
  } catch (err) {
    console.log('❌ CRASH REPRODUCED\n');
    console.log(`${err.name}: ${err.message}\n`);
    console.log('Stack trace:');
    console.log(err.stack);
    
    // Analysis
    console.log('\n' + '-'.repeat(70));
    console.log('ANALYSIS');
    console.log('-'.repeat(70));
    
    if (err.stack?.includes('getOutlinedModel')) {
      console.log('⚠️  CRITICAL: Property traversal vulnerability');
    } else if (err.name === 'SyntaxError') {
      console.log('ℹ️  LOW: Parse error (expected for malformed input)');
    } else if (err.name === 'RangeError') {
      console.log('⚡ MEDIUM: Stack overflow (potential DoS)');
    } else {
      console.log('❓ UNKNOWN: Investigate further');
    }
    
    process.exit(1);
  }
}

// Main
const args = process.argv.slice(2);

if (args.length === 0) {
  console.log('Usage: npm run crash:replay <crash-file>\n');
  console.log('Available crashes:');
  
  if (fs.existsSync(CRASHES_DIR)) {
    const files = fs.readdirSync(CRASHES_DIR)
      .filter(f => f.startsWith('crash-') || f.startsWith('timeout-') || f.startsWith('oom-'));
    
    if (files.length > 0) {
      files.forEach(f => console.log(`  ${f}`));
    } else {
      console.log('  (none)');
    }
  }
  process.exit(0);
}

const filepath = path.isAbsolute(args[0]) 
  ? args[0] 
  : path.resolve(CRASHES_DIR, args[0]);

if (!fs.existsSync(filepath)) {
  console.error(`File not found: ${filepath}`);
  process.exit(1);
}

replayCrash(filepath).catch(console.error);
