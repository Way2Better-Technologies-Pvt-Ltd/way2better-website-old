import { test, expect } from '@playwright/test';

for (const vp of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 }
]) {
  test(`Free Trial Email OTP UI flow (${vp.name})`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // Intercept OTP & submission endpoints for deterministic UI testing
    await page.route('**/api/email-otp/send', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          challengeId: 'OTP-UI-TEST-1',
          email: 'student.demo@gmail.com',
          expiresInSeconds: 300,
          resendCooldownSeconds: 60,
          message: 'Verification code sent to your email. Please check your inbox or spam folder.'
        })
      });
    });

    await page.route('**/api/email-otp/verify', async (route) => {
      const payload = route.request().postDataJSON();
      if (payload.otp === '654321') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            verified: true,
            challengeId: 'OTP-UI-TEST-1',
            email: payload.email,
            verifiedAt: new Date().toISOString(),
            verificationToken: 'tok_verified_ui_test_1234567890abcdef',
            message: 'Email verified successfully.'
          })
        });
      } else {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            code: 'INCORRECT_OTP',
            attemptsRemaining: 4,
            message: 'Incorrect verification code. Please try again.'
          })
        });
      }
    });

    const base = process.env.OTP_TEST_BASE_URL || '';
    await page.goto(`${base}/request-access?source=get-started`, { waitUntil: 'networkidle' });

    // 1. No horizontal overflow
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(hasOverflow).toBe(false);

    // 2. Fill name & phone (verify preservation across OTP steps)
    await page.fill('#reg-name', 'Priya Nair');
    await page.fill('#reg-phone', '9876543210');

    // 3. Disposable email shows warning and keeps Send OTP disabled
    await page.fill('#reg-email', 'bot@mailinator.com');
    await expect(page.getByText(/disposable email addresses are not allowed/i)).toBeVisible();
    await expect(page.getByTestId('send-otp-btn')).toBeDisabled();

    // 4. Valid personal email enables Send OTP
    await page.fill('#reg-email', 'student.demo@gmail.com');
    await expect(page.getByTestId('send-otp-btn')).toBeEnabled();

    // 5. Clicking Continue before verification is blocked
    await page.getByRole('button', { name: /Continue/i }).click();
    await expect(page.getByText('Please verify your email address before submitting.')).toBeVisible();

    // 6. Send OTP -> reveals 6-digit OTP input & 60s countdown
    await page.getByTestId('send-otp-btn').click();
    await expect(page.locator('#reg-otp')).toBeVisible();
    await expect(page.getByText(/Verification code sent to your email/i)).toBeVisible();
    await expect(page.getByText(/Resend OTP in \d+s/i)).toBeVisible();

    // 7. Incorrect OTP shows error
    await page.fill('#reg-otp', '111111');
    await page.getByTestId('verify-otp-btn').click();
    await expect(page.getByText('Incorrect verification code. Please try again.')).toBeVisible();

    // 8. Correct OTP verifies email & preserves name/phone
    await page.fill('#reg-otp', '654321');
    await page.getByTestId('verify-otp-btn').click();
    await expect(page.getByText('Email verified successfully.')).toBeVisible();
    await expect(page.getByTestId('email-verified-badge')).toBeVisible();
    await expect(page.locator('#reg-name')).toHaveValue('Priya Nair');
    await expect(page.locator('#reg-phone')).toHaveValue('9876543210');

    // 9. Modifying verified email immediately invalidates verification
    await page.fill('#reg-email', 'student.changed@gmail.com');
    await expect(page.getByTestId('email-verified-badge')).toBeHidden();
    await expect(page.getByTestId('send-otp-btn')).toBeVisible();
    await expect(page.getByText(/Email address changed/i)).toBeVisible();
  });
}
