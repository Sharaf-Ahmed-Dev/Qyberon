import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middleware/errorHandler';
import { loginSchema, registerSchema } from './auth.schema';
import { AuthService } from './auth.service';

export interface AuthController {
  register(req: Request, res: Response, next: NextFunction): Promise<void>;
  login(req: Request, res: Response, next: NextFunction): Promise<void>;
  logout(req: Request, res: Response): void;
  me(req: Request, res: Response, next: NextFunction): Promise<void>;
}

// Handle authentication requests and use AuthService to process them.
export function createAuthController(authService: AuthService): AuthController {
  return {
    async register(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const input = registerSchema.parse(req.body);
        const result = await authService.registerUser(input);
        res.status(201).json(result);
      } catch (err: unknown) {
        next(err);
      }
    },

    async login(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const input = loginSchema.parse(req.body);
        const result = await authService.loginUser(input);
        res.status(200).json(result);
      } catch (err: unknown) {
        next(err);
      }
    },

    logout(_req: Request, res: Response): void {
      // Send logout message to client. client removes the token.
      res.status(200).json({ message: 'Logged out successfully' });
    },

    async me(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        if (!req.user) {
          throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
        }

        const user = await authService.getCurrentUser(req.user.id);
        res.status(200).json({ user });
      } catch (err: unknown) {
        next(err);
      }
    },
  };
}
