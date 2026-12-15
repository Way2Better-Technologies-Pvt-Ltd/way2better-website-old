/**
 * Way2Better Cloudflare Turnstile & Bot Verification Service
 *
 * Server-side validation of Cloudflare Turnstile tokens with:
 * - Secret key read exclusively from server environment variables (never exposed to frontend)
 * - Hostname & action verification where applicable
 * - Single-use replay prevention (HMAC-hashed token cache with TTL)
 * - Safe dependency injection hook for deterministic automated tests
 */

import crypto from 'crypto';
import https from 'https';
import fs from 'fs';
import path from 'path';
import { writeAtomicJson } from './security.js';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const DATA_DIR = path.resolve(process.cwd(), 'Institutions Recruitment/data');
const USED_TOKENS_FILE = path.join(DATA_DIR, 'turnstile_used_tokens.json');
const REPLAY_TTL_MS = 10 * 60 * 1000; // 10 minutes (Turnstile tokens expire after 5m)

// In-memory replay cache backed by disk persistence
const usedTokenCache = new Map();
let cacheLoaded = false;

function getReplaySecret() {
  return process.env.OTP_HMAC_SECRET || process.env.TURNSTILE_SECRET_KEY || 'w2b-turnstile-replay-salt';
}

function hashToken(token) {
  return crypto.createHmac('sha256', getReplaySecret()).update(String(token || '')).digest('hex');
}

function loadUsedTokens() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    if (!fs.existsSync(USED_TOKENS_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(USED_TOKENS_FILE, 'utf8'));
    const now = Date.now();
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item?.h && Number(item.exp) > now) {
          usedTokenCache.set(item.h, Number(item.exp));
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

async function persistUsedTokens() {
  const now = Date.now();
  const entries = [];
  for (const [h, exp] of usedTokenCache.entries()) {
    if (exp > now) {
      entries.push({ h, exp });
    } else {
      usedTokenCache.delete(h);
    }
  }
  try {
    await writeAtomicJson(USED_TOKENS_FILE, entries.slice(-2000));
  } catch {
    // Serverless read-only FS fallback
  }
}

export function isTurnstileConfigured() {
  return Boolean(process.env.TURNSTILE_SECRET_KEY && String(process.env.TURNSTILE_SECRET_KEY).trim().length > 0);
}

export function isTurnstileEnforced() {
  if (process.env.TURNSTILE_ENFORCE === 'false') return false;
  if (process.env.TURNSTILE_ENFORCE === 'true') return true;
  return isTurnstileConfigured();
}

export function getPublicTurnstileConfig() {
  const siteKey = String(
    process.env.TURNSTILE_SITE_KEY || process.env.VITE_TURNSTILE_SITE_KEY || ''
  ).trim();
  return {
    enabled: isTurnstileEnforced(),
    siteKey: siteKey || null
  };
}

function getAllowedHostnames() {
  const raw = String(
    process.env.TURNSTILE_EXPECTED_HOSTNAMES ||
      'way2better.com,www.way2better.com,app.way2better.com,localhost,127.0.0.1'
  );
  return new Set(
    raw
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean)
  );
}

function postSiteverify({ secret, response, remoteip }) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({ secret, response, remoteip: remoteip || undefined });
    const req = https.request(
      SITEVERIFY_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        },
        timeout: 8000
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(data || '{}'));
          } catch {
            reject(new Error('Invalid Turnstile verification response'));
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Turnstile verification timeout'));
    });
    req.write(payload);
    req.end();
  });
}

/**
 * Verifies a Cloudflare Turnstile token on the backend.
 * Rejects missing, invalid, expired, mismatched hostname/action, or reused tokens.
 */
