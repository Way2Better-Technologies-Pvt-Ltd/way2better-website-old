/**
 * Way2Better Email OTP Verification API
 *
 * Supports both unified action dispatch (`POST /api/email-otp` with `action`)
 * and RESTful subpaths (via Vercel rewrite, server.js, and vite.config.ts):
 * - GET  /api/email-otp/config (action: "config") — public Turnstile siteKey + signed formSessionToken
 * - POST /api/email-otp/send   (action: "send")
 * - POST /api/email-otp/resend (action: "resend")
 * - POST /api/email-otp/verify (action: "verify")
 * - GET|POST /api/email-otp/status (action: "status")
 * - GET  /api/email-otp/captcha (action: "captcha")
 *
 * Security invariants:
 * - Never exposes OTP codes, OTP hashes, token hashes, or Turnstile secret keys in responses or logs.
 * - Enforces Turnstile bot verification, format, disposable domain, and DNS MX checks server-side.
 * - Enforces 60s resend cooldown, 3/15m per-email limit, proxy-aware IP & session rate limits.
 * - Binds verification tokens to email + session + intended formType.
 */

import { processEmailVerificationOtpEmail } from './utils/emailService.js';
import {
  createEmailOtpChallenge,
  markChallengeDeliveryFailed,
  verifyEmailOtp,
  getVerificationStatus,
  shouldRequireCaptcha,
  cleanupExpiredOtpChallenges
} from './utils/emailOtpService.js';
import {
  validateEmailEligibility,
  createAdaptiveCaptchaChallenge,
  verifyAdaptiveCaptchaChallenge,
  createFormSessionToken
} from './utils/spamProtection.js';
import {
  getTrustedClientIp,
  checkAdvancedRateLimit,
  recordAdvancedRateLimitHit
} from './utils/rateLimiter.js';
import { verifyTurnstileToken, getPublicTurnstileConfig } from './utils/turnstileService.js';
import { recordSecurityEvent } from './utils/securityMonitor.js';

function resolveAction(req) {
  const queryRoute = String(req.query?.route || req.query?.action || '').trim().toLowerCase();
  if (queryRoute) return queryRoute;

  const bodyAction = String(req.body?.action || '').trim().toLowerCase();
  if (bodyAction) return bodyAction;

  const rawUrl = String(req.url || '');
  const pathname = rawUrl.split('?')[0].replace(/\/+$/, '');
  const match = pathname.match(/\/api\/email-otp\/([a-z-]+)$/i);
  if (match) return match[1].toLowerCase();

  return req.method === 'GET' ? 'status' : 'send';
}

