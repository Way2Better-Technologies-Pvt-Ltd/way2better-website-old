/**
 * Way2Better Centralized Public Form Security Guard
 *
 * Reusable multi-layer security pipeline shared across ALL public website forms:
 * - Contact Us (/api/contact)
 * - Free Trial / Access Request (/api/access-request)
 * - Institutional Demo / College Inquiry (/api/college-inquiry)
 * - Newsletter Subscription (/api/subscribe)
 * - Report Email Endpoints (/api/student-assessment/email-report, /api/institution-calculator/email-report)
 * - Auth Public Actions (/api/auth)
 *
 * Enforces (server-side):
 * 1. Request body size & payload shape validation
 * 2. Proxy-aware rate limiting & temporary risk-based blocking
 * 3. Cloudflare Turnstile bot verification (hostname, action, single-use replay protection)
 * 4. Honeypot, XSS/SQLi, intelligent name validation, 3-tier message spam & behavioural timing
 * 5. Email format, disposable domain & DNS MX eligibility
 * 6. Mandatory single-use Email OTP verification bound to email + session + formType
 * 7. Duplicate submission detection
 * 8. Structured redacted security telemetry & quarantine persistence
 */

import {
  getTrustedClientIp,
  checkAdvancedRateLimit,
  recordAdvancedRateLimitHit,
  addTemporaryBlock
} from './rateLimiter.js';
import { verifyTurnstileToken } from './turnstileService.js';
import {
  validateEmailEligibility,
  evaluateSubmissionSecurity,
  isDuplicateSubmission,
  stripDangerousMarkup
} from './spamProtection.js';
import {
  validateVerificationTokenForSubmission,
  consumeVerificationToken,
  rollbackConsumedToken,
  linkSubmissionToChallenge
} from './emailOtpService.js';
import {
  recordSecurityEvent,
  saveQuarantinedSubmission,
  acquireEmailIdempotencyKey
} from './securityMonitor.js';

const MAX_FORM_BODY_BYTES = 64 * 1024; // 64 KB max payload for public forms

// Track repeated high-risk spam attempts per IP in memory to trigger short temporary blocks (never permanent)
const highRiskStrikeMap = new Map();

async function recordHighRiskStrike(ip, formSource) {
  if (!ip || ip === 'unknown' || ip === '127.0.0.1' || ip === '::1') return;
  const now = Date.now();
  const strikes = (highRiskStrikeMap.get(ip) || []).filter((ts) => now - ts < 15 * 60 * 1000);
  strikes.push(now);
  highRiskStrikeMap.set(ip, strikes);
  if (strikes.length >= 5) {
    highRiskStrikeMap.delete(ip);
    try {
      await addTemporaryBlock({
        targetType: 'ip',
        targetValue: ip,
        reason: `Repeated high-risk spam/bot attempts on ${formSource}`,
        durationMinutes: 30,
        createdBy: 'auto_risk_engine'
      });
    } catch {
      // Non-fatal
    }
  }
}

/**
 * Strips sensitive security fields and honeypots so they are never persisted in business records or logs.
 */
export function stripSensitiveFields(body = {}) {
  const {
    verificationToken: _vt,
    turnstileToken: _tt,
    'cf-turnstile-response': _cf,
    captchaToken: _ct,
    captchaAnswer: _ca,
    formSessionToken: _fst,
    website_hp: _hp1,
    honeypot: _hp2,
    company_website: _hp3,
    fax_number_hp: _hp4,
    ...cleanBody
  } = body;
  return cleanBody;
}

/**
 * Applies centralized multi-layer security checks to a public form submission.
 *
 * Returns:
 * - { ok: false, status, response } -> caller must return res.status(status).json(response) immediately
 * - { ok: true, quarantined: true, quarantineRecord, status: 202, response } -> suspicious submission quarantined; NO admin email!
 * - { ok: true, quarantined: false, clientIp, sessionId, email, fullName, message, cleanBody, securityEval, tokenConsume, finalizeSuccess }
 */
