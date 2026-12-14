import { scopedNeon } from '../../db/scoped-neon.mjs';
import { Problem } from './errors.mjs';

export const configured = () => Boolean(process.env.DATABASE_URL);

export async function database(context) {
  if (!configured()) throw new Problem(503, 'Cloud sync is not configured');
  const { neon } = await import('@neondatabase/serverless');
  return scopedNeon(neon(process.env.DATABASE_URL), context);
}
