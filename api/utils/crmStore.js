/**
 * Way2Better Website Forms, Lead Management, Manual Access Provisioning & CRM Store
 *
 * Concurrency-safe atomic disk persistence under `Institutions Recruitment/data/`
 * that unifies existing data files (`access_requests.json`, `college_inquiries.json`,
 * `student_assessments.json`, `leads.json`, `sent_emails.json`) with new additive
 * stores (`contact_enquiries.json`, `newsletter_subscribers.json`, `platform_accounts.json`,
 * `marketing_consent_records.json`, `lead_segments.json`, `admin_notes.json`,
 * `follow_ups.json`, `admin_audit_logs.json`) without duplicating or deleting any records.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { sanitizeText, validateEmail, writeAtomicJson } from './security.js';
import { hashPasswordWithSalt, verifyPassword, getAllAccessRequests } from './superAdminService.js';

const DATA_DIR = path.resolve(process.cwd(), 'Institutions Recruitment/data');
const ACCESS_REQUESTS_FILE = path.join(DATA_DIR, 'access_requests.json');
const CONTACT_ENQUIRIES_FILE = path.join(DATA_DIR, 'contact_enquiries.json');
const COLLEGE_INQUIRIES_FILE = path.join(DATA_DIR, 'college_inquiries.json');
const NEWSLETTER_FILE = path.join(DATA_DIR, 'newsletter_subscribers.json');
const CONSENT_RECORDS_FILE = path.join(DATA_DIR, 'marketing_consent_records.json');
const PLATFORM_ACCOUNTS_FILE = path.join(DATA_DIR, 'platform_accounts.json');
const LEAD_SEGMENTS_FILE = path.join(DATA_DIR, 'lead_segments.json');
const ADMIN_NOTES_FILE = path.join(DATA_DIR, 'admin_notes.json');
const FOLLOW_UPS_FILE = path.join(DATA_DIR, 'follow_ups.json');
const AUDIT_LOGS_FILE = path.join(DATA_DIR, 'admin_audit_logs.json');
const SENT_EMAILS_FILE = path.join(DATA_DIR, 'sent_emails.json');
const STUDENT_ASSESSMENTS_FILE = path.join(DATA_DIR, 'student_assessments.json');
const LEADS_FILE = path.join(DATA_DIR, 'leads.json');
const NOTIF_READ_FILE = path.join(DATA_DIR, 'admin_notifications_read.json');

export const POLICY_VERSION = '2026-v1';

export const USER_CATEGORY_LABELS = Object.freeze({
  student: 'Student',
  fresh_graduate: 'Fresh Graduate',
  working_professional: 'Working Professional',
  professional: 'Working Professional',
  faculty: 'Faculty Member',
  college_admin: 'College Administrator',
  institution: 'College Administrator',
  placement_officer: 'Placement Officer',
  corporate_recruiter: 'Corporate Recruiter',
  other: 'Other'
});

export const APPLICATION_STATUSES = Object.freeze([
  'new',
  'under_review',
  'approved',
  'on_hold',
  'rejected'
]);

export const ACCESS_STATUSES = Object.freeze([
  'not_provisioned',
  'invitation_sent',
  'access_granted',
  'account_activated',
  'expired',
  'revoked'
]);

export const ENQUIRY_STATUSES = Object.freeze([
  'new',
  'in_progress',
  'awaiting_reply',
  'resolved',
  'closed'
]);

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJsonArray(filePath) {
  ensureDataDir();
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readJsonObject(filePath) {
  ensureDataDir();
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function normalizeCategory(raw) {
  const key = String(raw || 'student').trim().toLowerCase();
  if (key === 'institution') return 'college_admin';
  if (key === 'professional') return 'working_professional';
  if (USER_CATEGORY_LABELS[key]) return key;
  return 'student';
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return email || '';
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

/* ============================================================================
 * 1. AUDIT LOGGING
 * ============================================================================ */

export async function recordAdminAuditLog({
  actor = 'system',
  action,
  entityType = 'application',
  entityId = null,
  targetEmail = null,
  details = {}
}) {
  const logs = readJsonArray(AUDIT_LOGS_FILE);
  const entry = {
    id: `AUD-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    actor: sanitizeText(actor, 80),
    action: sanitizeText(action, 64),
    entityType: sanitizeText(entityType, 40),
    entityId: entityId ? sanitizeText(entityId, 80) : null,
    targetEmail: targetEmail ? normalizeEmail(targetEmail) : null,
    details,
    createdAt: new Date().toISOString()
  };
  logs.unshift(entry);
  await writeAtomicJson(AUDIT_LOGS_FILE, logs.slice(0, 5000));
  return entry;
}

export function getAdminAuditLogs({ limit = 100, entityId = '', email = '' } = {}) {
  let logs = readJsonArray(AUDIT_LOGS_FILE);
  if (entityId) {
    logs = logs.filter((l) => l.entityId === entityId);
  }
  if (email) {
    const norm = normalizeEmail(email);
    logs = logs.filter((l) => l.targetEmail === norm);
  }
  return logs.slice(0, Math.min(500, Math.max(1, Number(limit) || 100)));
}

/* ============================================================================
 * 2. MARKETING CONSENT & NEWSLETTER SUBSCRIPTIONS
 * ============================================================================ */

export async function recordMarketingConsent({
  email,
  termsAccepted = false,
  privacyAccepted = false,
  marketingConsent = false,
  newsletterOptIn = false,
  source = 'website',
  policyVersion = POLICY_VERSION
}) {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const records = readJsonArray(CONSENT_RECORDS_FILE);
  const entry = {
    id: `CNS-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    email: normalized,
    termsAccepted: Boolean(termsAccepted),
    privacyAccepted: Boolean(privacyAccepted),
    marketingConsent: Boolean(marketingConsent),
    newsletterOptIn: Boolean(newsletterOptIn),
    source: sanitizeText(source, 80),
    policyVersion: sanitizeText(policyVersion, 32),
    consentedAt: new Date().toISOString()
  };
  records.unshift(entry);
  await writeAtomicJson(CONSENT_RECORDS_FILE, records.slice(0, 10000));
  return entry;
}

export function getLatestConsentByEmail(email) {
  const norm = normalizeEmail(email);
  if (!norm) return null;
  const records = readJsonArray(CONSENT_RECORDS_FILE);
  return records.find((r) => normalizeEmail(r.email) === norm) || null;
}

export async function upsertNewsletterSubscriber({
  email,
  name = '',
  source = 'website_footer',
  userCategory = '',
  interestAreas = [],
  marketingConsent = true,
  policyVersion = POLICY_VERSION
}) {
  const norm = normalizeEmail(email);
  if (!validateEmail(norm)) {
    throw new Error('Valid email address is required.');
  }

  const list = readJsonArray(NEWSLETTER_FILE);
  const nowIso = new Date().toISOString();
  const idx = list.findIndex((s) => normalizeEmail(s.email) === norm);

  const safeInterests = Array.isArray(interestAreas)
    ? interestAreas.map((i) => sanitizeText(i, 60)).filter(Boolean).slice(0, 15)
    : [];

  if (idx !== -1) {
    const existing = list[idx];
    const wasUnsubscribed = existing.subscriptionStatus === 'unsubscribed';
    const updated = {
      ...existing,
      id: existing.id || `SUB-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      name: sanitizeText(name || existing.name || '', 120),
      email: norm,
      source: existing.source || sanitizeText(source, 80),
      userCategory: userCategory ? normalizeCategory(userCategory) : existing.userCategory || 'other',
      interestAreas: safeInterests.length > 0 ? Array.from(new Set([...(existing.interestAreas || []), ...safeInterests])) : existing.interestAreas || [],
      subscriptionStatus: 'active',
      consentStatus: marketingConsent ? 'opted_in' : existing.consentStatus || 'opted_in',
      consentTimestamp: existing.consentTimestamp || existing.subscribedAt || nowIso,
      policyVersion: existing.policyVersion || policyVersion,
      unsubscribedAt: null,
      updatedAt: nowIso
    };
    list[idx] = updated;
    await writeAtomicJson(NEWSLETTER_FILE, list);
    return { subscriber: updated, duplicate: !wasUnsubscribed, resubscribed: wasUnsubscribed };
  }

  const created = {
    id: `SUB-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    name: sanitizeText(name, 120),
    email: norm,
    source: sanitizeText(source, 80),
    userCategory: userCategory ? normalizeCategory(userCategory) : 'other',
    interestAreas: safeInterests,
    campaignParticipation: [],
    subscriptionStatus: 'active',
    consentStatus: marketingConsent ? 'opted_in' : 'explicit_newsletter_only',
    consentTimestamp: nowIso,
    policyVersion,
    unsubscribedAt: null,
    subscribedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso
  };
  list.unshift(created);
  await writeAtomicJson(NEWSLETTER_FILE, list);
  await recordMarketingConsent({
    email: norm,
    marketingConsent: Boolean(marketingConsent),
    newsletterOptIn: true,
    source,
    policyVersion
  });
  return { subscriber: created, duplicate: false, resubscribed: false };
}

export function getAllNewsletterSubscribers({ status = 'all', search = '' } = {}) {
  let list = readJsonArray(NEWSLETTER_FILE).map((s, idx) => ({
    id: s.id || `SUB-LEGACY-${idx + 1}`,
    name: s.name || '',
    email: normalizeEmail(s.email),
    source: s.source || 'website_footer',
    userCategory: s.userCategory || 'other',
    interestAreas: Array.isArray(s.interestAreas) ? s.interestAreas : [],
    campaignParticipation: Array.isArray(s.campaignParticipation) ? s.campaignParticipation : [],
    subscriptionStatus: s.subscriptionStatus || (s.unsubscribedAt ? 'unsubscribed' : 'active'),
    consentStatus: s.consentStatus || 'opted_in',
    consentTimestamp: s.consentTimestamp || s.subscribedAt || s.createdAt || new Date().toISOString(),
    policyVersion: s.policyVersion || POLICY_VERSION,
    unsubscribedAt: s.unsubscribedAt || null,
    subscribedAt: s.subscribedAt || s.createdAt || new Date().toISOString(),
    updatedAt: s.updatedAt || s.subscribedAt || new Date().toISOString()
  }));

  if (status === 'active') {
    list = list.filter((s) => s.subscriptionStatus === 'active');
  } else if (status === 'unsubscribed') {
    list = list.filter((s) => s.subscriptionStatus === 'unsubscribed');
  }

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    list = list.filter(
      (s) =>
        s.email.includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.source.toLowerCase().includes(q)
    );
  }

  list.sort((a, b) => new Date(b.subscribedAt).getTime() - new Date(a.subscribedAt).getTime());
  return list;
}

