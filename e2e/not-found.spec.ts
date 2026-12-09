import { expect, test } from '@playwright/test';

for (const path of ['/app/does-not-exist', '/nope']) {
  test(`${path} renders the not-found page`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByText('404 · Route not found')).toBeVisible();
  });
}
