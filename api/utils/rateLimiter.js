/**
 * Way2Better Shared, Proxy-Aware Rate Limiter & Temporary Block Manager
 *
 * Features:
 * - Trusted reverse proxy IP resolution (prevents spoofed X-Forwarded-For bypasses)
 * - Persistent shared sliding-window store across IP, email, session, and global scopes
 * - Configurable per-action limits (OTP send/verify, form submissions, auth, public API)
 * - Risk-based temporary blocking (auto-expiring; never permanently blocks shared college/corporate IPs)
 * - Super Admin visibility & management of temporary blocks
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { writeAtomicJson } from './security.js';

const DATA_DIR = path.resolve(process.cwd(), 'Institutions Recruitment/data');
const RATE_LIMIT_FILE = path.join(DATA_DIR, 'security_rate_limits.json');
const TEMP_BLOCKS_FILE = path.join(DATA_DIR, 'security_temp_blocks.json');

// Default configurable limits per action
export function getRateLimitPolicy(action = 'default') {
  const policies = {
    otp_send: {
      emailWindowMs: Number(process.env.RL_OTP_EMAIL_WINDOW_MS) || 15 * 60 * 1000,
      emailMax: Number(process.env.RL_OTP_EMAIL_MAX) || 3,
      ipWindowMs: Number(process.env.RL_OTP_IP_WINDOW_MS) || 15 * 60 * 1000,
      ipMax: Number(process.env.RL_OTP_IP_MAX) || 10,
      sessionWindowMs: Number(process.env.RL_OTP_SESSION_WINDOW_MS) || 15 * 60 * 1000,
      sessionMax: Number(process.env.RL_OTP_SESSION_MAX) || 6,
      globalWindowMs: 60 * 1000,
      globalMax: Number(process.env.RL_OTP_GLOBAL_MAX_PER_MIN) || 120
    },
    otp_verify: {
      emailWindowMs: 15 * 60 * 1000,
      emailMax: 15,
      ipWindowMs: 15 * 60 * 1000,
      ipMax: Number(process.env.RL_OTP_VERIFY_IP_MAX) || 25,
      sessionWindowMs: 15 * 60 * 1000,
      sessionMax: 15,
      globalWindowMs: 60 * 1000,
      globalMax: 200
    },
    form_submission: {
      // Max 3 successful enquiry submissions per email per hour (Phase 7)
      emailWindowMs: Number(process.env.RL_FORM_EMAIL_WINDOW_MS) || 60 * 60 * 1000,
      emailMax: Number(process.env.RL_FORM_EMAIL_MAX) || 3,
      ipWindowMs: Number(process.env.RL_FORM_IP_WINDOW_MS) || 15 * 60 * 1000,
      ipMax: Number(process.env.RL_FORM_IP_MAX) || 10,
      sessionWindowMs: Number(process.env.RL_FORM_SESSION_WINDOW_MS) || 15 * 60 * 1000,
      sessionMax: Number(process.env.RL_FORM_SESSION_MAX) || 5,
      globalWindowMs: 60 * 1000,
      globalMax: Number(process.env.RL_FORM_GLOBAL_MAX_PER_MIN) || 100
    },
    newsletter: {
      emailWindowMs: 60 * 60 * 1000,
      emailMax: 3,
      ipWindowMs: 15 * 60 * 1000,
      ipMax: 10,
      sessionWindowMs: 15 * 60 * 1000,
      sessionMax: 5,
      globalWindowMs: 60 * 1000,
      globalMax: 100
    },
    auth: {
      emailWindowMs: 15 * 60 * 1000,
      emailMax: Number(process.env.RL_AUTH_EMAIL_MAX) || 8,
      ipWindowMs: 15 * 60 * 1000,
      ipMax: Number(process.env.RL_AUTH_IP_MAX) || 15,
      sessionWindowMs: 15 * 60 * 1000,
      sessionMax: 10,
      globalWindowMs: 60 * 1000,
      globalMax: 150
    },
    report_email: {
      emailWindowMs: 60 * 60 * 1000,
      emailMax: 3,
      ipWindowMs: 15 * 60 * 1000,
      ipMax: 10,
      sessionWindowMs: 15 * 60 * 1000,
      sessionMax: 5,
      globalWindowMs: 60 * 1000,
      globalMax: 100
    },
    default: {
      emailWindowMs: 60 * 60 * 1000,
      emailMax: 5,
      ipWindowMs: 15 * 60 * 1000,
      ipMax: 20,
      sessionWindowMs: 15 * 60 * 1000,
      sessionMax: 10,
      globalWindowMs: 60 * 1000,
      globalMax: 200
    }
  };
  return policies[action] || policies.default;
}

function hashKey(prefix, val) {
  const secret = process.env.OTP_HMAC_SECRET || 'w2b-rl-salt';
  return `${prefix}:${crypto.createHmac('sha256', secret).update(String(val || '')).digest('hex').slice(0, 24)}`;
}

/**
 * Extracts the real client IP while accounting for trusted reverse proxies
 * and preventing spoofed X-Forwarded-For headers from bypassing IP limits.
 */
