#!/usr/bin/env node
'use strict';

// Discovers and runs every test/*.test.js file.

const fs = require('fs');
const path = require('path');
const { createHarness } = require('./harness');

async function main() {
  const files = fs
    .readdirSync(__dirname)
    .filter(name => name.endsWith('.test.js'))
    .sort();

  if (files.length === 0) {
    process.stderr.write('No test files found.\n');
    process.exit(1);
  }

  const { test, state } = createHarness();

  for (const file of files) {
    process.stdout.write(`\n${file.replace(/\.test\.js$/, '')}\n`);
    // eslint-disable-next-line import/no-dynamic-require, global-require
    const suite = require(path.join(__dirname, file));
    await suite({ test });
  }

  process.stdout.write(`\n${state.passed} passed, ${state.failed} failed\n\n`);
  if (state.failed > 0) process.exit(1);
}

main().catch(error => {
  process.stderr.write(`test runner crashed: ${error.stack}\n`);
  process.exit(1);
});