export default async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Method not allowed.' });
  }

  const action = resolveAction(req);
  const clientIp = getTrustedClientIp(req);
  const body = req.body || {};
  const query = req.query || {};
  const sessionId = String(body.sessionId || query.sessionId || req.headers?.['x-w2b-session'] || '').trim().slice(0, 128);
  const formType = String(body.formType || query.formType || 'access_request').trim().toLowerCase().slice(0, 48);

  try {
    // 0. GET /api/email-otp/config — returns public Turnstile siteKey + server-signed form session token
    if (action === 'config') {
      const turnstile = getPublicTurnstileConfig();
      const formSession = createFormSessionToken({ sessionId, formType, ip: clientIp });
      return res.status(200).json({
        success: true,
        turnstile,
        sessionId: formSession.sessionId,
        formSessionToken: formSession.formSessionToken,
        issuedAt: formSession.issuedAt
      });
    }

    // 1. GET /api/email-otp/captcha — fetch adaptive security check on demand
    if (action === 'captcha') {
      const challenge = createAdaptiveCaptchaChallenge(clientIp);
      return res.status(200).json({
        success: true,
        captchaRequired: true,
        captcha: challenge
      });
    }

    // 2. GET|POST /api/email-otp/status — check whether email + verificationToken is valid
    if (action === 'status') {
      const email = String(body.email || query.email || '').trim().toLowerCase();
      const verificationToken = String(body.verificationToken || query.verificationToken || '').trim();
      const statusResult = getVerificationStatus({
        email,
        verificationToken,
        sessionId,
        formType: body.formType || query.formType || ''
      });
      return res.status(200).json({
        success: true,
        ...statusResult
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, message: 'Method not allowed.' });
    }

    // Honeypot check on all mutating OTP actions
    if (body.website_hp || body.honeypot || body.company_website || body.fax_number_hp) {
      await recordSecurityEvent({
        eventType: 'honeypot_triggered',
        formSource: `otp_${formType}`,
        riskScore: 100,
        disposition: 'high_risk_spam',
        reasons: ['honeypot_triggered'],
        ip: clientIp,
        sessionId
      });
      return res.status(400).json({
        success: false,
        code: 'BOT_DETECTED',
        message: 'Unable to process verification request.'
      });
    }

    // 3. POST /api/email-otp/send or /api/email-otp/resend
    if (action === 'send' || action === 'resend') {
      const rawEmail = String(body.email || '').trim();
      const fullName = String(body.fullName || body.name || '').trim();

      // Step A: Proxy-aware rate limit & temporary block check
      const rl = checkAdvancedRateLimit({
        action: 'otp_send',
        ip: clientIp,
        email: rawEmail,
        sessionId
      });
      if (!rl.allowed) {
        await recordSecurityEvent({
          eventType: 'rate_limit_violation',
          formSource: `otp_${formType}`,
          riskScore: 60,
          disposition: 'blocked',
          reasons: [`otp_send_rl_${rl.scope}`],
          email: rawEmail,
          ip: clientIp,
          sessionId
        });
        return res.status(429).json({
          success: false,
          code: rl.code || 'RATE_LIMITED',
          retryAfter: rl.retryAfter,
          message: rl.message || 'Too many attempts. Please try again later.'
        });
      }

      // Step B: Cloudflare Turnstile bot verification (when configured/enforced)
      const turnstileToken = body.turnstileToken || body['cf-turnstile-response'] || req.headers?.['x-turnstile-token'] || '';
      const turnstileCheck = await verifyTurnstileToken({
        token: turnstileToken,
        ip: clientIp,
        expectedAction: ['otp_send', formType],
        customVerifier: typeof req._turnstileVerifier === 'function' ? req._turnstileVerifier : null
      });
      if (!turnstileCheck.valid) {
        await recordSecurityEvent({
          eventType: 'turnstile_failed',
          formSource: `otp_${formType}`,
          riskScore: 85,
          disposition: 'blocked_bot',
          reasons: [turnstileCheck.code || 'turnstile_failed'],
          email: rawEmail,
          ip: clientIp,
          sessionId
        });
        return res.status(403).json({
          success: false,
          code: turnstileCheck.code || 'BOT_VERIFICATION_FAILED',
          message: turnstileCheck.message
        });
      }

      // Step C: Format + disposable domain + DNS MX validation
      const eligibility = await validateEmailEligibility(rawEmail);
      if (!eligibility.valid) {
        await recordSecurityEvent({
          eventType: 'rejected_spam',
          formSource: `otp_${formType}`,
          riskScore: 60,
          disposition: 'high_risk_spam',
          reasons: [eligibility.code || 'invalid_email'],
          email: rawEmail,
          ip: clientIp,
          sessionId
        });
        return res.status(400).json({
          success: false,
          code: eligibility.code,
          message: eligibility.message
        });
      }

      // Step D: Adaptive CAPTCHA gate when suspicious activity is detected
      const captchaNeeded = shouldRequireCaptcha({ ip: clientIp, sessionId });
      if (captchaNeeded) {
        const captchaToken = body.captchaToken || '';
        const captchaAnswer = body.captchaAnswer;
        const captchaCheck = verifyAdaptiveCaptchaChallenge(captchaToken, captchaAnswer, clientIp);
        if (!captchaCheck.valid) {
          const freshChallenge = createAdaptiveCaptchaChallenge(clientIp);
          return res.status(428).json({
            success: false,
            code: 'CAPTCHA_REQUIRED',
            captchaRequired: true,
            captcha: freshChallenge,
            message: captchaToken
              ? captchaCheck.message
              : 'Additional security verification is required. Please answer the security check to continue.'
          });
        }
      }

      // Step E: Create cryptographically secure OTP challenge & enforce cooldown/rate limits
      const challenge = await createEmailOtpChallenge({
        email: eligibility.email,
        ip: clientIp,
        sessionId,
        formType,
        isResend: action === 'resend'
      });

      if (!challenge.ok) {
        await recordSecurityEvent({
          eventType: 'rate_limit_violation',
          formSource: `otp_${formType}`,
          riskScore: 50,
          disposition: 'blocked',
          reasons: [challenge.code || 'otp_rate_limited'],
          email: eligibility.email,
          ip: clientIp,
          sessionId
        });
        return res.status(challenge.status || 429).json({
          success: false,
          code: challenge.code,
          retryAfter: challenge.retryAfter,
          message: challenge.message
        });
      }

      // Step F: Dispatch real OTP email via existing Way2Better email infrastructure
      const dispatcher =
        typeof req._otpMailDispatcher === 'function'
          ? req._otpMailDispatcher
          : processEmailVerificationOtpEmail;

      let mailResult;
      try {
        mailResult = await dispatcher({
          email: eligibility.email,
          otpCode: challenge.otpCode,
          name: fullName || 'User',
          expiresInMinutes: Math.max(1, Math.round(challenge.expiresInSeconds / 60))
        });
      } catch (mailErr) {
        mailResult = { success: false, error: mailErr?.message || 'Email dispatch error' };
      }

      if (!mailResult || !mailResult.success) {
        await markChallengeDeliveryFailed(challenge.challengeId);
        return res.status(503).json({
          success: false,
          code: 'EMAIL_DELIVERY_FAILED',
          message:
            'We could not deliver the verification email right now. Please check your email address or try again in a moment.'
        });
      }

      recordAdvancedRateLimitHit({
        action: 'otp_send',
        ip: clientIp,
        email: eligibility.email,
        sessionId
      });

      // Periodic lightweight cleanup
      cleanupExpiredOtpChallenges().catch(() => {});

      // NEVER return otpCode, otpHash, or tokenHash in API responses!
      return res.status(200).json({
        success: true,
        challengeId: challenge.challengeId,
        email: challenge.email,
        formType: challenge.formType,
        expiresAt: challenge.expiresAt,
        expiresInSeconds: challenge.expiresInSeconds,
        resendCooldownSeconds: challenge.resendCooldownSeconds,
        remainingRequestsInWindow: challenge.remainingRequestsInWindow,
        message: 'Verification code sent to your email. Please check your inbox or spam folder.'
      });
    }

    // 4. POST /api/email-otp/verify
    if (action === 'verify') {
      const rawEmail = String(body.email || '').trim().toLowerCase();
      const otp = String(body.otp || body.code || '').trim();
      const challengeId = String(body.challengeId || '').trim();

      if (!rawEmail) {
        return res.status(400).json({
          success: false,
          code: 'EMAIL_REQUIRED',
          message: 'Please enter a valid email address.'
        });
      }

      const verifyRl = checkAdvancedRateLimit({
        action: 'otp_verify',
        ip: clientIp,
        email: rawEmail,
        sessionId
      });
      if (!verifyRl.allowed) {
        await recordSecurityEvent({
          eventType: 'rate_limit_violation',
          formSource: `otp_${formType}`,
          riskScore: 65,
          disposition: 'blocked',
          reasons: [`otp_verify_rl_${verifyRl.scope}`],
          email: rawEmail,
          ip: clientIp,
          sessionId
        });
        return res.status(429).json({
          success: false,
          code: verifyRl.code || 'RATE_LIMITED',
          retryAfter: verifyRl.retryAfter,
          message: verifyRl.message || 'Too many attempts. Please try again later.'
        });
      }

      const verifyResult = await verifyEmailOtp({
        email: rawEmail,
        otp,
        challengeId,
        sessionId
      });

      recordAdvancedRateLimitHit({
        action: 'otp_verify',
        ip: clientIp,
        email: rawEmail,
        sessionId
      });

      if (!verifyResult.ok) {
        await recordSecurityEvent({
          eventType: 'failed_otp',
          formSource: `otp_${formType}`,
          riskScore: verifyResult.code === 'MAX_ATTEMPTS_EXCEEDED' ? 75 : 40,
          disposition: 'blocked',
          reasons: [verifyResult.code || 'otp_verify_failed'],
          email: rawEmail,
          ip: clientIp,
          sessionId
        });
        return res.status(verifyResult.status || 400).json({
          success: false,
          code: verifyResult.code,
          attemptsRemaining: verifyResult.attemptsRemaining,
          message: verifyResult.message
        });
      }

      return res.status(200).json({
        success: true,
        verified: true,
        challengeId: verifyResult.challengeId,
        email: verifyResult.email,
        verifiedAt: verifyResult.verifiedAt,
        verificationToken: verifyResult.verificationToken,
        tokenExpiresAt: verifyResult.tokenExpiresAt,
        message: 'Email verified successfully.'
      });
    }

    return res.status(400).json({
      success: false,
      message: `Unsupported email OTP action: ${action}`
    });
  } catch (err) {
    console.error('Error handling /api/email-otp request:', err?.message || err);
    return res.status(500).json({
      success: false,
      message: 'An unexpected error occurred during email verification. Please try again.'
    });
  }
}
