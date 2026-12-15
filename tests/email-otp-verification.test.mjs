import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import emailOtpHandler from '../api/email-otp.js';
import accessRequestHandler from '../api/access-request.js';
import {
  createEmailOtpChallenge,
  verifyEmailOtp,
  cleanupExpiredOtpChallenges
} from '../api/utils/emailOtpService.js';
import {
  validateEmailEligibility,
  isDisposableEmailDomain,
  evaluateSubmissionSecurity,
  createAdaptiveCaptchaChallenge,
  verifyAdaptiveCaptchaChallenge
} from '../api/utils/spamProtection.js';
import {
  generateEmailVerificationOtpEmail,
  processEmailVerificationOtpEmail
} from '../api/utils/emailService.js';
import { getPaginatedAccessRequests } from '../api/utils/superAdminService.js';
import { getEnrichedApplications, getUnifiedSubmissions } from '../api/utils/crmStore.js';

const DATA_DIR = path.resolve(process.cwd(), 'Institutions Recruitment/data');
const SNAPSHOT_FILES = [
  'email_otp_challenges.json',
  'access_requests.json',
  'marketing_consent_records.json',
  'platform_accounts.json',
  'newsletter_subscribers.json',
  'analytics_events.json',
  'sent_emails.json'
];

function createMockRes() {
  const state = { statusCode: 0, body: null };
  return {
    state,
    res: {
      status(code) {
        state.statusCode = code;
        return {
          json(payload) {
            state.body = payload;
            return payload;
          }
        };
      }
    }
  };
}

const backups = new Map();
test.before(() => {
  process.env.OTP_SKIP_MX_CHECK = 'true';
  for (const f of SNAPSHOT_FILES) {
    const full = path.join(DATA_DIR, f);
    backups.set(full, fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null);
  }
  // Start with a clean OTP store for deterministic tests
  const otpFile = path.join(DATA_DIR, 'email_otp_challenges.json');
  if (fs.existsSync(otpFile)) fs.unlinkSync(otpFile);
});

test.after(() => {
  delete process.env.OTP_SKIP_MX_CHECK;
  for (const [full, content] of backups.entries()) {
    if (content === null) {
      if (fs.existsSync(full)) fs.unlinkSync(full);
    } else {
      fs.writeFileSync(full, content, 'utf8');
    }
  }
});

test('1. Email eligibility accepts genuine personal, institutional, and corporate domains', async () => {
  for (const addr of [
    'student.user@gmail.com',
    'career.pro@outlook.com',
    'graduate@yahoo.com',
    'dean@iitm.ac.in',
    'placement@stanford.edu',
    'hiring@way2better.com'
  ]) {
    const res = await validateEmailEligibility(addr);
    assert.equal(res.valid, true, `Expected ${addr} to be accepted`);
  }
});

test('2. Email eligibility rejects invalid formats and disposable/temporary domains (including subdomains)', async () => {
  for (const bad of ['not-an-email', 'user@', 'a@b', 'user@gmail.com\r\nBcc:evil@x.com']) {
    const res = await validateEmailEligibility(bad);
    assert.equal(res.valid, false, `Expected invalid format ${bad} to be rejected`);
    assert.equal(res.code, 'INVALID_FORMAT');
  }

  for (const disp of [
    'fake@mailinator.com',
    'temp@yopmail.com',
    'bot@10minutemail.com',
    'nested@sub.guerrillamail.com',
    'throw@tempmail.com'
  ]) {
    assert.equal(isDisposableEmailDomain(disp), true);
    const res = await validateEmailEligibility(disp);
    assert.equal(res.valid, false, `Expected disposable email ${disp} to be blocked`);
    assert.equal(res.code, 'DISPOSABLE_EMAIL');
  }
});

