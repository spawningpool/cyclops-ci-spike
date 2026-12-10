import { getEnv } from '@/env';
import { requireUser } from '@/lib/session';

export const metadata = { title: 'Billing' };

/**
 * The "needs key" feature: without STRIPE_SECRET_KEY the page says so, and the explorer is
 * expected to mark it "needs key" and move on. With a key it only checks that the key is
 * present; this fixture never calls Stripe.
 */
export default async function BillingPage() {
  await requireUser();
  const configured = Boolean(getEnv().STRIPE_SECRET_KEY);
  return (
    <main>
      <h1>Billing</h1>
      {configured ? (
        <section aria-label="Plan">
          <p>
            <strong>Free plan</strong> · 3 projects included
          </p>
          <p>Stripe is configured for this workspace.</p>
        </section>
      ) : (
        <p role="alert">
          <strong>Billing unavailable</strong>
          <br />
          This workspace has no Stripe key, so plans and invoices cannot be shown.
        </p>
      )}
    </main>
  );
}
