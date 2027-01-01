import { defineConfig } from 'vitest/config';

// Unit tests only, for mutation testing. Left out: tests that read files or run scripts rather than
// exercise the mutated code, and would only slow every mutant down.
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    exclude: [
      'tests/unit/enroll-isolation.test.ts',
      'tests/unit/install-script.test.ts',
      'tests/unit/generate-mitre.test.ts',
    ],
    setupFiles: ['./tests/setup-env.ts'],
    testTimeout: 30_000,
  },
});
