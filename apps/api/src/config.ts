import { z } from 'zod';

/**
 * Environment configuration. Validated with zod so the process fails fast and loudly on
 * misconfiguration rather than starting in an unsafe state. In production a missing or weak
 * SESSION_SECRET is a hard error — there is no insecure default.
 */
const schema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export type AppConfig = z.infer<typeof schema>;

let cached: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (cached) return cached;
  // Load a local .env only when the environment has not already been configured (e.g. by a
  // test harness or a real deployment). Never overrides values already present.
  if (!process.env.SESSION_SECRET && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile();
    } catch {
      // No .env file present — rely on the real environment.
    }
  }
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** For tests: clear the memoized config so a new environment takes effect. */
export function resetConfigForTests(): void {
  cached = null;
}
