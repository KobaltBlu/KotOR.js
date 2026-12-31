/** @type {import('ts-jest').JestConfigWithTsJest} **/
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  moduleNameMapper: {
    // Styles must win over @/ path aliases (imports like @/apps/.../file.scss).
    '\\.(css|scss|sass)$': '<rootDir>/src/tests/styleMock.js',
    '^@core$': '<rootDir>/src/core/index.ts',
    '^@core/(.*)$': '<rootDir>/src/core/$1',
    '^@math$': '<rootDir>/src/math/index.ts',
    '^@math/(.*)$': '<rootDir>/src/math/$1',
    '^@gpu$': '<rootDir>/src/gpu/index.ts',
    '^@gpu/(.*)$': '<rootDir>/src/gpu/$1',
    '^@engine$': '<rootDir>/src/engine/index.ts',
    '^@engine/(.*)$': '<rootDir>/src/engine/$1',
    '^@apps/(.*)$': '<rootDir>/src/apps/$1',
    '^@assets/(.*)$': '<rootDir>/src/assets/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  transform: {
    // WGSL shader sources are imported as plain strings (webpack asset/source).
    '\\.wgsl$': '<rootDir>/jest-raw-transform.js',
    '\\.mdl\\.ascii$': '<rootDir>/jest-raw-transform.js',
    '\\.(png|jpe?g|gif|svg|woff2)$': '<rootDir>/jest-file-transform.js',
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        // Skip full-program typecheck (unrelated strict errors in import graph);
        // still transpile each file via isolatedModules.
        isolatedModules: true,
        tsconfig: {
          outDir: 'dist',
          esModuleInterop: true,
          allowJs: true,
          module: 'commonjs',
          target: 'ESNext',
          // ts-jest uses the TS6 API; node10 still works there with this silence flag.
          moduleResolution: 'node',
          ignoreDeprecations: '6.0',
          jsx: 'react',
          paths: {
            '@core': ['./src/core/index.ts'],
            '@core/*': ['./src/core/*'],
            '@math': ['./src/math/index.ts'],
            '@math/*': ['./src/math/*'],
            '@engine': ['./src/engine/index.ts'],
            '@engine/*': ['./src/engine/*'],
            '@apps/*': ['./src/apps/*'],
            '@assets/*': ['./src/assets/*'],
            '@/*': ['./src/*'],
          },
        },
      },
    ],
  },
  setupFiles: ['<rootDir>/src/tests/jest.setup.ts'],
  testMatch: ['<rootDir>/src/tests/**/*.test.ts'],
  coverageDirectory: './coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  verbose: true,
};
