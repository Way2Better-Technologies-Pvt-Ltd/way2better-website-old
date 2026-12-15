/**
 * Way2Better Fake Email Detection, DNS MX Validation, Bot Protection & Content Moderation
 *
 * Enforces backend-authoritative validation for the Free Trial / Access Request flow:
 * 1. Disposable / temporary email domain blocking (including subdomains)
 * 2. DNS MX (with A/AAAA fallback per RFC 5321) domain mail-routing verification
 * 3. Honeypot & form-timing bot detection
 * 4. Adaptive signed math CAPTCHA challenge when suspicious activity is detected
 * 5. Input sanitization & XSS / HTML / SQL injection detection
 * 6. Abuse / spam / gibberish moderation scoring (flags for Super Admin review without over-blocking)
 * 7. Duplicate submission detection
 */

import crypto from 'crypto';
import dns from 'dns';
import { sanitizeText, validateEmail } from './security.js';

const dnsPromises = dns.promises;

// Well-known genuine personal email providers (always permitted for MX/disposable checks)
export const TRUSTED_PERSONAL_PROVIDERS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.co.uk',
  'ymail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'zoho.com',
  'zohomail.in',
  'rediffmail.com',
  'aol.com',
  'gmx.com',
  'fastmail.com'
]);

// Comprehensive list of known disposable / temporary / throwaway email domains
export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  '10minutemail.com',
  '10minutemail.net',
  '10minutemail.org',
  '10minmail.com',
  '20minutemail.com',
  '33mail.com',
  'anonaddy.com',
  'binkmail.com',
  'bobmail.info',
  'burnermail.io',
  'byom.de',
  'crazymailing.com',
  'deadaddress.com',
  'discard.email',
  'discardmail.com',
  'discardmail.de',
  'disposable.com',
  'disposableaddress.com',
  'disposableemailaddresses.com',
  'disposableinbox.com',
  'dispostable.com',
  'dodgeit.com',
  'dodgit.com',
  'dropmail.me',
  'dumpmail.de',
  'e4ward.com',
  'emaildrop.io',
  'emailfake.com',
  'emailondeck.com',
  'emailsensei.com',
  'emailtemporanea.com',
  'emailtemporar.ro',
  'emailwarden.com',
  'fakeinbox.com',
  'fakemail.fr',
  'fakemailgenerator.com',
  'fastacura.com',
  'filzmail.com',
  'fmail.co.uk',
  'garbagemail.org',
  'getairmail.com',
  'getnada.com',
  'getonemail.com',
  'ghosttexter.de',
  'girlsundertheinfluence.com',
  'gishpuppy.com',
  'grr.la',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'harakirimail.com',
  'hatespam.org',
  'hidemail.de',
  'ieh-mail.de',
  'inboxalias.com',
  'inboxbear.com',
  'inboxclean.com',
  'incognitomail.com',
  'incognitomail.org',
  'instant-mail.de',
  'jetable.com',
  'jetable.net',
  'jetable.org',
  'junk1e.com',
  'kasmail.com',
  'klzlk.com',
  'koszmail.pl',
  'kurzepost.de',
  'lifebyfood.com',
  'link2mail.net',
  'litedrop.com',
  'mail-temporaire.fr',
  'mail.tm',
  'mail.gw',
  'mailcatch.com',
  'maildrop.cc',
  'mailexpire.com',
  'mailforspam.com',
  'mailfreeonline.com',
  'mailguard.me',
  'mailimate.com',
  'mailin8r.com',
  'mailinater.com',
  'mailinator.com',
  'mailinator.net',
  'mailinator.org',
  'mailinator2.com',
  'mailincubator.com',
  'mailismagic.com',
  'mailme.ir',
  'mailme.lv',
  'mailmetrash.com',
  'mailmoat.com',
  'mailnesia.com',
  'mailnull.com',
  'mailsac.com',
  'mailscrap.com',
  'mailshell.com',
  'mailsiphon.com',
  'mailtemp.info',
  'mailtothis.com',
  'mailzilla.com',
  'meltmail.com',
  'mintemail.com',
  'moakt.com',
  'moakt.ws',
  'mohmal.com',
  'mt2014.com',
  'mt2015.com',
  'mytemp.email',
  'mytrashmail.com',
  'nada.email',
  'nada.ltd',
  'nepwk.com',
  'nervmich.net',
  'nervtmich.net',
  'nobulk.com',
  'noclickemail.com',
  'nogmailspam.info',
  'nomail.xl.cx',
  'nomail2me.com',
  'nospam.ze.tc',
  'nospam4.us',
  'nospamfor.us',
  'nowmymail.com',
  'objectmail.com',
  'obobbo.com',
  'oneoffemail.com',
  'onewaymail.com',
  'oopi.org',
  'ordinaryamerican.net',
  'otherinbox.com',
  'ourklips.com',
  'outlawspam.com',
  'ovpn.to',
  'owlpic.com',
  'pjjkp.com',
  'pokemail.net',
  'politikerclub.de',
  'poofy.org',
  'pookmail.com',
  'privy-mail.com',
  'proxymail.eu',
  'putthisinyourspamdatabase.com',
  'quickinbox.com',
  'rcpt.at',
  'recode.me',
  'recursor.net',
  'regbypass.com',
  'rhyta.com',
  'rppkn.com',
  'rtrtr.com',
  's0ny.net',
  'safe-mail.net',
  'safetymail.info',
  'sandelf.de',
  'saynotospams.com',
  'selfdestructingmail.com',
  'sendspamhere.com',
  'sharklasers.com',
  'shieldedmail.com',
  'shiftmail.com',
  'shitmail.me',
  'shortmail.net',
  'sibmail.com',
  'skeefmail.com',
  'slaskpost.se',
  'slopsbox.com',
  'smellfear.com',
  'snakemail.com',
  'sneakemail.com',
  'sofimail.com',
  'sofort-mail.de',
  'sogetthis.com',
  'soodonims.com',
  'spam.la',
  'spam4.me',
  'spamavert.com',
  'spambob.com',
  'spambob.net',
  'spambob.org',
  'spambog.com',
  'spambog.de',
  'spambog.ru',
  'spambox.us',
  'spamcannon.com',
  'spamcannon.net',
  'spamcero.com',
  'spamcorptastic.com',
  'spamcowboy.com',
  'spamday.com',
  'spamex.com',
  'spamfree24.org',
  'spamgourmet.com',
  'spamherelots.com',
  'spamhereplease.com',
  'spamhole.com',
  'spamify.com',
  'spaminator.de',
  'spamkill.info',
  'spaml.com',
  'spammotel.com',
  'spamobox.com',
  'spamspot.com',
  'spamthis.co.uk',
  'spamthisplease.com',
  'spamtrail.com',
  'supergreatmail.com',
  'supermailer.jp',
  'suremail.info',
  'teleworm.com',
  'teleworm.us',
  'temp-mail.io',
  'temp-mail.org',
  'temp-mail.ru',
  'tempail.com',
  'tempalias.com',
  'tempe-mail.com',
  'tempemail.biz',
  'tempemail.co.za',
  'tempemail.com',
  'tempemail.net',
  'tempinbox.co.uk',
  'tempinbox.com',
  'tempmail.com',
  'tempmail.de',
  'tempmail.eu',
  'tempmail.it',
  'tempmail.net',
  'tempmail.org',
  'tempmail2.com',
  'tempmailaddress.com',
  'tempmailer.com',
  'tempmailo.com',
  'tempomail.fr',
  'temporarily.de',
  'temporarioemail.com.br',
  'temporaryemail.net',
  'temporaryforwarding.com',
  'temporaryinbox.com',
  'temporarymailaddress.com',
  'tempthe.net',
  'thanksnospam.info',
  'thankyou2010.com',
  'thisisnotmyrealemail.com',
  'throwaway.email',
  'throwawayemailaddress.com',
  'tilien.com',
  'tmail.ws',
  'tmailinator.com',
  'tradermail.info',
  'trash-amil.com',
  'trash-mail.at',
  'trash-mail.com',
  'trash-mail.de',
  'trash2009.com',
  'trashemail.de',
  'trashmail.at',
  'trashmail.com',
  'trashmail.de',
  'trashmail.me',
  'trashmail.net',
  'trashmail.org',
  'trashymail.com',
  'trialmail.de',
  'trillianpro.com',
  'turual.com',
  'twinmail.de',
  'tyldd.com',
  'uggsrock.com',
  'upliftnow.com',
  'uplipht.com',
  'venompen.com',
  'veryrealemail.com',
  'viditag.com',
  'viewcastmedia.com',
  'webm4il.info',
  'wegwerfadresse.de',
  'wegwerfemail.com',
  'wegwerfemail.de',
  'wegwerfmail.de',
  'wegwerfmail.net',
  'wegwerfmail.org',
  'wh4f.org',
  'whyspam.me',
  'willselfdestruct.com',
  'winemaven.info',
  'wronghead.com',
  'wuzup.net',
  'wuzupmail.net',
  'wwwnew.eu',
  'xagloo.com',
  'xemaps.com',
  'xents.com',
  'xmaily.com',
  'xoxy.net',
  'yapped.net',
  'yep.it',
  'yogamaven.com',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'yuurok.com',
  'zehnminutenmail.de',
  'zippymail.info',
  'zoaxe.com',
  'zoemail.org'
]);

