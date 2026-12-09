/**
 * Front-end acceptance / logic tests.
 *
 * These exercise the app's sailing logic (sail recommendations, navigation, GPX, polars,
 * weather alerting) in Node, without a device or simulator. Native-only modules are mapped
 * to light-weight mocks in __tests__/mocks.
 *
 * Backend API acceptance tests live in backend/ and run with `npm run test:backend`.
 */
/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/__tests__'],
  testMatch: ['**/*.test.ts'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.jest.json', diagnostics: false }],
  },
  moduleNameMapper: {
    '^expo-location$': '<rootDir>/__tests__/mocks/expo-location.ts',
    '^expo-file-system(/legacy)?$': '<rootDir>/__tests__/mocks/expo-file-system.ts',
    '^expo-constants$': '<rootDir>/__tests__/mocks/expo-constants.ts',
    '^react-native$': '<rootDir>/__tests__/mocks/react-native.ts',
    '^@react-native-async-storage/async-storage$': '<rootDir>/__tests__/mocks/async-storage.ts',
    // The shared package's TypeScript source (no build needed for the app)
    '^@sailing-ai/shared$': '<rootDir>/packages/shared/src/index.ts',
  },
  clearMocks: true,
};
