import { expect, type Page } from '@playwright/test';

/** Client-side navigation through the sidebar (a full reload could beat the debounced save). */
export async function openNav(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Workbench' }).getByRole('link', { name }).click();
}

/** Imports the built-in example migrations and adds one expected-access check to its suite. */
export async function importExampleWithCheck(page: Page) {
  await page.goto('/app/import');
  await page.getByRole('button', { name: 'Use example files' }).click();
  await page.getByRole('button', { name: 'Save static inventory' }).click();
  await expect(page.getByRole('heading', { name: 'orders', exact: true })).toBeVisible();

  await openNav(page, 'Test pack');
  await page.getByRole('link', { name: 'Add a check' }).click();
  await page.getByLabel('Table').selectOption('orders');
  await page.getByText('User A · Ana Ruiz').click();
  await expect(page.getByRole('radio', { name: /^User A/ })).toBeChecked();
  await page.getByLabel('Rationale').fill('Orders stay scoped to their customer.');
  await page.getByRole('button', { name: 'Save expected access' }).first().click();
  await expect(page).toHaveURL(/\/app\/suites\//);
}
