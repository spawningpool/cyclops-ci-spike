import { expect, test } from '@playwright/test';

import { DEMO_EMAIL, requireEnv, signIn, signInAsDemo } from './helpers';

test('signed-out visitors are sent to the login page', async ({ page }) => {
  await page.goto('/projects');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Contact support' })).toHaveAttribute(
    'href',
    /^mailto:.+@/,
  );
});

test('the seeded demo user can sign in and out', async ({ page }) => {
  await signInAsDemo(page);
  await expect(page.getByRole('navigation', { name: 'Main' })).toContainText('Billing');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('a wrong password is rejected', async ({ page }) => {
  await signIn(page, DEMO_EMAIL, `${requireEnv('DEMO_PASSWORD')}-wrong`);
  await expect(page.getByRole('alert').filter({ hasText: 'Invalid email' })).toHaveText(
    'Invalid email or password',
  );
});

test('a new user can sign up', async ({ page }) => {
  const email = `new-${Date.now()}@example.test`;
  await page.goto('/signup');
  await page.getByLabel('Name').fill('New Person');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('a-long-enough-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
});

test('signing up twice with the same email is rejected', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Name').fill('Demo Again');
  await page.getByLabel('Email').fill(DEMO_EMAIL);
  await page.getByLabel('Password').fill('a-long-enough-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'already exists' })).toBeVisible();
});
