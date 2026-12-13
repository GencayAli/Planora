const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  globalIgnores([
    'dist/**',
    '.expo/**',
    '.tooling/**',
    'coverage/**',
    'verification/phase6d3/.web-build/**',
  ]),
  expoConfig,
]);