export function getTrustedClientIp(req) {
  const headers = req?.headers || {};

  // 1. Cloudflare edge header (set by Cloudflare proxy, cannot be spoofed behind CF)
  if (process.env.TRUST_CLOUDFLARE_PROXY === 'true' && headers['cf-connecting-ip']) {
    return String(headers['cf-connecting-ip']).trim();
  }

  // 2. Vercel edge header (set by Vercel edge network)
  if (headers['x-vercel-forwarded-for']) {
    return String(headers['x-vercel-forwarded-for']).split(',')[0].trim();
  }

  // 3. Trusted proxy hop count for X-Forwarded-For (default 1: pick rightmost client hop added by trusted proxy)
  const xff = headers['x-forwarded-for'];
  const trustedHops = Math.max(0, Number(process.env.TRUSTED_PROXY_HOPS ?? 1));
  if (xff && trustedHops > 0) {
    const parts = String(xff)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      // Rightmost-N prevents client-prepended spoofed IPs from bypassing rate limits
      const idx = Math.max(0, parts.length - trustedHops);
      return parts[idx];
    }
  }

  if (headers['x-real-ip'] && trustedHops > 0) {
    return String(headers['x-real-ip']).trim();
  }

  return String(req?.socket?.remoteAddress || req?.connection?.remoteAddress || '127.0.0.1').trim();
}

// Shared store backed by JSON file (and in-memory cache for fast reads)
let memoryBuckets = null;
let memoryBlocks = null;

