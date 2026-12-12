import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env';

describe('parseEnv', () => {
  it('accepts valid PostgreSQL connection strings and applies defaults', () => {
    const env = parseEnv({
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public',
    });

    expect(env).toEqual({
      NODE_ENV: 'development',
      PORT: 4000,
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public',
    });
  });

  it('rejects missing or empty DATABASE_URL', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
    expect(() => parseEnv({ DATABASE_URL: '   ' })).toThrow(/DATABASE_URL/);
  });

  it('rejects non-PostgreSQL connection strings', () => {
    expect(() => parseEnv({ DATABASE_URL: 'mysql://localhost:3306/qyberon' })).toThrow(
      /PostgreSQL connection string/
    );
  });
});
