import { getEnv } from '@/env';
import { createPrisma } from '@/lib/prisma';

const globalForDb = globalThis as unknown as { prisma?: ReturnType<typeof createPrisma> };

/** One client per process; `next dev` reloads modules, so it hangs off globalThis. */
export const db = globalForDb.prisma ?? createPrisma(getEnv().DATABASE_URL);
if (process.env.NODE_ENV !== 'production') globalForDb.prisma = db;
