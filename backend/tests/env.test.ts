import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env';

const VALID_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const VALID_JWT_SECRET = 'this-is-a-strong-jwt-secret-with-32-plus-chars';

describe('parseEnv', () => {
  it('accepts valid PostgreSQL, JWT, and oasdiff settings and applies defaults', () => {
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
    });
  });

  it('allows overriding JWT_EXPIRES_IN, OASDIFF_PATH, and OASDIFF_TIMEOUT_MS', () => {
    const env = parseEnv({
      DATABASE_URL: VALID_DATABASE_URL,
      JWT_SECRET: VALID_JWT_SECRET,
      JWT_EXPIRES_IN: '15m',
      OASDIFF_PATH: '/usr/local/bin/oasdiff',
      OASDIFF_TIMEOUT_MS: '30000',
    });

    expect(env.JWT_EXPIRES_IN).toBe('15m');
    expect(env.OASDIFF_PATH).toBe('/usr/local/bin/oasdiff');
    expect(env.OASDIFF_TIMEOUT_MS).toBe(30000);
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

  it('rejects invalid OASDIFF_TIMEOUT_MS values', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: VALID_DATABASE_URL,
        JWT_SECRET: VALID_JWT_SECRET,
        OASDIFF_TIMEOUT_MS: '500',
      })
    ).toThrow(/OASDIFF_TIMEOUT_MS/);
  });
});