function readBuckets() {
  if (memoryBuckets) return memoryBuckets;
  try {
    if (fs.existsSync(RATE_LIMIT_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(RATE_LIMIT_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        memoryBuckets = parsed;
        return memoryBuckets;
      }
    }
  } catch {
    // fallback
  }
  memoryBuckets = {};
  return memoryBuckets;
}

function saveBuckets(buckets) {
  memoryBuckets = buckets;
  writeAtomicJson(RATE_LIMIT_FILE, buckets).catch(() => {});
}

function readBlocks() {
  if (memoryBlocks) return memoryBlocks;
  try {
    if (fs.existsSync(TEMP_BLOCKS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TEMP_BLOCKS_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        memoryBlocks = parsed;
        return memoryBlocks;
      }
    }
  } catch {
    // fallback
  }
  memoryBlocks = [];
  return memoryBlocks;
}

async function saveBlocks(blocks) {
  memoryBlocks = blocks;
  try {
    await writeAtomicJson(TEMP_BLOCKS_FILE, blocks);
  } catch {
    // Serverless read-only FS fallback
  }
}

/**
 * Checks if IP, email, or session is currently under a temporary risk-based block.
 * Temporary blocks always have an expiry so shared institutional/corporate IPs are never permanently locked out.
 */
export function checkTemporaryBlock({ ip = '', email = '', sessionId = '' } = {}, nowMs = Date.now()) {
  const blocks = readBlocks();
  const active = blocks.filter((b) => b && b.status === 'active' && new Date(b.expiresAt).getTime() > nowMs);

  const ipHash = ip ? hashKey('ip', ip) : null;
  const emailNorm = email ? String(email).trim().toLowerCase() : null;
  const sessHash = sessionId ? hashKey('sess', sessionId) : null;

  for (const block of active) {
    if (
      (block.targetType === 'ip' && ipHash && block.targetHash === ipHash) ||
      (block.targetType === 'email' && emailNorm && block.targetValue === emailNorm) ||
      (block.targetType === 'session' && sessHash && block.targetHash === sessHash)
    ) {
      const retryAfter = Math.max(1, Math.ceil((new Date(block.expiresAt).getTime() - nowMs) / 1000));
      return {
        blocked: true,
        blockId: block.id,
        reason: block.reason || 'Suspicious automated activity detected',
        expiresAt: block.expiresAt,
        retryAfter
      };
    }
  }

  return { blocked: false };
}

export async function addTemporaryBlock({
  targetType,
  targetValue,
  reason = 'Automated abuse detected',
  durationMinutes = 30,
  createdBy = 'system'
}) {
  if (!['ip', 'email', 'session'].includes(targetType) || !targetValue) {
    throw new Error('Invalid temporary block target');
  }
  // Cap duration at 24h for IPs so shared institutional networks are never permanently blocked
  const maxMins = targetType === 'ip' ? 24 * 60 : 7 * 24 * 60;
  const safeDuration = Math.min(Math.max(1, Number(durationMinutes) || 30), maxMins);
  const nowMs = Date.now();
  const blocks = readBlocks().filter((b) => b && new Date(b.expiresAt).getTime() > nowMs);

  const normalizedVal = String(targetValue).trim().toLowerCase();
  const targetHash = hashKey(targetType === 'session' ? 'sess' : targetType, normalizedVal);
  const maskedDisplay =
    targetType === 'email'
      ? normalizedVal
      : targetType === 'ip'
        ? normalizedVal.replace(/(\d+\.\d+)\.\d+\.\d+/, '$1.x.x')
        : `${normalizedVal.slice(0, 8)}...`;

  const record = {
    id: `BLK-${nowMs}-${crypto.randomBytes(4).toString('hex')}`,
    targetType,
    targetHash,
    targetValue: targetType === 'email' ? normalizedVal : undefined,
    maskedTarget: maskedDisplay,
    reason: String(reason).slice(0, 240),
    status: 'active',
    createdBy,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + safeDuration * 60 * 1000).toISOString()
  };

  blocks.unshift(record);
  await saveBlocks(blocks.slice(0, 500));
  return record;
}

export async function removeTemporaryBlock(blockId, removedBy = 'super_admin') {
  const blocks = readBlocks();
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx === -1) return null;
  blocks[idx].status = 'lifted';
  blocks[idx].liftedBy = removedBy;
  blocks[idx].liftedAt = new Date().toISOString();
  await saveBlocks(blocks);
  return blocks[idx];
}

export function listTemporaryBlocks(nowMs = Date.now()) {
  const blocks = readBlocks();
  return blocks.map((b) => ({
    id: b.id,
    targetType: b.targetType,
    maskedTarget: b.maskedTarget || b.targetValue || 'redacted',
    reason: b.reason,
    status: b.status === 'active' && new Date(b.expiresAt).getTime() <= nowMs ? 'expired' : b.status,
    createdBy: b.createdBy,
    createdAt: b.createdAt,
    expiresAt: b.expiresAt,
    liftedBy: b.liftedBy || null,
    liftedAt: b.liftedAt || null
  }));
}

/**
 * Checks sliding-window rate limits across IP, email, session, and global buckets.
 */
