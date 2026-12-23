import { expect, test } from '@playwright/test';

test('an already-open tab waits for the tab that launched a demo run', async ({ page, context }) => {
  const time = new Date('2026-12-17T00:00:00Z');
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1_000));
  await page.goto('/app/runs');

  await expect(page.getByRole('button', { name: 'Start demo run' })).toBeVisible();
  await page.clock.runFor(250);

  const follower = await context.newPage();
  await follower.clock.install({ time });
  await follower.clock.pauseAt(new Date(time.getTime() + 1_000));
  await follower.goto('/app/runs');
  await expect(follower.getByRole('button', { name: 'Start demo run' })).toBeVisible();
  // Flush any initial snapshot before exercising the already-open listener.
  await follower.clock.runFor(250);

  await page.getByRole('button', { name: 'Start demo run' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Run demo' }).first().click();
  await expect(page).toHaveURL(/\/app\/runs\/RUN-0042$/);
  await expect(page.getByRole('progressbar')).toBeVisible();

  // Deliver the debounced storage update without completing the owner's run.
  await page.clock.runFor(500);
  const row = follower.getByRole('row').filter({
    has: follower.getByRole('link', { name: 'RUN-0042', exact: true }),
  });
  await expect(row).toBeVisible();
  await expect(row.getByText('Simulating…', { exact: true })).toBeVisible();
  await row.getByRole('link', { name: 'RUN-0042', exact: true }).click();
  const buildReport = follower.getByRole('link', { name: 'Build report' });
  await expect(buildReport).toHaveAttribute('aria-disabled', 'true');

  await page.clock.runFor(4_600);
  await expect(page.getByText('Demo complete', { exact: true })).toBeVisible();
  await page.clock.runFor(250);
  await expect(follower.getByText('Demo complete', { exact: true })).toBeVisible();
  await expect(buildReport).toHaveAttribute('aria-disabled', 'false');
  await buildReport.click();
  await expect(follower).toHaveURL(/\/app\/reports\?run=RUN-0042$/);
  await expect(follower.getByRole('button', { name: 'Download HTML' })).toBeEnabled();
});
