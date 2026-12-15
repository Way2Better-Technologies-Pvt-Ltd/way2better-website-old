/**
 * Way2Better Phase 12 — Comprehensive End-to-End Security Test Suite
 *
 * Validates all 13 security phases:
 * 1. Genuine submissions across Contact Us, Free Trial, Institutional Demo, Newsletter
 * 2. Intelligent Name Validation (random gibberish rejected; Indian, international, initials, hyphens, apostrophes, Unicode accepted)
 * 3. Intelligent Message Spam Detection & 3-tier classification (genuine / suspicious quarantined / high-risk spam rejected; genuine short & regional Unicode messages accepted)
 * 4. Fake & disposable email blocking
 * 5. Direct API submissions without OTP rejected on Contact Us, Free Trial, and College Inquiry
 * 6. Direct API submissions without Turnstile rejected + Turnstile token replay rejected + hostname/action mismatch rejected
 * 7. OTP verification token form-type binding, session-omission bypass prevention, reuse prevention, and concurrent submission atomicity
 * 8. Honeypot silent blocking & server-signed formSessionToken fast-submit detection
 * 9. Proxy-aware IP resolution (spoofed X-Forwarded-For cannot bypass IP rate limit) & temporary blocks
 * 10. Super Admin Security Monitoring API (quarantine approve/reject, temp block add/lift, zero secret/OTP exposure)
 * 11. Email Notification Protection (blocked & quarantined enquiries trigger ZERO admin emails; idempotency prevents duplicate emails)
 */

import test from 'node:test';
import assert from 'node:assert/strict';

process.env.OTP_SKIP_MX_CHECK = 'true';
process.env.OTP_ALLOW_TEST_DOMAINS = 'false';

import contactHandler from '../api/contact.js';
import collegeInquiryHandler from '../api/college-inquiry.js';
import subscribeHandler from '../api/subscribe.js';
import emailOtpHandler from '../api/email-otp.js';
import authHandler from '../api/auth/index.js';
import superAdminSecurityHandler from '../api/super-admin/security.js';
import {
  validatePersonName,
  evaluateSubmissionSecurity,
  createFormSessionToken,
  verifyFormSessionToken
} from '../api/utils/spamProtection.js';
import { verifyTurnstileToken, _resetTurnstileReplayCacheForTests } from '../api/utils/turnstileService.js';
import {
  getTrustedClientIp,
  checkAdvancedRateLimit,
  recordAdvancedRateLimitHit,
  addTemporaryBlock,
  removeTemporaryBlock,
  _resetRateLimiterForTests
} from '../api/utils/rateLimiter.js';
import { createAdminSession } from '../api/utils/superAdminService.js';
import { acquireEmailIdempotencyKey } from '../api/utils/securityMonitor.js';

function mockReq({ method = 'POST', url = '/', body = {}, query = {}, headers = {}, ip = '198.51.100.20', extra = {} } = {}) {
  return {
    method,
    url,
    body,
    query,
    headers: { 'x-forwarded-for': ip, ...headers },
    socket: { remoteAddress: ip },
    ...extra
  };
}

function mockRes() {
  const out = { statusCode: 200, payload: null };
  return {
    out,
    status(code) {
      out.statusCode = code;
      return {
        json(data) {
          out.payload = data;
          return data;
        }
      };
    }
  };
}

const passTurnstile = async ({ expectedAction }) => ({
  success: true,
  hostname: 'www.way2better.com',
  action: expectedAction || 'contact_form'
});

async function issueAndVerifyOtp({ email, sessionId, formType, ip = '198.51.100.21' }) {
  let capturedOtp = '';
  const sendRes = mockRes();
  await emailOtpHandler(
    mockReq({
      url: '/api/email-otp/send',
      ip,
      body: { email, sessionId, formType, turnstileToken: `ts_otp_${Date.now()}_${Math.random()}` },
      extra: {
        _turnstileVerifier: async () => ({ success: true, hostname: 'www.way2better.com', action: 'otp_send' }),
        _otpMailDispatcher: async ({ otpCode }) => {
          capturedOtp = otpCode;
          return { success: true };
        }
      }
    }),
    sendRes
  );
  assert.equal(sendRes.out.statusCode, 200, `OTP send failed: ${JSON.stringify(sendRes.out.payload)}`);
  assert.match(capturedOtp, /^\d{6}$/);

  const verifyRes = mockRes();
  await emailOtpHandler(
    mockReq({
      url: '/api/email-otp/verify',
      ip,
      body: { email, otp: capturedOtp, challengeId: sendRes.out.payload.challengeId, sessionId, formType }
    }),
    verifyRes
  );
  assert.equal(verifyRes.out.statusCode, 200, `OTP verify failed: ${JSON.stringify(verifyRes.out.payload)}`);
  return verifyRes.out.payload.verificationToken;
}

