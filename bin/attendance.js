#!/usr/bin/env node
'use strict';

// Entry point for `npm start`. Parsing lives in src/cli/options.js and the run
// itself in src/cli/runner.js; this file only wires them together and decides
// the exit code.

const { parseArgs, USAGE } = require('../src/cli/options');
const log = require('../src/util/log');

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }

  log.setQuiet(options.quiet);

  // Required after parsing, so --help works even if the settings file is bad.
  const { run } = require('../src/cli/runner');
  await run(options);
}

main()
  .then(() => {
    process.exit(process.exitCode === undefined ? 0 : process.exitCode);
  })
  .catch(error => {
    log.error(error.message);
    process.exit(1);
  });