export async function verifyTurnstileToken({
  token,
  ip = '',
  expectedAction = '',
  customVerifier = null
} = {}) {
  const enforced = isTurnstileEnforced() || typeof customVerifier === 'function';
  if (!enforced) {
    return {
      valid: true,
      skipped: true,
      code: 'TURNSTILE_NOT_CONFIGURED'
    };
  }

  const cleanToken = String(token || '').trim();
  if (!cleanToken || cleanToken.length < 10 || cleanToken.length > 4096) {
    return {
      valid: false,
      code: 'TURNSTILE_MISSING',
      message: 'Please complete the security verification check before continuing.'
    };
  }

  loadUsedTokens();
  const tokenHash = hashToken(cleanToken);
  const now = Date.now();
  const existingExp = usedTokenCache.get(tokenHash);
  if (existingExp && existingExp > now) {
    return {
      valid: false,
      code: 'TURNSTILE_TOKEN_REUSED',
      message: 'This security verification token has already been used. Please refresh and try again.'
    };
  }

  let verifyRes;
  try {
    if (typeof customVerifier === 'function') {
      const primaryExpectedAction = Array.isArray(expectedAction) ? expectedAction[0] || '' : expectedAction;
      verifyRes = await customVerifier({ token: cleanToken, ip, expectedAction: primaryExpectedAction });
    } else {
      const secret = String(process.env.TURNSTILE_SECRET_KEY || '').trim();
      if (!secret) {
        return {
          valid: false,
          code: 'TURNSTILE_MISCONFIGURED',
          message: 'Bot verification service is temporarily unavailable. Please try again later.'
        };
      }
      verifyRes = await postSiteverify({ secret, response: cleanToken, remoteip: ip });
    }
  } catch (err) {
    console.error('Turnstile verification error:', err?.message || err);
    return {
      valid: false,
      code: 'TURNSTILE_UNAVAILABLE',
      message: 'Unable to verify security check right now. Please try again.'
    };
  }

  if (!verifyRes || verifyRes.success !== true) {
    const errorCodes = Array.isArray(verifyRes?.['error-codes']) ? verifyRes['error-codes'] : [];
    const isExpired = errorCodes.includes('timeout-or-duplicate');
    return {
      valid: false,
      code: isExpired ? 'TURNSTILE_EXPIRED' : 'TURNSTILE_INVALID',
      errorCodes,
      message: isExpired
        ? 'Security verification expired or was already used. Please complete it again.'
        : 'Security verification failed. Please complete the check and try again.'
    };
  }

  // Verify expected hostname when returned by Turnstile
  if (verifyRes.hostname) {
    const allowedHosts = getAllowedHostnames();
    const returnedHost = String(verifyRes.hostname).trim().toLowerCase();
    // Allow Cloudflare's official test hostname only in non-production
    const isTestHost = returnedHost === 'example.com' && process.env.NODE_ENV !== 'production';
    if (!isTestHost && allowedHosts.size > 0 && !allowedHosts.has(returnedHost)) {
      return {
        valid: false,
        code: 'TURNSTILE_HOSTNAME_MISMATCH',
        message: 'Security verification hostname mismatch. Please reload the page and try again.'
      };
    }
  }

  // Verify expected action when both expectedAction and response action are present
  if (expectedAction && verifyRes.action) {
    const returnedAction = String(verifyRes.action).trim().toLowerCase();
    const allowedActions = (Array.isArray(expectedAction) ? expectedAction : [expectedAction])
      .map((a) => String(a || '').trim().toLowerCase())
      .filter(Boolean);
    if (allowedActions.length > 0 && !allowedActions.includes(returnedAction)) {
      return {
        valid: false,
        code: 'TURNSTILE_ACTION_MISMATCH',
        message: 'Security verification action mismatch. Please reload the page and try again.'
      };
    }
  }

  // Record token hash as consumed to prevent replay attacks
  usedTokenCache.set(tokenHash, now + REPLAY_TTL_MS);
  persistUsedTokens().catch(() => {});

  return {
    valid: true,
    hostname: verifyRes.hostname || null,
    action: verifyRes.action || null,
    challengeTs: verifyRes.challenge_ts || null
  };
}

/**
 * Clears in-memory replay cache (intended for automated tests only).
 */
export function _resetTurnstileReplayCacheForTests() {
  usedTokenCache.clear();
  cacheLoaded = true;
}
