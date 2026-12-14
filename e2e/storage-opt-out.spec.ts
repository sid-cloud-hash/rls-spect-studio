import { expect, test, type Page } from '@playwright/test';
import { openNav } from './helpers';

async function addProject(page: Page, name: string, schema: string) {
  await openNav(page, 'Projects');
  await page.getByRole('button', { name: 'New demo project' }).click();
  await page.getByLabel('Project name').fill(name);
  await page.getByLabel('Schema name').fill(schema);
  await page.getByRole('button', { name: 'Create demo project' }).click();
}

test('remembering off keeps this tab independent of another tab’s saves', async ({ page, context }) => {
  const key = 'rls-spect-studio:v1';
  await page.goto('/app/settings');
  const other = await context.newPage();
  await other.goto('/app/settings');
  const remember = page.getByRole('checkbox', { name: 'Remember demo changes in this browser' });
  await expect(remember).toBeChecked();
  await remember.focus();
  await remember.press('Space');
  await expect.poll(() => page.evaluate((name) => localStorage.getItem(name), key)).toBeNull();
  await addProject(page, 'Session-only project', 'session_only');

  await page.evaluate((name) => {
    window.addEventListener('storage', (event) => {
      if (event.key === name && event.newValue?.includes('Other tab project')) {
        document.documentElement.dataset.otherTabSaved = 'yes';
      }
    });
  }, key);
  await addProject(other, 'Other tab project', 'other_tab');
  await expect(page.locator('html')).toHaveAttribute('data-other-tab-saved', 'yes');

  await openNav(page, 'Projects');
  await expect(page.getByRole('heading', { name: 'Session-only project' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Other tab project' })).toHaveCount(0);
  await openNav(page, 'Settings');
  await expect(remember).not.toBeChecked();
  await page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); });
  const saved = await page.evaluate((name) => localStorage.getItem(name), key);
  expect(saved).toContain('Other tab project');
  expect(saved).not.toContain('Session-only project');
});