export async function updateNewsletterSubscriberStatus(idOrEmail, { subscriptionStatus, adminUser = 'system' }) {
  const list = readJsonArray(NEWSLETTER_FILE);
  const targetNorm = normalizeEmail(idOrEmail);
  const idx = list.findIndex((s) => s.id === idOrEmail || normalizeEmail(s.email) === targetNorm);
  if (idx === -1) return null;

  const nowIso = new Date().toISOString();
  const nextStatus = subscriptionStatus === 'unsubscribed' ? 'unsubscribed' : 'active';
  list[idx] = {
    ...list[idx],
    subscriptionStatus: nextStatus,
    consentStatus: nextStatus === 'unsubscribed' ? 'unsubscribed' : 'opted_in',
    unsubscribedAt: nextStatus === 'unsubscribed' ? nowIso : null,
    updatedAt: nowIso
  };
  await writeAtomicJson(NEWSLETTER_FILE, list);
  await recordAdminAuditLog({
    actor: adminUser,
    action: nextStatus === 'unsubscribed' ? 'NEWSLETTER_UNSUBSCRIBE' : 'NEWSLETTER_RESUBSCRIBE',
    entityType: 'newsletter',
    entityId: list[idx].id || list[idx].email,
    targetEmail: list[idx].email,
    details: { subscriptionStatus: nextStatus }
  });
  return list[idx];
}

/* ============================================================================
 * 3. CONTACT & ENQUIRY MANAGEMENT
 * ============================================================================ */

