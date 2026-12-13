import { expect, test } from '@playwright/test';
import { importExampleWithCheck, openNav } from './helpers';

test('imports TAP evidence bound to the pack and renders a parsed pass', async ({ page }) => {
  await importExampleWithCheck(page);
  await openNav(page, 'Execution evidence');

  // Build the TAP a real `supabase test db` run would print, using the metadata the page shows.
  const metadata = page.getByLabel('Local evidence metadata');
  await expect(metadata).toContainText('test-pack-sha256:');
  // The authored scenario id, read from the debounced local save once it lands.
  const readScenarioId = () =>
    page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('rls-spect-studio:v1') ?? '{}');
      return saved.scenarios?.find((item: { projectId: string }) => item.projectId === saved.activeProjectId)
        ?.id as string | undefined;
    });
  await expect.poll(readScenarioId).toBeTruthy();
  const scenarioId = await readScenarioId();
  const tap = `${(await metadata.textContent() ?? '').trim()}\n1..1\nok 1 - Scenario ${scenarioId}: permitted SELECT\n`;

  await page.locator('input[type="file"]').setInputFiles({
    name: 'run.tap',
    mimeType: 'text/plain',
    buffer: Buffer.from(tap),
  });
  await expect(page).toHaveURL(/\/app\/evidence\/EVD-/);
  await expect(page.getByText('Parsed assertions passed').first()).toBeVisible();
});
