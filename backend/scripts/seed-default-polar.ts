/**
 * Seed the factory Lagoon 440 polar diagram into MongoDB.
 *
 * Usage (from backend/):   npm run seed
 * Idempotent: does nothing if the default polar already exists.
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { ensureDefaultPolar } from '../src/seed/defaultPolar';
// Single source of truth for polar numbers lives in the app source tree.
import { LAGOON_440_POLAR } from '../../src/data/lagoon440Polar';

dotenv.config();

async function main() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/lagoon440';
  await mongoose.connect(uri);
  const result = await ensureDefaultPolar(LAGOON_440_POLAR as any);
  console.log(`Default Lagoon 440 polar: ${result}`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('Seeding failed:', err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