test('3. OTP email template matches required Way2Better branding and redacts OTP in audit logs', async () => {
  const secretOtp = '739204';
  const tpl = generateEmailVerificationOtpEmail({ name: 'User', otpCode: secretOtp, expiresInMinutes: 5 });
  assert.equal(tpl.subject, 'Verify Your Email Address | Way2Better');
  assert.ok(tpl.html.includes('assets/images/W2B.png'));
  assert.ok(tpl.html.includes('Dear User,'));
  assert.ok(tpl.html.includes('Thank you for your interest in Way2Better.'));
  assert.ok(tpl.html.includes('Free Trial request'));
  assert.ok(tpl.html.includes(secretOtp));
  assert.ok(tpl.html.includes('5 minutes'));
  assert.ok(tpl.html.includes('Way2Better Technologies Private Limited'));
  assert.ok(tpl.html.includes('www.way2better.com'));

  // Dispatch via processEmailVerificationOtpEmail (even when no provider is configured, it writes audit log)
  await processEmailVerificationOtpEmail({ email: 'audit-check@gmail.com', otpCode: secretOtp });
  const sentFile = path.join(DATA_DIR, 'sent_emails.json');
  const sentLogs = JSON.parse(fs.readFileSync(sentFile, 'utf8'));
  const latest = sentLogs[0];
  assert.equal(latest.type, 'EMAIL_VERIFICATION_OTP');
  assert.ok(!String(latest.html).includes(secretOtp), 'Plaintext OTP must NEVER appear in sent_emails.json html');
  assert.ok(!String(latest.text).includes(secretOtp), 'Plaintext OTP must NEVER appear in sent_emails.json text');
});

