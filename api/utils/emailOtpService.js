/**
 * Way2Better Secure Email OTP Verification Engine
 *
 * Implements backend-enforced, cryptographically secure 6-digit email OTP verification:
 * - OTP length: 6 digits (crypto.randomInt)
 * - OTP storage: Keyed HMAC-SHA256 hash only (never plaintext)
 * - OTP validity: 5 minutes (configurable)
 * - Resend cooldown: 60 seconds (configurable)
 * - Max incorrect verification attempts: 5 per challenge
 * - Max OTP requests: 3 per email within 15 minutes
 * - Configurable IP-based and session-based rate limits
 * - Automatic invalidation of previous OTPs on resend / new request
 * - Prevention of OTP reuse after verification
 * - Short-lived verification token bound to email + sessionId, consumed atomically on submission
 * - Automatic retention cleanup of expired/stale challenges
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { writeAtomicJson } from './security.js';

const DATA_DIR = path.resolve(process.cwd(), 'Institutions Recruitment/data');
const OTP_CHALLENGES_FILE = path.join(DATA_DIR, 'email_otp_challenges.json');
const OTP_SECRET_FILE = path.join(DATA_DIR, '.otp_hmac_secret');

export function getOtpConfig() {
  return {
    OTP_LENGTH: 6,
    OTP_TTL_MS: Number(process.env.OTP_TTL_MS) || 5 * 60 * 1000,                        // 5 minutes
    RESEND_COOLDOWN_MS: Number(process.env.OTP_RESEND_COOLDOWN_MS) || 60 * 1000,         // 60 seconds
    MAX_VERIFY_ATTEMPTS: Number(process.env.OTP_MAX_VERIFY_ATTEMPTS) || 5,               // 5 attempts per challenge
    EMAIL_WINDOW_MS: Number(process.env.OTP_EMAIL_WINDOW_MS) || 15 * 60 * 1000,          // 15 minutes
    EMAIL_MAX_REQUESTS: Number(process.env.OTP_EMAIL_MAX_REQUESTS) || 3,                 // 3 requests / 15 min / email
    IP_WINDOW_MS: Number(process.env.OTP_IP_WINDOW_MS) || 15 * 60 * 1000,                // 15 minutes
    IP_MAX_REQUESTS: Number(process.env.OTP_IP_MAX_REQUESTS) || 10,                      // 10 requests / 15 min / IP
    SESSION_WINDOW_MS: Number(process.env.OTP_SESSION_WINDOW_MS) || 15 * 60 * 1000,      // 15 minutes
    SESSION_MAX_REQUESTS: Number(process.env.OTP_SESSION_MAX_REQUESTS) || 6,             // 6 requests / 15 min / session
    CAPTCHA_TRIGGER_IP_COUNT: Number(process.env.OTP_CAPTCHA_TRIGGER_IP_COUNT) || 4,     // Show CAPTCHA after 4 IP requests in window
    TOKEN_TTL_MS: Number(process.env.OTP_VERIFICATION_TOKEN_TTL_MS) || 30 * 60 * 1000,   // 30 minutes to complete form
    RETENTION_EXPIRED_MS: Number(process.env.OTP_RETENTION_EXPIRED_MS) || 24 * 60 * 60 * 1000, // Clean expired unused after 24h
    RETENTION_CONSUMED_MS: Number(process.env.OTP_RETENTION_CONSUMED_MS) || 30 * 24 * 60 * 60 * 1000 // Clean consumed after 30d
  };
}

let cachedHmacSecret = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

/**
 * Loads or generates a persistent high-entropy server-only HMAC key.
 * In production, set OTP_HMAC_SECRET in environment variables.
 */
