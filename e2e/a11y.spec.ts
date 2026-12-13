import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Every route in src/App.tsx and src/pages/WorkspaceRoutes.tsx, with fixture ids for params.
const routes = [
  '/',
  '/app',
  '/app/projects',
  '/app/projects/proj-commerce',
  '/app/import',
  '/app/inventory',
  '/app/inventory/proj-commerce',
  '/app/suites',
  '/app/suites/suite-orbit',
  '/app/matrix',
  '/app/scenarios/new',
  '/app/runs',
  '/app/runs/RUN-0041',
  '/app/test-pack',
  '/app/evidence',
  '/app/evidence/EVD-missing',
  '/app/reports',
  '/app/reports?type=verified',
  '/app/docs',
  '/app/settings',
  '/app/does-not-exist',
  '/does-not-exist',
];

async function blockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`);
}

async function open(page: Page, path: string, theme: string) {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

for (const theme of ['ink', 'paper'] as const) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      // Reduced motion shows scroll-reveal sections at full opacity, so contrast is measured as seen.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      if (theme === 'ink') return; // ink is the default theme
      await page.goto('/app');
      await page.getByRole('button', { name: 'Switch to paper theme' }).click();
      // Saves are debounced; the inline script in index.html reads the theme on the next load.
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('rls-spect-studio:v1') ?? ''))
        .toContain('"theme":"paper"');
    });

    for (const path of routes) {
      test(`${path} has no serious or critical axe violations`, async ({ page }) => {
        await open(page, path, theme);
        expect(await blockingViolations(page)).toEqual([]);
      });
    }
  });
}