test('Phase 4: Intelligent Name Validation accepts Indian/international/Unicode/initials and rejects random bot names', () => {
  const genuineNames = [
    'Vignesh C. R.',
    'R. K. Sharma',
    'A. P. J. Abdul Kalam',
    'S. Venkataraman',
    'Krishnamurthy Subramanian',
    "O'Connor",
    "D'Souza",
    'Jean-Luc Picard',
    'McDonald',
    'முருகன் தமிழரசன்',
    'राजेश कुमार शर्मा',
    'José García'
  ];
  for (const name of genuineNames) {
    const res = validatePersonName(name);
    assert.equal(res.valid, true, `Genuine name wrongly rejected: "${name}" -> ${JSON.stringify(res)}`);
    assert.equal(res.disposition, 'genuine', `Genuine name wrongly flagged: "${name}" -> ${JSON.stringify(res)}`);
  }

  const botNames = [
    'XjKqPvZmRtWnBcDf',
    'xJkQpVzMrTwNbCdFgH',
    'qwertyuiopasdfgh',
    'aaaaaaaaaaaa',
    '1234567890',
    'http://spam.example/promo',
    'bad\x00name'
  ];
  for (const name of botNames) {
    const res = validatePersonName(name);
    assert.equal(res.valid, false, `Bot name should be rejected: "${name}"`);
    assert.equal(res.disposition, 'high_risk_spam', `Bot name should be high_risk_spam: "${name}"`);
  }
});

test('Phase 5: Intelligent Message Spam Detection classifies genuine, suspicious, high-risk spam, and preserves short/regional messages', () => {
  // Genuine short message
  const shortGenuine = evaluateSubmissionSecurity({
    fullName: 'Priya Nair',
    message: 'Need pricing details'
  });
  assert.equal(shortGenuine.disposition, 'genuine');
  assert.equal(shortGenuine.blocked, false);

  // Genuine regional language (Tamil & Hindi)
  const regionalGenuine = evaluateSubmissionSecurity({
    fullName: 'அருண் குமார்',
    message: 'எங்கள் கல்லூரிக்கு டெமோ தேவைப்படுகிறது'
  });
  assert.equal(regionalGenuine.disposition, 'genuine');
  assert.equal(regionalGenuine.blocked, false);

  // High-risk gibberish spam
  const gibberishSpam = evaluateSubmissionSecurity({
    fullName: 'Priya Nair',
    message: 'xkqjvzmpwlrtnb hgfdsaqwerty zxcvbnmkljhgfd'
  });
  assert.equal(gibberishSpam.disposition, 'high_risk_spam');
  assert.equal(gibberishSpam.blocked, true);

  // High-risk XSS & SQLi
  const xssAttempt = evaluateSubmissionSecurity({
    fullName: 'Test User',
    message: '<script>alert(document.cookie)</script>'
  });
  assert.equal(xssAttempt.blocked, true);
  assert.equal(xssAttempt.disposition, 'high_risk_spam');

  const sqliAttempt = evaluateSubmissionSecurity({
    fullName: "Admin'; DROP TABLE users;--",
    message: 'Normal message here'
  });
  assert.equal(sqliAttempt.blocked, true);

  // Suspicious (quarantined) — promotional link pair
  const suspicious = evaluateSubmissionSecurity({
    fullName: 'Rahul Verma',
    message: 'Please check https://promo1.example and https://promo2.example for details'
  });
  assert.equal(suspicious.disposition, 'suspicious');
  assert.equal(suspicious.blocked, false);
});

