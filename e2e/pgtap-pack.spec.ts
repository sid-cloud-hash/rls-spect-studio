import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { importExampleWithCheck, openNav } from './helpers';

test('imports example migrations and downloads the generated pgTAP pack', async ({ page }) => {
  await importExampleWithCheck(page);

  await openNav(page, 'Test pack');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download SQL' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/_rls_test\.sql$/);
  expect(await readFile(await download.path(), 'utf8')).toContain('plan(');
});
