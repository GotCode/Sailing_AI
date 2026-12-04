import { Response } from 'express';
import mongoose from 'mongoose';

/**
 * Centralised error -> HTTP response mapping for route handlers.
 *
 * - Mongoose ValidationError  -> 400 (client sent an invalid document)
 * - Mongoose CastError         -> 404 (malformed ObjectId means the resource cannot exist)
 * - Anything else              -> 500 with a generic message (no internals leaked)
 */
export function handleRouteError(res: Response, error: unknown, fallbackMessage: string) {
  if (error instanceof mongoose.Error.ValidationError) {
    return res.status(400).json({
      error: 'Validation failed',
      details: Object.values(error.errors).map((e) => ({ path: e.path, message: e.message })),
    });
  }

  if (error instanceof mongoose.Error.CastError) {
    return res.status(404).json({ error: 'Resource not found' });
  }

  console.error(`${fallbackMessage}:`, error);
  return res.status(500).json({ error: fallbackMessage });
}

/** Escape user input before using it inside a RegExp (prevents ReDoS / regex injection). */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Smallest angular difference between two compass directions, in degrees (0-180). */
export function angularDifference(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}
