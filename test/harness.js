'use strict';

// Minimal test harness: no dev dependencies, so `npm ci && npm test` works on
// a fresh clone with nothing but the three runtime packages installed.

function createHarness() {
  const state = { passed: 0, failed: 0, failures: [] };

  async function test(name, fn) {
    try {
      await fn();
      state.passed += 1;
      process.stdout.write(`  pass  ${name}\n`);
    } catch (error) {
      state.failed += 1;
      state.failures.push({ name, error });
      process.stdout.write(`  FAIL  ${name}\n        ${error.message}\n`);
    }
  }

  return { test, state };
}

// Collects anything written to stdout, for testing code that prints.
function captureOutput(fn) {
  const original = process.stdout.write.bind(process.stdout);
  const lines = [];
  process.stdout.write = chunk => {
    lines.push(String(chunk));
    return true;
  };
  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return result.then(
        value => {
          process.stdout.write = original;
          return { value, output: lines.join('') };
        },
        error => {
          process.stdout.write = original;
          throw error;
        }
      );
    }
    process.stdout.write = original;
    return { value: result, output: lines.join('') };
  } catch (error) {
    process.stdout.write = original;
    throw error;
  }
}

module.exports = { createHarness, captureOutput };
