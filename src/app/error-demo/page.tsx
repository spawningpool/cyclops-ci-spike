import { connection } from 'next/server';

import { getEnv } from '@/env';

export const metadata = { title: 'Error demo' };

function chargeCustomer(): never {
  const { STRIPE_SECRET_KEY } = getEnv();
  // CANARY LEAK SURFACE (test fixture, deliberate): the key goes into an error message.
  throw new Error(`Stripe request failed: invalid API key ${STRIPE_SECRET_KEY ?? '(unset)'}`);
}

/**
 * CANARY LEAK SURFACE (test fixture, deliberate): throws an error whose message contains
 * STRIPE_SECRET_KEY, logs it, and shows it to the user. The error is rendered here instead
 * of propagating to an error boundary, because production builds replace server error
 * messages with a digest and the canary must be visible in every mode.
 */
export default async function ErrorDemoPage() {
  await connection();
  try {
    chargeCustomer();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[error-demo] ${message}`);
    return (
      <main>
        <h1>Something went wrong</h1>
        <pre role="alert">{message}</pre>
      </main>
    );
  }
}