export async function saveContactEnquiry(raw = {}) {
  const fullName = sanitizeText(
    raw.name || raw.fullName || [raw.first_name, raw.last_name].filter(Boolean).join(' ') || '',
    140
  );
  const email = normalizeEmail(raw.email || '');
  if (!fullName || fullName.length < 2) throw new Error('Full name is required.');
  if (!validateEmail(email)) throw new Error('Valid email address is required.');

  const list = readJsonArray(CONTACT_ENQUIRIES_FILE);
  const nowIso = new Date().toISOString();
  const record = {
    id: `ENQ-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    fullName,
    firstName: sanitizeText(raw.first_name || fullName.split(' ')[0] || '', 70),
    lastName: sanitizeText(raw.last_name || fullName.split(' ').slice(1).join(' ') || '', 70),
    email,
    phone: sanitizeText(raw.phone || '', 40),
    subject: sanitizeText(raw.subject || (raw.intent ? `${raw.intent} Enquiry` : 'General Contact Enquiry'), 180),
    category: sanitizeText(raw.category || raw.intent || 'general', 60),
    institution: sanitizeText(raw.institution || raw.collegeName || raw.organization || '', 160),
    message: sanitizeText(raw.message || '', 3000),
    source: sanitizeText(raw.source || 'contact_page', 60),
    resolutionStatus: 'new',
    assignedAdmin: null,
    followUpDate: null,
    internalNotes: [],
    communicationHistory: [],
    originalPayload: {
      first_name: raw.first_name || '',
      last_name: raw.last_name || '',
      name: fullName,
      email,
      phone: raw.phone || '',
      intent: raw.intent || 'general',
      subject: raw.subject || '',
      institution: raw.institution || raw.collegeName || '',
      message: raw.message || ''
    },
    createdAt: nowIso,
    updatedAt: nowIso
  };

  list.unshift(record);
  await writeAtomicJson(CONTACT_ENQUIRIES_FILE, list.slice(0, 5000));
  return record;
}

export function getAllContactEnquiries({ status = 'all', search = '', category = 'all' } = {}) {
  const directEnquiries = readJsonArray(CONTACT_ENQUIRIES_FILE).map((e) => ({
    ...e,
    enquiryOrigin: 'contact_form'
  }));

  // Also include institutional consultation inquiries so all enquiries are manageable in one place
  const collegeInquiries = readJsonArray(COLLEGE_INQUIRIES_FILE).map((c) => ({
    id: c.id,
    fullName: c.contactName || c.name || 'Institutional Leader',
    email: normalizeEmail(c.email),
    phone: c.phone || '',
    subject: `Institutional Demo Request — ${c.collegeName || 'Institution'}`,
    category: 'institution_demo',
    institution: c.collegeName || '',
    designation: c.designation || '',
    location: c.location || '',
    studentStrength: c.studentStrength || '',
    preferredDateTime: c.preferredDateTime || '',
    message: c.notes || 'Requested institutional demonstration and consultation.',
    source: c.source || 'institutional_consultation',
    resolutionStatus:
      c.resolutionStatus ||
      (c.status === 'RESOLVED' ? 'resolved' : c.status === 'IN_PROGRESS' ? 'in_progress' : 'new'),
    assignedAdmin: c.assignedAdmin || null,
    followUpDate: c.followUpDate || null,
    internalNotes: Array.isArray(c.internalNotes) ? c.internalNotes : [],
    communicationHistory: Array.isArray(c.communicationHistory) ? c.communicationHistory : [],
    originalPayload: c,
    enquiryOrigin: 'college_inquiry',
    createdAt: c.createdAt || new Date().toISOString(),
    updatedAt: c.updatedAt || c.createdAt || new Date().toISOString()
  }));

  let combined = [...directEnquiries, ...collegeInquiries];

  if (status && status !== 'all') {
    combined = combined.filter((e) => (e.resolutionStatus || 'new') === status);
  }
  if (category && category !== 'all') {
    combined = combined.filter((e) => (e.category || 'general').toLowerCase() === category.toLowerCase());
  }
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    combined = combined.filter(
      (e) =>
        (e.id || '').toLowerCase().includes(q) ||
        (e.fullName || '').toLowerCase().includes(q) ||
        (e.email || '').toLowerCase().includes(q) ||
        (e.subject || '').toLowerCase().includes(q) ||
        (e.institution || '').toLowerCase().includes(q) ||
        (e.message || '').toLowerCase().includes(q)
    );
  }

  combined.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return combined;
}

export async function updateContactEnquiry(
  id,
  { resolutionStatus, assignedAdmin, followUpDate, note, replyRecord, adminUser = 'admin' } = {}
) {
  const nowIso = new Date().toISOString();

  // Check direct contact enquiries first
  const contacts = readJsonArray(CONTACT_ENQUIRIES_FILE);
  let idx = contacts.findIndex((c) => c.id === id);
  let targetFile = CONTACT_ENQUIRIES_FILE;
  let targetList = contacts;

  if (idx === -1) {
    const collegeList = readJsonArray(COLLEGE_INQUIRIES_FILE);
    idx = collegeList.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    targetFile = COLLEGE_INQUIRIES_FILE;
    targetList = collegeList;
  }

  const current = { ...targetList[idx] };
  if (resolutionStatus && ENQUIRY_STATUSES.includes(resolutionStatus)) {
    current.resolutionStatus = resolutionStatus;
  }
  if (assignedAdmin !== undefined) {
    current.assignedAdmin = assignedAdmin ? sanitizeText(assignedAdmin, 80) : null;
  }
  if (followUpDate !== undefined) {
    current.followUpDate = followUpDate || null;
  }
  if (note && String(note).trim()) {
    const notesArr = Array.isArray(current.internalNotes) ? [...current.internalNotes] : [];
    notesArr.unshift({
      id: `NOTE-${Date.now()}`,
      note: sanitizeText(note, 1500),
      createdBy: sanitizeText(adminUser, 80),
      createdAt: nowIso
    });
    current.internalNotes = notesArr;
  }
  if (replyRecord) {
    const hist = Array.isArray(current.communicationHistory) ? [...current.communicationHistory] : [];
    hist.unshift({
      id: `COMM-${Date.now()}`,
      ...replyRecord,
      sentBy: sanitizeText(adminUser, 80),
      createdAt: nowIso
    });
    current.communicationHistory = hist;
  }
  current.updatedAt = nowIso;

  targetList[idx] = current;
  await writeAtomicJson(targetFile, targetList);

  await recordAdminAuditLog({
    actor: adminUser,
    action: replyRecord ? 'ENQUIRY_REPLY_SENT' : 'ENQUIRY_UPDATED',
    entityType: 'enquiry',
    entityId: id,
    targetEmail: current.email,
    details: {
      resolutionStatus: current.resolutionStatus,
      assignedAdmin: current.assignedAdmin,
      followUpDate: current.followUpDate
    }
  });

  return current;
}

/* ============================================================================
 * 4. ENHANCED USER APPLICATIONS, SEPARATE ACCESS STATUS & PROVISIONING
 * ============================================================================ */

function deriveLifecycle(raw) {
  const accounts = readJsonArray(PLATFORM_ACCOUNTS_FILE);
  const norm = normalizeEmail(raw.email);
  const account = accounts.find((a) => normalizeEmail(a.email) === norm) || null;

  // Map legacy status ('pending') -> 'new'
  let appStatus = raw.applicationStatus || raw.status || 'new';
  if (appStatus === 'pending') appStatus = 'new';
  if (!APPLICATION_STATUSES.includes(appStatus)) appStatus = 'new';

  // Separate access status (NEVER falsely mark account_activated on approval alone!)
  let accessStatus = raw.crmAccessStatus || null;
  if (account) {
    if (account.revokedAt) accessStatus = 'revoked';
    else if (account.activatedAt) accessStatus = 'account_activated';
    else if (account.invitedAt) accessStatus = 'invitation_sent';
    else if (account.accessGrantedAt) accessStatus = 'access_granted';
  }
  if (!accessStatus) {
    if (raw.accessStatus === 'expired') accessStatus = 'expired';
    else if (appStatus === 'approved' && raw.emailNotifications?.approvalSent) accessStatus = 'invitation_sent';
    else if (appStatus === 'approved') accessStatus = 'access_granted';
    else accessStatus = 'not_provisioned';
  }

  return { appStatus, accessStatus, account };
}

/**
 * Enhanced registration / platform access application saver (supports 4-step signup form)
 */
export async function saveEnhancedApplication(raw = {}) {
  const fullName = sanitizeText(raw.fullName || raw.name || '', 120);
  const email = normalizeEmail(raw.email || '');
  const countryCode = sanitizeText(raw.countryCode || '+91', 12);
  const phone = sanitizeText(raw.phone || '', 30);
  const userCategory = normalizeCategory(raw.userCategory || raw.role || 'student');

  if (!fullName || fullName.length < 2) throw new Error('Please enter your full name.');
  if (!validateEmail(email)) throw new Error('Please enter a valid email address.');

  const existing = readJsonArray(ACCESS_REQUESTS_FILE);
  const isNewCustomer = !existing.some((r) => normalizeEmail(r.email) === email);
  const nowIso = new Date().toISOString();

  // Optional password (if collected during signup) is ALWAYS salted scrypt hashed immediately
  let passwordHashObj = null;
  if (raw.password && String(raw.password).length >= 8) {
    passwordHashObj = hashPasswordWithSalt(String(raw.password));
  }

  const academicOrProfessional = {
    institution: sanitizeText(raw.institution || raw.college || raw.organization || raw.companyName || '', 160),
    degree: sanitizeText(raw.degree || raw.program || '', 120),
    department: sanitizeText(raw.department || raw.specialization || '', 120),
    academicYear: sanitizeText(raw.academicYear || '', 40),
    graduationYear: sanitizeText(raw.graduationYear || '', 24),
    careerDomain: sanitizeText(raw.careerDomain || '', 120),
    targetJobRole: sanitizeText(raw.targetJobRole || '', 120),
    organization: sanitizeText(raw.organization || raw.companyName || '', 160),
    currentJobRole: sanitizeText(raw.currentJobRole || raw.designation || '', 120),
    experienceRange: sanitizeText(raw.experienceRange || '', 60),
    industry: sanitizeText(raw.industry || '', 100),
    institutionalEmail: raw.institutionalEmail ? normalizeEmail(raw.institutionalEmail) : '',
    institutionLocation: sanitizeText(raw.institutionLocation || '', 140),
    recruitmentInterests: sanitizeText(raw.recruitmentInterests || '', 240)
  };

  const platformInterests = Array.isArray(raw.platformInterests)
    ? raw.platformInterests.map((i) => sanitizeText(i, 80)).filter(Boolean).slice(0, 15)
    : [];

  const termsAccepted = Boolean(raw.termsAccepted ?? raw.consent ?? true);
  const privacyAccepted = Boolean(raw.privacyAccepted ?? raw.consent ?? true);
  // Marketing consent is strictly opt-in (NEVER defaulted to true!)
  const marketingConsent = Boolean(raw.marketingConsent === true);
  const newsletterOptIn = Boolean(raw.newsletterOptIn === true);
  const policyVersion = sanitizeText(raw.policyVersion || POLICY_VERSION, 32);

  // Backwards-compatible role field for legacy consumers
  const legacyRole =
    userCategory === 'college_admin' || userCategory === 'placement_officer'
      ? 'institution'
      : userCategory === 'faculty'
        ? 'faculty'
        : userCategory === 'working_professional' || userCategory === 'corporate_recruiter'
          ? 'professional'
          : 'student';

  const record = {
    id: `REQ-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    fullName,
    email,
    countryCode,
    phone,
    role: legacyRole,
    userCategory,
    roleLabel: USER_CATEGORY_LABELS[userCategory] || 'Student',
    institution: academicOrProfessional.institution || academicOrProfessional.organization || '',
    program: academicOrProfessional.degree || academicOrProfessional.currentJobRole || '',
    graduationYear: academicOrProfessional.graduationYear || '',
    city: sanitizeText(raw.city || '', 100),
    state: sanitizeText(raw.state || '', 100),
    purpose: sanitizeText(raw.purpose || raw.additionalRequirements || raw.notes || '', 1500),
    discoverySource: sanitizeText(raw.discoverySource || raw.howDidYouHear || '', 80),
    preferredLanguage: sanitizeText(raw.preferredLanguage || 'English', 40),
    platformInterests,
    academicOrProfessional,
    source: sanitizeText(raw.source || 'website', 60),
    isNewCustomer,
    emailVerified: Boolean(raw.emailVerified === true),
    emailVerifiedAt: raw.emailVerified === true ? (raw.emailVerifiedAt || nowIso) : null,
    emailVerificationStatus: raw.emailVerified === true ? 'verified' : 'legacy_unverified',
    verificationChallengeId: raw.verificationChallengeId ? sanitizeText(raw.verificationChallengeId, 64) : null,
    spamStatus: ['clean', 'flagged_review', 'blocked'].includes(raw.spamStatus) ? raw.spamStatus : 'clean',
    spamScore: Number.isFinite(Number(raw.spamScore)) ? Math.max(0, Math.min(100, Number(raw.spamScore))) : 0,
    spamReasons: Array.isArray(raw.spamReasons) ? raw.spamReasons.map((r) => sanitizeText(r, 80)).slice(0, 15) : [],
    termsAccepted,
    privacyAccepted,
    marketingConsent,
    newsletterOptIn,
    consentTimestamp: nowIso,
    policyVersion,
    accountType: 'trial',
    trialDurationDays: Number(raw.trialDurationDays) || 3,
    status: 'pending',
    applicationStatus: 'new',
    crmAccessStatus: 'not_provisioned',
    accessStatus: 'not_activated',
    assignedAdmin: null,
    approvalDate: null,
    trialStartAt: null,
    trialExpiresAt: null,
    accessToken: null,
    platformAccessUrl: null,
    adminNotes: '',
    statusHistory: [
      {
        id: `HIS-${Date.now()}`,
        previousAppStatus: null,
        newAppStatus: 'new',
        previousAccessStatus: null,
        newAccessStatus: 'not_provisioned',
        changedBy: 'applicant',
        reason: raw.emailVerified === true
          ? 'Application submitted via website registration form (Email OTP Verified).'
          : 'Application submitted via website registration form.',
        createdAt: nowIso
      }
    ],
    emailNotifications: {
      userSent: false,
      teamSent: false,
      welcomeSent: false,
      approvalSent: false,
      supportCc: []
    },
    originalPayload: {
      ...raw,
      password: raw.password ? '[REDACTED_HASHED]' : undefined,
      confirmPassword: raw.confirmPassword ? '[REDACTED]' : undefined,
      verificationToken: undefined,
      otp: undefined,
      otpCode: undefined,
      otpHash: undefined,
      verificationTokenHash: undefined
    },
    createdAt: nowIso,
    updatedAt: nowIso
  };

  existing.unshift(record);
  await writeAtomicJson(ACCESS_REQUESTS_FILE, existing.slice(0, 5000));

  // Record consent audit trail
  await recordMarketingConsent({
    email,
    termsAccepted,
    privacyAccepted,
    marketingConsent,
    newsletterOptIn,
    source: record.source,
    policyVersion
  });

  // If password was provided at signup, store hashed credentials in platform_accounts (status: pending_approval, NOT active)
  if (passwordHashObj) {
    const accounts = readJsonArray(PLATFORM_ACCOUNTS_FILE);
    const accIdx = accounts.findIndex((a) => normalizeEmail(a.email) === email);
    if (accIdx === -1) {
      accounts.unshift({
        id: `USR-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        email,
        fullName,
        role: userCategory,
        institution: record.institution,
        passwordSalt: passwordHashObj.salt,
        passwordHash: passwordHashObj.hash,
        emailVerified: Boolean(raw.emailVerified === true),
        accountStatus: 'pending_approval',
        licenseType: 'complimentary_trial',
        permissions: [],
        applicationId: record.id,
        activationTokenHash: null,
        activationExpiresAt: null,
        invitedAt: null,
        accessGrantedAt: null,
        activatedAt: null,
        revokedAt: null,
        invitationHistory: [],
        createdAt: nowIso,
        updatedAt: nowIso
      });
      await writeAtomicJson(PLATFORM_ACCOUNTS_FILE, accounts);
    }
  }

  // Only subscribe to newsletter if explicitly opted in
  if (newsletterOptIn) {
    await upsertNewsletterSubscriber({
      email,
      name: fullName,
      source: 'signup_form',
      userCategory,
      interestAreas: platformInterests,
      marketingConsent,
      policyVersion
    });
  }

  return record;
}

export function getEnrichedApplications({
  statusView = 'all',
  category = 'all',
  verification = 'all',
  moderation = 'all',
  search = '',
  sortOrder = 'desc',
  startDate = null,
  endDate = null,
  page = 1,
  limit = 20
} = {}) {
  let records = getAllAccessRequests().map((r) => {
    const { appStatus, accessStatus, account } = deriveLifecycle(r);
    const cat = normalizeCategory(r.userCategory || r.role);
    const isVerified = Boolean(r.emailVerified === true);
    const spamStatus = r.spamStatus || 'clean';
    return {
      ...r,
      userCategory: cat,
      roleLabel: r.roleLabel || USER_CATEGORY_LABELS[cat] || 'Student',
      applicationStatus: appStatus,
      crmAccessStatus: accessStatus,
      licenseType: account?.licenseType || r.licenseType || 'complimentary_trial',
      assignedRole: account?.role || cat,
      permissions: account?.permissions || [],
      invitedAt: account?.invitedAt || r.approvalDate || null,
      activatedAt: account?.activatedAt || null,
      revokedAt: account?.revokedAt || null,
      marketingConsent: Boolean(r.marketingConsent),
      newsletterOptIn: Boolean(r.newsletterOptIn),
      emailVerified: isVerified,
      emailVerifiedAt: isVerified ? (r.emailVerifiedAt || null) : null,
      emailVerificationStatus: isVerified ? 'verified' : 'legacy_unverified',
      spamStatus,
      spamScore: Number(r.spamScore) || 0,
      spamReasons: Array.isArray(r.spamReasons) ? r.spamReasons : []
    };
  });

  if (startDate && endDate) {
    const startMs = startDate.getTime();
    const endMs = endDate.getTime();
    records = records.filter((r) => {
      const t = new Date(r.createdAt).getTime();
      return !Number.isNaN(t) && t >= startMs && t <= endMs;
    });
  }

  const counts = {
    all: records.length,
    new: records.filter((r) => r.applicationStatus === 'new').length,
    under_review: records.filter((r) => r.applicationStatus === 'under_review').length,
    approved: records.filter((r) => r.applicationStatus === 'approved').length,
    invitation_sent: records.filter((r) => r.crmAccessStatus === 'invitation_sent').length,
    access_granted: records.filter((r) => r.crmAccessStatus === 'access_granted').length,
    account_activated: records.filter((r) => r.crmAccessStatus === 'account_activated').length,
    on_hold: records.filter((r) => r.applicationStatus === 'on_hold').length,
    rejected: records.filter((r) => r.applicationStatus === 'rejected').length,
    revoked: records.filter((r) => r.crmAccessStatus === 'revoked').length,
    email_verified: records.filter((r) => r.emailVerified === true).length,
    legacy_unverified: records.filter((r) => r.emailVerified !== true).length,
    flagged_review: records.filter((r) => r.spamStatus === 'flagged_review').length
  };

  if (statusView && statusView !== 'all') {
    if (['invitation_sent', 'access_granted', 'account_activated', 'revoked', 'expired'].includes(statusView)) {
      records = records.filter((r) => r.crmAccessStatus === statusView);
    } else {
      records = records.filter((r) => r.applicationStatus === statusView);
    }
  }

  if (category && category !== 'all') {
    const normCat = normalizeCategory(category);
    records = records.filter((r) => r.userCategory === normCat);
  }

  if (verification === 'verified') {
    records = records.filter((r) => r.emailVerified === true);
  } else if (verification === 'legacy_unverified' || verification === 'unverified') {
    records = records.filter((r) => r.emailVerified !== true);
  }

  if (moderation === 'flagged_review' || moderation === 'suspicious') {
    records = records.filter((r) => r.spamStatus === 'flagged_review');
  } else if (moderation === 'clean') {
    records = records.filter((r) => (r.spamStatus || 'clean') === 'clean');
  }

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    records = records.filter(
      (r) =>
        (r.id || '').toLowerCase().includes(q) ||
        (r.fullName || '').toLowerCase().includes(q) ||
        (r.email || '').toLowerCase().includes(q) ||
        (r.phone || '').toLowerCase().includes(q) ||
        (r.institution || '').toLowerCase().includes(q) ||
        (r.city || '').toLowerCase().includes(q)
    );
  }

  records.sort((a, b) => {
    const tA = new Date(a.createdAt).getTime();
    const tB = new Date(b.createdAt).getTime();
    return sortOrder === 'asc' ? tA - tB : tB - tA;
  });

  const total = records.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const pageLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
  const paginated = records.slice((pageNum - 1) * pageLimit, pageNum * pageLimit);

  // Strip sensitive token/hash fields from list responses
  const sanitized = paginated.map(({
    accessToken: _t,
    verificationToken: _vt,
    otpHash: _oh,
    verificationTokenHash: _vth,
    ...rest
  }) => rest);

  return {
    applications: sanitized,
    counts,
    pagination: {
      total,
      page: pageNum,
      limit: pageLimit,
      totalPages: Math.max(1, Math.ceil(total / pageLimit))
    }
  };
}

/**
 * Manual Platform Access Provisioning & Application Status Action Engine.
 * Enforces:
 * - Separate Application Status vs. Access Status
 * - Zero plaintext passwords
 * - Unique normalized email account check (no duplicate accounts)
 * - Cryptographically random expiring activation link (SHA-256 hashed at rest)
 * - Complete status history + audit log
 */
export async function performApplicationAction(
  applicationId,
  {
    action,
    role,
    institution,
    licenseType,
    permissions,
    durationDays,
    reason = '',
    assignedAdmin,
    adminUser = 'super_admin'
  } = {}
) {
  const requests = readJsonArray(ACCESS_REQUESTS_FILE);
  const idx = requests.findIndex((r) => r.id === applicationId);
  if (idx === -1) {
    throw Object.assign(new Error('Application not found.'), { status: 404 });
  }

  const current = { ...requests[idx] };
  const normEmail = normalizeEmail(current.email);
  const { appStatus: prevAppStatus, accessStatus: prevAccessStatus } = deriveLifecycle(current);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  let nextAppStatus = prevAppStatus;
  let nextAccessStatus = prevAccessStatus;
  let activationLink = null;
  let shouldSendInviteEmail = false;

  const accounts = readJsonArray(PLATFORM_ACCOUNTS_FILE);
  let accIdx = accounts.findIndex((a) => normalizeEmail(a.email) === normEmail);

  const ensureAccountRecord = () => {
    const resolvedRole = role ? normalizeCategory(role) : normalizeCategory(current.userCategory || current.role);
    const resolvedInst = sanitizeText(institution || current.institution || '', 160);
    const resolvedLicense = sanitizeText(licenseType || current.licenseType || 'complimentary_trial', 64);
    const resolvedPerms = Array.isArray(permissions)
      ? permissions.map((p) => sanitizeText(p, 60)).filter(Boolean)
      : ['career_roadmap', 'ai_learning', 'mock_interviews'];

    if (accIdx === -1) {
      const newAcc = {
        id: `USR-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        email: normEmail,
        fullName: current.fullName || 'User',
        role: resolvedRole,
        institution: resolvedInst,
        passwordSalt: null,
        passwordHash: null,
        emailVerified: false,
        accountStatus: 'provisioned',
        licenseType: resolvedLicense,
        permissions: resolvedPerms,
        applicationId: current.id,
        activationTokenHash: null,
        activationExpiresAt: null,
        invitedAt: null,
        accessGrantedAt: nowIso,
        activatedAt: null,
        revokedAt: null,
        invitationHistory: [],
        createdAt: nowIso,
        updatedAt: nowIso
      };
      accounts.unshift(newAcc);
      accIdx = 0;
    } else {
      accounts[accIdx] = {
        ...accounts[accIdx],
        role: resolvedRole,
        institution: resolvedInst || accounts[accIdx].institution,
        licenseType: resolvedLicense,
        permissions: resolvedPerms,
        revokedAt: null,
        updatedAt: nowIso
      };
    }
    return accounts[accIdx];
  };

  const issueActivationToken = (acc) => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(nowMs + 72 * 60 * 60 * 1000).toISOString(); // 72-hour secure expiring link
    const baseUrl = (process.env.VITE_MARKETING_URL || process.env.MARKETING_URL || 'https://www.way2better.com').replace(/\/+$/, '');
    activationLink = `${baseUrl}/login?activate_token=${rawToken}&email=${encodeURIComponent(normEmail)}`;

    acc.activationTokenHash = tokenHash;
    acc.activationExpiresAt = expiresAt;
    acc.invitedAt = nowIso;
    acc.accountStatus = 'invited';
    acc.invitationHistory = [
      {
        id: `INV-${Date.now()}`,
        sentAt: nowIso,
        expiresAt,
        sentBy: adminUser,
        role: acc.role,
        licenseType: acc.licenseType
      },
      ...(Array.isArray(acc.invitationHistory) ? acc.invitationHistory : [])
    ].slice(0, 20);
  };

  switch (action) {
    case 'under_review':
      nextAppStatus = 'under_review';
      current.status = 'under_review';
      break;

    case 'approve':
      // Approving an application updates applicationStatus to 'approved' ONLY —
      // it does NOT falsely mark the account as activated.
      nextAppStatus = 'approved';
      current.status = 'approved';
      current.approvalDate = current.approvalDate || nowIso;
      if (nextAccessStatus === 'not_provisioned') {
        nextAccessStatus = 'access_granted';
      }
      ensureAccountRecord();
      break;

    case 'grant_access':
    case 'send_invitation':
    case 'resend_invitation': {
      nextAppStatus = 'approved';
      current.status = 'approved';
      current.approvalDate = current.approvalDate || nowIso;
      const days = Math.max(1, Math.min(365, Number(durationDays || current.trialDurationDays) || 3));
      current.trialDurationDays = days;
      current.trialStartAt = current.trialStartAt || nowIso;
      current.trialExpiresAt = new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();

      const acc = ensureAccountRecord();
      if (!acc.activatedAt) {
        issueActivationToken(acc);
        nextAccessStatus = 'invitation_sent';
        shouldSendInviteEmail = true;
      } else {
        nextAccessStatus = 'account_activated';
      }
      break;
    }

    case 'assign_license': {
      const acc = ensureAccountRecord();
      acc.licenseType = sanitizeText(licenseType || 'institutional_standard', 64);
      if (Array.isArray(permissions)) {
        acc.permissions = permissions.map((p) => sanitizeText(p, 60));
      }
      current.licenseType = acc.licenseType;
      break;
    }

    case 'on_hold':
      nextAppStatus = 'on_hold';
      current.status = 'under_review';
      break;

    case 'reject':
      nextAppStatus = 'rejected';
      current.status = 'rejected';
      nextAccessStatus = 'not_provisioned';
      if (accIdx !== -1) {
        accounts[accIdx].activationTokenHash = null;
        accounts[accIdx].accountStatus = 'rejected';
        accounts[accIdx].updatedAt = nowIso;
      }
      break;

    case 'revoke_access':
      nextAccessStatus = 'revoked';
      if (accIdx !== -1) {
        accounts[accIdx].revokedAt = nowIso;
        accounts[accIdx].activationTokenHash = null;
        accounts[accIdx].accountStatus = 'revoked';
        accounts[accIdx].updatedAt = nowIso;
      }
      current.accessStatus = 'rejected';
      break;

    case 'assign_admin':
      current.assignedAdmin = assignedAdmin ? sanitizeText(assignedAdmin, 80) : null;
      break;

    default:
      throw Object.assign(new Error(`Unsupported action: ${action}`), { status: 400 });
  }

  current.applicationStatus = nextAppStatus;
  current.crmAccessStatus = nextAccessStatus;
  current.reviewedBy = sanitizeText(adminUser, 80);
  current.updatedAt = nowIso;

  const history = Array.isArray(current.statusHistory) ? [...current.statusHistory] : [];
  history.unshift({
    id: `HIS-${Date.now()}-${Math.floor(10 + Math.random() * 89)}`,
    previousAppStatus: prevAppStatus,
    newAppStatus: nextAppStatus,
    previousAccessStatus: prevAccessStatus,
    newAccessStatus: nextAccessStatus,
    changedBy: sanitizeText(adminUser, 80),
    reason: sanitizeText(reason || `Action: ${action}`, 300),
    createdAt: nowIso
  });
  current.statusHistory = history.slice(0, 100);

  requests[idx] = current;
  await writeAtomicJson(ACCESS_REQUESTS_FILE, requests);
  await writeAtomicJson(PLATFORM_ACCOUNTS_FILE, accounts);

  await recordAdminAuditLog({
    actor: adminUser,
    action: `APPLICATION_${String(action).toUpperCase()}`,
    entityType: 'application',
    entityId: current.id,
    targetEmail: normEmail,
    details: {
      previousAppStatus: prevAppStatus,
      newAppStatus: nextAppStatus,
      previousAccessStatus: prevAccessStatus,
      newAccessStatus: nextAccessStatus,
      role: accIdx !== -1 ? accounts[accIdx].role : current.userCategory,
      licenseType: accIdx !== -1 ? accounts[accIdx].licenseType : current.licenseType,
      reason: sanitizeText(reason, 200)
    }
  });

  const { accessToken: _hidden, ...safeRecord } = current;
  return {
    application: safeRecord,
    account: accIdx !== -1 ? sanitizeAccountForResponse(accounts[accIdx]) : null,
    activationLink,
    shouldSendInviteEmail
  };
}