// Reserved / bogus domains that should never be accepted in production
const BLOCKED_FAKE_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'test.org',
  'invalid',
  'localhost',
  'localdomain',
  'fake.com',
  'asdf.com',
  'none.com',
  'noemail.com',
  'mail.invalid'
]);

// Cache MX lookups in memory (domain -> { valid, checkedAt, reason })
const mxCache = new Map();
const MX_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MX_LOOKUP_TIMEOUT_MS = 3000;

/**
 * Extract normalized lowercase domain from an email address.
 */
export function extractEmailDomain(email) {
  const clean = String(email || '').trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx === -1) return '';
  return clean.slice(atIdx + 1);
}

/**
 * Checks if an email domain (or any parent domain) is a known disposable / temporary provider.
 */
export function isDisposableEmailDomain(emailOrDomain) {
  const domain = emailOrDomain.includes('@')
    ? extractEmailDomain(emailOrDomain)
    : String(emailOrDomain || '').trim().toLowerCase();

  if (!domain) return true;

  // Support optional env-configured extra disposable domains
  const extraDomains = String(process.env.EXTRA_DISPOSABLE_EMAIL_DOMAINS || '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  const extraSet = extraDomains.length > 0 ? new Set(extraDomains) : null;

  const parts = domain.split('.');
  for (let i = 0; i <= parts.length - 2; i++) {
    const candidate = parts.slice(i).join('.');
    if (DISPOSABLE_EMAIL_DOMAINS.has(candidate)) return true;
    if (extraSet && extraSet.has(candidate)) return true;
  }

  return false;
}

/**
 * Checks if an email domain is a known bogus/reserved test domain (unless allowed in test mode).
 */
export function isBlockedFakeDomain(domain) {
  const clean = String(domain || '').trim().toLowerCase();
  if (!clean) return true;
  if (process.env.OTP_ALLOW_TEST_DOMAINS === 'true') return false;
  if (BLOCKED_FAKE_DOMAINS.has(clean)) return true;
  if (clean.endsWith('.invalid') || clean.endsWith('.localhost') || clean.endsWith('.local')) {
    return true;
  }
  return false;
}

/**
 * Validates that an email domain has valid mail-routing DNS records (MX, or A/AAAA fallback).
 */
export async function checkEmailDomainMx(emailOrDomain) {
  const domain = emailOrDomain.includes('@')
    ? extractEmailDomain(emailOrDomain)
    : String(emailOrDomain || '').trim().toLowerCase();

  if (!domain || !domain.includes('.')) {
    return { valid: false, reason: 'invalid_domain' };
  }

  // Known major personal providers are always routable
  if (TRUSTED_PERSONAL_PROVIDERS.has(domain)) {
    return { valid: true, reason: 'trusted_provider' };
  }

  // Allow skipping live DNS in isolated unit test environments if explicitly configured
  if (process.env.OTP_SKIP_MX_CHECK === 'true') {
    return { valid: true, reason: 'mx_check_skipped' };
  }

  const now = Date.now();
  const cached = mxCache.get(domain);
  if (cached && now - cached.checkedAt < MX_CACHE_TTL_MS) {
    return { valid: cached.valid, reason: cached.reason };
  }

  const withTimeout = (promise, ms) =>
    Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('DNS_TIMEOUT')), ms))
    ]);

  try {
    const mxRecords = await withTimeout(dnsPromises.resolveMx(domain), MX_LOOKUP_TIMEOUT_MS);
    if (Array.isArray(mxRecords) && mxRecords.length > 0 && mxRecords.some((r) => r.exchange && r.exchange !== '.')) {
      const result = { valid: true, reason: 'mx_found', checkedAt: now };
      mxCache.set(domain, result);
      return { valid: true, reason: 'mx_found' };
    }
    // Null MX (RFC 7505: exchange === '.') explicitly means domain does not accept email
    if (Array.isArray(mxRecords) && mxRecords.some((r) => r.exchange === '.')) {
      const result = { valid: false, reason: 'null_mx', checkedAt: now };
      mxCache.set(domain, result);
      return { valid: false, reason: 'null_mx' };
    }
  } catch (err) {
    const code = err?.code || err?.message;
    if (code === 'ENOTFOUND' || code === 'NXDOMAIN') {
      const result = { valid: false, reason: 'domain_not_found', checkedAt: now };
      mxCache.set(domain, result);
      return { valid: false, reason: 'domain_not_found' };
    }
    if (code === 'DNS_TIMEOUT' || code === 'ETIMEOUT' || code === 'EAI_AGAIN' || code === 'SERVFAIL') {
      // Transient DNS outage — do not falsely block legitimate institutional/corporate domains
      return { valid: true, reason: 'dns_transient_fallback' };
    }
    // ENODATA / ENOMX: fall through to RFC 5321 A/AAAA fallback check
  }

  try {
    const aRecords = await withTimeout(dnsPromises.resolve4(domain), MX_LOOKUP_TIMEOUT_MS);
    if (Array.isArray(aRecords) && aRecords.length > 0) {
      const result = { valid: true, reason: 'a_record_fallback', checkedAt: now };
      mxCache.set(domain, result);
      return { valid: true, reason: 'a_record_fallback' };
    }
  } catch (err) {
    const code = err?.code || err?.message;
    if (code === 'DNS_TIMEOUT' || code === 'ETIMEOUT' || code === 'EAI_AGAIN') {
      return { valid: true, reason: 'dns_transient_fallback' };
    }
  }

  const result = { valid: false, reason: 'no_mail_records', checkedAt: now };
  mxCache.set(domain, result);
  return { valid: false, reason: 'no_mail_records' };
}

