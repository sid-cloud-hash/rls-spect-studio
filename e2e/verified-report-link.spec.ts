import { expect, test, type Page } from '@playwright/test';
import { importExampleWithCheck, openNav } from './helpers';

async function importTap(page: Page, name: string, text: string) {
  await page.locator('input[type="file"]').setInputFiles({
    name,
    mimeType: 'text/plain',
    buffer: Buffer.from(text),
  });
  await expect(page).toHaveURL(/\/app\/evidence\/EVD-/);
  const id = new URL(page.url()).pathname.split('/').at(-1);
  if (!id) throw new Error('Evidence detail did not include an identifier');
  return id;
}

test('a verified report never substitutes another record for an explicit unavailable ID', async ({ page }) => {
  await importExampleWithCheck(page);
  await openNav(page, 'Execution evidence');
  const first = await importTap(page, 'first-fixture.tap', '1..1\nok 1 - first synthetic record\n');
  await openNav(page, 'Execution evidence');
  const second = await importTap(page, 'second-fixture.tap', '1..1\nok 1 - second synthetic record\n');
  await openNav(page, 'Execution evidence');
  // Exceeds the documented parser count limit, so the import is stored as invalid.
  const lines = Array.from({ length: 2001 }, (_, index) => `ok ${index + 1} - synthetic row`);
  const invalid = await importTap(page, 'invalid-fixture.tap', ['1..2001', ...lines].join('\n'));
  await expect(page.getByRole('link', { name: 'Open verified report' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Verified report', exact: true })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('rls-spect-studio:v1'))).toContain(invalid);

  const report = '/app/reports?type=verified';
  for (const id of [invalid, 'removed-fixture', '']) {
    await page.goto(`${report}&evidence=${encodeURIComponent(id)}`);
    await expect(page.getByRole('heading', { name: 'Requested evidence is unavailable' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download HTML' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Evidence JSON' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Print / Save PDF' })).toHaveCount(0);
  }

  await page.getByRole('link', { name: 'Choose another artifact' }).click();
  await expect(page).toHaveURL(/type=verified$/);
  await expect(page.getByRole('button', { name: 'Download HTML' })).toBeVisible();

  await page.goto(`${report}&evidence=${encodeURIComponent(first)}`);
  await expect(page.getByLabel('Execution evidence', { exact: true })).toHaveValue(first);
  await page.getByLabel('Execution evidence', { exact: true }).selectOption(second);
  await expect(page).toHaveURL((url) => url.searchParams.get('evidence') === second);
  await expect(page.getByLabel('Execution evidence', { exact: true })).toHaveValue(second);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download HTML' }).click();
  expect((await download).suggestedFilename()).toContain(second);
  await page.goBack();
  await expect(page.getByLabel('Execution evidence', { exact: true })).toHaveValue(first);
});
