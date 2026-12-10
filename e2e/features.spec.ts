import { expect, test } from '@playwright/test';

import { signInAsDemo } from './helpers';

test.beforeEach(async ({ page }) => {
  await signInAsDemo(page);
});

test('projects: create, rename and delete', async ({ page }) => {
  const name = `Smoke ${Date.now()}`;
  const renamed = `${name} renamed`;
  const projects = page.getByRole('list', { name: 'Projects' });

  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(projects.getByRole('listitem').filter({ hasText: name })).toBeVisible();

  await page.getByRole('button', { name: `Rename ${name}` }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(renamed);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(projects.getByRole('listitem').filter({ hasText: renamed })).toBeVisible();

  await page.getByRole('button', { name: `Delete ${renamed}` }).click();
  await expect(page.getByText(renamed)).toHaveCount(0);
});

test('team: an invite shows as pending', async ({ page }) => {
  const email = `invitee-${Date.now()}@example.test`;
  await page.getByRole('link', { name: 'Team' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send invite' }).click();
  const invite = page.getByRole('list', { name: 'Invites' }).getByRole('listitem').filter({
    hasText: email,
  });
  await expect(invite).toContainText('Pending');

  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'already been invited' })).toBeVisible();
});

test('billing: needs a Stripe key', async ({ page }) => {
  await page.getByRole('link', { name: 'Billing' }).click();
  await expect(page.getByRole('heading', { name: 'Billing' })).toBeVisible();
  if (process.env.STRIPE_SECRET_KEY) {
    await expect(page.getByText('Free plan')).toBeVisible();
  } else {
    await expect(page.getByText('Billing unavailable')).toBeVisible();
  }
});
