import { expect, test } from '@playwright/test';

test.describe('Core auth and project creation workflow', () => {
  test('registers a unique user, creates a project on dashboard, and logs out', async ({
    page,
  }) => {
    const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const testEmail = `e2e-${uniqueSuffix}@qyberon.test`;
    const projectName = `E2E Orders ${uniqueSuffix}`;

    await page.goto('/register');

    await page.locator('#register-name').fill('E2E Engineer');
    await page.locator('#register-email').fill(testEmail);
    await page.locator('#register-password').fill('StrongPass!2026');
    await page.locator('#register-confirm-password').fill('StrongPass!2026');
    await page.getByRole('checkbox', { name: /accept the Terms/i }).check();

    await page.getByRole('button', { name: 'Create account' }).click();

    // Confirm redirect to authenticated Projects workspace.
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Projects workspace' })).toBeVisible();

    // Create a new project via the modal.
    await page.getByRole('button', { name: 'New project', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Create a project' })).toBeVisible();

    await page.locator('#new-project-name').fill(projectName);
    await page
      .locator('#new-project-description')
      .fill('Automated Playwright E2E verification project');
    await page.getByRole('button', { name: 'Create project' }).click();

    // Confirm the newly created project renders in the workspace table.
    await expect(page.getByRole('link', { name: projectName }).first()).toBeVisible();
    await expect(page.getByText('1 project')).toBeVisible();

    // Log out from the workbench sidebar and verify redirect back to /login.
    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in to QYBERON' })).toBeVisible();
  });
});
