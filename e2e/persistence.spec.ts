import { expect, test } from '@playwright/test';
import { openNav } from './helpers';

test('a created project survives a reload and Settings reset clears it', async ({ page }) => {
  await page.goto('/app/projects');
  await page.getByRole('button', { name: 'New demo project' }).click();
  await page.getByLabel('Project name').fill('Persistence probe');
  await page.getByLabel('Schema name').fill('probe');
  await page.getByRole('button', { name: 'Create demo project' }).click();
  // Saves are debounced; wait until the project is in local storage before reloading.
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('rls-spect-studio:v1') ?? ''))
    .toContain('Persistence probe');

  await page.goto('/app/projects');
  await expect(page.getByRole('heading', { name: 'Persistence probe' })).toBeVisible();

  await openNav(page, 'Settings');
  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset demo data' }).click();
  await openNav(page, 'Projects');
  await expect(page.getByRole('heading', { name: 'Lattice Labs · Commerce' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Persistence probe' })).toHaveCount(0);
});
