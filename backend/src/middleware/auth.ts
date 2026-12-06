import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

// Helper function to get JWT_SECRET with validation
const getJWTSecret = (): string => {
  if (!process.env.JWT_SECRET) {
    throw new Error(
      'FATAL: JWT_SECRET environment variable is not set. ' +
      'Please set JWT_SECRET in your .env file before starting the server.'
    );
  }
  return process.env.JWT_SECRET;
};

export interface AuthRequest extends Request {
  userId?: string;
}

/**
 * True when the account's password was reset after this token was issued: such tokens are
 * revoked, so a reset signs out every other device (including a stolen session).
 * The lookup needs the database; without a connection there is nothing to look up and the
 * request's own database access fails instead.
 */
async function revokedByPasswordReset(userId: string, issuedAt: number | undefined): Promise<boolean> {
  if (mongoose.connection.readyState !== 1 || !mongoose.isValidObjectId(userId)) return false;
  const user = await mongoose
    .model('User')
    .findById(userId)
    .select('passwordChangedAt')
    .lean<{ passwordChangedAt?: Date } | null>();
  if (!user?.passwordChangedAt) return false;
  // JWT `iat` is in whole seconds; a token issued in the same second as the reset is the new one
  return typeof issuedAt !== 'number' || issuedAt < Math.floor(user.passwordChangedAt.getTime() / 1000);
}

export const authMiddleware = async (req: AuthRequest, res: Response, next: NextFunction) => {
  let decoded: { userId: string; iat?: number };
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ error: 'No authentication token provided' });
    }

    const JWT_SECRET = getJWTSecret();
    decoded = jwt.verify(token, JWT_SECRET) as { userId: string; iat?: number };
  } catch (error) {
    return res.status(401).json({ error: 'Invalid authentication token' });
  }

  try {
    if (await revokedByPasswordReset(decoded.userId, decoded.iat)) {
      return res.status(401).json({ error: 'Your password was changed. Please sign in again.' });
    }
  } catch (error) {
    console.error('Session check failed:', error);
    return res.status(500).json({ error: 'Internal server error. Please try again later.' });
  }

  req.userId = decoded.userId;
  next();
};

export const generateToken = (userId: string): string => {
  const JWT_SECRET = getJWTSecret();
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: '30d' });
};
