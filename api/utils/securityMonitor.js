/**
 * Way2Better Security Event Telemetry, Quarantine Queue & Email Idempotency Store
 *
 * Supports Phase 10 (Super Admin Spam & Security Monitoring) and Phase 11 (Email Notification Protection):
 * - Logs security events without ever storing OTP values, verification tokens, or secret keys
 * - Stores quarantined suspicious submissions for Super Admin review & approval
 * - Enforces idempotent email notification delivery per submission
 * - Applies automatic data retention pruning (default 90 days)
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { writeAtomicJson } from './security.js';
import { listTemporaryBlocks } from './rateLimiter.js';

const DATA_DIR = path.resolve(process.cwd(), 'Institutions Recruitment/data');
const SECURITY_EVENTS_FILE = path.join(DATA_DIR, 'security_events.json');
const QUARANTINE_FILE = path.join(DATA_DIR, 'quarantined_submissions.json');
const EMAIL_IDEMPOTENCY_FILE = path.join(DATA_DIR, 'email_idempotency_keys.json');

const RETENTION_MS = (Number(process.env.SECURITY_LOG_RETENTION_DAYS) || 90) * 24 * 60 * 60 * 1000;
const MAX_EVENTS = 5000;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonArr(filePath) {
  ensureDir();
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function maskIp(ip) {
  const clean = String(ip || '').trim();
  if (!clean) return 'unknown';
  if (clean.includes('.')) {
    const parts = clean.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.x.x`;
  }
  if (clean.includes(':')) {
    return `${clean.split(':').slice(0, 3).join(':')}:xxxx`;
  }
  return 'masked';
}

function maskEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  const [local, domain] = clean.split('@');
  if (!local || !domain) return '';
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

/**
 * Records a redacted security telemetry event.
 * Never logs OTP codes, verification tokens, passwords, or secret keys.
 */
export async function recordSecurityEvent({
  eventType,
  formSource = 'unknown',
  riskScore = 0,
  disposition = 'info',
  reasons = [],
  email = '',
  ip = '',
  sessionId = '',
  metadata = {}
} = {}) {
  try {
    const now = Date.now();
    const events = readJsonArr(SECURITY_EVENTS_FILE).filter(
      (e) => e && now - new Date(e.timestamp).getTime() < RETENTION_MS
    );

    // Explicitly strip any sensitive keys from metadata
    const safeMeta = {};
    for (const [k, v] of Object.entries(metadata || {})) {
      if (/otp|token|secret|password|hash|key/i.test(k)) continue;
      safeMeta[k] = typeof v === 'string' ? v.slice(0, 200) : v;
    }

    const record = {
      id: `SEC-${now}-${crypto.randomBytes(4).toString('hex')}`,
      eventType: String(eventType || 'submission_attempt'),
      formSource: String(formSource || 'unknown'),
      riskScore: Math.min(100, Math.max(0, Number(riskScore) || 0)),
      disposition: String(disposition || 'info'),
      reasons: Array.isArray(reasons) ? reasons.slice(0, 10) : [],
      maskedEmail: maskEmail(email),
      maskedIp: maskIp(ip),
      sessionPrefix: sessionId ? String(sessionId).slice(0, 10) : '',
      metadata: safeMeta,
      timestamp: new Date(now).toISOString()
    };

    events.unshift(record);
    await writeAtomicJson(SECURITY_EVENTS_FILE, events.slice(0, MAX_EVENTS));
    return record;
  } catch {
    return null;
  }
}

/**
 * Adds a suspicious submission to the quarantine queue for Super Admin review.
 * Does NOT trigger normal administrative enquiry emails until approved.
 */
export async function saveQuarantinedSubmission({
  formSource,
  payload,
  riskScore,
  reasons = [],
  email = '',
  fullName = '',
  phone = '',
  message = '',
  ip = '',
  emailVerified = false
}) {
  const now = Date.now();
  const queue = readJsonArr(QUARANTINE_FILE);

  // Strip sensitive fields from stored payload
  const sanitizedPayload = {};
  for (const [k, v] of Object.entries(payload || {})) {
    if (/otp|token|secret|password|captcha|turnstile|honeypot|website_hp/i.test(k)) continue;
    sanitizedPayload[k] = typeof v === 'string' ? v.slice(0, 1500) : v;
  }

  const record = {
    id: `QRN-${now}-${crypto.randomBytes(4).toString('hex')}`,
    formSource: String(formSource || 'contact'),
    status: 'quarantined', // quarantined | approved | rejected
    fullName: String(fullName || '').slice(0, 120),
    email: String(email || '').trim().toLowerCase(),
    phone: String(phone || '').slice(0, 30),
    message: String(message || '').slice(0, 1500),
    emailVerified: Boolean(emailVerified),
    riskScore: Math.min(100, Math.max(0, Number(riskScore) || 0)),
    reasons: Array.isArray(reasons) ? reasons : [],
    maskedIp: maskIp(ip),
    payload: sanitizedPayload,
    createdAt: new Date(now).toISOString(),
    reviewedBy: null,
    reviewedAt: null,
    reviewNotes: ''
  };

  queue.unshift(record);
  await writeAtomicJson(QUARANTINE_FILE, queue.slice(0, 1000));
  return record;
}

export function listQuarantinedSubmissions({ status = 'all', formSource = 'all', search = '' } = {}) {
  let items = readJsonArr(QUARANTINE_FILE);
  if (status && status !== 'all') {
    items = items.filter((i) => i.status === status);
  }
  if (formSource && formSource !== 'all') {
    items = items.filter((i) => i.formSource === formSource);
  }
  if (search) {
    const q = String(search).trim().toLowerCase();
    items = items.filter(
      (i) =>
        String(i.fullName || '').toLowerCase().includes(q) ||
        String(i.email || '').toLowerCase().includes(q) ||
        String(i.message || '').toLowerCase().includes(q) ||
        String(i.formSource || '').toLowerCase().includes(q)
    );
  }
  return items;
}