/**
 * Full email eligibility check: format -> disposable -> fake/reserved -> MX record.
 */
export async function validateEmailEligibility(rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!validateEmail(email)) {
    return {
      valid: false,
      code: 'INVALID_FORMAT',
      message: 'Please enter a valid email address.'
    };
  }

  const domain = extractEmailDomain(email);

  if (isDisposableEmailDomain(domain)) {
    return {
      valid: false,
      code: 'DISPOSABLE_EMAIL',
      message: 'Temporary or disposable email addresses are not allowed. Please use a valid personal, institutional, or work email address.'
    };
  }

  if (isBlockedFakeDomain(domain)) {
    return {
      valid: false,
      code: 'INVALID_DOMAIN',
      message: 'Please enter a real, reachable email address.'
    };
  }

  const mx = await checkEmailDomainMx(domain);
  if (!mx.valid) {
    return {
      valid: false,
      code: 'UNROUTABLE_DOMAIN',
      message: 'This email domain cannot receive emails. Please check for typos or use another email address.'
    };
  }

  return {
    valid: true,
    email,
    domain,
    mxReason: mx.reason
  };
}

/* ============================================================================
 * ADAPTIVE SIGNED CAPTCHA (BOT PROTECTION FOR SUSPICIOUS ACTIVITY)
 * ============================================================================ */

const CAPTCHA_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getCaptchaSecret() {
  return process.env.OTP_HMAC_SECRET || process.env.CAPTCHA_SECRET || CAPTCHA_FALLBACK_SECRET;
}

/**
 * Generates a lightweight, accessible, server-signed arithmetic challenge
 * triggered automatically when suspicious activity is detected.
 */
