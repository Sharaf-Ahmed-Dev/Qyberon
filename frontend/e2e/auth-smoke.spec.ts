import { expect, test } from '@playwright/test';

test.describe('Authentication screens smoke test', () => {
  test('redirects root to /login and navigates cleanly between login and register', async ({
    page,
  }) => {
    await page.goto('/');

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in to QYBERON' })).toBeVisible();
    await expect(page.locator('#login-email')).toBeVisible();
    await expect(page.locator('#login-password')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

    // Verify inline administrator note toggle works cleanly.
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(
      page.getByText('Contact your workspace administrator to reset credentials')
    ).toBeVisible();

    // Navigate from /login to /register.
    await page.getByRole('link', { name: /Create account/i }).click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await expect(page.locator('#register-name')).toBeVisible();
    await expect(page.locator('#register-email')).toBeVisible();

    // Navigate back from /register to /login.
    await page.getByRole('link', { name: /Sign in/i }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in to QYBERON' })).toBeVisible();
  });
});
