import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetEnvCache } from '../src/config/env';
import {
  AuthUserRepository,
  createAuthService,
  UserRecord,
} from '../src/modules/auth/auth.service';
import { signAccessToken, verifyAccessToken } from '../src/utils/jwt';
import { hashPassword, verifyPassword } from '../src/utils/password';

const TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/qyberon?schema=public';
const TEST_JWT_SECRET = 'qyberon-test-jwt-secret-key-at-least-32-chars';

// Store test users in memory so we don't need a real database for these tests.
function createInMemoryUserRepository(): AuthUserRepository {
  const users: UserRecord[] = [];

  return {
    async findByEmail(email: string): Promise<UserRecord | null> {
      return users.find((user) => user.email === email) ?? null;
    },
    async findById(id: string): Promise<UserRecord | null> {
      return users.find((user) => user.id === id) ?? null;
    },
    async create(data: { name: string; email: string; passwordHash: string }): Promise<UserRecord> {
      const now = new Date();
      const user: UserRecord = {
        id: crypto.randomUUID(),
        name: data.name,
        email: data.email,
        passwordHash: data.passwordHash,
        createdAt: now,
        updatedAt: now,
      };
      users.push(user);
      return user;
    },
  };
}

describe('Password utilities', () => {
  it('hashes a password and verifies matching vs non-matching passwords', async () => {
    const hash = await hashPassword('StrongPass123!');

    expect(hash).not.toBe('StrongPass123!');
    expect(hash.startsWith('$2')).toBe(true);
    expect(await verifyPassword('StrongPass123!', hash)).toBe(true);
    expect(await verifyPassword('WrongPass123!', hash)).toBe(false);
  });
});

describe('JWT utilities', () => {
  it('signs and verifies access tokens with typed sub and email payload', () => {
    const token = signAccessToken(
      { sub: 'user-123', email: 'alice@example.com' },
      { secret: TEST_JWT_SECRET, expiresIn: '1h' }
    );

    const decoded = verifyAccessToken(token, { secret: TEST_JWT_SECRET });
    expect(decoded).toEqual({ sub: 'user-123', email: 'alice@example.com' });
  });

  it('throws when verifying a tampered or wrongly signed token', () => {
    const token = signAccessToken(
      { sub: 'user-123', email: 'alice@example.com' },
      { secret: TEST_JWT_SECRET, expiresIn: '1h' }
    );

    expect(() =>
      verifyAccessToken(token, { secret: 'different-secret-key-with-at-least-32-chars' })
    ).toThrow();
  });
});

describe('Auth routes (/api/v1/auth)', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;

  let app = createApp();

  beforeAll(() => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.JWT_EXPIRES_IN = '1h';
    resetEnvCache();
  });

  afterAll(() => {
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }

    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }

    if (originalJwtExpiresIn === undefined) {
      delete process.env.JWT_EXPIRES_IN;
    } else {
      process.env.JWT_EXPIRES_IN = originalJwtExpiresIn;
    }

    resetEnvCache();
  });

  beforeEach(() => {
    const authService = createAuthService({
      userRepository: createInMemoryUserRepository(),
    });
    app = createApp({ authService });
  });

  it('registers a new user (201) and omits passwordHash', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Engineer',
      email: 'Alice@Example.com',
      password: 'Password123!',
    });

    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({
      name: 'Alice Engineer',
      email: 'alice@example.com',
    });
    expect(response.body.user.id).toBeDefined();
    expect(response.body.user.passwordHash).toBeUndefined();
    expect(typeof response.body.accessToken).toBe('string');
  });

  it('returns 400 validation error for invalid register payloads', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({
      name: 'A',
      email: 'not-an-email',
      password: 'short',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 409 Conflict when registering a duplicate email', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Engineer',
      email: 'alice@example.com',
      password: 'Password123!',
    });

    const duplicate = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice Duplicate',
      email: 'ALICE@example.com',
      password: 'Password123!',
    });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('logs in with valid credentials (200) and rejects bad credentials (401)', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Bob Builder',
      email: 'bob@example.com',
      password: 'Password123!',
    });

    const validLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'bob@example.com',
      password: 'Password123!',
    });

    expect(validLogin.status).toBe(200);
    expect(validLogin.body.user.email).toBe('bob@example.com');
    expect(validLogin.body.user.passwordHash).toBeUndefined();
    expect(typeof validLogin.body.accessToken).toBe('string');

    const wrongPassword = await request(app).post('/api/v1/auth/login').send({
      email: 'bob@example.com',
      password: 'WrongPassword!',
    });

    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('protects GET /api/v1/auth/me and returns the current user when authenticated', async () => {
    const unauthenticated = await request(app).get('/api/v1/auth/me');
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.body.error.code).toBe('UNAUTHORIZED');

    const invalidToken = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(invalidToken.status).toBe(401);

    const registerResponse = await request(app).post('/api/v1/auth/register').send({
      name: 'Carol Architect',
      email: 'carol@example.com',
      password: 'Password123!',
    });

    const token = registerResponse.body.accessToken as string;
    const meResponse = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(meResponse.status).toBe(200);
    expect(meResponse.body.user).toMatchObject({
      name: 'Carol Architect',
      email: 'carol@example.com',
    });
    expect(meResponse.body.user.passwordHash).toBeUndefined();
  });

  it('protects POST /api/v1/auth/logout and returns confirmation for authenticated users', async () => {
    const unauthenticated = await request(app).post('/api/v1/auth/logout');
    expect(unauthenticated.status).toBe(401);

    const registerResponse = await request(app).post('/api/v1/auth/register').send({
      name: 'Dave Tester',
      email: 'dave@example.com',
      password: 'Password123!',
    });

    const token = registerResponse.body.accessToken as string;
    const logoutResponse = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${token}`);

    expect(logoutResponse.status).toBe(200);
    expect(logoutResponse.body).toEqual({ message: 'Logged out successfully' });
  });
});
