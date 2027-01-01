// Mutation testing: changes the code below in small ways and checks the unit tests notice.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  vitest: { configFile: 'vitest.stryker.config.ts' },
  coverageAnalysis: 'perTest',
  mutate: [
    'src/domain/policies/**/*.ts',
    'src/ingest/alert-parser.ts',
    'src/infrastructure/database/queries/rule-condition.query.ts',
    'src/presentation/http/audit-csv.ts',
  ],
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  tempDirName: '.stryker-tmp',
  // break may go up as tests improve, never down (docs/ENGINEERING_GATES.md).
  thresholds: { high: 90, low: 80, break: 88 },
};