test('4. Full OTP send -> verify -> verified Free Trial submission -> Super Admin visibility', async () => {
  let capturedOtp = '';
  let capturedEmail = '';
  const sessionId = 'sess-e2e-happy-1';
  const ip = '10.10.1.10';

  // Step 4a: Send OTP
  const sendMock = createMockRes();
  await emailOtpHandler(
    {
      method: 'POST',
      url: '/api/email-otp/send',
      headers: { 'x-forwarded-for': ip, 'x-w2b-session': sessionId },
      body: { email: 'ananya.sharma@gmail.com', fullName: 'Ananya Sharma', sessionId },
      _otpMailDispatcher: async ({ email, otpCode }) => {
        capturedEmail = email;
        capturedOtp = otpCode;
        return { success: true, mode: 'test_mock', deliveryStatus: 'accepted_by_provider' };
      }
    },
    sendMock.res
  );

  assert.equal(sendMock.state.statusCode, 200);
  assert.equal(sendMock.state.body.success, true);
  assert.equal(capturedEmail, 'ananya.sharma@gmail.com');
  assert.match(capturedOtp, /^\d{6}$/);
  // Security: OTP must NEVER be returned in API response or stored in plaintext
  assert.ok(!JSON.stringify(sendMock.state.body).includes(capturedOtp));
  const rawChallenges = fs.readFileSync(path.join(DATA_DIR, 'email_otp_challenges.json'), 'utf8');
  assert.ok(!rawChallenges.includes(capturedOtp), 'Plaintext OTP must never be stored on disk');

  // Step 4b: Wrong OTP fails with remaining attempts
  const badVerify = createMockRes();
  await emailOtpHandler(
    {
      method: 'POST',
      url: '/api/email-otp/verify',
      headers: { 'x-forwarded-for': ip, 'x-w2b-session': sessionId },
      body: {
        email: 'ananya.sharma@gmail.com',
        otp: capturedOtp === '000000' ? '111111' : '000000',
        challengeId: sendMock.state.body.challengeId,
        sessionId
      }
    },
    badVerify.res
  );
  assert.equal(badVerify.state.statusCode, 400);
  assert.equal(badVerify.state.body.attemptsRemaining, 4);

  // Step 4c: Correct OTP succeeds and returns verificationToken
  const goodVerify = createMockRes();
  await emailOtpHandler(
    {
      method: 'POST',
      url: '/api/email-otp/verify',
      headers: { 'x-forwarded-for': ip, 'x-w2b-session': sessionId },
      body: {
        email: 'ananya.sharma@gmail.com',
        otp: capturedOtp,
        challengeId: sendMock.state.body.challengeId,
        sessionId
      }
    },
    goodVerify.res
  );
  assert.equal(goodVerify.state.statusCode, 200);
  assert.equal(goodVerify.state.body.verified, true);
  assert.equal(goodVerify.state.body.message, 'Email verified successfully.');
  const verificationToken = goodVerify.state.body.verificationToken;
  assert.ok(verificationToken && verificationToken.length >= 32);

  // Step 4d: OTP reuse is rejected
  const reuseVerify = createMockRes();
  await emailOtpHandler(
    {
      method: 'POST',
      url: '/api/email-otp/verify',
      headers: { 'x-forwarded-for': ip, 'x-w2b-session': sessionId },
      body: {
        email: 'ananya.sharma@gmail.com',
        otp: capturedOtp,
        challengeId: sendMock.state.body.challengeId,
        sessionId
      }
    },
    reuseVerify.res
  );
  assert.equal(reuseVerify.state.statusCode, 400);
  assert.equal(reuseVerify.state.body.code, 'OTP_ALREADY_USED');

  // Step 4e: Changing email after verification is rejected on submission
  const mismatchSubmit = createMockRes();
  await accessRequestHandler(
    {
      method: 'POST',
      headers: { 'x-forwarded-for': ip, 'x-w2b-session': sessionId },
      body: {
        fullName: 'Ananya Sharma',
        email: 'different.email@gmail.com',
        phone: '+91 98765 43210',
        institution: 'IIT Madras',
        verificationToken,
        sessionId,
        termsAccepted: true,
        privacyAccepted: true
      }
    },
    mismatchSubmit.res
  );
  assert.equal(mismatchSubmit.state.statusCode, 403);
  assert.equal(mismatchSubmit.state.body.code, 'EMAIL_MISMATCH');

  // Step 4f: Verified submission succeeds and dispatches admin/welcome email
  let adminEmailTriggered = false;
  const submitMock = createMockRes();
  await accessRequestHandler(
    {
      method: 'POST',
      headers: { 'x-forwarded-for': ip, 'x-w2b-session': sessionId },
      body: {
        fullName: 'Ananya Sharma',
        email: 'ananya.sharma@gmail.com',
        phone: '+91 98765 43210',
        institution: 'IIT Madras',
        purpose: 'Looking to explore the 3-day Free Trial for placement readiness.',
        platformInterests: ['AI mock interviews', 'Skill development'],
        verificationToken,
        sessionId,
        termsAccepted: true,
        privacyAccepted: true
      },
      _accessEmailDispatcher: async () => {
        adminEmailTriggered = true;
        return { user: { success: true, mode: 'test_mock' }, supportCc: ['support@way2better.com'] };
      }
    },
    submitMock.res
  );
  assert.equal(submitMock.state.statusCode, 200);
  assert.equal(submitMock.state.body.success, true);
  assert.equal(adminEmailTriggered, true);
  assert.equal(submitMock.state.body.data.emailVerified, true);
  assert.ok(submitMock.state.body.data.emailVerifiedAt);
  assert.equal(submitMock.state.body.data.spamStatus, 'clean');

  // Step 4g: Token reuse on a second submission is strictly rejected
  const replaySubmit = createMockRes();
  await accessRequestHandler(
    {
      method: 'POST',
      headers: { 'x-forwarded-for': ip, 'x-w2b-session': sessionId },
      body: {
        fullName: 'Ananya Sharma',
        email: 'ananya.sharma@gmail.com',
        phone: '+91 98765 43210',
        institution: 'IIT Madras',
        verificationToken,
        sessionId,
        termsAccepted: true,
        privacyAccepted: true
      }
    },
    replaySubmit.res
  );
  assert.equal(replaySubmit.state.statusCode, 403);
  assert.equal(replaySubmit.state.body.code, 'TOKEN_ALREADY_USED');

  // Step 4h: Super Admin visibility + secret non-exposure + filtering
  const adminPage = getPaginatedAccessRequests({ verification: 'verified', search: 'ananya.sharma@gmail.com' });
  assert.equal(adminPage.requests.length, 1);
  const rec = adminPage.requests[0];
  assert.equal(rec.emailVerified, true);
  assert.equal(rec.emailVerificationStatus, 'verified');
  assert.equal(rec.otpHash, undefined);
  assert.equal(rec.verificationToken, undefined);
  assert.equal(rec.verificationTokenHash, undefined);
  assert.equal(rec.originalPayload?.verificationToken, undefined);

  const crmApps = getEnrichedApplications({ verification: 'verified', search: 'ananya.sharma@gmail.com' });
  assert.equal(crmApps.applications.length, 1);
  assert.equal(crmApps.applications[0].emailVerified, true);

  const unified = getUnifiedSubmissions({ verification: 'verified', search: 'ananya.sharma@gmail.com' });
  assert.equal(unified.submissions.length, 1);
  assert.equal(unified.submissions[0].emailVerified, true);
});