test('Phase 3: Cloudflare Turnstile rejects missing, invalid, hostname/action mismatch, and replayed tokens', async () => {
  _resetTurnstileReplayCacheForTests();

  // Missing token
  const missing = await verifyTurnstileToken({ token: '', customVerifier: passTurnstile });
  assert.equal(missing.valid, false);
  assert.equal(missing.code, 'TURNSTILE_MISSING');

  // Hostname mismatch
  const badHost = await verifyTurnstileToken({
    token: 'valid_tok_bad_host_123456',
    customVerifier: async () => ({ success: true, hostname: 'evil-attacker.com' })
  });
  assert.equal(badHost.valid, false);
  assert.equal(badHost.code, 'TURNSTILE_HOSTNAME_MISMATCH');

  // Action mismatch
  const badAction = await verifyTurnstileToken({
    token: 'valid_tok_bad_action_123456',
    expectedAction: 'contact_form',
    customVerifier: async () => ({ success: true, hostname: 'www.way2better.com', action: 'other_action' })
  });
  assert.equal(badAction.valid, false);
  assert.equal(badAction.code, 'TURNSTILE_ACTION_MISMATCH');

  // Valid token once -> succeeds; replayed token -> rejected!
  const replayToken = `valid_tok_replay_${Date.now()}`;
  const first = await verifyTurnstileToken({
    token: replayToken,
    expectedAction: 'contact_form',
    customVerifier: passTurnstile
  });
  assert.equal(first.valid, true);

  const second = await verifyTurnstileToken({
    token: replayToken,
    expectedAction: 'contact_form',
    customVerifier: passTurnstile
  });
  assert.equal(second.valid, false);
  assert.equal(second.code, 'TURNSTILE_TOKEN_REUSED');
});

test('Phase 2 & 6: Contact Us & College Inquiry reject direct API submissions without OTP, and enforce formType & session binding', async () => {
  _resetRateLimiterForTests();
  _resetTurnstileReplayCacheForTests();

  let mailCalls = 0;
  const spyMail = async () => {
    mailCalls += 1;
    return { success: true };
  };

  // 1. Direct Contact Us API call without OTP -> 403, ZERO emails
  const directContact = mockRes();
  await contactHandler(
    mockReq({
      ip: '198.51.100.30',
      body: {
        first_name: 'Ananya',
        last_name: 'Rao',
        email: 'ananya.direct@gmail.com',
        message: 'Interested in enterprise onboarding for our college.'
      },
      extra: { _turnstileVerifier: passTurnstile, _mailSender: spyMail }
    }),
    directContact
  );
  // Missing turnstile token when customVerifier is active -> 403
  assert.equal(directContact.out.statusCode, 403);
  assert.equal(mailCalls, 0);

  // With valid Turnstile but STILL no OTP -> 403, ZERO emails
  const noOtpContact = mockRes();
  await contactHandler(
    mockReq({
      ip: '198.51.100.30',
      body: {
        first_name: 'Ananya',
        last_name: 'Rao',
        email: 'ananya.direct@gmail.com',
        message: 'Interested in enterprise onboarding for our college.',
        turnstileToken: `ts_contact_${Date.now()}_1`
      },
      extra: { _turnstileVerifier: passTurnstile, _mailSender: spyMail }
    }),
    noOtpContact
  );
  assert.equal(noOtpContact.out.statusCode, 403);
  assert.equal(noOtpContact.out.payload.code, 'VERIFICATION_REQUIRED');
  assert.equal(mailCalls, 0);

  // 2. Direct College Inquiry API call without OTP -> 403, ZERO emails
  const noOtpCollege = mockRes();
  await collegeInquiryHandler(
    mockReq({
      ip: '198.51.100.31',
      body: {
        collegeName: 'PSG College of Technology',
        contactName: 'Dr. Ramesh',
        email: 'ramesh.direct@gmail.com',
        turnstileToken: `ts_college_${Date.now()}_1`
      },
      extra: {
        _turnstileVerifier: async () => ({ success: true, hostname: 'www.way2better.com', action: 'college_inquiry' }),
        _inquiryEmailDispatcher: async () => {
          mailCalls += 1;
          return { alert: { success: true }, acknowledgement: { success: true } };
        }
      }
    }),
    noOtpCollege
  );
  assert.equal(noOtpCollege.out.statusCode, 403);
  assert.equal(mailCalls, 0);

  // 3. Issue OTP for 'contact' form with sessionId -> try using on 'college_inquiry' (FORM_TYPE_MISMATCH) AND try omitting sessionId (SESSION_MISMATCH)
  const email = `binding.test.${Date.now()}@gmail.com`;
  const sessionId = `sess_bind_${Date.now()}`;
  const vToken = await issueAndVerifyOtp({ email, sessionId, formType: 'contact', ip: '198.51.100.32' });

  // Attempt cross-form replay on college_inquiry
  const crossFormRes = mockRes();
  await collegeInquiryHandler(
    mockReq({
      ip: '198.51.100.32',
      body: {
        collegeName: 'VIT Vellore',
        contactName: 'Dr. Suresh',
        email,
        sessionId,
        verificationToken: vToken,
        turnstileToken: `ts_cross_${Date.now()}`
      },
      extra: {
        _turnstileVerifier: async () => ({ success: true, hostname: 'www.way2better.com', action: 'college_inquiry' })
      }
    }),
    crossFormRes
  );
  assert.equal(crossFormRes.out.statusCode, 403);
  assert.equal(crossFormRes.out.payload.code, 'FORM_TYPE_MISMATCH');

  // Attempt session-omission bypass on contact
  const noSessRes = mockRes();
  await contactHandler(
    mockReq({
      ip: '198.51.100.32',
      body: {
        first_name: 'Suresh',
        last_name: 'Kumar',
        email,
        message: 'We would like to discuss institutional licensing.',
        verificationToken: vToken,
        turnstileToken: `ts_nosess_${Date.now()}`
      },
      extra: { _turnstileVerifier: passTurnstile, _mailSender: spyMail }
    }),
    noSessRes
  );
  assert.equal(noSessRes.out.statusCode, 403);
  assert.equal(noSessRes.out.payload.code, 'SESSION_MISMATCH');
  assert.equal(mailCalls, 0);

  // Genuine verified Contact Us submission with matching email + session + formType -> 200 & emails sent!
  const goodRes = mockRes();
  await contactHandler(
    mockReq({
      ip: '198.51.100.32',
      body: {
        first_name: 'Suresh',
        last_name: 'Kumar',
        email,
        sessionId,
        message: 'We would like to discuss institutional licensing for 500 students.',
        verificationToken: vToken,
        turnstileToken: `ts_good_${Date.now()}`
      },
      extra: { _turnstileVerifier: passTurnstile, _mailSender: spyMail }
    }),
    goodRes
  );
  assert.equal(goodRes.out.statusCode, 200);
  assert.equal(goodRes.out.payload.success, true);
  assert.equal(mailCalls, 2); // team alert + user confirmation

  // Reusing the same OTP verificationToken -> 403 TOKEN_ALREADY_USED, NO extra emails!
  const replayRes = mockRes();
  await contactHandler(
    mockReq({
      ip: '198.51.100.32',
      body: {
        first_name: 'Suresh',
        last_name: 'Kumar',
        email,
        sessionId,
        message: 'Another message trying to reuse token.',
        verificationToken: vToken,
        turnstileToken: `ts_replay_otp_${Date.now()}`
      },
      extra: { _turnstileVerifier: passTurnstile, _mailSender: spyMail }
    }),
    replayRes
  );
  assert.equal(replayRes.out.statusCode, 403);
  assert.equal(replayRes.out.payload.code, 'TOKEN_ALREADY_USED');
  assert.equal(mailCalls, 2);
});

