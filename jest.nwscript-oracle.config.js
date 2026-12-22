/** @type {import('ts-jest').JestConfigWithTsJest} **/
// Refreshes the frozen nwnnsscomp output; needs the files listed in the tool's header comment.
const base = require('./jest.config.js');

module.exports = {
  ...base,
  testMatch: ['<rootDir>/src/tests/tools/refreshNWScriptOracle.tool.ts'],
  testTimeout: 300000,
};
