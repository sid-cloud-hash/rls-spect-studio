import { expect, test } from '@playwright/test';

test('demo report links and exports stay bound to the requested run', async ({ page }) => {
  const path = '/app/reports';
  for (const id of ['RUN-removed', '']) {
    await page.goto(`${path}?run=${id}`);
    await expect(page.getByRole('heading', { name: 'Requested demo run not found' })).toBeVisible();
    await expect(page.locator('#report-paper')).toHaveCount(0);
    for (const name of ['Download HTML', 'Print / Save PDF', 'Copy summary']) {
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    }
  }

  await page.getByRole('link', { name: 'Choose a completed run' }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  const select = page.getByLabel('Demo run', { exact: true });
  await expect(select).toHaveValue('RUN-0041');

  await page.goto(`${path}?run=RUN-0040`);
  await expect(select).toHaveValue('RUN-0040');
  await select.selectOption('RUN-0039');
  await expect(page).toHaveURL((url) => url.searchParams.get('run') === 'RUN-0039');
  await expect(page.getByRole('link', { name: 'Open RUN-0039' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download HTML' }).click();
  expect((await download).suggestedFilename()).toContain('RUN-0039');
  await page.goBack();
  await expect(select).toHaveValue('RUN-0040');
  await expect(page.getByRole('link', { name: 'Open RUN-0040' })).toBeVisible();
});