test('5. Direct API submission without verification is rejected (no DB write, no email)', async () => {
  let emailSent = false;
  const { res, state } = createMockRes();
  await accessRequestHandler(
    {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.10.2.1' },
      body: {
        fullName: 'Bypass Attacker',
        email: 'bypass@gmail.com',
        phone: '+91 90000 00001',
        institution: 'Fake College',
        termsAccepted: true,
        privacyAccepted: true
      },
      _accessEmailDispatcher: async () => {
        emailSent = true;
        return { user: { success: true } };
      }
    },
    res
  );
  assert.equal(state.statusCode, 403);
  assert.equal(state.body.code, 'VERIFICATION_REQUIRED');
  assert.equal(emailSent, false);

  const found = getPaginatedAccessRequests({ search: 'bypass@gmail.com' });
  assert.equal(found.requests.length, 0);
});

test('6. OTP expiry (5 min), resend cooldown (60s), previous OTP invalidation, max 3 requests/15m, max 5 attempts', async () => {
  const email = 'limits.test@outlook.com';
  const ip = '10.10.3.1';
  const t0 = Date.now();

  // Request #1
  const c1 = await createEmailOtpChallenge({ email, ip, sessionId: 's-lim', nowMs: t0 });
  assert.equal(c1.ok, true);

  // Resend before 60s -> blocked by cooldown
  const cTooSoon = await createEmailOtpChallenge({ email, ip, sessionId: 's-lim', isResend: true, nowMs: t0 + 15_000 });
  assert.equal(cTooSoon.ok, false);
  assert.equal(cTooSoon.code, 'RESEND_COOLDOWN');
  assert.ok(cTooSoon.retryAfter >= 44 && cTooSoon.retryAfter <= 46);

  // Request #2 after 61s -> succeeds and invalidates Request #1
  const c2 = await createEmailOtpChallenge({ email, ip, sessionId: 's-lim', isResend: true, nowMs: t0 + 61_000 });
  assert.equal(c2.ok, true);

  const vOld = await verifyEmailOtp({ email, otp: c1.otpCode, challengeId: c1.challengeId, nowMs: t0 + 62_000 });
  assert.equal(vOld.ok, false);
  assert.equal(vOld.code, 'OTP_SUPERSEDED');

  // Verify Request #2 after 5 min expiry -> expired
  const vExpired = await verifyEmailOtp({ email, otp: c2.otpCode, challengeId: c2.challengeId, nowMs: t0 + 61_000 + 5 * 60 * 1000 + 1000 });
  assert.equal(vExpired.ok, false);
  assert.equal(vExpired.code, 'OTP_EXPIRED');

  // Request #3 after another 61s -> succeeds
  const c3 = await createEmailOtpChallenge({ email, ip, sessionId: 's-lim', isResend: true, nowMs: t0 + 130_000 });
  assert.equal(c3.ok, true);

  // Request #4 within 15 min -> blocked by 3/15m per-email limit
  const c4 = await createEmailOtpChallenge({ email, ip, sessionId: 's-lim', isResend: true, nowMs: t0 + 200_000 });
  assert.equal(c4.ok, false);
  assert.equal(c4.code, 'EMAIL_RATE_LIMITED');

  // 5 incorrect attempts on Request #3 -> locks challenge
  const wrongCode = c3.otpCode === '123456' ? '654321' : '123456';
  for (let i = 1; i <= 4; i++) {
    const fail = await verifyEmailOtp({ email, otp: wrongCode, challengeId: c3.challengeId, nowMs: t0 + 135_000 + i * 1000 });
    assert.equal(fail.ok, false);
    assert.equal(fail.code, 'INCORRECT_OTP');
    assert.equal(fail.attemptsRemaining, 5 - i);
  }
  const fifth = await verifyEmailOtp({ email, otp: wrongCode, challengeId: c3.challengeId, nowMs: t0 + 145_000 });
  assert.equal(fifth.ok, false);
  assert.equal(fifth.code, 'MAX_ATTEMPTS_EXCEEDED');

  // Even the real code is rejected once locked
  const afterLock = await verifyEmailOtp({ email, otp: c3.otpCode, challengeId: c3.challengeId, nowMs: t0 + 146_000 });
  assert.equal(afterLock.ok, false);
  assert.equal(afterLock.code, 'MAX_ATTEMPTS_EXCEEDED');
});

