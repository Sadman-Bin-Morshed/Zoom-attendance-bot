'use strict';

const readline = require('readline');

// Thin wrapper over readline so the rest of the CLI can just await a question.

function createPrompt() {
  return readline.createInterface({ input: process.stdin, output: process.stdout });
}

function ask(rl, question) {
  return new Promise(resolve => rl.question(question, answer => resolve(answer)));
}

module.exports = { createPrompt, ask };