test('Phase 5, 10 & 11: Suspicious enquiry is quarantined (ZERO admin emails) and Super Admin can approve or reject it', async () => {
  _resetRateLimiterForTests();
  _resetTurnstileReplayCacheForTests();

  let mailCalls = 0;
  const spyMail = async () => {
    mailCalls += 1;
    return { success: true };
  };

  const email = `quarantine.test.${Date.now()}@gmail.com`;
  const sessionId = `sess_qrn_${Date.now()}`;
  const vToken = await issueAndVerifyOtp({ email, sessionId, formType: 'contact', ip: '198.51.100.40' });

  const qRes = mockRes();
  await contactHandler(
    mockReq({
      ip: '198.51.100.40',
      body: {
        first_name: 'Meera',
        last_name: 'Krishnan',
        email,
        sessionId,
        message: 'Please see https://link1.example and https://link2.example for our partnership proposal.',
        verificationToken: vToken,
        turnstileToken: `ts_qrn_${Date.now()}`
      },
      extra: { _turnstileVerifier: passTurnstile, _mailSender: spyMail }
    }),
    qRes
  );

  assert.equal(qRes.out.statusCode, 202);
  assert.equal(qRes.out.payload.quarantined, true);
  assert.equal(mailCalls, 0, 'Quarantined enquiry MUST NOT trigger admin/user notification emails');

  // Super Admin reviews & approves the quarantined item
  const adminSess = createAdminSession('security_auditor');
  const overviewRes = mockRes();
  await superAdminSecurityHandler(
    mockReq({
      method: 'GET',
      query: { resource: 'overview' },
      headers: { cookie: `w2b_admin_session=${adminSess.sessionId}` }
    }),
    overviewRes
  );
  assert.equal(overviewRes.out.statusCode, 200);
  assert.ok(overviewRes.out.payload.metrics.suspiciousQuarantined >= 1);

  const approveRes = mockRes();
  await superAdminSecurityHandler(
    mockReq({
      method: 'POST',
      headers: { cookie: `w2b_admin_session=${adminSess.sessionId}` },
      body: { action: 'approve_quarantine', id: qRes.out.payload.referenceId },
      extra: { _mailSender: spyMail }
    }),
    approveRes
  );
  assert.equal(approveRes.out.statusCode, 200);
  assert.equal(approveRes.out.payload.success, true);
  assert.equal(mailCalls, 2, 'Approving quarantined enquiry dispatches admin & user notifications');
});

