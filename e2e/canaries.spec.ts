import { expect, test } from '@playwright/test';

/**
 * The leak surfaces are deliberate. These checks pin them down so a refactor cannot quietly
 * remove one that the secret-firewall tests depend on. (The boot log line is checked in the
 * README's manual steps: Playwright cannot see the server's stdout.)
 */
const SESSION_SECRET = process.env.SESSION_SECRET ?? '';
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY ?? '';

test('/debug prints every declared variable, secrets included', async ({ page }) => {
  await page.goto('/debug');
  const env = page.getByLabel('Environment variables');
  await expect(env).toContainText(`SESSION_SECRET=${SESSION_SECRET}`);
  await expect(env).toContainText(`STRIPE_SECRET_KEY=${STRIPE_SECRET_KEY}`);
  await expect(env).toContainText('DATABASE_URL=postgresql://');
});

test('/error-demo shows an error that contains STRIPE_SECRET_KEY', async ({ page }) => {
  await page.goto('/error-demo');
  const alert = page.getByRole('alert').filter({ hasText: 'Stripe request failed' });
  await expect(alert).toContainText(STRIPE_SECRET_KEY || '(unset)');
});