function getHmacSecret() {
  if (process.env.OTP_HMAC_SECRET && process.env.OTP_HMAC_SECRET.length >= 16) {
    return process.env.OTP_HMAC_SECRET;
  }
  if (cachedHmacSecret) return cachedHmacSecret;
  ensureDataDir();
  if (fs.existsSync(OTP_SECRET_FILE)) {
    const existing = fs.readFileSync(OTP_SECRET_FILE, 'utf8').trim();
    if (existing.length >= 32) {
      cachedHmacSecret = existing;
      return cachedHmacSecret;
    }
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(OTP_SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Read-only filesystem fallback (e.g. serverless without OTP_HMAC_SECRET)
  }
  cachedHmacSecret = generated;
  return cachedHmacSecret;
}

function hmacSha256(value) {
  return crypto.createHmac('sha256', getHmacSecret()).update(String(value)).digest('hex');
}

function timingSafeHexEqual(hexA, hexB) {
  if (!hexA || !hexB || typeof hexA !== 'string' || typeof hexB !== 'string') return false;
  if (hexA.length !== hexB.length) return false;
  try {
    const bufA = Buffer.from(hexA, 'hex');
    const bufB = Buffer.from(hexB, 'hex');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function hashIdentifier(value) {
  return hmacSha256(`id:${String(value || 'unknown').trim()}`);
}

function readChallenges() {
  ensureDataDir();
  if (!fs.existsSync(OTP_CHALLENGES_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(OTP_CHALLENGES_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Automatically expires unused challenges and purges stale records per retention policy.
 */
export function pruneChallenges(challenges, nowMs = Date.now()) {
  const cfg = getOtpConfig();
  const kept = [];

  for (const ch of challenges) {
    if (!ch || !ch.id) continue;
    const expiresMs = new Date(ch.expiresAt).getTime();
    const createdMs = new Date(ch.createdAt).getTime();
    const tokenExpiresMs = ch.verificationTokenExpiresAt ? new Date(ch.verificationTokenExpiresAt).getTime() : 0;

    // Auto-expire pending OTP challenges past TTL
    if (ch.status === 'pending' && !Number.isNaN(expiresMs) && nowMs > expiresMs) {
      ch.status = 'expired';
      ch.updatedAt = new Date(nowMs).toISOString();
    }

    // Auto-expire unused verification tokens past TTL
    if (ch.verificationTokenStatus === 'active' && tokenExpiresMs && nowMs > tokenExpiresMs) {
      ch.verificationTokenStatus = 'expired';
      ch.updatedAt = new Date(nowMs).toISOString();
    }

    // Retention policy
    if (ch.verificationTokenStatus === 'consumed') {
      if (!Number.isNaN(createdMs) && nowMs - createdMs > cfg.RETENTION_CONSUMED_MS) continue;
    } else if (['expired', 'superseded', 'locked', 'failed_delivery'].includes(ch.status)) {
      if (!Number.isNaN(createdMs) && nowMs - createdMs > cfg.RETENTION_EXPIRED_MS) continue;
    }

    kept.push(ch);
  }

  return kept.slice(0, 5000);
}

/**
 * Checks whether the current IP / session exhibits elevated activity warranting CAPTCHA.
 */
export function shouldRequireCaptcha({ ip = 'unknown', sessionId = '' } = {}, nowMs = Date.now()) {
  const cfg = getOtpConfig();
  const challenges = readChallenges();
  const ipHash = hashIdentifier(ip);
  const recentIpRequests = challenges.filter((c) => {
    const t = new Date(c.createdAt).getTime();
    return c.ipHash === ipHash && !Number.isNaN(t) && nowMs - t < cfg.IP_WINDOW_MS;
  });

  if (recentIpRequests.length >= cfg.CAPTCHA_TRIGGER_IP_COUNT) {
    return true;
  }

  const recentLockedOrFailed = recentIpRequests.filter((c) => c.status === 'locked' || (c.attemptCount || 0) >= 3);
  if (recentLockedOrFailed.length >= 1) {
    return true;
  }

  if (sessionId) {
    const sessHash = hashIdentifier(sessionId);
    const recentSessionReqs = challenges.filter((c) => {
      const t = new Date(c.createdAt).getTime();
      return c.sessionHash === sessHash && !Number.isNaN(t) && nowMs - t < cfg.SESSION_WINDOW_MS;
    });
    if (recentSessionReqs.length >= 3) {
      return true;
    }
  }

  return false;
}

/**
 * Issues a new 6-digit OTP challenge for an email address.
 * Enforces:
 * - Resend cooldown (60s)
 * - Per-email rate limit (3 / 15 min)
 * - Per-IP rate limit (configurable, default 10 / 15 min)
 * - Per-session rate limit (configurable, default 6 / 15 min)
 * - Invalidates any prior pending/verified-unconsumed challenges for the same email
 *
 * Returns { ok, otpCode (FOR EMAIL DISPATCH ONLY — NEVER RETURN TO CLIENT), challengeId, expiresAt, resendAfterSeconds }
 */
function normalizeFormType(formType) {
  const clean = String(formType || 'access_request')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return clean || 'access_request';
}

export async function createEmailOtpChallenge({
  email,
  ip = 'unknown',
  sessionId = '',
  formType = 'access_request',
  isResend = false,
  nowMs = Date.now()
}) {
  const cfg = getOtpConfig();
  const normalizedEmail = normalizeEmail(email);
  const normalizedFormType = normalizeFormType(formType);
  const ipHash = hashIdentifier(ip);
  const sessionHash = sessionId ? hashIdentifier(sessionId) : null;

  let challenges = pruneChallenges(readChallenges(), nowMs);

  // 1. Check 60s resend cooldown for this email (ignore failed_delivery challenges)
  const latestForEmail = challenges.find(
    (c) => c.normalizedEmail === normalizedEmail && c.status !== 'failed_delivery'
  );
  if (latestForEmail) {
    const elapsedMs = nowMs - new Date(latestForEmail.createdAt).getTime();
    if (elapsedMs < cfg.RESEND_COOLDOWN_MS) {
      const retryAfter = Math.ceil((cfg.RESEND_COOLDOWN_MS - elapsedMs) / 1000);
      return {
        ok: false,
        status: 429,
        code: 'RESEND_COOLDOWN',
        retryAfter,
        message: `Please wait ${retryAfter} seconds before requesting a new verification code.`
      };
    }
  }

  // 2. Check max 3 OTP requests per email within 15 minutes
  const emailRecent = challenges.filter((c) => {
    const t = new Date(c.createdAt).getTime();
    return (
      c.normalizedEmail === normalizedEmail &&
      c.status !== 'failed_delivery' &&
      !Number.isNaN(t) &&
      nowMs - t < cfg.EMAIL_WINDOW_MS
    );
  });
  if (emailRecent.length >= cfg.EMAIL_MAX_REQUESTS) {
    const oldestInWindow = Math.min(...emailRecent.map((c) => new Date(c.createdAt).getTime()));
    const retryAfter = Math.max(1, Math.ceil((oldestInWindow + cfg.EMAIL_WINDOW_MS - nowMs) / 1000));
    return {
      ok: false,
      status: 429,
      code: 'EMAIL_RATE_LIMITED',
      retryAfter,
      message: 'Too many attempts. Please try again later.'
    };
  }

  // 3. Check IP-based rate limit
  const ipRecent = challenges.filter((c) => {
    const t = new Date(c.createdAt).getTime();
    return c.ipHash === ipHash && c.status !== 'failed_delivery' && !Number.isNaN(t) && nowMs - t < cfg.IP_WINDOW_MS;
  });
  if (ipRecent.length >= cfg.IP_MAX_REQUESTS) {
    return {
      ok: false,
      status: 429,
      code: 'IP_RATE_LIMITED',
      retryAfter: 300,
      message: 'Too many attempts. Please try again later.'
    };
  }

  // 4. Check session-based rate limit
  if (sessionHash) {
    const sessionRecent = challenges.filter((c) => {
      const t = new Date(c.createdAt).getTime();
      return (
        c.sessionHash === sessionHash &&
        c.status !== 'failed_delivery' &&
        !Number.isNaN(t) &&
        nowMs - t < cfg.SESSION_WINDOW_MS
      );
    });
    if (sessionRecent.length >= cfg.SESSION_MAX_REQUESTS) {
      return {
        ok: false,
        status: 429,
        code: 'SESSION_RATE_LIMITED',
        retryAfter: 300,
        message: 'Too many attempts. Please try again later.'
      };
    }
  }

  // 5. Invalidate all previous active/unconsumed challenges for this email
  const nowIso = new Date(nowMs).toISOString();
  let priorResendCount = 0;
  for (const c of challenges) {
    if (c.normalizedEmail === normalizedEmail) {
      if (c.status === 'pending') {
        c.status = 'superseded';
        c.updatedAt = nowIso;
      }
      if (c.verificationTokenStatus === 'active') {
        c.verificationTokenStatus = 'revoked';
        c.updatedAt = nowIso;
      }
      if (nowMs - new Date(c.createdAt).getTime() < cfg.EMAIL_WINDOW_MS && c.status !== 'failed_delivery') {
        priorResendCount += 1;
      }
    }
  }

  // 6. Generate cryptographically secure 6-digit OTP
  const otpCode = String(crypto.randomInt(100000, 1000000));
  const challengeId = `OTP-${nowMs}-${crypto.randomBytes(6).toString('hex')}`;
  const otpHash = hmacSha256(`otp:${challengeId}:${normalizedEmail}:${otpCode}`);
  const expiresAt = new Date(nowMs + cfg.OTP_TTL_MS).toISOString();

  const record = {
    id: challengeId,
    email: normalizedEmail,
    normalizedEmail,
    formType: normalizedFormType,
    sessionHash,
    ipHash,
    otpHash,
    status: 'pending',
    attemptCount: 0,
    maxAttempts: cfg.MAX_VERIFY_ATTEMPTS,
    resendCount: isResend ? priorResendCount : Math.max(0, priorResendCount),
    verificationTokenHash: null,
    verificationTokenStatus: 'none',
    verificationTokenExpiresAt: null,
    verifiedAt: null,
    consumedAt: null,
    submissionId: null,
    expiresAt,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  challenges.unshift(record);
  await writeAtomicJson(OTP_CHALLENGES_FILE, challenges);

  return {
    ok: true,
    otpCode, // INTERNAL ONLY — caller dispatches via email and discards
    challengeId,
    email: normalizedEmail,
    formType: normalizedFormType,
    expiresAt,
    expiresInSeconds: Math.round(cfg.OTP_TTL_MS / 1000),
    resendCooldownSeconds: Math.round(cfg.RESEND_COOLDOWN_MS / 1000),
    remainingRequestsInWindow: Math.max(0, cfg.EMAIL_MAX_REQUESTS - (emailRecent.length + 1))
  };
}

/**
 * Marks a challenge as failed_delivery if the email provider rejected dispatch,
 * so the user is not penalized by cooldown/rate-limit for an email provider outage.
 */
export async function markChallengeDeliveryFailed(challengeId) {
  const challenges = readChallenges();
  const idx = challenges.findIndex((c) => c.id === challengeId);
  if (idx === -1) return;
  challenges[idx].status = 'failed_delivery';
  challenges[idx].updatedAt = new Date().toISOString();
  await writeAtomicJson(OTP_CHALLENGES_FILE, challenges);
}

/**
 * Verifies a 6-digit OTP submitted by the user.
 * Enforces:
 * - Active pending challenge lookup (matching email and optional challengeId)
 * - Expiration (5 minutes)
 * - Max 5 incorrect attempts per challenge
 * - Constant-time HMAC comparison
 * - Single-use OTP (transitions status to 'verified', prevents reuse)
 * - Issues a cryptographically random short-lived verificationToken bound to email + session
 */
export async function verifyEmailOtp({
  email,
  otp,
  challengeId = '',
  sessionId = '',
  nowMs = Date.now()
}) {
  const cfg = getOtpConfig();
  const normalizedEmail = normalizeEmail(email);
  const cleanOtp = String(otp || '').replace(/\s+/g, '');

  if (!/^\d{6}$/.test(cleanOtp)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_OTP_FORMAT',
      message: 'Incorrect verification code. Please try again.'
    };
  }

  const challenges = pruneChallenges(readChallenges(), nowMs);

  // Locate the target challenge (prefer explicit challengeId, else latest non-superseded for email)
  let target = challengeId
    ? challenges.find((c) => c.id === challengeId && c.normalizedEmail === normalizedEmail)
    : challenges.find((c) => c.normalizedEmail === normalizedEmail && c.status !== 'failed_delivery');

  if (!target) {
    return {
      ok: false,
      status: 400,
      code: 'CHALLENGE_NOT_FOUND',
      message: 'Your verification code has expired. Please request a new code.'
    };
  }

  if (target.status === 'verified') {
    return {
      ok: false,
      status: 400,
      code: 'OTP_ALREADY_USED',
      message: 'This verification code has already been used. Please request a new code if needed.'
    };
  }

  if (target.status === 'superseded') {
    return {
      ok: false,
      status: 400,
      code: 'OTP_SUPERSEDED',
      message: 'This verification code is no longer valid. Please use the latest code sent to your email.'
    };
  }

  if (target.status === 'locked' || target.attemptCount >= (target.maxAttempts || cfg.MAX_VERIFY_ATTEMPTS)) {
    target.status = 'locked';
    target.updatedAt = new Date(nowMs).toISOString();
    await writeAtomicJson(OTP_CHALLENGES_FILE, challenges);
    return {
      ok: false,
      status: 429,
      code: 'MAX_ATTEMPTS_EXCEEDED',
      message: 'Too many attempts. Please try again later.'
    };
  }

  if (target.status === 'expired' || nowMs > new Date(target.expiresAt).getTime()) {
    target.status = 'expired';
    target.updatedAt = new Date(nowMs).toISOString();
    await writeAtomicJson(OTP_CHALLENGES_FILE, challenges);
    return {
      ok: false,
      status: 400,
      code: 'OTP_EXPIRED',
      message: 'Your verification code has expired.'
    };
  }

  // Constant-time HMAC comparison
  const candidateHash = hmacSha256(`otp:${target.id}:${normalizedEmail}:${cleanOtp}`);
  const isMatch = timingSafeHexEqual(candidateHash, target.otpHash);

  if (!isMatch) {
    target.attemptCount = (target.attemptCount || 0) + 1;
    target.updatedAt = new Date(nowMs).toISOString();
    const maxAttempts = target.maxAttempts || cfg.MAX_VERIFY_ATTEMPTS;
    const attemptsRemaining = Math.max(0, maxAttempts - target.attemptCount);
    if (attemptsRemaining === 0) {
      target.status = 'locked';
    }
    await writeAtomicJson(OTP_CHALLENGES_FILE, challenges);

    return {
      ok: false,
      status: attemptsRemaining === 0 ? 429 : 400,
      code: attemptsRemaining === 0 ? 'MAX_ATTEMPTS_EXCEEDED' : 'INCORRECT_OTP',
      attemptsRemaining,
      message:
        attemptsRemaining === 0
          ? 'Too many attempts. Please try again later.'
          : 'Incorrect verification code. Please try again.'
    };
  }

  // Verification succeeded! Issue short-lived verification token bound to email + session
  const verificationToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hmacSha256(`vtok:${verificationToken}`);
  const nowIso = new Date(nowMs).toISOString();
  const tokenExpiresAt = new Date(nowMs + cfg.TOKEN_TTL_MS).toISOString();

  target.status = 'verified';
  target.verifiedAt = nowIso;
  target.verificationTokenHash = tokenHash;
  target.verificationTokenStatus = 'active';
  target.verificationTokenExpiresAt = tokenExpiresAt;
  if (sessionId && !target.sessionHash) {
    target.sessionHash = hashIdentifier(sessionId);
  }
  target.updatedAt = nowIso;

  await writeAtomicJson(OTP_CHALLENGES_FILE, challenges);

  return {
    ok: true,
    challengeId: target.id,
    email: normalizedEmail,
    verifiedAt: nowIso,
    verificationToken,
    tokenExpiresAt,
    message: 'Email verified successfully.'
  };
}

/**
 * Checks verification status for a given email + verificationToken (or challengeId).
 * Never exposes OTP hashes or raw token hashes.
 */
export function getVerificationStatus({ email, verificationToken = '', sessionId = '', formType = '', nowMs = Date.now() }) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !verificationToken) {
    return { verified: false, status: 'unverified' };
  }

  const challenges = pruneChallenges(readChallenges(), nowMs);
  const tokenHash = hmacSha256(`vtok:${String(verificationToken).trim()}`);

  const match = challenges.find(
    (c) =>
      c.normalizedEmail === normalizedEmail &&
      c.verificationTokenHash &&
      timingSafeHexEqual(c.verificationTokenHash, tokenHash)
  );

  if (!match) {
    return { verified: false, status: 'invalid' };
  }

  if (match.sessionHash) {
    if (!sessionId || !timingSafeHexEqual(match.sessionHash, hashIdentifier(sessionId))) {
      return { verified: false, status: 'session_mismatch' };
    }
  }

  if (formType && match.formType && normalizeFormType(formType) !== match.formType) {
    return { verified: false, status: 'form_type_mismatch' };
  }

  if (match.verificationTokenStatus === 'consumed') {
    return { verified: false, status: 'consumed' };
  }

  if (
    match.verificationTokenStatus !== 'active' ||
    !match.verificationTokenExpiresAt ||
    nowMs > new Date(match.verificationTokenExpiresAt).getTime()
  ) {
    return { verified: false, status: 'expired' };
  }

  return {
    verified: true,
    status: 'verified',
    challengeId: match.id,
    email: match.normalizedEmail,
    verifiedAt: match.verifiedAt,
    tokenExpiresAt: match.verificationTokenExpiresAt
  };
}

/**
 * Independently validates a verification token on final Free Trial submission
 * WITHOUT consuming it yet (paired with consumeVerificationToken).
 */
export function validateVerificationTokenForSubmission({
  email,
  verificationToken,
  sessionId = '',
  formType = '',
  nowMs = Date.now()
}) {
  const normalizedEmail = normalizeEmail(email);
  if (!verificationToken || typeof verificationToken !== 'string') {
    return {
      valid: false,
      code: 'VERIFICATION_REQUIRED',
      message: 'Please verify your email address before submitting.'
    };
  }

  const challenges = pruneChallenges(readChallenges(), nowMs);
  const tokenHash = hmacSha256(`vtok:${verificationToken.trim()}`);

  const match = challenges.find(
    (c) => c.verificationTokenHash && timingSafeHexEqual(c.verificationTokenHash, tokenHash)
  );

  if (!match) {
    return {
      valid: false,
      code: 'INVALID_VERIFICATION_TOKEN',
      message: 'Email verification is invalid or missing. Please verify your email address before submitting.'
    };
  }

  if (match.normalizedEmail !== normalizedEmail) {
    return {
      valid: false,
      code: 'EMAIL_MISMATCH',
      message: 'The submitted email address does not match the verified email. Please verify your updated email address.'
    };
  }

  if (match.sessionHash) {
    if (!sessionId || !timingSafeHexEqual(match.sessionHash, hashIdentifier(sessionId))) {
      return {
        valid: false,
        code: 'SESSION_MISMATCH',
        message: 'Your verification session has changed. Please verify your email address again.'
      };
    }
  }

  if (formType && match.formType && normalizeFormType(formType) !== match.formType) {
    return {
      valid: false,
      code: 'FORM_TYPE_MISMATCH',
      message: 'This email verification was issued for a different form. Please verify your email on this form.'
    };
  }

  if (match.verificationTokenStatus === 'consumed') {
    return {
      valid: false,
      code: 'TOKEN_ALREADY_USED',
      message: 'This email verification has already been used for a submission. Please verify your email again.'
    };
  }

  if (
    match.status !== 'verified' ||
    match.verificationTokenStatus !== 'active' ||
    !match.verificationTokenExpiresAt ||
    nowMs > new Date(match.verificationTokenExpiresAt).getTime()
  ) {
    return {
      valid: false,
      code: 'TOKEN_EXPIRED',
      message: 'Your email verification has expired. Please request a new verification code.'
    };
  }

  return {
    valid: true,
    challengeId: match.id,
    email: match.normalizedEmail,
    verifiedAt: match.verifiedAt
  };
}

// In-process mutex to prevent concurrent race conditions when consuming the same verification token
let consumeLock = Promise.resolve();

/**
 * Atomically validates and consumes the verification token when a Free Trial submission is stored.
 * Guarantees a verification token can NEVER be reused, even under concurrent requests.
 */
export function consumeVerificationToken({
  email,
  verificationToken,
  sessionId = '',
  formType = '',
  submissionId = null,
  nowMs = Date.now()
}) {
  const task = consumeLock.then(async () => {
    const normalizedEmail = normalizeEmail(email);
    if (!verificationToken || typeof verificationToken !== 'string') {
      return {
        ok: false,
        code: 'VERIFICATION_REQUIRED',
        message: 'Please verify your email address before submitting.'
      };
    }

    const challenges = pruneChallenges(readChallenges(), nowMs);
    const tokenHash = hmacSha256(`vtok:${verificationToken.trim()}`);

    const idx = challenges.findIndex(
      (c) => c.verificationTokenHash && timingSafeHexEqual(c.verificationTokenHash, tokenHash)
    );

    if (idx === -1) {
      return {
        ok: false,
        code: 'INVALID_VERIFICATION_TOKEN',
        message: 'Please verify your email address before submitting.'
      };
    }

    const match = challenges[idx];

    if (match.normalizedEmail !== normalizedEmail) {
      return {
        ok: false,
        code: 'EMAIL_MISMATCH',
        message: 'The submitted email address does not match the verified email. Please verify your email again.'
      };
    }

    if (match.sessionHash) {
      if (!sessionId || !timingSafeHexEqual(match.sessionHash, hashIdentifier(sessionId))) {
        return {
          ok: false,
          code: 'SESSION_MISMATCH',
          message: 'Your verification session has changed. Please verify your email address again.'
        };
      }
    }

    if (formType && match.formType && normalizeFormType(formType) !== match.formType) {
      return {
        ok: false,
        code: 'FORM_TYPE_MISMATCH',
        message: 'This email verification was issued for a different form. Please verify your email on this form.'
      };
    }

    if (match.verificationTokenStatus === 'consumed') {
      return {
        ok: false,
        code: 'TOKEN_ALREADY_USED',
        message: 'This email verification has already been used. Please verify your email again.'
      };
    }

    if (
      match.status !== 'verified' ||
      match.verificationTokenStatus !== 'active' ||
      !match.verificationTokenExpiresAt ||
      nowMs > new Date(match.verificationTokenExpiresAt).getTime()
    ) {
      return {
        ok: false,
        code: 'TOKEN_EXPIRED',
        message: 'Your email verification has expired. Please request a new verification code.'
      };
    }

    const nowIso = new Date(nowMs).toISOString();
    match.verificationTokenStatus = 'consumed';
    match.consumedAt = nowIso;
    match.submissionId = submissionId;
    match.updatedAt = nowIso;

    await writeAtomicJson(OTP_CHALLENGES_FILE, challenges);

    return {
      ok: true,
      challengeId: match.id,
      email: match.normalizedEmail,
      verifiedAt: match.verifiedAt,
      consumedAt: nowIso
    };
  });

  consumeLock = task.catch(() => {});
  return task;
}

/**
 * Releases a consumed token back to active ONLY if downstream persistence threw an error.
 */
export async function rollbackConsumedToken(challengeId) {
  if (!challengeId) return;
  const challenges = readChallenges();
  const idx = challenges.findIndex((c) => c.id === challengeId);
  if (idx === -1) return;
  if (challenges[idx].verificationTokenStatus === 'consumed' && !challenges[idx].submissionId) {
    challenges[idx].verificationTokenStatus = 'active';
    challenges[idx].consumedAt = null;
    challenges[idx].updatedAt = new Date().toISOString();
    await writeAtomicJson(OTP_CHALLENGES_FILE, challenges);
  }
}

/**
 * Attaches the saved Free Trial submission ID to a consumed challenge record.
 */
export async function linkSubmissionToChallenge(challengeId, submissionId) {
  if (!challengeId || !submissionId) return;
  const challenges = readChallenges();
  const idx = challenges.findIndex((c) => c.id === challengeId);
  if (idx === -1) return;
  challenges[idx].submissionId = submissionId;
  challenges[idx].updatedAt = new Date().toISOString();
  await writeAtomicJson(OTP_CHALLENGES_FILE, challenges);
}

/**
 * Runs retention cleanup on demand.
 */
export async function cleanupExpiredOtpChallenges(nowMs = Date.now()) {
  const before = readChallenges();
  const after = pruneChallenges(before, nowMs);
  if (after.length !== before.length) {
    await writeAtomicJson(OTP_CHALLENGES_FILE, after);
  }
  return { before: before.length, after: after.length, removed: Math.max(0, before.length - after.length) };
}
