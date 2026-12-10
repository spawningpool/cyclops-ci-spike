import { expect, type Page } from '@playwright/test';

export const DEMO_EMAIL = 'demo@example.test';

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing env ${name} (see .env.example)`);
  return value;
}

export async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export async function signInAsDemo(page: Page): Promise<void> {
  await signIn(page, DEMO_EMAIL, requireEnv('DEMO_PASSWORD'));
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
}