export function checkAdvancedRateLimit(
  { action = 'default', ip = '127.0.0.1', email = '', sessionId = '' } = {},
  nowMs = Date.now()
) {
  // 1. Check active temporary blocks first
  const blockCheck = checkTemporaryBlock({ ip, email, sessionId }, nowMs);
  if (blockCheck.blocked) {
    return {
      allowed: false,
      scope: 'temporary_block',
      code: 'TEMPORARILY_BLOCKED',
      retryAfter: blockCheck.retryAfter,
      message: 'Submissions from this session are temporarily paused due to unusual activity. Please try again later.'
    };
  }

  const policy = getRateLimitPolicy(action);
  const buckets = readBuckets();

  const checkBucket = (key, windowMs, max, scope, msg) => {
    const arr = (buckets[key] || []).filter((ts) => nowMs - ts < windowMs);
    buckets[key] = arr;
    if (arr.length >= max) {
      const oldest = Math.min(...arr);
      const retryAfter = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      return { allowed: false, scope, code: 'RATE_LIMITED', retryAfter, message: msg };
    }
    return null;
  };

  // Global protection
  const globalFail = checkBucket(
    `global:${action}`,
    policy.globalWindowMs,
    policy.globalMax,
    'global',
    'Service is experiencing high traffic. Please try again in a minute.'
  );
  if (globalFail) return globalFail;

  // Email scope
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (normalizedEmail) {
    const emailFail = checkBucket(
      `${action}:${hashKey('email', normalizedEmail)}`,
      policy.emailWindowMs,
      policy.emailMax,
      'email',
      'Too many submissions for this email address. Please try again later.'
    );
    if (emailFail) return emailFail;
  }

  // Session scope
  const cleanSession = String(sessionId || '').trim();
  if (cleanSession) {
    const sessFail = checkBucket(
      `${action}:${hashKey('sess', cleanSession)}`,
      policy.sessionWindowMs,
      policy.sessionMax,
      'session',
      'Too many attempts in this session. Please wait a few minutes and try again.'
    );
    if (sessFail) return sessFail;
  }

  // IP scope
  const cleanIp = String(ip || 'unknown').trim();
  const ipFail = checkBucket(
    `${action}:${hashKey('ip', cleanIp)}`,
    policy.ipWindowMs,
    policy.ipMax,
    'ip',
    'Too many requests from your network. Please wait a few minutes and try again.'
  );
  if (ipFail) return ipFail;

  return { allowed: true };
}

/**
 * Records a hit in the sliding-window rate-limit store.
 */
export function recordAdvancedRateLimitHit(
  { action = 'default', ip = '127.0.0.1', email = '', sessionId = '' } = {},
  nowMs = Date.now()
) {
  const policy = getRateLimitPolicy(action);
  const buckets = readBuckets();

  const pushHit = (key, windowMs) => {
    const arr = (buckets[key] || []).filter((ts) => nowMs - ts < windowMs);
    arr.push(nowMs);
    buckets[key] = arr;
  };

  pushHit(`global:${action}`, policy.globalWindowMs);
  if (email) {
    pushHit(`${action}:${hashKey('email', String(email).trim().toLowerCase())}`, policy.emailWindowMs);
  }
  if (sessionId) {
    pushHit(`${action}:${hashKey('sess', String(sessionId).trim())}`, policy.sessionWindowMs);
  }
  if (ip) {
    pushHit(`${action}:${hashKey('ip', String(ip).trim())}`, policy.ipWindowMs);
  }

  // Prune empty buckets occasionally
  const keys = Object.keys(buckets);
  if (keys.length > 2000) {
    for (const k of keys) {
      if (!Array.isArray(buckets[k]) || buckets[k].length === 0) {
        delete buckets[k];
      }
    }
  }

  saveBuckets(buckets);
}

/**
 * Resets in-memory rate-limit & block caches (for automated unit tests).
 */
export function _resetRateLimiterForTests() {
  memoryBuckets = {};
  memoryBlocks = [];
}