export function getQuarantinedSubmissionById(id) {
  return readJsonArr(QUARANTINE_FILE).find((i) => i.id === id) || null;
}

export async function updateQuarantinedSubmissionStatus(id, { status, reviewedBy = 'super_admin', reviewNotes = '', promotedEntityId = null }) {
  const queue = readJsonArr(QUARANTINE_FILE);
  const idx = queue.findIndex((i) => i.id === id);
  if (idx === -1) return null;
  queue[idx].status = status;
  queue[idx].reviewedBy = reviewedBy;
  queue[idx].reviewedAt = new Date().toISOString();
  queue[idx].reviewNotes = String(reviewNotes || '').slice(0, 500);
  if (promotedEntityId) {
    queue[idx].promotedEntityId = promotedEntityId;
  }
  await writeAtomicJson(QUARANTINE_FILE, queue);
  return queue[idx];
}

/**
 * Computes full Super Admin Spam & Security Monitoring dashboard metrics & logs.
 */
export function getSecurityMonitoringOverview({ limit = 50, eventType = 'all', formSource = 'all' } = {}) {
  const events = readJsonArr(SECURITY_EVENTS_FILE);
  const quarantine = readJsonArr(QUARANTINE_FILE);
  const tempBlocks = listTemporaryBlocks();

  const metrics = {
    totalAttempts: 0,
    verifiedEnquiries: 0,
    blockedBots: 0,
    suspiciousQuarantined: 0,
    rejectedSpam: 0,
    failedOtpAttempts: 0,
    rateLimitViolations: 0,
    duplicateSubmissions: 0,
    pendingQuarantineReview: quarantine.filter((q) => q.status === 'quarantined').length,
    activeTempBlocks: tempBlocks.filter((b) => b.status === 'active').length
  };

  const byFormSource = {};

  for (const ev of events) {
    const src = ev.formSource || 'unknown';
    if (!byFormSource[src]) {
      byFormSource[src] = { total: 0, verified: 0, quarantined: 0, blocked: 0 };
    }

    switch (ev.eventType) {
      case 'verified_enquiry':
        metrics.totalAttempts += 1;
        metrics.verifiedEnquiries += 1;
        byFormSource[src].total += 1;
        byFormSource[src].verified += 1;
        break;
      case 'blocked_bot':
      case 'turnstile_failed':
      case 'honeypot_triggered':
        metrics.totalAttempts += 1;
        metrics.blockedBots += 1;
        byFormSource[src].total += 1;
        byFormSource[src].blocked += 1;
        break;
      case 'quarantined_suspicious':
        metrics.totalAttempts += 1;
        metrics.suspiciousQuarantined += 1;
        byFormSource[src].total += 1;
        byFormSource[src].quarantined += 1;
        break;
      case 'rejected_spam':
        metrics.totalAttempts += 1;
        metrics.rejectedSpam += 1;
        byFormSource[src].total += 1;
        byFormSource[src].blocked += 1;
        break;
      case 'failed_otp':
        metrics.failedOtpAttempts += 1;
        break;
      case 'rate_limit_violation':
        metrics.totalAttempts += 1;
        metrics.rateLimitViolations += 1;
        byFormSource[src].total += 1;
        byFormSource[src].blocked += 1;
        break;
      case 'duplicate_submission':
        metrics.totalAttempts += 1;
        metrics.duplicateSubmissions += 1;
        byFormSource[src].total += 1;
        byFormSource[src].blocked += 1;
        break;
      default:
        metrics.totalAttempts += 1;
        byFormSource[src].total += 1;
        break;
    }
  }

  let filteredEvents = events;
  if (eventType && eventType !== 'all') {
    filteredEvents = filteredEvents.filter((e) => e.eventType === eventType);
  }
  if (formSource && formSource !== 'all') {
    filteredEvents = filteredEvents.filter((e) => e.formSource === formSource);
  }

  return {
    metrics,
    byFormSource,
    recentEvents: filteredEvents.slice(0, Math.min(200, Math.max(1, Number(limit) || 50))),
    quarantinedItems: quarantine.slice(0, 100),
    temporaryBlocks: tempBlocks.slice(0, 100)
  };
}

/* ============================================================================
 * EMAIL NOTIFICATION IDEMPOTENCY GUARD (Phase 11)
 * ============================================================================ */

const inMemoryEmailKeys = new Map();

/**
 * Ensures an email notification for a given idempotencyKey is dispatched at most once.
 * Returns { acquired: true } on first call, { acquired: false } on duplicate calls.
 */
export async function acquireEmailIdempotencyKey(idempotencyKey, ttlMs = 24 * 60 * 60 * 1000) {
  const cleanKey = String(idempotencyKey || '').trim();
  if (!cleanKey) return { acquired: true };

  const now = Date.now();
  const existingMem = inMemoryEmailKeys.get(cleanKey);
  if (existingMem && existingMem > now) {
    return { acquired: false };
  }

  const stored = readJsonArr(EMAIL_IDEMPOTENCY_FILE).filter((k) => k && Number(k.exp) > now);
  if (stored.some((k) => k.key === cleanKey)) {
    inMemoryEmailKeys.set(cleanKey, now + ttlMs);
    return { acquired: false };
  }

  const exp = now + ttlMs;
  inMemoryEmailKeys.set(cleanKey, exp);
  stored.unshift({ key: cleanKey, exp });
  try {
    await writeAtomicJson(EMAIL_IDEMPOTENCY_FILE, stored.slice(0, 3000));
  } catch {
    // Non-fatal on read-only FS
  }
  return { acquired: true };
}
