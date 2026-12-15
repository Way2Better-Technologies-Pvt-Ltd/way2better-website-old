import { validateEmail } from '../utils/security.js';
import {
  authenticatePlatformUser,
  activatePlatformAccount,
  issueResendActivationLink
} from '../utils/crmStore.js';
import {
  sendEmail,
  generateTrialApprovalEmail,
  generatePasswordResetEmail
} from '../utils/emailService.js';
import {
  getTrustedClientIp,
  checkAdvancedRateLimit,
  recordAdvancedRateLimitHit
} from '../utils/rateLimiter.js';
import { verifyTurnstileToken } from '../utils/turnstileService.js';
import { validateEmailEligibility } from '../utils/spamProtection.js';
import { recordSecurityEvent } from '../utils/securityMonitor.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const body = req.body || {};
    const action = String(body.action || req.query?.action || 'login').toLowerCase();
    const clientIp = getTrustedClientIp(req);
    const sessionId = String(body.sessionId || req.headers?.['x-w2b-session'] || '').trim().slice(0, 128);
    const email = String(body.email || '').trim().toLowerCase();

    // Honeypot check
    if (body.website_hp || body.honeypot) {
      return res.status(200).json({ success: true, message: 'Request processed.' });
    }

    // Proxy-aware rate limit across all public auth actions
    const rl = checkAdvancedRateLimit({ action: 'auth', ip: clientIp, email, sessionId });
    if (!rl.allowed) {
      await recordSecurityEvent({
        eventType: 'rate_limit_violation',
        formSource: `auth_${action}`,
        riskScore: 65,
        disposition: 'blocked',
        reasons: [`auth_rl_${rl.scope}`],
        email,
        ip: clientIp,
        sessionId
      });
      return res.status(429).json({
        success: false,
        code: rl.code || 'RATE_LIMITED',
        retryAfter: rl.retryAfter,
        message: rl.message || 'Too many authentication attempts. Please try again later.'
      });
    }

    // Turnstile bot check on email-triggering auth actions (forgot-password, resend-activation)
    if (action === 'forgot-password' || action === 'resend-activation') {
      const turnstileToken = body.turnstileToken || body['cf-turnstile-response'] || req.headers?.['x-turnstile-token'] || '';
      const turnstileCheck = await verifyTurnstileToken({
        token: turnstileToken,
        ip: clientIp,
        expectedAction: `auth_${action}`,
        customVerifier: typeof req._turnstileVerifier === 'function' ? req._turnstileVerifier : null
      });
      if (!turnstileCheck.valid) {
        await recordSecurityEvent({
          eventType: 'turnstile_failed',
          formSource: `auth_${action}`,
          riskScore: 80,
          disposition: 'blocked_bot',
          reasons: [turnstileCheck.code || 'turnstile_failed'],
          email,
          ip: clientIp,
          sessionId
        });
        return res.status(403).json({
          success: false,
          code: turnstileCheck.code,
          message: turnstileCheck.message
        });
      }
    }

    recordAdvancedRateLimitHit({ action: 'auth', ip: clientIp, email, sessionId });

    if (action === 'login') {
      const result = authenticatePlatformUser({
        email: body.email,
        password: body.password
      });
      if (!result.authenticated) {
        const status =
          result.code === 'PENDING_APPROVAL' || result.code === 'ACTIVATION_REQUIRED'
            ? 403
            : result.code === 'ACCESS_REVOKED'
              ? 403
              : 401;
        return res.status(status).json({
          success: false,
          code: result.code,
          message: result.message
        });
      }

      return res.status(200).json({
        success: true,
        code: 'OK',
        message: 'Sign-in successful.',
        user: result.user
      });
    }

    if (action === 'activate') {
      const account = await activatePlatformAccount({
        token: body.token,
        email: body.email,
        password: body.password
      });
      return res.status(200).json({
        success: true,
        message: 'Your Way2Better account has been verified and activated. You can now sign in.',
        user: account
      });
    }

    if (action === 'resend-activation') {
      if (!validateEmail(email)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
      }
      // Generic response prevents account enumeration
      const issued = await issueResendActivationLink(email);
      if (issued) {
        try {
          const mail = generateTrialApprovalEmail({
            fullName: issued.account.fullName,
            email: issued.account.email,
            platformAccessUrl: issued.activationLink,
            trialDurationDays: 3
          });
          await sendEmail({
            to: issued.account.email,
            toName: issued.account.fullName,
            subject: 'Activate Your Way2Better Account',
            type: 'ACCOUNT_ACTIVATION_RESEND',
            html: mail.html,
            text: mail.text
          });
        } catch (err) {
          console.warn('⚠️ Resend activation email warning:', err?.message);
        }
      }
      return res.status(200).json({
        success: true,
        message: 'If an approved, unactivated account exists for this email, a new activation link has been sent.'
      });
    }

    if (action === 'forgot-password') {
      const eligibility = await validateEmailEligibility(email);
      if (!eligibility.valid) {
        return res.status(400).json({ success: false, message: eligibility.message });
      }
      try {
        const baseUrl = (process.env.VITE_MARKETING_URL || process.env.MARKETING_URL || 'https://www.way2better.com').replace(/\/+$/, '');
        const resetMail = generatePasswordResetEmail({
          name: 'Way2Better User',
          resetUrl: `${baseUrl}/login?mode=reset&email=${encodeURIComponent(eligibility.email)}`,
          expiresInMinutes: 30
        });
        await sendEmail({
          to: eligibility.email,
          subject: 'Reset Your Way2Better Password',
          type: 'PASSWORD_RESET',
          html: resetMail.html,
          text: resetMail.text
        });
      } catch (err) {
        console.warn('⚠️ Password reset email warning:', err?.message);
      }
      return res.status(200).json({
        success: true,
        message: 'If an account exists for that email address, password reset instructions have been sent.'
      });
    }

    return res.status(400).json({ success: false, message: `Unsupported auth action: ${action}` });
  } catch (err) {
    const status = err.status || 500;
    return res.status(status).json({
      success: false,
      message: err.message || 'Authentication request failed.'
    });
  }
}
