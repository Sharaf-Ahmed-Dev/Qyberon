import jwt, { SignOptions } from 'jsonwebtoken';
import { getEnv } from '../config/env';

export interface AccessTokenPayload {
  sub: string;
  email: string;
}

export interface JwtSignOptions {
  secret?: string;
  expiresIn?: string;
}

export interface JwtVerifyOptions {
  secret?: string;
}

// Create a JWT token with the user's ID and email.
export function signAccessToken(
  payload: AccessTokenPayload,
  options: JwtSignOptions = {}
): string {
  const secret = options.secret ?? getEnv().JWT_SECRET;
  const expiresIn = (options.expiresIn ?? getEnv().JWT_EXPIRES_IN) as SignOptions['expiresIn'];

  return jwt.sign({ sub: payload.sub, email: payload.email }, secret, {
    expiresIn,
  });
}

// Check the JWT token and return the user's details.
export function verifyAccessToken(
  token: string,
  options: JwtVerifyOptions = {}
): AccessTokenPayload {
  const secret = options.secret ?? getEnv().JWT_SECRET;
  const decoded = jwt.verify(token, secret);

  if (
    typeof decoded !== 'object' ||
    decoded === null ||
    typeof decoded.sub !== 'string' ||
    typeof decoded.email !== 'string'
  ) {
    throw new Error('Invalid access token payload');
  }

  return {
    sub: decoded.sub,
    email: decoded.email,
  };
}
