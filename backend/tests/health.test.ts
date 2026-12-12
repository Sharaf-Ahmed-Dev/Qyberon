import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

describe('GET /api/v1/health', () => {
  const app = createApp();

  it('returns HTTP 200 with service health payload', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/application\/json/);
    expect(response.body).toMatchObject({
      status: 'ok',
      service: 'qyberon-backend',
    });
    expect(typeof response.body.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(response.body.timestamp))).toBe(false);
  });

  it('returns HTTP 404 for unknown routes via centralized error handler', async () => {
    const response = await request(app).get('/api/v1/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found: GET /api/v1/does-not-exist',
      },
    });
  });
});

describe('GET /api/v1/health/db', () => {
  it('returns HTTP 200 when PostgreSQL connectivity succeeds', async () => {
    const app = createApp({ checkDatabase: async () => true });

    const response = await request(app).get('/api/v1/health/db');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'ok',
      service: 'qyberon-backend',
      database: 'connected',
    });
    expect(typeof response.body.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(response.body.timestamp))).toBe(false);
  });

  it('returns HTTP 503 when PostgreSQL connectivity fails', async () => {
    const app = createApp({ checkDatabase: async () => false });

    const response = await request(app).get('/api/v1/health/db');

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      status: 'error',
      service: 'qyberon-backend',
      database: 'disconnected',
    });
    expect(typeof response.body.timestamp).toBe('string');
  });
});
