#!/usr/bin/env node
// scripts/generateSeeds.js
//
// Generate seeds for all fuzzers
//
// Protocol/Traversal format: byte 0 = num chunks, rest = chunk1|chunk2|...|payload

const fs = require('fs');
const path = require('path');

const CORPUS = {
  protocol: path.resolve(__dirname, '../corpus/protocol'),
  stream: path.resolve(__dirname, '../corpus/stream'),
  traversal: path.resolve(__dirname, '../corpus/traversal'),
};

Object.values(CORPUS).forEach(dir => fs.mkdirSync(dir, { recursive: true }));

let counts = { protocol: 0, stream: 0, traversal: 0 };

/**
 * Write protocol/traversal seed
 * chunks: array of chunk strings
 * payload: the main payload string
 */
function writeChunked(corpus, name, chunks, payload) {
  const numChunks = chunks.length;
  const parts = [...chunks, payload];
  const content = parts.join('');
  
  const buf = Buffer.concat([
    Buffer.from([numChunks]),
    Buffer.from(content)
  ]);
  
  const file = `${String(counts[corpus]++).padStart(3, '0')}_${name}.bin`;
  fs.writeFileSync(path.join(CORPUS[corpus], file), buf);
  console.log(`  [${corpus}] ${file} (${chunks.length} chunks)`);
}

function writeStream(name, payload) {
  const numChunks = 3;
  const buf = Buffer.concat([Buffer.from([numChunks]), Buffer.from(payload)]);
  const file = `${String(counts.stream++).padStart(3, '0')}_${name}.bin`;
  fs.writeFileSync(path.join(CORPUS.stream, file), buf);
  console.log(`  [stream] ${file}`);
}

console.log('Generating seeds\n');

// =============================================================================
// PROTOCOL FUZZER
// =============================================================================
console.log('[Protocol - corpus/protocol/]');

// Basic - no refs needed
writeChunked('protocol', 'json_obj', ['{}'], '{}');
writeChunked('protocol', 'json_arr', ['{}'], '[]');
writeChunked('protocol', 'json_nested', ['{}'], '{"a":{"b":1}}');

// With chunk references
writeChunked('protocol', 'ref1', ['{"x":1}'], '["$1"]');
writeChunked('protocol', 'ref2', ['{"x":1}', '{"y":2}'], '["$1","$2"]');

// Property paths - chunks have nested props
writeChunked('protocol', 'path1', ['{"a":1}'], '["$1:a"]');
writeChunked('protocol', 'path2', ['{"a":{"b":2}}'], '["$1:a:b"]');
writeChunked('protocol', 'path3', ['{"a":{"b":{"c":3}}}'], '["$1:a:b:c"]');

// Invalid paths (potential crashes)
writeChunked('protocol', 'invalid1', ['{}'], '["$1:x"]');
writeChunked('protocol', 'invalid2', ['{}'], '["$1:x:y"]');

// Special values
writeChunked('protocol', 'undefined', ['{}'], '"$undefined"');
writeChunked('protocol', 'infinity', ['{}'], '"$Infinity"');

// Prototype patterns
writeChunked('protocol', 'proto', ['{}'], '["$1:__proto__"]');
writeChunked('protocol', 'ctor', ['{}'], '["$1:constructor"]');

// Edge cases
writeChunked('protocol', 'empty_path', ['{}'], '["$1:"]');
writeChunked('protocol', 'double_colon', ['{}'], '["$1::"]');

// =============================================================================
// STREAM FUZZER
// =============================================================================
console.log('\n[Stream - corpus/stream/]');

writeStream('obj', '{}');
writeStream('arr', '[]');
writeStream('nested', '{"a":{"b":1}}');
writeStream('array', '[1,2,3]');

// =============================================================================
// TRAVERSAL FUZZER (focused on $N:path patterns)
// =============================================================================
console.log('\n[Traversal - corpus/traversal/]');

// Valid traversals
writeChunked('traversal', 'valid1', ['{"a":1}'], '["$1:a"]');
writeChunked('traversal', 'valid2', ['{"a":{"b":2}}'], '["$1:a:b"]');
writeChunked('traversal', 'valid3', ['{"a":{"b":{"c":3}}}'], '["$1:a:b:c"]');

// Invalid traversals (crash candidates)
writeChunked('traversal', 'crash1', ['{}'], '["$1:x"]');
writeChunked('traversal', 'crash2', ['{}'], '["$1:x:y"]');
writeChunked('traversal', 'crash3', ['{}'], '["$1:x:y:z"]');
writeChunked('traversal', 'crash4', ['{"a":1}'], '["$1:a:b"]');

// Prototype chain
writeChunked('traversal', 'proto1', ['{}'], '["$1:__proto__"]');
writeChunked('traversal', 'proto2', ['{}'], '["$1:constructor"]');
writeChunked('traversal', 'proto3', ['{}'], '["$1:__proto__:x"]');

// Edge cases
writeChunked('traversal', 'edge1', ['{}'], '["$1:"]');
writeChunked('traversal', 'edge2', ['{}'], '["$1::"]');

// =============================================================================
console.log(`
Summary:
  protocol:  ${counts.protocol} seeds
  stream:    ${counts.stream} seeds
  traversal: ${counts.traversal} seeds
`);
