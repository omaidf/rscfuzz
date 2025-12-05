#!/usr/bin/env node
// scripts/coverage.js
//
// Run corpus through fuzzer and report coverage statistics

const fs = require('fs');
const path = require('path');
const { decodeReply } = require('react-server-dom-webpack/server.node');

const CORPUS_DIRS = {
  protocol: path.resolve(__dirname, '../corpus/protocol'),
  stream: path.resolve(__dirname, '../corpus/stream'),
  traversal: path.resolve(__dirname, '../corpus/traversal'),
};

// Track feature coverage
const coverage = {
  total: 0,
  success: 0,
  errors: {
    syntax: 0,
    type: 0,
    range: 0,
    other: 0,
  },
  features: {
    chunkRefs: 0,
    propertyPaths: 0,
    blobRefs: 0,
    typedArrayRefs: 0,
    actionRefs: 0,
    mapRefs: 0,
    setRefs: 0,
    specialValues: 0,
    protoAccess: 0,
  },
};

function analyzeInput(payload) {
  if (payload.includes('$') && /\$\d/.test(payload)) coverage.features.chunkRefs++;
  if (payload.includes(':') && /\$\d+:/.test(payload)) coverage.features.propertyPaths++;
  if (payload.includes('$B')) coverage.features.blobRefs++;
  if (payload.includes('$T')) coverage.features.typedArrayRefs++;
  if (payload.includes('$@') || payload.includes('$F')) coverage.features.actionRefs++;
  if (payload.includes('$M')) coverage.features.mapRefs++;
  if (payload.includes('$W')) coverage.features.setRefs++;
  if (payload.includes('$undefined') || payload.includes('$Infinity') || payload.includes('$NaN')) {
    coverage.features.specialValues++;
  }
  if (payload.includes('__proto__') || payload.includes('constructor')) {
    coverage.features.protoAccess++;
  }
}

async function processCorpus(name, dir) {
  if (!fs.existsSync(dir)) {
    console.log(`  ${name}: (not found)`);
    return;
  }
  
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.bin'));
  console.log(`  ${name}: ${files.length} files`);
  
  for (const file of files) {
    const filepath = path.join(dir, file);
    const data = fs.readFileSync(filepath);
    
    coverage.total++;
    
    // Extract payload (skip control byte for protocol corpus)
    let payload;
    if (name === 'protocol') {
      payload = data.slice(1).toString('utf8');
    } else if (name === 'stream') {
      payload = data.slice(1).toString('utf8');
    } else {
      payload = data.toString('utf8');
    }
    
    analyzeInput(payload);
    
    // Build FormData
    const fd = new FormData();
    const chunks = ['{}', '[]', '{"a":1}', '{"a":{"b":{"c":1}}}', '[1,2,3]'];
    for (let i = 1; i <= 5; i++) {
      fd.append(String(i), chunks[i - 1] || '{}');
    }
    fd.append('0', payload);
    
    try {
      await decodeReply(fd);
      coverage.success++;
    } catch (err) {
      if (err.name === 'SyntaxError') coverage.errors.syntax++;
      else if (err.name === 'TypeError') coverage.errors.type++;
      else if (err.name === 'RangeError') coverage.errors.range++;
      else coverage.errors.other++;
    }
  }
}

async function run() {
  console.log('Processing corpus directories:\n');
  
  for (const [name, dir] of Object.entries(CORPUS_DIRS)) {
    await processCorpus(name, dir);
  }
  
  console.log('\n' + '='.repeat(50));
  console.log('COVERAGE REPORT');
  console.log('='.repeat(50));
  
  console.log(`\nTotal inputs: ${coverage.total}`);
  console.log(`Successful: ${coverage.success}`);
  console.log(`Errors: ${coverage.total - coverage.success}`);
  
  console.log('\nError breakdown:');
  console.log(`  SyntaxError: ${coverage.errors.syntax}`);
  console.log(`  TypeError: ${coverage.errors.type}`);
  console.log(`  RangeError: ${coverage.errors.range}`);
  console.log(`  Other: ${coverage.errors.other}`);
  
  console.log('\nFeature coverage:');
  for (const [feature, count] of Object.entries(coverage.features)) {
    const pct = coverage.total > 0 ? ((count / coverage.total) * 100).toFixed(1) : '0.0';
    const bar = '█'.repeat(Math.floor(count / Math.max(1, coverage.total) * 20));
    console.log(`  ${feature.padEnd(16)} ${String(count).padStart(3)} (${pct.padStart(5)}%) ${bar}`);
  }
  
  console.log('\n' + '='.repeat(50));
}

run().catch(console.error);
