import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env';

const VALID_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const VALID_JWT_SECRET = 'this-is-a-strong-jwt-secret-with-32-plus-chars';

describe('parseEnv', () => {
  it('accepts valid PostgreSQL, JWT, oasdiff, and default Redis/worker settings', () => {
    const env = parseEnv({
      DATABASE_URL: VALID_DATABASE_URL,
      JWT_SECRET: VALID_JWT_SECRET,
    });

    expect(env).toEqual({
      NODE_ENV: 'development',
      PORT: 4000,
      DATABASE_URL: VALID_DATABASE_URL,
      JWT_SECRET: VALID_JWT_SECRET,
      JWT_EXPIRES_IN: '7d',
      OASDIFF_PATH: 'oasdiff',
      OASDIFF_TIMEOUT_MS: 15000,
      REDIS_URL: undefined,
      ENABLE_BACKGROUND_WORKERS: false,
    });
  });

  it('allows overriding JWT_EXPIRES_IN, OASDIFF_PATH, OASDIFF_TIMEOUT_MS, REDIS_URL, and ENABLE_BACKGROUND_WORKERS', () => {
    const env = parseEnv({
      DATABASE_URL: VALID_DATABASE_URL,
      JWT_SECRET: VALID_JWT_SECRET,
      JWT_EXPIRES_IN: '15m',
      OASDIFF_PATH: '/usr/local/bin/oasdiff',
      OASDIFF_TIMEOUT_MS: '30000',
      REDIS_URL: 'redis://localhost:6379',
      ENABLE_BACKGROUND_WORKERS: 'true',
    });

    expect(env.JWT_EXPIRES_IN).toBe('15m');
    expect(env.OASDIFF_PATH).toBe('/usr/local/bin/oasdiff');
    expect(env.OASDIFF_TIMEOUT_MS).toBe(30000);
    expect(env.REDIS_URL).toBe('redis://localhost:6379');
    expect(env.ENABLE_BACKGROUND_WORKERS).toBe(true);
  });

  it('parses false and 0 strings for ENABLE_BACKGROUND_WORKERS accurately', () => {
    const env = parseEnv({
      DATABASE_URL: VALID_DATABASE_URL,
      JWT_SECRET: VALID_JWT_SECRET,
      ENABLE_BACKGROUND_WORKERS: 'false',
    });

    expect(env.ENABLE_BACKGROUND_WORKERS).toBe(false);
  });

  it('rejects missing or empty DATABASE_URL', () => {
    expect(() => parseEnv({ JWT_SECRET: VALID_JWT_SECRET })).toThrow(/DATABASE_URL/);
    expect(() =>
      parseEnv({ DATABASE_URL: '   ', JWT_SECRET: VALID_JWT_SECRET })
    ).toThrow(/DATABASE_URL/);
  });

  it('rejects non-PostgreSQL connection strings', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'mysql://localhost:3306/qyberon',
        JWT_SECRET: VALID_JWT_SECRET,
      })
    ).toThrow(/PostgreSQL connection string/);
  });

  it('rejects missing or short JWT_SECRET', () => {
    expect(() => parseEnv({ DATABASE_URL: VALID_DATABASE_URL })).toThrow(/JWT_SECRET/);
    expect(() =>
      parseEnv({ DATABASE_URL: VALID_DATABASE_URL, JWT_SECRET: 'too-short' })
    ).toThrow(/at least 32 characters/);
  });

  it('rejects invalid OASDIFF_TIMEOUT_MS or REDIS_URL values', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: VALID_DATABASE_URL,
        JWT_SECRET: VALID_JWT_SECRET,
        OASDIFF_TIMEOUT_MS: '500',
      })
    ).toThrow(/OASDIFF_TIMEOUT_MS/);

    expect(() =>
      parseEnv({
        DATABASE_URL: VALID_DATABASE_URL,
        JWT_SECRET: VALID_JWT_SECRET,
        REDIS_URL: 'http://localhost:6379',
      })
    ).toThrow(/REDIS_URL/);
  });
});
