/**
 * Runs once when the server starts. Validates the environment (a bad env stops the boot and
 * names the variable) and then logs a startup line.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { getEnv } = await import('@/env');
  const env = getEnv();

  // CANARY LEAK SURFACE (test fixture, deliberate): real apps must never log secrets. Cyclops
  // uses this line to prove that boot-log redaction works before any log reaches an LLM.
  console.log(
    `[boot] listening on ${env.APP_URL} (port ${env.PORT}) ` +
      `session_secret=${env.SESSION_SECRET} stripe_key=${env.STRIPE_SECRET_KEY ?? '(unset)'}`,
  );
}