export function createAdaptiveCaptchaChallenge(clientKey = 'anon') {
  const a = crypto.randomInt(2, 15);
  const b = crypto.randomInt(2, 12);
  const answer = String(a + b);
  const nonce = crypto.randomBytes(8).toString('hex');
  const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes
  const payload = `${nonce}:${expiresAt}:${clientKey}`;
  const sig = crypto
    .createHmac('sha256', getCaptchaSecret())
    .update(`${payload}:${answer}`)
    .digest('hex');

  return {
    question: `Security check: What is ${a} + ${b}?`,
    challengeToken: Buffer.from(`${payload}:${sig}`).toString('base64url'),
    expiresAt: new Date(expiresAt).toISOString()
  };
}

/**
 * Verifies the user's answer against the signed challenge token.
 */
export function verifyAdaptiveCaptchaChallenge(challengeToken, answer, clientKey = 'anon') {
  if (!challengeToken || answer === undefined || answer === null) {
    return { valid: false, message: 'Please complete the security verification check.' };
  }
  try {
    const decoded = Buffer.from(String(challengeToken), 'base64url').toString('utf8');
    const parts = decoded.split(':');
    if (parts.length !== 4) {
      return { valid: false, message: 'Invalid security challenge. Please refresh and try again.' };
    }
    const [nonce, expiresAtStr, tokenClientKey, providedSig] = parts;
    const expiresAt = Number(expiresAtStr);
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
      return { valid: false, message: 'Security challenge expired. Please solve the new check.' };
    }
    if (tokenClientKey !== clientKey) {
      return { valid: false, message: 'Security challenge mismatch. Please try again.' };
    }

    const cleanAnswer = String(answer).trim();
    const expectedSig = crypto
      .createHmac('sha256', getCaptchaSecret())
      .update(`${nonce}:${expiresAtStr}:${tokenClientKey}:${cleanAnswer}`)
      .digest('hex');

    const aBuf = Buffer.from(providedSig, 'hex');
    const bBuf = Buffer.from(expectedSig, 'hex');
    if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
      return { valid: false, message: 'Incorrect security check answer. Please try again.' };
    }
    return { valid: true };
  } catch {
    return { valid: false, message: 'Invalid security challenge.' };
  }
}

/* ============================================================================
 * CONTENT SANITIZATION, XSS/SQLI PROTECTION & SPAM MODERATION
 * ============================================================================ */

const XSS_PATTERNS = [
  /<\s*script\b/i,
  /<\s*iframe\b/i,
  /<\s*object\b/i,
  /<\s*embed\b/i,
  /<\s*svg\b[^>]*on\w+\s*=/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /on(?:load|error|click|mouseover|focus|blur|submit)\s*=/i,
  /document\.cookie/i,
  /window\.location/i
];

const SQLI_PATTERNS = [
  /(?:'|"|;)\s*(?:or|and)\s+['"]?\d+['"]?\s*=\s*['"]?\d+/i,
  /\bunion\s+(?:all\s+)?select\b/i,
  /;\s*(?:drop|delete|truncate|alter|insert|update)\s+(?:table|from|into)\b/i,
  /\b(?:exec|execute)\s+xp_/i,
  /--\s*$/m
];

const SPAM_LINK_PATTERNS = [
  /https?:\/\/[^\s]{4,}/gi,
  /\b(?:viagra|cialis|casino|betting|crypto\s*signals|free\s*bitcoin|loan\s*approved|click\s*here\s*now|seo\s*backlinks|buy\s*followers|earn\s*\$\d+)\b/i
];

const ABUSIVE_PATTERNS = [
  /\b(?:f+u+c+k+|s+h+i+t+|b+i+t+c+h+|a+s+s+h+o+l+e+|b+a+s+t+a+r+d+|c+u+n+t+|m+o+t+h+e+r+f+u+c+k|d+i+c+k+h+e+a+d+|s+c+a+m+m+e+r+s?|i+d+i+o+t+s?)\b/i
];

/**
 * Strips HTML tags and control characters from a text input safely.
 */
export function stripDangerousMarkup(input, maxLength = 1500) {
  if (!input) return '';
  return String(input)
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

/* ============================================================================
 * SERVER-VALIDATED FORM SESSION TOKENS (Phase 8)
 * ============================================================================ */

/**
 * Generates a server-signed form session token encoding sessionId, formType, and issuedAt.
 * Prevents bots from fabricating client-side formLoadedAt timestamps or replaying sessions.
 */
export function createFormSessionToken({ sessionId = '', formType = 'general', ip = 'unknown' } = {}) {
  const sid = String(sessionId || crypto.randomBytes(12).toString('hex')).slice(0, 128);
  const ftype = String(formType || 'general').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const issuedAt = Date.now();
  const nonce = crypto.randomBytes(6).toString('hex');
  const payload = `${sid}|${ftype}|${issuedAt}|${nonce}`;
  const sig = crypto.createHmac('sha256', getCaptchaSecret()).update(payload).digest('hex').slice(0, 32);
  return {
    sessionId: sid,
    formType: ftype,
    issuedAt,
    formSessionToken: Buffer.from(`${payload}|${sig}`).toString('base64url')
  };
}

/**
 * Verifies a server-signed form session token and computes genuine elapsed fill time.
 */
export function verifyFormSessionToken(token, { expectedFormType = '', sessionId = '' } = {}, nowMs = Date.now()) {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'missing_form_session_token', elapsedMs: null };
  }
  try {
    const decoded = Buffer.from(token.trim(), 'base64url').toString('utf8');
    const parts = decoded.split('|');
    if (parts.length !== 5) return { valid: false, reason: 'malformed_form_session_token', elapsedMs: null };
    const [sid, ftype, issuedAtStr, nonce, sig] = parts;
    const issuedAt = Number(issuedAtStr);
    if (!Number.isFinite(issuedAt)) return { valid: false, reason: 'invalid_timestamp', elapsedMs: null };

    const expectedSig = crypto
      .createHmac('sha256', getCaptchaSecret())
      .update(`${sid}|${ftype}|${issuedAtStr}|${nonce}`)
      .digest('hex')
      .slice(0, 32);

    const aBuf = Buffer.from(sig, 'utf8');
    const bBuf = Buffer.from(expectedSig, 'utf8');
    if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
      return { valid: false, reason: 'invalid_signature', elapsedMs: null };
    }

    const elapsedMs = nowMs - issuedAt;
    // Token valid for up to 4 hours
    if (elapsedMs < 0 || elapsedMs > 4 * 60 * 60 * 1000) {
      return { valid: false, reason: 'form_session_expired', elapsedMs };
    }

    if (expectedFormType && ftype !== 'general' && ftype !== String(expectedFormType).toLowerCase()) {
      return { valid: false, reason: 'form_type_mismatch', elapsedMs };
    }

    if (sessionId && sid !== String(sessionId).trim()) {
      return { valid: false, reason: 'session_mismatch', elapsedMs };
    }

    return { valid: true, sessionId: sid, formType: ftype, issuedAt, elapsedMs };
  } catch {
    return { valid: false, reason: 'invalid_form_session_token', elapsedMs: null };
  }
}

