import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('reviews the vulnerable sample and downloads a client report', async ({ page }) => {
  await page.goto('/app/import');
  await page.getByRole('button', { name: 'Try a vulnerable sample' }).click();
  await page.getByRole('button', { name: 'Save static inventory' }).click();
  await expect(page.getByRole('heading', { name: 'Findings and client report' })).toBeVisible();

  const counts = page.getByRole('list', { name: 'Findings by severity' });
  await expect(counts.getByText('High')).toBeVisible();
  await expect(page.getByText('Row level security is never enabled on invoices')).toBeVisible();

  const { violations } = await new AxeBuilder({ page }).include('.client-report').analyze();
  expect(violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')).toEqual([]);

  await page.getByLabel('Client', { exact: true }).fill('Notely');
  await page.getByLabel('Prepared by', { exact: true }).fill('Sample Analyst');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download client report' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^rlspect-notely-rls-review-\d{4}-\d{2}-\d{2}\.html$/);
  const markup = await readFile(await download.path(), 'utf8');
  expect(markup).toContain('Sample Analyst');
  expect(markup).toContain('RLS-004');
});