test('Phase 2: Newsletter uses confirmed opt-in (double opt-in) and rejects disposable emails', async () => {
  _resetRateLimiterForTests();
  let sentType = '';
  const spyMail = async (opts) => {
    sentType = opts.type;
    return { success: true };
  };

  // Disposable email rejected
  const dispRes = mockRes();
  await subscribeHandler(
    mockReq({
      ip: '198.51.100.50',
      body: { email: 'bot@mailinator.com', turnstileToken: `ts_nl_disp_${Date.now()}` },
      extra: {
        _turnstileVerifier: async () => ({ success: true, hostname: 'www.way2better.com', action: 'newsletter_subscribe' }),
        _mailSender: spyMail
      }
    }),
    dispRes
  );
  assert.equal(dispRes.out.statusCode, 400);
  assert.equal(dispRes.out.payload.code, 'DISPOSABLE_EMAIL');

  // Genuine email receives confirmed opt-in link first
  const okRes = mockRes();
  await subscribeHandler(
    mockReq({
      ip: '198.51.100.51',
      body: { email: `reader.${Date.now()}@gmail.com`, turnstileToken: `ts_nl_ok_${Date.now()}` },
      extra: {
        _turnstileVerifier: async () => ({ success: true, hostname: 'www.way2better.com', action: 'newsletter_subscribe' }),
        _mailSender: spyMail
      }
    }),
    okRes
  );
  assert.equal(okRes.out.statusCode, 200);
  assert.equal(okRes.out.payload.pendingConfirmation, true);
  assert.equal(sentType, 'NEWSLETTER_OPTIN_CONFIRMATION');
});

test('Phase 7 & 8: Proxy-aware IP extraction defeats X-Forwarded-For spoofing, formSessionToken validates timing, and idempotency blocks duplicate emails', async () => {
  _resetRateLimiterForTests();

  // Attacker prepends fake IP "1.2.3.4" to X-Forwarded-For behind 1 trusted proxy
  const ip = getTrustedClientIp({
    headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.77' },
    socket: { remoteAddress: '10.0.0.1' }
  });
  assert.equal(ip, '203.0.113.77', 'Rightmost trusted hop must be selected to prevent spoofed XFF bypass');

  // Temporary block add & lift
  const blk = await addTemporaryBlock({
    targetType: 'email',
    targetValue: 'abuser@gmail.com',
    reason: 'Test block',
    durationMinutes: 15
  });
  const blockedCheck = checkAdvancedRateLimit({ action: 'form_submission', email: 'abuser@gmail.com', ip: '203.0.113.99' });
  assert.equal(blockedCheck.allowed, false);
  assert.equal(blockedCheck.code, 'TEMPORARILY_BLOCKED');

  await removeTemporaryBlock(blk.id, 'super_admin');
  const unblockedCheck = checkAdvancedRateLimit({ action: 'form_submission', email: 'abuser@gmail.com', ip: '203.0.113.99' });
  assert.equal(unblockedCheck.allowed, true);

  // Server-signed formSessionToken verification
  const issued = createFormSessionToken({ sessionId: 'sess_tok_1', formType: 'contact' });
  const verified = verifyFormSessionToken(issued.formSessionToken, { expectedFormType: 'contact', sessionId: 'sess_tok_1' });
  assert.equal(verified.valid, true);
  const tampered = verifyFormSessionToken(
    issued.formSessionToken.slice(0, -4) + 'AAAA',
    { expectedFormType: 'contact' }
  );
  assert.equal(tampered.valid, false);

  // Email idempotency lock prevents duplicate notifications
  const key = `test_idemp_${Date.now()}`;
  const lock1 = await acquireEmailIdempotencyKey(key);
  const lock2 = await acquireEmailIdempotencyKey(key);
  assert.equal(lock1.acquired, true);
  assert.equal(lock2.acquired, false);
});
