import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import { signAccessToken } from '../../utils/jwt';
import { hashPassword, verifyPassword } from '../../utils/password';
import { LoginInput, RegisterInput } from './auth.schema';

// User details that can be safely sent to the client. Does not include the password hash.
export interface SafeUser {
  id: string;
  email: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}

// User details returned from the database, including the password hash.
export interface UserRecord extends SafeUser {
  passwordHash: string;
}

export interface AuthResult {
  user: SafeUser;
  accessToken: string;
}

export interface AuthUserRepository {
  findByEmail(email: string): Promise<UserRecord | null>;
  findById(id: string): Promise<UserRecord | null>;
  create(data: { name: string; email: string; passwordHash: string }): Promise<UserRecord>;
}

export interface AuthService {
  registerUser(input: RegisterInput): Promise<AuthResult>;
  loginUser(input: LoginInput): Promise<AuthResult>;
  getCurrentUser(userId: string): Promise<SafeUser>;
}

export interface AuthServiceDependencies {
  userRepository?: AuthUserRepository;
}

// Remove sensitive details like the password hash before returning user data.
function toSafeUser(user: UserRecord): SafeUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

// Create a repository to get and save user details in the database.
function createPrismaUserRepository(): AuthUserRepository {
  return {
    async findByEmail(email: string): Promise<UserRecord | null> {
      return getPrismaClient().user.findUnique({ where: { email } });
    },
    async findById(id: string): Promise<UserRecord | null> {
      return getPrismaClient().user.findUnique({ where: { id } });
    },
    async create(data: { name: string; email: string; passwordHash: string }): Promise<UserRecord> {
      return getPrismaClient().user.create({ data });
    },
  };
}

// Create the authentication service and allow a custom repository for testing.
export function createAuthService(dependencies: AuthServiceDependencies = {}): AuthService {
  const userRepository = dependencies.userRepository ?? createPrismaUserRepository();

  return {
    async registerUser(input: RegisterInput): Promise<AuthResult> {
      const existingUser = await userRepository.findByEmail(input.email);
      if (existingUser) {
        throw new AppError('An account with this email already exists', 409, 'EMAIL_ALREADY_EXISTS');
      }

      const passwordHash = await hashPassword(input.password);

      let createdUser: UserRecord;
      try {
        createdUser = await userRepository.create({
          name: input.name,
          email: input.email,
          passwordHash,
        });
      } catch (err: unknown) {
        // Handle cases where two users try to register with the same email at the same time.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'An account with this email already exists',
            409,
            'EMAIL_ALREADY_EXISTS'
          );
        }
        throw err;
      }

      const accessToken = signAccessToken({ sub: createdUser.id, email: createdUser.email });
      return {
        user: toSafeUser(createdUser),
        accessToken,
      };
    },

    async loginUser(input: LoginInput): Promise<AuthResult> {
      const user = await userRepository.findByEmail(input.email);
      if (!user) {
        throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
      }

      const isValidPassword = await verifyPassword(input.password, user.passwordHash);
      if (!isValidPassword) {
        throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
      }

      const accessToken = signAccessToken({ sub: user.id, email: user.email });
      return {
        user: toSafeUser(user),
        accessToken,
      };
    },

    async getCurrentUser(userId: string): Promise<SafeUser> {
      const user = await userRepository.findById(userId);
      if (!user) {
        throw new AppError('User not found', 404, 'USER_NOT_FOUND');
      }

      return toSafeUser(user);
    },
  };
}

const defaultAuthService = createAuthService();

export const registerUser = defaultAuthService.registerUser;
export const loginUser = defaultAuthService.loginUser;
export const getCurrentUser = defaultAuthService.getCurrentUser;
