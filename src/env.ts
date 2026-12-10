import { z } from 'zod';

/** A blank value (`FOO=` in a copied .env.example) counts as unset. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

/**
 * Every environment variable the app reads, validated once when the server boots
 * (src/instrumentation.ts). A missing or malformed variable stops the boot and names itself,
 * the same way a real app's crash log would.
 */
export const EnvSchema = z.object({
  // service
  DATABASE_URL: z.url({ message: 'Missing env DATABASE_URL (a postgres:// connection URL)' }),
  // generated
  SESSION_SECRET: z
    .string({ message: 'Missing env SESSION_SECRET (generate one: openssl rand -hex 32)' })
    .min(32, 'SESSION_SECRET must be at least 32 characters'),
  // local
  APP_URL: z.url().default('http://localhost:3000'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  // known: committed, non-secret config, used exactly as found
  SUPPORT_EMAIL: z.email().default('support@example.test'),
  // dummy: integrations that are off unless a real value is supplied
  SENTRY_DSN: optional(z.string()),
  NEXT_PUBLIC_ANALYTICS_ID: optional(z.string()),
  // required: only the features that need them break without them. Billing handles its own
  // absence ("Billing unavailable"); `pnpm db:seed` refuses to run without DEMO_PASSWORD.
  STRIPE_SECRET_KEY: optional(z.string()),
  DEMO_PASSWORD: optional(z.string()),
});
export type Env = z.infer<typeof EnvSchema>;

export const ENV_NAMES = Object.keys(EnvSchema.shape);

let cached: Env | undefined;

/** Parses `process.env` on first use. Throws one error listing every problem. */
export function getEnv(): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${problems.join('\n')}`);
  }
  cached = parsed.data;
  return cached;
}