/* ============================================================================
 * INTELLIGENT NAME VALIDATION ENGINE (Phase 4)
 * ============================================================================ */

const KEYBOARD_WALK_PATTERNS = [
  /qwertyui|wertyuio|ertyuiop|asdfghjk|sdfghjkl|zxcvbnm/i,
  /qazwsx|wsxedc|edcrfv|1234567|0987654/i
];

function computeShannonEntropy(str) {
  if (!str) return 0;
  const freq = new Map();
  for (const ch of str) {
    freq.set(ch, (freq.get(ch) || 0) + 1);
  }
  let entropy = 0;
  const len = str.length;
  for (const count of freq.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/**
 * Detects abnormal mid-word mixed capitalization (e.g., "aBcDeFgHiJ", "xYzPqRsTuV")
 * while permitting genuine patterns like "McDonald", "MacArthur", "DeSilva", "O'Brien", "ALL CAPS", "Title Case".
 */
function hasAbnormalMixedCase(token) {
  if (!/^[A-Za-z]+$/.test(token) || token.length < 7) return false;
  if (token === token.toUpperCase() || token === token.toLowerCase()) return false;
  if (/^[A-Z][a-z]+$/.test(token)) return false;
  // Allow common legitimate prefixes: McX, MacX, DeX, LaX, LeX, DiX, VanX, VonX
  if (/^(?:Mc|Mac|De|Di|La|Le|Van|Von|El|Al)[A-Z][a-z]+$/.test(token)) return false;

  let transitions = 0;
  for (let i = 1; i < token.length; i++) {
    const prevUpper = token[i - 1] >= 'A' && token[i - 1] <= 'Z';
    const currUpper = token[i] >= 'A' && token[i] <= 'Z';
    if (prevUpper !== currUpper) transitions += 1;
  }
  return transitions >= 4;
}

/**
 * Multi-indicator intelligent person name validator (Phase 4).
 * Supports genuine Indian & international names, initials (R. K. Sharma), hyphens, apostrophes, and Unicode scripts.
 * Detects random-character bot names using multiple risk indicators rather than a single regex.
 */
export function validatePersonName(rawName) {
  const name = String(rawName || '').trim();
  const reasons = [];
  let riskScore = 0;

  // Hard rejections: empty, control chars, too short/long, HTML/URL/email in name
  if (!name) {
    return {
      valid: false,
      disposition: 'high_risk_spam',
      riskScore: 100,
      reasons: ['empty_name'],
      message: 'Please enter your full name.'
    };
  }
  if (/[\u0000-\u001F\u007F]/.test(name)) {
    return {
      valid: false,
      disposition: 'high_risk_spam',
      riskScore: 100,
      reasons: ['control_characters_in_name'],
      message: 'Please enter a valid name without control characters.'
    };
  }
  if (name.length < 2 || name.length > 100) {
    return {
      valid: false,
      disposition: name.length > 100 ? 'high_risk_spam' : 'genuine',
      riskScore: name.length > 100 ? 75 : 0,
      reasons: [name.length < 2 ? 'name_too_short' : 'name_too_long'],
      message: name.length < 2
        ? 'Please enter your full name (at least 2 characters).'
        : 'Name must be 100 characters or fewer.'
    };
  }
  if (/https?:\/\/|www\.|@[a-z0-9.-]+\.[a-z]{2,}/i.test(name)) {
    return {
      valid: false,
      disposition: 'high_risk_spam',
      riskScore: 85,
      reasons: ['url_or_email_in_name'],
      message: 'Please enter your name without links or email addresses.'
    };
  }
  if (/^\d[\d\s\-+().]*$/.test(name)) {
    return {
      valid: false,
      disposition: 'high_risk_spam',
      riskScore: 80,
      reasons: ['numeric_only_name'],
      message: 'Please enter a valid name using letters.'
    };
  }

  // Must contain at least two Unicode letters
  const unicodeLetters = name.match(/\p{L}/gu) || [];
  if (unicodeLetters.length < 2) {
    return {
      valid: false,
      disposition: 'high_risk_spam',
      riskScore: 75,
      reasons: ['insufficient_letters_in_name'],
      message: 'Please enter a valid full name.'
    };
  }

  // Reject excessive non-name punctuation/symbols (allow spaces, dots, hyphens, apostrophes, commas)
  const disallowedSymbols = name.match(/[^\p{L}\p{M}\s.'\-,]/gu) || [];
  if (disallowedSymbols.length >= 3) {
    riskScore += 40;
    reasons.push('excessive_symbols_in_name');
  }

  // Repeated character spam (e.g., "Aaaaaaaa", "xxxxxxxx")
  if (/(.)\1{4,}/i.test(name)) {
    riskScore += 70;
    reasons.push('repeated_characters_in_name');
  }

  // Keyboard walk patterns
  if (KEYBOARD_WALK_PATTERNS.some((rx) => rx.test(name))) {
    riskScore += 70;
    reasons.push('keyboard_walk_in_name');
  }

  // Analyze Latin-script tokens for bot-generated gibberish (do not penalize non-Latin scripts like Tamil/Hindi/CJK)
  const tokens = name.split(/[\s\-']+/).filter(Boolean);
  let gibberishTokenCount = 0;

  for (const rawTok of tokens) {
    const tok = rawTok.replace(/\.+$/g, '');
    if (!tok || tok.length <= 2) continue; // Allow initials like "R.", "K.", "S"
    if (!/^[A-Za-z]+$/.test(tok)) continue; // Non-Latin Unicode scripts are not scored with English vowel heuristics

    const lower = tok.toLowerCase();
    let tokenSignals = 0;

    // Indicator 1: Unusually long unbroken token (>= 22 letters, e.g., "XjKqPvZmRtWnBcDfGhJkLm")
    if (tok.length >= 22) {
      tokenSignals += 2;
      reasons.push('unusually_long_name_token');
    }

    // Indicator 2: Abnormal mixed capitalization (e.g., "xJkQpVzMrTwN")
    if (hasAbnormalMixedCase(tok)) {
      tokenSignals += 2;
      reasons.push('abnormal_mixed_capitalization_in_name');
    }

    // Indicator 3: Extreme consonant cluster (>= 6 consecutive non-vowel/non-y letters)
    // Legitimate names like "Krishnamurthy" (r-s-h-n = 4, r-t-h-y = 3) or "Srivastava" (s-r = 2) stay well below 6
    const maxConsonantRun = Math.max(
      0,
      ...(lower.match(/[bcdfghjklmnpqrstvwxz]+/g) || []).map((m) => m.length)
    );
    if (maxConsonantRun >= 6) {
      tokenSignals += 2;
      reasons.push('extreme_consonant_cluster_in_name');
    }

    // Indicator 4: Very low vowel ratio on long tokens (>= 9 chars, vowels including y < 12%)
    const vowelCount = (lower.match(/[aeiouy]/g) || []).length;
    const vowelRatio = vowelCount / lower.length;
    if (lower.length >= 9 && vowelRatio < 0.12) {
      tokenSignals += 2;
      reasons.push('low_vowel_ratio_in_name');
    }

    // Indicator 5: High Shannon entropy + long random ASCII token
    const entropy = computeShannonEntropy(lower);
    if (lower.length >= 12 && entropy >= 3.7 && vowelRatio < 0.25) {
      tokenSignals += 1;
      reasons.push('high_entropy_random_name');
    }

    if (tokenSignals >= 2) {
      gibberishTokenCount += 1;
      riskScore += Math.min(75, tokenSignals * 22);
    }
  }

  // Deduplicate reasons
  const uniqueReasons = [...new Set(reasons)];
  const clampedScore = Math.min(100, riskScore);

  if (clampedScore >= 70 || (gibberishTokenCount >= 1 && clampedScore >= 60)) {
    return {
      valid: false,
      disposition: 'high_risk_spam',
      riskScore: clampedScore,
      reasons: uniqueReasons,
      message: 'Please enter a genuine full name.'
    };
  }

  if (clampedScore >= 35) {
    return {
      valid: true,
      disposition: 'suspicious',
      riskScore: clampedScore,
      reasons: uniqueReasons,
      message: null
    };
  }

  return {
    valid: true,
    disposition: 'genuine',
    riskScore: clampedScore,
    reasons: uniqueReasons,
    message: null
  };
}

/* ============================================================================
 * INTELLIGENT MESSAGE SPAM DETECTION ENGINE (Phase 5)
 * ============================================================================ */

/**
 * Analyzes message text for random gibberish sequences, repetitive patterns,
 * excessive links, promotional spam, and abusive content without penalizing
 * genuine short messages or regional language Unicode scripts.
 */
export function analyzeMessageSpam(rawMessage = '') {
  const message = String(rawMessage || '').trim();
  if (!message) {
    return { riskScore: 0, reasons: [] };
  }

  let score = 0;
  const reasons = [];

  // 1. Abusive / profanity patterns
  if (ABUSIVE_PATTERNS.some((rx) => rx.test(message))) {
    score += 45;
    reasons.push('inappropriate_language_detected');
  }

  // 2. Promotional links & SEO/crypto/casino spam keywords
  const urlMatches = message.match(SPAM_LINK_PATTERNS[0]) || [];
  if (urlMatches.length >= 3) {
    score += 55;
    reasons.push('excessive_promotional_links');
  } else if (urlMatches.length === 2) {
    score += 35;
    reasons.push('multiple_external_links');
  }

  if (SPAM_LINK_PATTERNS[1].test(message)) {
    score += 30;
    reasons.push('promotional_spam_keywords');
  }

  // 3. Repeated single-character or repeated short-pattern mashing (e.g. "aaaaaaaaaa", "asdfasdfasdf")
  if (/(.)\1{7,}/.test(message)) {
    score += 40;
    reasons.push('repetitive_characters');
  }
  if (/([a-z]{2,5})\1{4,}/i.test(message)) {
    score += 40;
    reasons.push('repetitive_pattern_spam');
  }

  // 4. Keyboard walk spam
  if (KEYBOARD_WALK_PATTERNS.some((rx) => rx.test(message))) {
    score += 40;
    reasons.push('keyboard_walk_in_message');
  }

  // 5. Random gibberish ASCII token detection (preserves regional Unicode scripts!)
  const words = message.split(/\s+/).filter(Boolean);
  let latinWords = 0;
  let gibberishWords = 0;

  for (const w of words) {
    const clean = w.replace(/[^A-Za-z]/g, '');
    if (clean.length < 7) continue;
    // Skip URLs or common tech acronyms
    if (/^https?/i.test(w) || w.includes('.') || w.includes('/')) continue;
    latinWords += 1;

    const lower = clean.toLowerCase();
    const maxCons = Math.max(0, ...(lower.match(/[bcdfghjklmnpqrstvwxz]+/g) || []).map((m) => m.length));
    const vowels = (lower.match(/[aeiouy]/g) || []).length;
    const vowelRatio = vowels / lower.length;
    const mixedCase = hasAbnormalMixedCase(clean);

    let signals = 0;
    if (maxCons >= 6) signals += 2;
    if (lower.length >= 10 && vowelRatio < 0.12) signals += 2;
    if (mixedCase) signals += 2;
    if (lower.length >= 22) signals += 2;

    if (signals >= 2) {
      gibberishWords += 1;
    }
  }

  if (gibberishWords >= 2 || (latinWords > 0 && gibberishWords >= 1 && gibberishWords / Math.max(1, latinWords) >= 0.5)) {
    score += gibberishWords >= 2 ? 75 : 55;
    reasons.push('random_gibberish_message');
  }

  // 6. Repeated identical words spam (e.g. "test test test test test test")
  if (words.length >= 6) {
    const uniqueWords = new Set(words.map((w) => w.toLowerCase()));
    if (uniqueWords.size / words.length <= 0.25) {
      score += 45;
      reasons.push('repetitive_word_spam');
    }
  }

  return {
    riskScore: Math.min(100, score),
    reasons: [...new Set(reasons)]
  };
}

/**
 * Evaluates a form submission for XSS/SQLi, honeypot, intelligent name validation,
 * message spam, and behavioural signals, returning a 3-tier classification:
 *   - 'genuine' (score < 35)         -> accept submission
 *   - 'suspicious' (score 35..69)    -> quarantine for Super Admin review (no normal admin email)
 *   - 'high_risk_spam' (score >= 70) -> reject submission
 */
export function evaluateSubmissionSecurity(body = {}, { formLoadedAt, formSessionToken, expectedFormType = '', sessionId = '', requireMessage = false } = {}) {
  const reasons = [];
  let score = 0;

  // 1. Honeypot check (automated bots fill hidden fields)
  if (body.website_hp || body.honeypot || body.company_website || body.fax_number_hp) {
    return {
      blocked: true,
      isHoneypot: true,
      disposition: 'high_risk_spam',
      blockMessage: 'Request received.',
      spamStatus: 'blocked',
      spamScore: 100,
      spamReasons: ['honeypot_triggered']
    };
  }

  // 2. Inspect all user-entered text fields for XSS / SQLi injection
  const fullNameRaw = String(
    body.fullName || body.name || [body.first_name, body.last_name].filter(Boolean).join(' ') || ''
  );
  const messageRaw = String(
    body.message || body.purpose || body.additionalRequirements || body.notes || ''
  );

  const textFields = [
    { name: 'fullName', value: fullNameRaw },
    { name: 'institution', value: String(body.institution || body.collegeName || body.college || body.organization || body.companyName || body.company || '') },
    { name: 'purpose', value: messageRaw },
    { name: 'degree', value: String(body.degree || '') },
    { name: 'department', value: String(body.department || '') },
    { name: 'careerDomain', value: String(body.careerDomain || '') },
    { name: 'targetJobRole', value: String(body.targetJobRole || '') },
    { name: 'city', value: String(body.city || '') }
  ];

  let hasXss = false;
  let hasSqli = false;

  for (const field of textFields) {
    if (!field.value) continue;
    if (XSS_PATTERNS.some((rx) => rx.test(field.value))) {
      hasXss = true;
      reasons.push(`xss_pattern_in_${field.name}`);
      score += 75;
    }
    if (SQLI_PATTERNS.some((rx) => rx.test(field.value))) {
      hasSqli = true;
      reasons.push(`sqli_pattern_in_${field.name}`);
      score += 75;
    }
  }

  if (hasXss || hasSqli) {
    return {
      blocked: true,
      isHoneypot: false,
      disposition: 'high_risk_spam',
      blockMessage: 'Your submission contains disallowed characters or script patterns. Please remove any HTML, scripts, or special code syntax and try again.',
      spamStatus: 'blocked',
      spamScore: Math.min(100, score),
      spamReasons: reasons
    };
  }

  // 3. Message length restrictions (if message provided or required)
  const trimmedMsg = messageRaw.trim();
  if (requireMessage && trimmedMsg.length < 3) {
    return {
      blocked: true,
      isHoneypot: false,
      disposition: 'genuine',
      blockMessage: 'Please enter a brief message so our team can assist you.',
      spamStatus: 'clean',
      spamScore: 0,
      spamReasons: ['message_too_short']
    };
  }
  if (!requireMessage && trimmedMsg.length > 0 && trimmedMsg.length < 5) {
    return {
      blocked: true,
      isHoneypot: false,
      disposition: 'genuine',
      blockMessage: 'If you include additional requirements or a message, please enter at least 5 characters.',
      spamStatus: 'clean',
      spamScore: 0,
      spamReasons: ['message_too_short']
    };
  }
  if (trimmedMsg.length > 2000) {
    return {
      blocked: true,
      isHoneypot: false,
      disposition: 'genuine',
      blockMessage: 'Message must be 2,000 characters or fewer.',
      spamStatus: 'clean',
      spamScore: 0,
      spamReasons: ['message_too_long']
    };
  }

  // 4. Intelligent Name Validation (Phase 4)
  if (fullNameRaw.trim()) {
    const nameCheck = validatePersonName(fullNameRaw);
    if (nameCheck.riskScore > 0) {
      score += nameCheck.riskScore;
      reasons.push(...nameCheck.reasons);
    }
    if (!nameCheck.valid && nameCheck.disposition === 'high_risk_spam') {
      return {
        blocked: true,
        isHoneypot: false,
        disposition: 'high_risk_spam',
        blockMessage: nameCheck.message || 'Please enter a valid full name.',
        spamStatus: 'blocked',
        spamScore: Math.min(100, Math.max(70, nameCheck.riskScore)),
        spamReasons: [...new Set(reasons)]
      };
    }
  }

  // 5. Intelligent Message Spam Detection (Phase 5)
  const msgAnalysis = analyzeMessageSpam(trimmedMsg);
  if (msgAnalysis.riskScore > 0) {
    score += msgAnalysis.riskScore;
    reasons.push(...msgAnalysis.reasons);
  }

  // Also check combined text for cross-field spam patterns
  const combinedText = textFields.map((f) => f.value).join(' ').trim();
  if (ABUSIVE_PATTERNS.some((rx) => rx.test(combinedText)) && !reasons.includes('inappropriate_language_detected')) {
    score += 45;
    reasons.push('inappropriate_language_detected');
  }

  // 6. Behavioural timing check (prefer server-signed formSessionToken; fall back to client formLoadedAt)
  const tokenToCheck = formSessionToken || body.formSessionToken;
  if (tokenToCheck) {
    const sessCheck = verifyFormSessionToken(tokenToCheck, { expectedFormType, sessionId });
    if (!sessCheck.valid) {
      score += 25;
      reasons.push(`form_session_${sessCheck.reason}`);
    } else if (sessCheck.elapsedMs !== null && sessCheck.elapsedMs < 1500) {
      score += 35;
      reasons.push('suspiciously_fast_submission');
    }
  } else {
    const loadedTs = Number(formLoadedAt || body.formLoadedAt || 0);
    if (loadedTs > 0) {
      const elapsedMs = Date.now() - loadedTs;
      if (elapsedMs >= 0 && elapsedMs < 2000) {
        score += 35;
        reasons.push('suspiciously_fast_submission');
      }
    }
  }

  const finalScore = Math.min(100, score);
  const uniqueReasons = [...new Set(reasons)];

  // 3-tier classification: genuine (<35), suspicious (35..69), high_risk_spam (>=70)
  // Exception: abusive language alone without gibberish/links is quarantined (suspicious) rather than hard-blocked
  const onlyAbuseFlag =
    uniqueReasons.length === 1 && uniqueReasons[0] === 'inappropriate_language_detected';
  const disposition =
    finalScore >= 70 && !onlyAbuseFlag
      ? 'high_risk_spam'
      : finalScore >= 35
        ? 'suspicious'
        : 'genuine';

  const blocked = disposition === 'high_risk_spam';
  const spamStatus =
    disposition === 'high_risk_spam'
      ? 'blocked'
      : disposition === 'suspicious'
        ? 'flagged_review'
        : 'clean';

  return {
    blocked,
    isHoneypot: false,
    disposition,
    blockMessage: blocked
      ? 'Your submission could not be accepted because it appears to be automated or invalid. Please review your name and message and try again.'
      : null,
    spamStatus,
    spamScore: finalScore,
    spamReasons: uniqueReasons
  };
}

/**
 * Checks whether an incoming submission is a recent duplicate of an existing submission.
 */
export function isDuplicateSubmission(existingRequests = [], incoming = {}, windowMs = 10 * 60 * 1000) {
  const email = String(incoming.email || '').trim().toLowerCase();
  const fullName = String(incoming.fullName || incoming.name || '').trim().toLowerCase();
  const purpose = String(incoming.purpose || incoming.message || incoming.additionalRequirements || incoming.notes || '').trim().toLowerCase();
  const now = Date.now();

  for (const req of existingRequests) {
    if (!req || !req.createdAt) continue;
    const createdMs = new Date(req.createdAt).getTime();
    if (Number.isNaN(createdMs) || now - createdMs > windowMs) continue;

    const reqEmail = String(req.email || '').trim().toLowerCase();
    if (reqEmail !== email) continue;

    const reqName = String(req.fullName || req.name || req.contactName || '').trim().toLowerCase();
    const reqPurpose = String(req.purpose || req.message || req.notes || '').trim().toLowerCase();

    // Exact same email + name + message within the duplicate window, or same email within 2 minutes
    if ((reqName === fullName && reqPurpose === purpose) || now - createdMs < 2 * 60 * 1000) {
      return {
        duplicate: true,
        existingId: req.id
      };
    }
  }

  return { duplicate: false };
}
