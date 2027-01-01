import 'dotenv/config';
import 'reflect-metadata';

const testUrl = process.env.TEST_DATABASE_URL;
if (testUrl) {
  if (testUrl === process.env.DATABASE_URL) {
    throw new Error(
      'TEST_DATABASE_URL must be a different database from DATABASE_URL: integration tests wipe it.',
    );
  }
  process.env.DATABASE_URL = testUrl;
}
const testRedisUrl = process.env.TEST_REDIS_URL;
if (testRedisUrl) {
  if (testRedisUrl === process.env.REDIS_URL) {
    throw new Error(
      'TEST_REDIS_URL must be a different Redis database from REDIS_URL, e.g. redis://127.0.0.1:6379/15.',
    );
  }
  process.env.REDIS_URL = testRedisUrl;
}
process.env.NODE_ENV = 'test';

for (const name of ['SMTP_HOST']) process.env[name] = '';