function sanitizeAccountForResponse(acc) {
  if (!acc) return null;
  const {
    passwordHash: _ph,
    passwordSalt: _ps,
    activationTokenHash: _th,
    ...safe
  } = acc;
  return safe;
}

/**
 * Completes account activation using a verified expiring activation token.
 */
export async function activatePlatformAccount({ token, email, password }) {
  const normEmail = normalizeEmail(email);
  if (!token || !validateEmail(normEmail)) {
    throw Object.assign(new Error('Valid activation token and email are required.'), { status: 400 });
  }

  const accounts = readJsonArray(PLATFORM_ACCOUNTS_FILE);
  const idx = accounts.findIndex((a) => normalizeEmail(a.email) === normEmail);
  if (idx === -1) {
    throw Object.assign(new Error('Invalid or expired activation link.'), { status: 400 });
  }

  const acc = accounts[idx];
  const tokenHash = sha256Hex(token);
  if (!acc.activationTokenHash || acc.activationTokenHash !== tokenHash) {
    throw Object.assign(new Error('Invalid or already used activation link.'), { status: 400 });
  }
  if (acc.activationExpiresAt && Date.now() > Date.parse(acc.activationExpiresAt)) {
    throw Object.assign(new Error('This activation link has expired. Please request a new activation link.'), { status: 410 });
  }
  if (acc.revokedAt) {
    throw Object.assign(new Error('Access for this account has been revoked. Please contact support.'), { status: 403 });
  }

  if (!acc.passwordHash) {
    if (!password || String(password).length < 8) {
      throw Object.assign(new Error('Please choose a strong password (minimum 8 characters) to activate your account.'), { status: 400 });
    }
    const hashed = hashPasswordWithSalt(String(password));
    acc.passwordSalt = hashed.salt;
    acc.passwordHash = hashed.hash;
  } else if (password && String(password).length >= 8) {
    const hashed = hashPasswordWithSalt(String(password));
    acc.passwordSalt = hashed.salt;
    acc.passwordHash = hashed.hash;
  }

  const nowIso = new Date().toISOString();
  acc.emailVerified = true;
  acc.activatedAt = nowIso;
  acc.accountStatus = 'active';
  acc.activationTokenHash = null; // Single-use token invalidated immediately
  acc.updatedAt = nowIso;
  accounts[idx] = acc;
  await writeAtomicJson(PLATFORM_ACCOUNTS_FILE, accounts);

  // Sync linked application record status
  const requests = readJsonArray(ACCESS_REQUESTS_FILE);
  const rIdx = requests.findIndex((r) => r.id === acc.applicationId || normalizeEmail(r.email) === normEmail);
  if (rIdx !== -1) {
    const prevAccess = requests[rIdx].crmAccessStatus || 'invitation_sent';
    requests[rIdx].crmAccessStatus = 'account_activated';
    requests[rIdx].accessStatus = 'active';
    requests[rIdx].updatedAt = nowIso;
    requests[rIdx].statusHistory = [
      {
        id: `HIS-${Date.now()}`,
        previousAppStatus: requests[rIdx].applicationStatus || 'approved',
        newAppStatus: requests[rIdx].applicationStatus || 'approved',
        previousAccessStatus: prevAccess,
        newAccessStatus: 'account_activated',
        changedBy: normEmail,
        reason: 'User verified email and activated platform account.',
        createdAt: nowIso
      },
      ...(Array.isArray(requests[rIdx].statusHistory) ? requests[rIdx].statusHistory : [])
    ];
    await writeAtomicJson(ACCESS_REQUESTS_FILE, requests);
  }

  await recordAdminAuditLog({
    actor: normEmail,
    action: 'ACCOUNT_ACTIVATED',
    entityType: 'account',
    entityId: acc.id,
    targetEmail: normEmail,
    details: { role: acc.role, licenseType: acc.licenseType }
  });

  return sanitizeAccountForResponse(acc);
}