export async function runFormSecurityPipeline(
  req,
  {
    formType,
    rateLimitAction = 'form_submission',
    requireOtp = true,
    requireTurnstile = true,
    requireName = true,
    requireMessage = false,
    existingRecords = [],
    turnstileAction = ''
  }
) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const clientIp = getTrustedClientIp(req);
  const sessionId = String(body.sessionId || req.headers?.['x-w2b-session'] || '').trim().slice(0, 128);

  // 1. Request body size check
  const approxSize = Buffer.byteLength(JSON.stringify(body), 'utf8');
  if (approxSize > MAX_FORM_BODY_BYTES) {
    await recordSecurityEvent({
      eventType: 'rejected_spam',
      formSource: formType,
      riskScore: 80,
      disposition: 'high_risk_spam',
      reasons: ['payload_too_large'],
      ip: clientIp,
      sessionId
    });
    return {
      ok: false,
      status: 413,
      response: { success: false, code: 'PAYLOAD_TOO_LARGE', message: 'Request payload is too large.' }
    };
  }

  const email = String(body.email || body.student?.email || '').trim().toLowerCase();
  const fullName = stripDangerousMarkup(
    body.fullName || body.name || body.contactName || [body.first_name, body.last_name].filter(Boolean).join(' ') || '',
    120
  );
  const message = stripDangerousMarkup(
    body.message || body.purpose || body.additionalRequirements || body.notes || '',
    2000
  );

  // 2. Honeypot, XSS/SQLi, Intelligent Name Validation, Message Spam & Behavioural Timing
  const securityEval = evaluateSubmissionSecurity(body, {
    formLoadedAt: body.formLoadedAt,
    formSessionToken: body.formSessionToken,
    expectedFormType: formType,
    sessionId,
    requireMessage
  });

  if (securityEval.blocked) {
    if (securityEval.isHoneypot) {
      await recordSecurityEvent({
        eventType: 'honeypot_triggered',
        formSource: formType,
        riskScore: 100,
        disposition: 'high_risk_spam',
        reasons: securityEval.spamReasons,
        email,
        ip: clientIp,
        sessionId
      });
      await recordHighRiskStrike(clientIp, formType);
      // Silent 200 to avoid tipping off bots; nothing stored, no email dispatched
      return {
        ok: false,
        status: 200,
        response: { success: true, message: 'Thank you. Your request has been received.' }
      };
    }

    await recordSecurityEvent({
      eventType: 'rejected_spam',
      formSource: formType,
      riskScore: securityEval.spamScore,
      disposition: 'high_risk_spam',
      reasons: securityEval.spamReasons,
      email,
      ip: clientIp,
      sessionId
    });
    if (securityEval.spamScore >= 70) {
      await recordHighRiskStrike(clientIp, formType);
    }

    return {
      ok: false,
      status: 400,
      response: {
        success: false,
        code: 'CONTENT_VALIDATION_FAILED',
        message: securityEval.blockMessage || 'Please review your inputs and try again.'
      }
    };
  }

  // 3. Shared Proxy-Aware Rate Limiting & Temporary Block Check
  const rateCheck = checkAdvancedRateLimit({
    action: rateLimitAction,
    ip: clientIp,
    email,
    sessionId
  });
  if (!rateCheck.allowed) {
    await recordSecurityEvent({
      eventType: 'rate_limit_violation',
      formSource: formType,
      riskScore: 60,
      disposition: 'blocked',
      reasons: [`rate_limit_${rateCheck.scope || 'exceeded'}`],
      email,
      ip: clientIp,
      sessionId
    });
    return {
      ok: false,
      status: 429,
      response: {
        success: false,
        code: rateCheck.code || 'RATE_LIMITED',
        retryAfter: rateCheck.retryAfter,
        message: rateCheck.message || 'Too many attempts. Please try again later.'
      }
    };
  }

  // 4. Cloudflare Turnstile Bot Verification (Phase 3)
  if (requireTurnstile) {
    const turnstileToken = body.turnstileToken || body['cf-turnstile-response'] || req.headers?.['x-turnstile-token'] || '';
    const turnstileCheck = await verifyTurnstileToken({
      token: turnstileToken,
      ip: clientIp,
      expectedAction: turnstileAction || formType,
      customVerifier: typeof req._turnstileVerifier === 'function' ? req._turnstileVerifier : null
    });
    if (!turnstileCheck.valid) {
      await recordSecurityEvent({
        eventType: 'turnstile_failed',
        formSource: formType,
        riskScore: 85,
        disposition: 'blocked_bot',
        reasons: [turnstileCheck.code || 'turnstile_failed'],
        email,
        ip: clientIp,
        sessionId
      });
      await recordHighRiskStrike(clientIp, formType);
      return {
        ok: false,
        status: 403,
        response: {
          success: false,
          code: turnstileCheck.code || 'BOT_VERIFICATION_FAILED',
          message: turnstileCheck.message || 'Bot verification failed. Please complete the security check and try again.'
        }
      };
    }
  }

  // 5. Required Name & Email Eligibility Validation (Format + Disposable + DNS MX)
  if (requireName && (!fullName || fullName.length < 2)) {
    return {
      ok: false,
      status: 400,
      response: { success: false, code: 'NAME_REQUIRED', message: 'Please enter your full name.' }
    };
  }

  const eligibility = await validateEmailEligibility(email);
  if (!eligibility.valid) {
    await recordSecurityEvent({
      eventType: 'rejected_spam',
      formSource: formType,
      riskScore: 65,
      disposition: 'high_risk_spam',
      reasons: [eligibility.code || 'invalid_email'],
      email,
      ip: clientIp,
      sessionId
    });
    return {
      ok: false,
      status: 400,
      response: {
        success: false,
        code: eligibility.code,
        message: eligibility.message
      }
    };
  }

  // 6. Mandatory Backend Email OTP Verification Gate (Phase 6)
  const verificationToken = String(body.verificationToken || '').trim();
  if (requireOtp) {
    const tokenPrecheck = validateVerificationTokenForSubmission({
      email: eligibility.email,
      verificationToken,
      sessionId,
      formType
    });
    if (!tokenPrecheck.valid) {
      await recordSecurityEvent({
        eventType: 'failed_otp',
        formSource: formType,
        riskScore: 70,
        disposition: 'blocked',
        reasons: [tokenPrecheck.code || 'otp_verification_required'],
        email: eligibility.email,
        ip: clientIp,
        sessionId
      });
      return {
        ok: false,
        status: 403,
        response: {
          success: false,
          code: tokenPrecheck.code,
          message: tokenPrecheck.message
        }
      };
    }
  }

  // 7. Duplicate Submission Detection (Phase 8)
  if (Array.isArray(existingRecords) && existingRecords.length > 0) {
    const dupCheck = isDuplicateSubmission(existingRecords, {
      email: eligibility.email,
      fullName,
      message,
      purpose: message
    });
    if (dupCheck.duplicate) {
      await recordSecurityEvent({
        eventType: 'duplicate_submission',
        formSource: formType,
        riskScore: 50,
        disposition: 'blocked',
        reasons: ['duplicate_submission_detected'],
        email: eligibility.email,
        ip: clientIp,
        sessionId
      });
      return {
        ok: false,
        status: 409,
        response: {
          success: false,
          code: 'DUPLICATE_SUBMISSION',
          message: 'A submission with these details was already received recently. Please wait before submitting again.'
        }
      };
    }
  }

  // 8. Atomically consume OTP verification token (if required) BEFORE persisting or quarantining
  let consumedToken = null;
  if (requireOtp) {
    const consumed = await consumeVerificationToken({
      email: eligibility.email,
      verificationToken,
      sessionId,
      formType
    });
    if (!consumed.ok) {
      await recordSecurityEvent({
        eventType: 'failed_otp',
        formSource: formType,
        riskScore: 70,
        disposition: 'blocked',
        reasons: [consumed.code || 'token_consume_failed'],
        email: eligibility.email,
        ip: clientIp,
        sessionId
      });
      return {
        ok: false,
        status: 403,
        response: {
          success: false,
          code: consumed.code,
          message: consumed.message
        }
      };
    }
    consumedToken = consumed;
  }

  const cleanBody = stripSensitiveFields(body);

  // 9. Tier 2 — Suspicious Disposition: Quarantine for Super Admin review, DO NOT send normal enquiry emails!
  if (securityEval.disposition === 'suspicious') {
    const quarantineRecord = await saveQuarantinedSubmission({
      formSource: formType,
      payload: {
        ...cleanBody,
        fullName,
        email: eligibility.email,
        message
      },
      riskScore: securityEval.spamScore,
      reasons: securityEval.spamReasons,
      email: eligibility.email,
      fullName,
      phone: stripDangerousMarkup(body.phone || '', 30),
      message,
      ip: clientIp,
      emailVerified: Boolean(consumedToken)
    });

    if (consumedToken?.challengeId) {
      await linkSubmissionToChallenge(consumedToken.challengeId, quarantineRecord.id);
    }

    recordAdvancedRateLimitHit({ action: rateLimitAction, ip: clientIp, email: eligibility.email, sessionId });

    await recordSecurityEvent({
      eventType: 'quarantined_suspicious',
      formSource: formType,
      riskScore: securityEval.spamScore,
      disposition: 'suspicious',
      reasons: securityEval.spamReasons,
      email: eligibility.email,
      ip: clientIp,
      sessionId,
      metadata: { quarantineId: quarantineRecord.id }
    });

    return {
      ok: true,
      quarantined: true,
      quarantineRecord,
      status: 202,
      response: {
        success: true,
        quarantined: true,
        referenceId: quarantineRecord.id,
        message: 'Thank you. Your enquiry has been received and queued for team review.'
      }
    };
  }

  // 10. Tier 1 — Genuine Submission: Ready for persistence & idempotent email dispatch
  return {
    ok: true,
    quarantined: false,
    clientIp,
    sessionId,
    email: eligibility.email,
    fullName,
    message,
    cleanBody,
    securityEval,
    consumedToken,
    async rollbackOnPersistError() {
      if (consumedToken?.challengeId) {
        await rollbackConsumedToken(consumedToken.challengeId);
      }
    },
    async finalizeSuccess(submissionId) {
      if (consumedToken?.challengeId && submissionId) {
        await linkSubmissionToChallenge(consumedToken.challengeId, submissionId);
      }
      recordAdvancedRateLimitHit({ action: rateLimitAction, ip: clientIp, email: eligibility.email, sessionId });
      await recordSecurityEvent({
        eventType: 'verified_enquiry',
        formSource: formType,
        riskScore: securityEval.spamScore,
        disposition: 'genuine',
        reasons: securityEval.spamReasons,
        email: eligibility.email,
        ip: clientIp,
        sessionId,
        metadata: { submissionId }
      });
    },
    async acquireEmailDispatchLock(suffix = 'default') {
      const key = `${formType}:${consumedToken?.challengeId || eligibility.email}:${suffix}`;
      return acquireEmailIdempotencyKey(key);
    }
  };
}