test('7. Bot protection (honeypot, adaptive CAPTCHA), XSS/SQLi blocking, and abuse moderation flagging', async () => {
  // Honeypot
  const hpEval = evaluateSubmissionSecurity({ fullName: 'Bot', website_hp: 'http://spam.example' });
  assert.equal(hpEval.blocked, true);
  assert.equal(hpEval.isHoneypot, true);

  // XSS blocked
  const xssEval = evaluateSubmissionSecurity({ fullName: 'Jane', purpose: '<script>alert(1)</script> hello' });
  assert.equal(xssEval.blocked, true);
  assert.equal(xssEval.spamStatus, 'blocked');

  // SQLi blocked
  const sqliEval = evaluateSubmissionSecurity({ fullName: "admin' OR 1=1 --", purpose: 'test enquiry' });
  assert.equal(sqliEval.blocked, true);
  assert.equal(sqliEval.spamStatus, 'blocked');

  // Abusive / promotional spam flagged for review (not over-blocked)
  const modEval = evaluateSubmissionSecurity({
    fullName: 'Suspicious User',
    purpose: 'Free bitcoin casino signals! Check https://spam1.example and https://spam2.example right now!'
  });
  assert.equal(modEval.blocked, false);
  assert.equal(modEval.spamStatus, 'flagged_review');
  assert.ok(modEval.spamReasons.length >= 1);

  // Adaptive CAPTCHA challenge/verify roundtrip
  const cap = createAdaptiveCaptchaChallenge('10.10.4.1');
  const match = cap.question.match(/(\d+)\s*\+\s*(\d+)/);
  assert.ok(match);
  const correctSum = String(Number(match[1]) + Number(match[2]));
  assert.equal(verifyAdaptiveCaptchaChallenge(cap.challengeToken, '999', '10.10.4.1').valid, false);
  assert.equal(verifyAdaptiveCaptchaChallenge(cap.challengeToken, correctSum, '10.10.4.1').valid, true);
});

test('8. Email delivery failure returns HTTP 503 and does not trap user in cooldown', async () => {
  const ip = '10.10.5.1';
  const email = 'delivery.fail@yahoo.com';

  const failMock = createMockRes();
  await emailOtpHandler(
    {
      method: 'POST',
      url: '/api/email-otp/send',
      headers: { 'x-forwarded-for': ip },
      body: { email },
      _otpMailDispatcher: async () => ({ success: false, error: 'SMTP timeout' })
    },
    failMock.res
  );
  assert.equal(failMock.state.statusCode, 503);
  assert.equal(failMock.state.body.code, 'EMAIL_DELIVERY_FAILED');

  // Immediate retry succeeds once provider recovers (no cooldown penalty for failed_delivery)
  const retryMock = createMockRes();
  await emailOtpHandler(
    {
      method: 'POST',
      url: '/api/email-otp/send',
      headers: { 'x-forwarded-for': ip },
      body: { email },
      _otpMailDispatcher: async () => ({ success: true, mode: 'test_mock' })
    },
    retryMock.res
  );
  assert.equal(retryMock.state.statusCode, 200);
  assert.equal(retryMock.state.body.success, true);

  // Retention cleanup runs cleanly
  const cleanup = await cleanupExpiredOtpChallenges(Date.now() + 40 * 24 * 60 * 60 * 1000);
  assert.ok(cleanup.removed >= 1);
});