/**
 * Secure platform user login verification.
 * Does not expose account details to unauthorized visitors.
 */
export function authenticatePlatformUser({ email, password }) {
  const normEmail = normalizeEmail(email);
  if (!validateEmail(normEmail) || !password) {
    return { authenticated: false, code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' };
  }

  const accounts = readJsonArray(PLATFORM_ACCOUNTS_FILE);
  const acc = accounts.find((a) => normalizeEmail(a.email) === normEmail);
  if (!acc || !acc.passwordHash || !acc.passwordSalt) {
    return { authenticated: false, code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' };
  }

  const validPwd = verifyPassword(String(password), acc.passwordSalt, acc.passwordHash);
  if (!validPwd) {
    return { authenticated: false, code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' };
  }

  // Only after verifying the user's own password do we report application/activation state securely!
  if (acc.revokedAt || acc.accountStatus === 'revoked') {
    return {
      authenticated: false,
      code: 'ACCESS_REVOKED',
      message: 'Your platform access is currently inactive. Please contact support@way2better.com.'
    };
  }
  if (acc.accountStatus === 'pending_approval') {
    return {
      authenticated: false,
      code: 'PENDING_APPROVAL',
      message: 'Your application is currently under review by our administration team. You will receive an invitation email once approved.'
    };
  }
  if (!acc.activatedAt || !acc.emailVerified) {
    return {
      authenticated: false,
      code: 'ACTIVATION_REQUIRED',
      message: 'Your account has been approved! Please verify your email using the activation link sent to your inbox, or request a new activation link below.'
    };
  }

  return {
    authenticated: true,
    code: 'OK',
    user: sanitizeAccountForResponse(acc)
  };
}

/**
 * Generates a fresh activation token for an already-approved, unactivated user.
 */
export async function issueResendActivationLink(email) {
  const normEmail = normalizeEmail(email);
  const accounts = readJsonArray(PLATFORM_ACCOUNTS_FILE);
  const idx = accounts.findIndex((a) => normalizeEmail(a.email) === normEmail);
  if (idx === -1) return null;

  const acc = accounts[idx];
  if (acc.revokedAt || acc.accountStatus === 'pending_approval' || acc.accountStatus === 'rejected' || acc.activatedAt) {
    return null;
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
  const baseUrl = (process.env.VITE_MARKETING_URL || process.env.MARKETING_URL || 'https://www.way2better.com').replace(/\/+$/, '');
  const activationLink = `${baseUrl}/login?activate_token=${rawToken}&email=${encodeURIComponent(normEmail)}`;

  acc.activationTokenHash = sha256Hex(rawToken);
  acc.activationExpiresAt = expiresAt;
  acc.invitedAt = nowIso;
  acc.updatedAt = nowIso;
  accounts[idx] = acc;
  await writeAtomicJson(PLATFORM_ACCOUNTS_FILE, accounts);

  return { account: sanitizeAccountForResponse(acc), activationLink };
}

/* ============================================================================
 * 5. UNIFIED ALL FORM SUBMISSIONS REPOSITORY
 * ============================================================================ */

export function getUnifiedSubmissions({
  formType = 'all',
  status = 'all',
  accessStatus = 'all',
  consent = 'all',
  verification = 'all',
  moderation = 'all',
  search = '',
  sortOrder = 'desc',
  startDate = null,
  endDate = null,
  page = 1,
  limit = 20
} = {}) {
  const submissions = [];

  // 1. User Applications / Access Requests
  for (const app of getAllAccessRequests()) {
    const { appStatus, accessStatus: accStatus } = deriveLifecycle(app);
    const cat = normalizeCategory(app.userCategory || app.role);
    const isVerified = Boolean(app.emailVerified === true);
    submissions.push({
      id: app.id,
      formType: 'platform_application',
      formTypeLabel: 'Free Trial / Access Application',
      fullName: app.fullName || 'Applicant',
      email: normalizeEmail(app.email),
      phone: app.phone || '',
      userCategory: cat,
      userCategoryLabel: USER_CATEGORY_LABELS[cat] || 'Student',
      institution: app.institution || '',
      purpose: app.purpose || '',
      platformInterests: Array.isArray(app.platformInterests) ? app.platformInterests : [],
      emailVerified: isVerified,
      emailVerifiedAt: isVerified ? (app.emailVerifiedAt || null) : null,
      emailVerificationStatus: isVerified ? 'verified' : 'legacy_unverified',
      spamStatus: app.spamStatus || 'clean',
      spamScore: Number(app.spamScore) || 0,
      spamReasons: Array.isArray(app.spamReasons) ? app.spamReasons : [],
      applicationStatus: appStatus,
      accessStatus: accStatus,
      assignedAdmin: app.assignedAdmin || null,
      marketingConsent: Boolean(app.marketingConsent),
      source: app.source || 'website',
      originalPayload: app.originalPayload || app,
      createdAt: app.createdAt || new Date().toISOString(),
      updatedAt: app.updatedAt || app.createdAt || new Date().toISOString()
    });
  }

  // 2. Contact Enquiries
  for (const enq of readJsonArray(CONTACT_ENQUIRIES_FILE)) {
    const consentRec = getLatestConsentByEmail(enq.email);
    submissions.push({
      id: enq.id,
      formType: 'contact_enquiry',
      formTypeLabel: 'Contact Form',
      fullName: enq.fullName || 'Visitor',
      email: normalizeEmail(enq.email),
      phone: enq.phone || '',
      userCategory: enq.category === 'institution' ? 'college_admin' : 'other',
      userCategoryLabel: enq.category === 'institution' ? 'Institution' : 'Contact Enquiry',
      institution: enq.institution || '',
      applicationStatus: enq.resolutionStatus || 'new',
      accessStatus: 'not_provisioned',
      assignedAdmin: enq.assignedAdmin || null,
      marketingConsent: Boolean(consentRec?.marketingConsent),
      source: enq.source || 'contact_page',
      originalPayload: enq.originalPayload || enq,
      createdAt: enq.createdAt || new Date().toISOString(),
      updatedAt: enq.updatedAt || enq.createdAt || new Date().toISOString()
    });
  }

  // 3. Institutional Consultation Inquiries
  for (const col of readJsonArray(COLLEGE_INQUIRIES_FILE)) {
    submissions.push({
      id: col.id,
      formType: 'college_inquiry',
      formTypeLabel: 'Institutional Demo Request',
      fullName: col.contactName || col.name || 'Institutional Leader',
      email: normalizeEmail(col.email),
      phone: col.phone || '',
      userCategory: 'college_admin',
      userCategoryLabel: 'Institution',
      institution: col.collegeName || '',
      applicationStatus: col.resolutionStatus || 'new',
      accessStatus: 'not_provisioned',
      assignedAdmin: col.assignedAdmin || null,
      marketingConsent: false,
      source: col.source || 'institutional_consultation',
      originalPayload: col,
      createdAt: col.createdAt || new Date().toISOString(),
      updatedAt: col.updatedAt || col.createdAt || new Date().toISOString()
    });
  }

  // 4. Newsletter Subscriptions
  for (const sub of getAllNewsletterSubscribers()) {
    submissions.push({
      id: sub.id,
      formType: 'newsletter_subscription',
      formTypeLabel: 'Newsletter Subscription',
      fullName: sub.name || 'Newsletter Subscriber',
      email: sub.email,
      phone: '',
      userCategory: sub.userCategory || 'other',
      userCategoryLabel: USER_CATEGORY_LABELS[sub.userCategory] || 'Subscriber',
      institution: '',
      applicationStatus: sub.subscriptionStatus === 'active' ? 'approved' : 'on_hold',
      accessStatus: 'not_provisioned',
      assignedAdmin: null,
      marketingConsent: sub.subscriptionStatus === 'active',
      source: sub.source || 'website_footer',
      originalPayload: sub,
      createdAt: sub.subscribedAt,
      updatedAt: sub.updatedAt
    });
  }

  // 5. Student Career Readiness Assessments
  for (const stu of readJsonArray(STUDENT_ASSESSMENTS_FILE)) {
    const info = stu.student || stu.studentInfo || {};
    if (!info.email && !info.name) continue;
    submissions.push({
      id: stu.id || `ASSESS-${Date.now()}`,
      formType: 'student_assessment',
      formTypeLabel: 'Student Readiness Assessment',
      fullName: info.name || 'Student Candidate',
      email: normalizeEmail(info.email || ''),
      phone: info.phone || '',
      userCategory: 'student',
      userCategoryLabel: 'Student',
      institution: info.college || '',
      applicationStatus: 'approved',
      accessStatus: 'not_provisioned',
      assignedAdmin: null,
      marketingConsent: false,
      source: 'student_career_assessment',
      originalPayload: stu,
      createdAt: stu.createdAt || stu.savedAt || new Date().toISOString(),
      updatedAt: stu.createdAt || stu.savedAt || new Date().toISOString()
    });
  }

  let filtered = submissions;

  if (startDate && endDate) {
    const startMs = startDate.getTime();
    const endMs = endDate.getTime();
    filtered = filtered.filter((s) => {
      const t = new Date(s.createdAt).getTime();
      return !Number.isNaN(t) && t >= startMs && t <= endMs;
    });
  }

  if (formType && formType !== 'all') {
    filtered = filtered.filter((s) => s.formType === formType);
  }
  if (status && status !== 'all') {
    filtered = filtered.filter((s) => s.applicationStatus === status);
  }
  if (accessStatus && accessStatus !== 'all') {
    filtered = filtered.filter((s) => s.accessStatus === accessStatus);
  }
  if (consent === 'yes') {
    filtered = filtered.filter((s) => s.marketingConsent === true);
  } else if (consent === 'no') {
    filtered = filtered.filter((s) => s.marketingConsent === false);
  }
  if (verification === 'verified') {
    filtered = filtered.filter((s) => s.emailVerified === true);
  } else if (verification === 'legacy_unverified' || verification === 'unverified') {
    filtered = filtered.filter((s) => s.emailVerified !== true);
  }
  if (moderation === 'flagged_review' || moderation === 'suspicious') {
    filtered = filtered.filter((s) => s.spamStatus === 'flagged_review');
  } else if (moderation === 'clean') {
    filtered = filtered.filter((s) => (s.spamStatus || 'clean') === 'clean');
  }
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter(
      (s) =>
        (s.id || '').toLowerCase().includes(q) ||
        (s.fullName || '').toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q) ||
        (s.institution || '').toLowerCase().includes(q) ||
        (s.formTypeLabel || '').toLowerCase().includes(q)
    );
  }

  filtered.sort((a, b) => {
    const tA = new Date(a.createdAt).getTime();
    const tB = new Date(b.createdAt).getTime();
    return sortOrder === 'asc' ? tA - tB : tB - tA;
  });

  const total = filtered.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const pageLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
  const paginated = filtered.slice((pageNum - 1) * pageLimit, pageNum * pageLimit);

  return {
    submissions: paginated,
    pagination: {
      total,
      page: pageNum,
      limit: pageLimit,
      totalPages: Math.max(1, Math.ceil(total / pageLimit))
    }
  };
}

/* ============================================================================
 * 6. NOTES & FOLLOW-UPS
 * ============================================================================ */

export async function addAdminNote({ entityType = 'application', entityId, email = '', note, adminUser = 'admin' }) {
  if (!note || !String(note).trim()) throw new Error('Note text is required.');
  const notes = readJsonArray(ADMIN_NOTES_FILE);
  const entry = {
    id: `NOTE-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    entityType: sanitizeText(entityType, 32),
    entityId: sanitizeText(entityId || '', 80),
    email: normalizeEmail(email),
    note: sanitizeText(note, 2000),
    createdBy: sanitizeText(adminUser, 80),
    createdAt: new Date().toISOString()
  };
  notes.unshift(entry);
  await writeAtomicJson(ADMIN_NOTES_FILE, notes.slice(0, 5000));
  await recordAdminAuditLog({
    actor: adminUser,
    action: 'ADMIN_NOTE_ADDED',
    entityType,
    entityId,
    targetEmail: email,
    details: { notePreview: entry.note.slice(0, 120) }
  });
  return entry;
}

export async function createFollowUp({
  entityType = 'application',
  entityId,
  email = '',
  title,
  dueDate,
  assignedTo = '',
  adminUser = 'admin'
}) {
  if (!title || !dueDate) throw new Error('Follow-up title and due date are required.');
  const items = readJsonArray(FOLLOW_UPS_FILE);
  const entry = {
    id: `FUP-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    entityType: sanitizeText(entityType, 32),
    entityId: sanitizeText(entityId || '', 80),
    email: normalizeEmail(email),
    title: sanitizeText(title, 200),
    dueDate: new Date(dueDate).toISOString(),
    status: 'pending',
    assignedTo: sanitizeText(assignedTo || adminUser, 80),
    createdBy: sanitizeText(adminUser, 80),
    completedAt: null,
    createdAt: new Date().toISOString()
  };
  items.unshift(entry);
  await writeAtomicJson(FOLLOW_UPS_FILE, items.slice(0, 5000));
  await recordAdminAuditLog({
    actor: adminUser,
    action: 'FOLLOW_UP_SCHEDULED',
    entityType,
    entityId,
    targetEmail: email,
    details: { title: entry.title, dueDate: entry.dueDate }
  });
  return entry;
}

export async function completeFollowUp(followUpId, adminUser = 'admin') {
  const items = readJsonArray(FOLLOW_UPS_FILE);
  const idx = items.findIndex((f) => f.id === followUpId);
  if (idx === -1) return null;
  items[idx] = {
    ...items[idx],
    status: 'completed',
    completedAt: new Date().toISOString()
  };
  await writeAtomicJson(FOLLOW_UPS_FILE, items);
  await recordAdminAuditLog({
    actor: adminUser,
    action: 'FOLLOW_UP_COMPLETED',
    entityType: items[idx].entityType,
    entityId: items[idx].entityId,
    targetEmail: items[idx].email,
    details: { followUpId }
  });
  return items[idx];
}

/* ============================================================================
 * 7. USER 360 PROFILE
 * ============================================================================ */

export function getUser360Profile(idOrEmail) {
  const allApps = getAllAccessRequests();
  const targetNorm = normalizeEmail(idOrEmail);

  let primaryApp =
    allApps.find((a) => a.id === idOrEmail) ||
    allApps.find((a) => normalizeEmail(a.email) === targetNorm) ||
    null;

  const enquiries = getAllContactEnquiries();
  const matchedEnquiry = enquiries.find((e) => e.id === idOrEmail || normalizeEmail(e.email) === targetNorm) || null;
  const email = primaryApp ? normalizeEmail(primaryApp.email) : matchedEnquiry ? normalizeEmail(matchedEnquiry.email) : targetNorm;

  if (!email && !primaryApp && !matchedEnquiry) return null;

  const allAppsForEmail = allApps.filter((a) => normalizeEmail(a.email) === email);
  if (!primaryApp && allAppsForEmail.length > 0) primaryApp = allAppsForEmail[0];

  const lifecycle = primaryApp ? deriveLifecycle(primaryApp) : { appStatus: 'new', accessStatus: 'not_provisioned', account: null };
  const account = lifecycle.account || readJsonArray(PLATFORM_ACCOUNTS_FILE).find((a) => normalizeEmail(a.email) === email) || null;

  const allEnquiriesForEmail = enquiries.filter((e) => normalizeEmail(e.email) === email);
  const newsletterSub = getAllNewsletterSubscribers().find((s) => s.email === email) || null;
  const consentHistory = readJsonArray(CONSENT_RECORDS_FILE).filter((c) => normalizeEmail(c.email) === email);
  const notes = readJsonArray(ADMIN_NOTES_FILE).filter(
    (n) => (email && normalizeEmail(n.email) === email) || (primaryApp && n.entityId === primaryApp.id) || (matchedEnquiry && n.entityId === matchedEnquiry.id)
  );
  const followUps = readJsonArray(FOLLOW_UPS_FILE).filter(
    (f) => (email && normalizeEmail(f.email) === email) || (primaryApp && f.entityId === primaryApp.id)
  );
  const sentEmails = readJsonArray(SENT_EMAILS_FILE)
    .filter((m) => normalizeEmail(m.to) === email)
    .map((m) => ({
      id: m.id,
      subject: m.subject,
      type: m.type,
      deliveryStatus: m.deliveryStatus,
      dispatchMode: m.dispatchMode,
      dispatched: m.dispatched,
      error: m.error,
      timestamp: m.timestamp
    }))
    .slice(0, 50);

  const auditLogs = getAdminAuditLogs({ email, limit: 50 });

  return {
    id: primaryApp?.id || matchedEnquiry?.id || account?.id || email,
    personal: {
      fullName: primaryApp?.fullName || matchedEnquiry?.fullName || account?.fullName || newsletterSub?.name || 'Unknown User',
      email,
      maskedEmail: maskEmail(email),
      phone: primaryApp?.phone || matchedEnquiry?.phone || '',
      countryCode: primaryApp?.countryCode || '+91',
      city: primaryApp?.city || '',
      state: primaryApp?.state || '',
      preferredLanguage: primaryApp?.preferredLanguage || 'English',
      userCategory: primaryApp ? normalizeCategory(primaryApp.userCategory || primaryApp.role) : matchedEnquiry?.category === 'institution_demo' ? 'college_admin' : 'other',
      userCategoryLabel:
        primaryApp?.roleLabel ||
        USER_CATEGORY_LABELS[normalizeCategory(primaryApp?.userCategory || primaryApp?.role)] ||
        'Visitor'
    },
    academicOrProfessional: primaryApp?.academicOrProfessional || {
      institution: primaryApp?.institution || matchedEnquiry?.institution || '',
      degree: primaryApp?.program || '',
      graduationYear: primaryApp?.graduationYear || ''
    },
    interests: {
      platformInterests: primaryApp?.platformInterests || newsletterSub?.interestAreas || [],
      careerDomain: primaryApp?.academicOrProfessional?.careerDomain || '',
      targetJobRole: primaryApp?.academicOrProfessional?.targetJobRole || '',
      discoverySource: primaryApp?.discoverySource || primaryApp?.source || matchedEnquiry?.source || 'website',
      additionalNotes: primaryApp?.purpose || matchedEnquiry?.message || ''
    },
    applicationStatus: lifecycle.appStatus,
    accessStatus: lifecycle.accessStatus,
    account: sanitizeAccountForResponse(account),
    invitationHistory: account?.invitationHistory || [],
    applications: allAppsForEmail.map(({ accessToken: _t, ...rest }) => rest),
    enquiries: allEnquiriesForEmail,
    originalPayload: primaryApp?.originalPayload || matchedEnquiry?.originalPayload || null,
    marketingPreferences: {
      marketingConsent: Boolean(primaryApp?.marketingConsent || consentHistory[0]?.marketingConsent),
      newsletterSubscribed: Boolean(newsletterSub && newsletterSub.subscriptionStatus === 'active'),
      unsubscribedAt: newsletterSub?.unsubscribedAt || null,
      consentHistory
    },
    communicationHistory: sentEmails,
    adminNotes: notes,
    followUps,
    statusTimeline: primaryApp?.statusHistory || [],
    auditLogs
  };
}

/* ============================================================================
 * 8. LEAD SEGMENTATION & SAVED AUDIENCES
 * ============================================================================ */

export function queryLeadSegment(criteria = {}) {
  const byEmail = new Map();

  // Merge applications
  for (const app of getAllAccessRequests()) {
    const email = normalizeEmail(app.email);
    if (!email) continue;
    const { appStatus, accessStatus } = deriveLifecycle(app);
    const cat = normalizeCategory(app.userCategory || app.role);
    byEmail.set(email, {
      id: app.id,
      fullName: app.fullName || '',
      email,
      userCategory: cat,
      userCategoryLabel: USER_CATEGORY_LABELS[cat] || 'Student',
      institution: app.institution || '',
      department: app.academicOrProfessional?.department || app.program || '',
      graduationYear: app.graduationYear || app.academicOrProfessional?.graduationYear || '',
      careerDomain: app.academicOrProfessional?.careerDomain || '',
      city: app.city || '',
      state: app.state || '',
      platformInterests: Array.isArray(app.platformInterests) ? app.platformInterests : [],
      source: app.source || 'website',
      applicationStatus: appStatus,
      accessStatus,
      marketingConsent: Boolean(app.marketingConsent),
      unsubscribed: false,
      createdAt: app.createdAt
    });
  }

  // Merge newsletter subscribers (respecting unsubscribe status!)
  for (const sub of getAllNewsletterSubscribers()) {
    const existing = byEmail.get(sub.email);
    const isUnsub = sub.subscriptionStatus === 'unsubscribed';
    if (existing) {
      existing.unsubscribed = isUnsub;
      if (!isUnsub && sub.consentStatus === 'opted_in') existing.marketingConsent = true;
      if (sub.interestAreas?.length) {
        existing.platformInterests = Array.from(new Set([...existing.platformInterests, ...sub.interestAreas]));
      }
    } else {
      byEmail.set(sub.email, {
        id: sub.id,
        fullName: sub.name || 'Subscriber',
        email: sub.email,
        userCategory: normalizeCategory(sub.userCategory || 'other'),
        userCategoryLabel: USER_CATEGORY_LABELS[normalizeCategory(sub.userCategory || 'other')] || 'Other',
        institution: '',
        department: '',
        graduationYear: '',
        careerDomain: '',
        city: '',
        state: '',
        platformInterests: sub.interestAreas || [],
        source: sub.source || 'newsletter',
        applicationStatus: 'approved',
        accessStatus: 'not_provisioned',
        marketingConsent: !isUnsub,
        unsubscribed: isUnsub,
        createdAt: sub.subscribedAt
      });
    }
  }

  // Merge institutional inquiries
  for (const col of readJsonArray(COLLEGE_INQUIRIES_FILE)) {
    const email = normalizeEmail(col.email);
    if (!email || byEmail.has(email)) continue;
    byEmail.set(email, {
      id: col.id,
      fullName: col.contactName || 'Institutional Leader',
      email,
      userCategory: 'college_admin',
      userCategoryLabel: 'Institution',
      institution: col.collegeName || '',
      department: col.designation || '',
      graduationYear: '',
      careerDomain: '',
      city: col.location || '',
      state: '',
      platformInterests: ['Institutional management'],
      source: col.source || 'college_inquiry',
      applicationStatus: col.resolutionStatus || 'new',
      accessStatus: 'not_provisioned',
      marketingConsent: false,
      unsubscribed: false,
      createdAt: col.createdAt
    });
  }

  let audience = Array.from(byEmail.values());

  if (criteria.excludeUnsubscribed !== false) {
    audience = audience.filter((u) => !u.unsubscribed);
  }
  if (criteria.userCategory && criteria.userCategory !== 'all') {
    const targetCat = normalizeCategory(criteria.userCategory);
    audience = audience.filter((u) => u.userCategory === targetCat);
  }
  if (criteria.applicationStatus && criteria.applicationStatus !== 'all') {
    audience = audience.filter((u) => u.applicationStatus === criteria.applicationStatus);
  }
  if (criteria.marketingConsent === 'consented') {
    audience = audience.filter((u) => u.marketingConsent === true && !u.unsubscribed);
  } else if (criteria.marketingConsent === 'non_consented') {
    audience = audience.filter((u) => u.marketingConsent === false);
  }
  if (criteria.graduationYear && String(criteria.graduationYear).trim()) {
    const gy = String(criteria.graduationYear).trim();
    audience = audience.filter((u) => String(u.graduationYear).includes(gy));
  }
  if (criteria.region && String(criteria.region).trim()) {
    const reg = String(criteria.region).trim().toLowerCase();
    audience = audience.filter(
      (u) => (u.city || '').toLowerCase().includes(reg) || (u.state || '').toLowerCase().includes(reg)
    );
  }
  if (criteria.department && String(criteria.department).trim()) {
    const dep = String(criteria.department).trim().toLowerCase();
    audience = audience.filter((u) => (u.department || '').toLowerCase().includes(dep));
  }
  if (criteria.careerInterest && String(criteria.careerInterest).trim()) {
    const ci = String(criteria.careerInterest).trim().toLowerCase();
    audience = audience.filter((u) => (u.careerDomain || '').toLowerCase().includes(ci));
  }
  if (criteria.featureInterest && String(criteria.featureInterest).trim()) {
    const fi = String(criteria.featureInterest).trim().toLowerCase();
    audience = audience.filter((u) =>
      (u.platformInterests || []).some((p) => p.toLowerCase().includes(fi))
    );
  }
  if (criteria.source && criteria.source !== 'all') {
    const src = String(criteria.source).toLowerCase();
    audience = audience.filter((u) => (u.source || '').toLowerCase().includes(src));
  }

  return {
    totalMatches: audience.length,
    consentedMatches: audience.filter((u) => u.marketingConsent && !u.unsubscribed).length,
    leads: audience.slice(0, 200)
  };
}

export function getSavedSegments() {
  return readJsonArray(LEAD_SEGMENTS_FILE).map((seg) => ({
    ...seg,
    liveCount: queryLeadSegment(seg.criteria || {}).totalMatches
  }));
}

export async function saveLeadSegment({ name, description = '', criteria = {}, adminUser = 'admin' }) {
  if (!name || !String(name).trim()) throw new Error('Segment name is required.');
  const list = readJsonArray(LEAD_SEGMENTS_FILE);
  const seg = {
    id: `SEG-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    name: sanitizeText(name, 120),
    description: sanitizeText(description, 300),
    criteria,
    createdBy: sanitizeText(adminUser, 80),
    createdAt: new Date().toISOString()
  };
  list.unshift(seg);
  await writeAtomicJson(LEAD_SEGMENTS_FILE, list);
  await recordAdminAuditLog({
    actor: adminUser,
    action: 'SEGMENT_CREATED',
    entityType: 'segment',
    entityId: seg.id,
    details: { name: seg.name, criteria }
  });
  return { ...seg, liveCount: queryLeadSegment(criteria).totalMatches };
}

export async function deleteLeadSegment(id, adminUser = 'admin') {
  const list = readJsonArray(LEAD_SEGMENTS_FILE);
  const filtered = list.filter((s) => s.id !== id);
  if (filtered.length === list.length) return false;
  await writeAtomicJson(LEAD_SEGMENTS_FILE, filtered);
  await recordAdminAuditLog({
    actor: adminUser,
    action: 'SEGMENT_DELETED',
    entityType: 'segment',
    entityId: id
  });
  return true;
}

/* ============================================================================
 * 9. EXECUTIVE OVERVIEW & LIVE SUPER ADMIN NOTIFICATIONS
 * ============================================================================ */

export function computeCrmOverview() {
  const allSubmissions = getUnifiedSubmissions({ limit: 10000 }).submissions;
  const enrichedApps = getEnrichedApplications({ limit: 10000 });
  const apps = enrichedApps.applications;
  const enquiries = getAllContactEnquiries();
  const subscribers = getAllNewsletterSubscribers();
  const accounts = readJsonArray(PLATFORM_ACCOUNTS_FILE);
  const followUps = readJsonArray(FOLLOW_UPS_FILE);
  const nowMs = Date.now();

  const totalSubmissions = allSubmissions.length;
  const totalRegisteredUsers = new Set(apps.map((a) => normalizeEmail(a.email))).size;
  const newApplications = enrichedApps.counts.new;
  const pendingAccessRequests = apps.filter(
    (a) => a.applicationStatus === 'new' || a.applicationStatus === 'under_review'
  ).length;
  const approvedApplications = enrichedApps.counts.approved;
  const accessGranted = apps.filter(
    (a) => a.crmAccessStatus === 'access_granted' || a.crmAccessStatus === 'invitation_sent' || a.crmAccessStatus === 'account_activated'
  ).length;
  const activatedAccounts = Math.max(
    enrichedApps.counts.account_activated,
    accounts.filter((a) => Boolean(a.activatedAt)).length
  );
  const rejectedApplications = enrichedApps.counts.rejected;
  const contactEnquiriesCount = enquiries.length;
  const activeNewsletterSubscribers = subscribers.filter((s) => s.subscriptionStatus === 'active').length;
  const pendingFollowUps = followUps.filter((f) => f.status === 'pending').length;
  const overdueFollowUps = followUps.filter((f) => f.status === 'pending' && Date.parse(f.dueDate) < nowMs).length;

  const institutionEnquiries = allSubmissions.filter(
    (s) => s.userCategory === 'college_admin' || s.userCategory === 'placement_officer' || s.formType === 'college_inquiry'
  ).length;
  const studentEnquiries = allSubmissions.filter(
    (s) => s.userCategory === 'student' || s.userCategory === 'fresh_graduate' || s.formType === 'student_assessment'
  ).length;

  const leadToUserConversionRate =
    totalSubmissions > 0 ? Number(((activatedAccounts / totalSubmissions) * 100).toFixed(1)) : 0;

  // 35-day calendar activity heatmap
  const heatmapMap = new Map();
  for (let i = 34; i >= 0; i -= 1) {
    const d = new Date(nowMs - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().split('T')[0];
    heatmapMap.set(key, 0);
  }
  for (const sub of allSubmissions) {
    const key = new Date(sub.createdAt).toISOString().split('T')[0];
    if (heatmapMap.has(key)) {
      heatmapMap.set(key, heatmapMap.get(key) + 1);
    }
  }
  const calendarHeatmap = Array.from(heatmapMap.entries()).map(([date, count]) => ({ date, count }));

  // Conversion Funnel
  const conversionFunnel = [
    { stage: 'Total Submissions', count: totalSubmissions },
    { stage: 'Platform Applications', count: apps.length },
    { stage: 'Approved Applications', count: approvedApplications },
    { stage: 'Access / Invitation Sent', count: accessGranted },
    { stage: 'Activated Accounts', count: activatedAccounts }
  ];

  // Category × Status Segmentation Matrix
  const matrixMap = new Map();
  for (const app of apps) {
    const cat = app.roleLabel || 'Student';
    if (!matrixMap.has(cat)) {
      matrixMap.set(cat, { category: cat, total: 0, new: 0, approved: 0, activated: 0, rejected: 0 });
    }
    const row = matrixMap.get(cat);
    row.total += 1;
    if (app.applicationStatus === 'new' || app.applicationStatus === 'under_review') row.new += 1;
    if (app.applicationStatus === 'approved') row.approved += 1;
    if (app.crmAccessStatus === 'account_activated') row.activated += 1;
    if (app.applicationStatus === 'rejected') row.rejected += 1;
  }

  return {
    kpis: {
      totalSubmissions,
      totalRegisteredUsers,
      newApplications,
      pendingAccessRequests,
      approvedApplications,
      accessGranted,
      activatedAccounts,
      rejectedApplications,
      contactEnquiries: contactEnquiriesCount,
      newsletterSubscribers: activeNewsletterSubscribers,
      pendingFollowUps,
      overdueFollowUps,
      leadToUserConversionRate,
      institutionEnquiries,
      studentEnquiries
    },
    calendarHeatmap,
    conversionFunnel,
    statusDistribution: enrichedApps.counts,
    segmentationMatrix: Array.from(matrixMap.values()),
    recentActivities: allSubmissions.slice(0, 12).map((s) => ({
      id: s.id,
      formType: s.formType,
      formTypeLabel: s.formTypeLabel,
      fullName: s.fullName,
      email: s.email,
      institution: s.institution,
      applicationStatus: s.applicationStatus,
      accessStatus: s.accessStatus,
      createdAt: s.createdAt
    }))
  };
}

export function getAdminNotifications() {
  const readMap = readJsonObject(NOTIF_READ_FILE);
  const alerts = [];
  const nowMs = Date.now();

  // 1. New applications awaiting review
  const apps = getEnrichedApplications({ limit: 500 }).applications;
  for (const app of apps.filter((a) => a.applicationStatus === 'new').slice(0, 10)) {
    alerts.push({
      id: `NOTIF-APP-${app.id}`,
      severity: 'info',
      category: 'new_application',
      title: `New Application: ${app.fullName}`,
      description: `${app.roleLabel} (${app.institution || app.email}) awaiting approval.`,
      entityId: app.id,
      email: app.email,
      createdAt: app.createdAt,
      read: Boolean(readMap[`NOTIF-APP-${app.id}`])
    });
  }

  // 2. Approved/invited users who haven't activated after 24h
  for (const app of apps.filter((a) => a.crmAccessStatus === 'invitation_sent' && a.invitedAt && nowMs - Date.parse(a.invitedAt) > 24 * 60 * 60 * 1000).slice(0, 10)) {
    alerts.push({
      id: `NOTIF-UNACT-${app.id}`,
      severity: 'warning',
      category: 'unactivated_account',
      title: `Unactivated Invitation: ${app.fullName}`,
      description: `Invited ${app.email} has not yet completed account activation.`,
      entityId: app.id,
      email: app.email,
      createdAt: app.invitedAt,
      read: Boolean(readMap[`NOTIF-UNACT-${app.id}`])
    });
  }

  // 3. New contact enquiries & institutional demo requests
  const enquiries = getAllContactEnquiries({ status: 'new' });
  for (const enq of enquiries.slice(0, 10)) {
    alerts.push({
      id: `NOTIF-ENQ-${enq.id}`,
      severity: enq.category === 'institution_demo' ? 'high' : 'info',
      category: enq.category === 'institution_demo' ? 'institution_demo' : 'contact_enquiry',
      title: enq.category === 'institution_demo' ? `Institution Demo Request: ${enq.institution}` : `New Contact Enquiry: ${enq.fullName}`,
      description: enq.subject,
      entityId: enq.id,
      email: enq.email,
      createdAt: enq.createdAt,
      read: Boolean(readMap[`NOTIF-ENQ-${enq.id}`])
    });
  }

  // 4. Overdue follow-ups
  for (const fu of readJsonArray(FOLLOW_UPS_FILE).filter((f) => f.status === 'pending' && Date.parse(f.dueDate) < nowMs).slice(0, 10)) {
    alerts.push({
      id: `NOTIF-FUP-${fu.id}`,
      severity: 'high',
      category: 'overdue_followup',
      title: `Overdue Follow-up: ${fu.title}`,
      description: `Due ${new Date(fu.dueDate).toLocaleDateString('en-IN')} (${fu.email || fu.entityId})`,
      entityId: fu.entityId,
      email: fu.email,
      createdAt: fu.dueDate,
      read: Boolean(readMap[`NOTIF-FUP-${fu.id}`])
    });
  }

  // 5. Failed email deliveries (recent)
  for (const m of readJsonArray(SENT_EMAILS_FILE).filter((e) => !e.dispatched && e.deliveryStatus === 'failed').slice(0, 5)) {
    alerts.push({
      id: `NOTIF-MAIL-${m.id}`,
      severity: 'high',
      category: 'email_delivery_failed',
      title: `Email Delivery Failed: ${m.type || 'EMAIL'}`,
      description: `To ${m.to} — ${m.error || 'Provider rejected or unconfigured'}`,
      entityId: m.id,
      email: m.to,
      createdAt: m.timestamp,
      read: Boolean(readMap[`NOTIF-MAIL-${m.id}`])
    });
  }

  alerts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return {
    unreadCount: alerts.filter((a) => !a.read).length,
    notifications: alerts
  };
}

export async function markNotificationRead(notificationId) {
  const readMap = readJsonObject(NOTIF_READ_FILE);
  readMap[notificationId] = new Date().toISOString();
  await writeAtomicJson(NOTIF_READ_FILE, readMap);
  return true;
}
