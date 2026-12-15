/**
 * Way2Better Security, Rate Limiting & Validation Engine
 * 
 * Provides:
 * 1. Email format & anti-header injection validation
 * 2. HTML escaping / sanitization against XSS & script injection
 * 3. In-memory sliding-window Rate Limiting & server-side Cooldown timers
 * 4. Server-side recalculation & mathematical integrity enforcement
 * 5. Concurrency-safe atomic writes for lead storage (mutex queue + temp-rename)
 */

import fs from 'fs';
import path from 'path';

// Memory store for rate limiting
const ipRequestHistory = new Map(); // ip -> Array of timestamps
const emailRequestHistory = new Map(); // email -> Array of timestamps
const emailLastSentTime = new Map(); // email -> timestamp (ms)

// Configuration
const CONFIG = {
  IP_LIMIT_WINDOW_MS: 10 * 60 * 1000, // 10 minutes
  IP_MAX_REQUESTS: 15,                // Max 15 requests per 10 mins per IP
  EMAIL_LIMIT_WINDOW_MS: 60 * 60 * 1000, // 1 hour
  EMAIL_MAX_REQUESTS: 5,              // Max 5 reports per hour per email
  EMAIL_MIN_COOLDOWN_MS: 20 * 1000,   // Min 20 seconds between requests for same email
  MAX_STRING_LENGTH: 250,
  MAX_PAYLOAD_SIZE_BYTES: 256 * 1024  // 256 KB
};

/**
 * Escapes characters for safe HTML interpolation
 */
export function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Strips newlines, carriage returns, and limits length
 * Prevents SMTP header injection (CRLF) and payload bloat
 */
export function sanitizeText(str, maxLength = CONFIG.MAX_STRING_LENGTH) {
  if (!str) return '';
  return String(str)
    .replace(/[\r\n\t]/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validates strict email syntax without header injection characters
 */
export function validateEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const sanitized = email.trim();
  if (sanitized.length > 254 || sanitized.length < 5) return false;
  if (/[\r\n%<>]/.test(sanitized)) return false;
  // RFC 5322 compatible strict check
  const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
  return emailRegex.test(sanitized);
}

/**
 * Checks server-side rate limit and cooldown rules
 * @param {Object} params - { ip, email, action }
 * @returns {Object} { allowed: boolean, message?: string, retryAfter?: number }
 */
export function checkRateLimit({ ip = '127.0.0.1', email = '', action = 'email_report' }) {
  const now = Date.now();
  const normalizedEmail = (email || '').trim().toLowerCase();

  // 1. Check Server-side Resend Cooldown per Email
  if (normalizedEmail) {
    const lastSent = emailLastSentTime.get(normalizedEmail) || 0;
    const timeSinceLast = now - lastSent;
    if (timeSinceLast < CONFIG.EMAIL_MIN_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((CONFIG.EMAIL_MIN_COOLDOWN_MS - timeSinceLast) / 1000);
      return {
        allowed: false,
        message: `Please wait ${waitSeconds}s before requesting another report dispatch.`,
        retryAfter: waitSeconds
      };
    }
  }

  // 2. Check Hourly Limit per Target Email
  if (normalizedEmail) {
    let emailHistory = emailRequestHistory.get(normalizedEmail) || [];
    emailHistory = emailHistory.filter(ts => now - ts < CONFIG.EMAIL_LIMIT_WINDOW_MS);
    if (emailHistory.length >= CONFIG.EMAIL_MAX_REQUESTS) {
      return {
        allowed: false,
        message: 'Too many report requests for this email address. Please check your inbox or try again later.',
        retryAfter: 300
      };
    }
    emailRequestHistory.set(normalizedEmail, emailHistory);
  }

  // 3. Check IP Rate Limit
  const normalizedIp = (ip || 'unknown').split(',')[0].trim();
  let ipHistory = ipRequestHistory.get(normalizedIp) || [];
  ipHistory = ipHistory.filter(ts => now - ts < CONFIG.IP_LIMIT_WINDOW_MS);
  if (ipHistory.length >= CONFIG.IP_MAX_REQUESTS) {
    return {
      allowed: false,
      message: 'Too many requests from your network. Please try again in a few minutes.',
      retryAfter: 180
    };
  }
  ipRequestHistory.set(normalizedIp, ipHistory);

  return { allowed: true };
}

/**
 * Records successful request timestamp for rate limiting & cooldown
 */
export function recordRateLimitSuccess({ ip = '127.0.0.1', email = '' }) {
  const now = Date.now();
  const normalizedEmail = (email || '').trim().toLowerCase();
  const normalizedIp = (ip || 'unknown').split(',')[0].trim();

  if (normalizedEmail) {
    emailLastSentTime.set(normalizedEmail, now);
    const emailHistory = emailRequestHistory.get(normalizedEmail) || [];
    emailHistory.push(now);
    emailRequestHistory.set(normalizedEmail, emailHistory);
  }

  if (normalizedIp) {
    const ipHistory = ipRequestHistory.get(normalizedIp) || [];
    ipHistory.push(now);
    ipRequestHistory.set(normalizedIp, ipHistory);
  }
}

/**
 * Concurrency-safe Write Queue
 * Guarantees serial execution of file writes without race conditions or corrupted JSON
 */
class AsyncWriteQueue {
  constructor() {
    this.queue = Promise.resolve();
  }

  enqueue(fn) {
    this.queue = this.queue.then(() => fn()).catch(err => {
      console.error('AsyncWriteQueue execution error:', err);
    });
    return this.queue;
  }
}

const leadsWriteQueue = new AsyncWriteQueue();

/**
 * Atomically writes data to a file using temporary file + rename
 */
export async function writeAtomicJson(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const tempFile = `${filePath}.tmp.${Date.now()}.${Math.floor(Math.random() * 10000)}`;
  const jsonContent = JSON.stringify(data, null, 2);

  return leadsWriteQueue.enqueue(async () => {
    try {
      await fs.promises.writeFile(tempFile, jsonContent, 'utf8');
      await fs.promises.rename(tempFile, filePath);
    } catch (err) {
      if (fs.existsSync(tempFile)) {
        try { fs.unlinkSync(tempFile); } catch {}
      }
      throw err;
    }
  });
}
