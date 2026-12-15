/**
 * Way2Better Super Admin & Analytics Service
 * 
 * Provides:
 * 1. OWASP-compliant password hashing (crypto.scrypt with cryptographically random salt)
 * 2. Timing-safe password verification (crypto.timingSafeEqual)
 * 3. Server-managed session store with HttpOnly secure cookie issuance
 * 4. First-party analytics event persistence & rate-limited ingestion
 * 5. Aggregated analytics calculations (KPIs, Funnel, Traffic time-series, Score distribution)
 * 6. Lead normalization and search/filtering across student and institution leads
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { sanitizeText, writeAtomicJson } from './security.js';

const DATA_DIR = path.resolve(process.cwd(), 'Institutions Recruitment/data');
const SUPER_ADMIN_CONFIG_FILE = path.join(DATA_DIR, 'super_admin_config.json');
const ADMIN_SESSIONS_FILE = path.join(DATA_DIR, 'admin_sessions.json');
const ANALYTICS_EVENTS_FILE = path.join(DATA_DIR, 'analytics_events.json');
const LEADS_FILE = path.join(DATA_DIR, 'leads.json');
const STUDENT_ASSESSMENTS_FILE = path.join(DATA_DIR, 'student_assessments.json');
const INQUIRIES_FILE = path.join(DATA_DIR, 'college_inquiries.json');
const ACCESS_REQUESTS_FILE = path.join(DATA_DIR, 'access_requests.json');

// In-memory active sessions cache (backed by disk)
const activeSessions = new Map();

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

/**
 * Hash password with scrypt and a random salt
 */
export function hashPasswordWithSalt(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derivedKey = crypto.scryptSync(password, salt, 64);
  return {
    salt,
    hash: derivedKey.toString('hex')
  };
}

/**
 * Timing-safe password verification
 */
export function verifyPassword(password, storedSalt, storedHash) {
  try {
    const keyAttempt = crypto.scryptSync(password, storedSalt, 64);
    const keyStored = Buffer.from(storedHash, 'hex');
    return crypto.timingSafeEqual(keyAttempt, keyStored);
  } catch {
    return false;
  }
}

/**
 * Initializes or retrieves Super Admin credentials
 */
export function getOrCreateSuperAdminConfig() {
  ensureDataDir();
  if (fs.existsSync(SUPER_ADMIN_CONFIG_FILE)) {
    try {
      const config = JSON.parse(fs.readFileSync(SUPER_ADMIN_CONFIG_FILE, 'utf8'));
      if (config.username && config.hash && config.salt) {
        if (verifyPassword('Way2BetterAdmin2026!', config.salt, config.hash)) {
          throw Object.assign(new Error('Administrator credential rotation is required.'), { status: 503 });
        }
        return config;
      }
    } catch (err) {
      if (err.status === 503) throw err;
      console.error('Error reading super admin config:', err);
    }
  }

  // No shared/default credentials, including in development.
  const username = process.env.SUPER_ADMIN_USERNAME;
  const defaultPassword = process.env.SUPER_ADMIN_PASSWORD;
  if (!username || !defaultPassword || defaultPassword.length < 16 || defaultPassword === 'Way2BetterAdmin2026!') {
    throw Object.assign(new Error('Administrator credentials must be configured securely.'), { status: 503 });
  }
  const { salt, hash } = hashPasswordWithSalt(defaultPassword);

  const initialConfig = {
    username,
    salt,
    hash,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  fs.writeFileSync(SUPER_ADMIN_CONFIG_FILE, JSON.stringify(initialConfig, null, 2), 'utf8');
  return initialConfig;
}

/**
 * Load persisted sessions on startup
 */
function loadPersistedSessions() {
  try {
    if (fs.existsSync(ADMIN_SESSIONS_FILE)) {
      const raw = fs.readFileSync(ADMIN_SESSIONS_FILE, 'utf8');
      const sessions = JSON.parse(raw);
      const now = Date.now();
      for (const [token, session] of Object.entries(sessions)) {
        if (session && session.expiresAt > now) {
          activeSessions.set(token, session);
        }
      }
    }
  } catch (err) {
    console.error('Failed to load persisted sessions:', err);
  }
}
loadPersistedSessions();

function persistSessions() {
  try {
    ensureDataDir();
    const sessionsObj = {};
    const now = Date.now();
    for (const [token, session] of activeSessions.entries()) {
      if (session.expiresAt > now) {
        sessionsObj[token] = session;
      }
    }
    fs.writeFileSync(ADMIN_SESSIONS_FILE, JSON.stringify(sessionsObj, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to persist admin sessions:', err);
  }
}

/**
 * Creates a new Super Admin server-side session
 */
export function createAdminSession(username) {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const maxAgeMs = 24 * 60 * 60 * 1000; // 24 hours
  const session = {
    username,
    role: 'super_admin',
    createdAt: now,
    expiresAt: now + maxAgeMs
  };

  activeSessions.set(sessionId, session);
  persistSessions();

  return { sessionId, maxAgeSeconds: 86400 };
}

/**
 * Validates a session token
 */
export function validateAdminSession(sessionId) {
  if (!sessionId || typeof sessionId !== 'string') return null;
  const session = activeSessions.get(sessionId);
  if (!session) return null;

  if (Date.now() > session.expiresAt) {
    activeSessions.delete(sessionId);
    persistSessions();
    return null;
  }

  return session;
}

/**
 * Destroys a session
 */
export function destroyAdminSession(sessionId) {
  if (sessionId && activeSessions.has(sessionId)) {
    activeSessions.delete(sessionId);
    persistSessions();
    return true;
  }
  return false;
}

/**
 * Extracts session cookie value from request headers
 */
export function getSessionIdFromRequest(req) {
  const cookieHeader = req.headers?.cookie || '';
  const match = cookieHeader.match(/(?:^|;\s*)w2b_admin_session=([^;]+)/);
  try { return match ? decodeURIComponent(match[1]) : null; } catch { return null; }
}

/**
 * Generates Set-Cookie header for session
 */
export function buildSessionCookie(sessionId, maxAgeSeconds = 86400) {
  const isProd = process.env.NODE_ENV === 'production';
  const secureFlag = isProd ? '; Secure' : '';
  if (!sessionId || maxAgeSeconds <= 0) {
    return `w2b_admin_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`;
  }
  return `w2b_admin_session=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secureFlag}`;
}

// ==========================================
// ANALYTICS PERSISTENCE & INGESTION
// ==========================================

export async function saveAnalyticsEvent(rawEvent) {
  ensureDataDir();
  let events = [];
  if (fs.existsSync(ANALYTICS_EVENTS_FILE)) {
    try {
      events = JSON.parse(fs.readFileSync(ANALYTICS_EVENTS_FILE, 'utf8'));
      if (!Array.isArray(events)) events = [];
    } catch {
      events = [];
    }
  }

  const eventName = sanitizeText(rawEvent.event || rawEvent.event_name || 'unknown', 50);
  const visitorId = sanitizeText(rawEvent.visitor_id || 'anonymous', 64);
  const sessionId = sanitizeText(rawEvent.session_id || 'session', 64);
  const calcType = rawEvent.calculator_type ? sanitizeText(rawEvent.calculator_type, 32) : null;
  const pagePath = sanitizeText(rawEvent.path || '/', 150);

  const eventRecord = {
    id: `EVT-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    event_name: eventName,
    calculator_type: calcType,
    visitor_id: visitorId,
    session_id: sessionId,
    path: pagePath,
    timestamp: rawEvent.timestamp || new Date().toISOString(),
    metadata: {
      referrer: sanitizeText(rawEvent.referrer || rawEvent.metadata?.referrer || '', 150),
      device_type: sanitizeText(rawEvent.device_type || rawEvent.metadata?.device_type || 'desktop', 20),
      browser_type: sanitizeText(rawEvent.browser_type || rawEvent.metadata?.browser_type || 'unknown', 30),
      score: rawEvent.score ?? rawEvent.metadata?.score ?? null,
      impact_lakhs: rawEvent.impact_lakhs ?? rawEvent.metadata?.impact_lakhs ?? null,
      source: sanitizeText(rawEvent.source || rawEvent.metadata?.source || '', 50)
    }
  };

  events.unshift(eventRecord);
  // Cap stored events at last 25,000 to maintain high performance
  if (events.length > 25000) {
    events = events.slice(0, 25000);
  }

  await writeAtomicJson(ANALYTICS_EVENTS_FILE, events);
  return eventRecord;
}

export function getAllAnalyticsEvents() {
  ensureDataDir();
  if (!fs.existsSync(ANALYTICS_EVENTS_FILE)) return [];
  try {
    const raw = fs.readFileSync(ANALYTICS_EVENTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ==========================================
// LEADS PERSISTENCE & NORMALIZATION
// ==========================================

export function getAllNormalizedLeads() {
  ensureDataDir();
  let leads = [];
  if (fs.existsSync(LEADS_FILE)) {
    try {
      leads = JSON.parse(fs.readFileSync(LEADS_FILE, 'utf8'));
      if (!Array.isArray(leads)) leads = [];
    } catch {
      leads = [];
    }
  }

  // Also read student_assessments.json to pick up any assessments saved directly
  let assessments = [];
  if (fs.existsSync(STUDENT_ASSESSMENTS_FILE)) {
    try {
      assessments = JSON.parse(fs.readFileSync(STUDENT_ASSESSMENTS_FILE, 'utf8'));
      if (!Array.isArray(assessments)) assessments = [];
    } catch {
      assessments = [];
    }
  }

  // Read college_inquiries.json
  let inquiries = [];
  if (fs.existsSync(INQUIRIES_FILE)) {
    try {
      inquiries = JSON.parse(fs.readFileSync(INQUIRIES_FILE, 'utf8'));
      if (!Array.isArray(inquiries)) inquiries = [];
    } catch {
      inquiries = [];
    }
  }

  // Cross-reference download events from analytics
  const events = getAllAnalyticsEvents();
  const downloadedEmails = new Set();
  for (const ev of events) {
    if (ev.event_name === 'report_downloaded' || ev.event_name === 'student_report_pdf_downloaded' || ev.event_name === 'certificate_downloaded' || ev.event_name === 'institutional_report_downloaded') {
      if (ev.metadata?.email) downloadedEmails.add(ev.metadata.email.toLowerCase());
    }
  }

  const normalized = [];
  const seenEmails = new Set();

  // 1. Process primary leads.json
  for (const item of leads) {
    const isInst = item.user_type === 'institution' || item.calculator_type === 'institutional_impact';
    const email = (item.email || '').trim().toLowerCase();
    if (email) seenEmails.add(`${isInst ? 'inst' : 'stud'}-${email}`);

    const hasDownloaded = Boolean(item.report_downloaded || (email && downloadedEmails.has(email)));

    normalized.push({
      id: item.id || `LEAD-${Date.now()}`,
      lead_type: isInst ? 'institution' : 'student',
      name: item.name || (isInst ? 'Institutional Leader' : 'Student Candidate'),
      email: item.email || '',
      phone: item.phone || item.calculation_inputs?.phone || '',
      institution_name: item.institution_name || item.calculation_inputs?.college || item.calculation_inputs?.institutionName || '',
      designation: item.designation || (isInst ? 'Institutional Leadership' : null),
      degree: item.calculation_inputs?.degree || item.degree || (isInst ? null : 'Degree Candidate'),
      score: typeof item.overall_score === 'number' ? item.overall_score : parseFloat(item.overall_score) || 0,
      classification: item.calculation_result?.readinessLevel || (isInst ? 'Executive Analysis' : 'Career Candidate'),
      calculator_type: item.calculator_type || (isInst ? 'institutional_impact' : 'career_readiness'),
      report_generated: Boolean(item.report_generated ?? true),
      report_sent: Boolean(item.email_sent || item.report_sent),
      report_downloaded: hasDownloaded,
      created_at: item.created_at || new Date().toISOString()
    });
  }

  // 2. Merge student assessments if not already present in leads
  for (const item of assessments) {
    const student = item.student || {};
    const email = (student.email || '').trim().toLowerCase();
    const key = `stud-${email}`;
    if (email && !seenEmails.has(key)) {
      seenEmails.add(key);
      const hasDownloaded = Boolean(email && downloadedEmails.has(email));
      normalized.push({
        id: item.id || `STU-${Date.now()}`,
        lead_type: 'student',
        name: student.name || 'Student Candidate',
        email: student.email || '',
        phone: student.phone || '',
        institution_name: student.college || '',
        designation: null,
        degree: student.degree || 'Degree Candidate',
        score: typeof item.overallScore === 'number' ? item.overallScore : parseFloat(item.overallScore) || 0,
        classification: item.readinessLevel || 'Career Accelerator',
        calculator_type: 'career_readiness',
        report_generated: true,
        report_sent: false,
        report_downloaded: hasDownloaded,
        created_at: item.savedAt || new Date().toISOString()
      });
    }
  }

  // 3. Merge college inquiries if not already present
  for (const item of inquiries) {
    const email = (item.email || '').trim().toLowerCase();
    const key = `inst-${email}`;
    if (email && !seenEmails.has(key)) {
      seenEmails.add(key);
      normalized.push({
        id: item.id || `INQ-${Date.now()}`,
        lead_type: 'institution',
        name: item.contactName || item.name || 'Institutional Leader',
        email: item.email || '',
        phone: item.phone || '',
        institution_name: item.collegeName || item.institution_name || '',
        designation: item.designation || 'Institutional Leadership',
        degree: null,
        score: 0,
        classification: 'Consultation Inquiry',
        calculator_type: 'institutional_impact',
        report_generated: false,
        report_sent: true,
        report_downloaded: false,
        created_at: item.createdAt || new Date().toISOString()
      });
    }
  }

  // 4. Merge platform access requests so they also appear in the unified leads directory
  const accessRequests = getAllAccessRequests();
  for (const reqItem of accessRequests) {
    const email = (reqItem.email || '').trim().toLowerCase();
    const isInst = reqItem.role === 'institution' || reqItem.role === 'faculty';
    const key = `${isInst ? 'inst' : 'stud'}-${email}`;
    if (email && !seenEmails.has(key)) {
      seenEmails.add(key);
      normalized.push({
        id: reqItem.id || `REQ-${Date.now()}`,
        lead_type: isInst ? 'institution' : 'student',
        name: reqItem.fullName || 'Access Applicant',
        email: reqItem.email || '',
        phone: reqItem.phone || '',
        institution_name: reqItem.institution || '',
        designation: isInst ? (reqItem.program || reqItem.roleLabel || 'Institutional Leader') : null,
        degree: isInst ? null : (reqItem.program || reqItem.roleLabel || 'Student Applicant'),
        score: 0,
        classification: `Access Request (${reqItem.status || 'pending'})`,
        calculator_type: 'platform_access_request',
        report_generated: false,
        report_sent: Boolean(reqItem.emailNotifications?.userSent),
        report_downloaded: false,
        created_at: reqItem.createdAt || new Date().toISOString()
      });
    }
  }

  // Sort descending by date
  normalized.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return normalized;
}

// ==========================================
// DATE FILTERING & AGGREGATIONS
// ==========================================

export function parseDateFilter(from, to) {
  const now = new Date();
  let startDate;
  let endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  if (from && to) {
    startDate = new Date(from);
    endDate = new Date(to);
    if (!isNaN(startDate.getTime()) && !isNaN(endDate.getTime())) {
      // If time not specified, ensure full day range
      if (typeof to === 'string' && !to.includes('T')) {
        endDate.setHours(23, 59, 59, 999);
      }
      return { startDate, endDate };
    }
  }

  // Default: Last 30 Days
  startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  startDate.setHours(0, 0, 0, 0);
  return { startDate, endDate };
}

/**
 * Filter items by date range
 */
export function filterByDate(items, dateField, startDate, endDate) {
  const startMs = startDate.getTime();
  const endMs = endDate.getTime();
  return items.filter(item => {
    const raw = item[dateField];
    if (!raw) return false;
    const time = new Date(raw).getTime();
    return !isNaN(time) && time >= startMs && time <= endMs;
  });
}

/**
 * Compute KPI Summary
 */
export function computeAnalyticsSummary(startDate, endDate) {
  const allEvents = getAllAnalyticsEvents();
  const allLeads = getAllNormalizedLeads();
  const allAccessRequests = getAllAccessRequests();

  const events = filterByDate(allEvents, 'timestamp', startDate, endDate);
  const leads = filterByDate(allLeads, 'created_at', startDate, endDate);
  const accessRequests = filterByDate(allAccessRequests, 'createdAt', startDate, endDate);

  // Calculate prior period for meaningful comparison
  const durationMs = endDate.getTime() - startDate.getTime();
  const priorStart = new Date(startDate.getTime() - durationMs);
  const priorEnd = new Date(startDate.getTime() - 1);
  const priorEvents = filterByDate(allEvents, 'timestamp', priorStart, priorEnd);
  const priorLeads = filterByDate(allLeads, 'created_at', priorStart, priorEnd);
  const priorAccessRequests = filterByDate(allAccessRequests, 'createdAt', priorStart, priorEnd);

  // Distinct visitors
  const uniqueVisitors = new Set(events.map(e => e.visitor_id)).size;
  const priorVisitors = new Set(priorEvents.map(e => e.visitor_id)).size;

  const totalPageViews = events.filter(e => e.event_name === 'page_view').length;
  const priorPageViews = priorEvents.filter(e => e.event_name === 'page_view').length;

  const studentStarts = events.filter(e => e.event_name === 'calculator_started' && (e.calculator_type === 'career_readiness' || e.calculator_type === 'student')).length;
  const instStarts = events.filter(e => (e.event_name === 'calculator_started' && (e.calculator_type === 'institutional_impact' || e.calculator_type === 'institution')) || e.event_name === 'institutional_calculator_started').length;
  const totalStarts = studentStarts + instStarts;

  const priorStarts = priorEvents.filter(e => e.event_name === 'calculator_started' || e.event_name === 'institutional_calculator_started').length;

  const studentCompleted = events.filter(e => e.event_name === 'calculator_completed' && (e.calculator_type === 'career_readiness' || e.calculator_type === 'student')).length;
  const instCompleted = events.filter(e => (e.event_name === 'calculator_completed' && (e.calculator_type === 'institutional_impact' || e.calculator_type === 'institution')) || e.event_name === 'institutional_calculator_completed').length;
  const totalCompleted = studentCompleted + instCompleted;

  const studentReportsGen = events.filter(e => (e.event_name === 'result_viewed' || e.event_name === 'report_generated' || e.event_name === 'detailed_report_viewed') && e.calculator_type !== 'institutional_impact').length;
  const instReportsGen = events.filter(e => (e.event_name === 'institutional_result_viewed' || e.event_name === 'institutional_detailed_report_viewed') || (e.event_name === 'result_viewed' && e.calculator_type === 'institutional_impact')).length;
  const totalReportsGen = studentReportsGen + instReportsGen;

  const priorReportsGen = priorEvents.filter(e => e.event_name === 'result_viewed' || e.event_name === 'report_generated' || e.event_name === 'institutional_result_viewed').length;

  const studentLeads = leads.filter(l => l.lead_type === 'student').length;
  const institutionLeads = leads.filter(l => l.lead_type === 'institution').length;
  const totalLeads = leads.length;

  const priorTotalLeads = priorLeads.length;

  const reportsSent = leads.filter(l => l.report_sent).length;
  const reportsDownloaded = events.filter(e => 
    e.event_name === 'report_downloaded' || 
    e.event_name === 'student_report_pdf_downloaded' || 
    e.event_name === 'certificate_downloaded' || 
    e.event_name === 'institutional_report_downloaded'
  ).length;

  const priorDownloads = priorEvents.filter(e => 
    e.event_name === 'report_downloaded' || 
    e.event_name === 'student_report_pdf_downloaded' || 
    e.event_name === 'certificate_downloaded' || 
    e.event_name === 'institutional_report_downloaded'
  ).length;

  // Comparison calculator helper
  const calcChange = (current, prior) => {
    if (priorEvents.length === 0 && priorLeads.length === 0) return null;
    if (prior === 0) return current > 0 ? '+100%' : null;
    const diff = ((current - prior) / prior) * 100;
    return `${diff >= 0 ? '+' : ''}${diff.toFixed(1)}%`;
  };

  return {
    kpis: {
      uniqueVisitors: {
        value: uniqueVisitors,
        label: 'Unique Visitors',
        subtitle: 'Distinct devices/browsers',
        change: calcChange(uniqueVisitors, priorVisitors)
      },
      pageViews: {
        value: totalPageViews,
        label: 'Total Page Views',
        subtitle: 'All website page loads',
        change: calcChange(totalPageViews, priorPageViews)
      },
      calculatorStarts: {
        value: totalStarts,
        student: studentStarts,
        institution: instStarts,
        label: 'Calculator Starts',
        subtitle: `${studentStarts} student, ${instStarts} institution`,
        change: calcChange(totalStarts, priorStarts)
      },
      reportsGenerated: {
        value: totalReportsGen,
        student: studentReportsGen,
        institution: instReportsGen,
        label: 'Reports Generated',
        subtitle: `${studentReportsGen} student, ${instReportsGen} institution`,
        change: calcChange(totalReportsGen, priorReportsGen)
      },
      totalLeads: {
        value: totalLeads,
        label: 'Total Leads',
        subtitle: 'Identifiable prospects captured',
        change: calcChange(totalLeads, priorTotalLeads)
      },
      studentLeads: {
        value: studentLeads,
        label: 'Student Leads',
        subtitle: 'Career readiness submissions',
        change: calcChange(studentLeads, priorLeads.filter(l => l.lead_type === 'student').length)
      },
      institutionLeads: {
        value: institutionLeads,
        label: 'Institution Leads',
        subtitle: 'Campus leadership inquiries',
        change: calcChange(institutionLeads, priorLeads.filter(l => l.lead_type === 'institution').length)
      },
      reportsDownloaded: {
        value: reportsDownloaded,
        label: 'Reports Downloaded',
        subtitle: 'PDF reports & certificates saved',
        change: calcChange(reportsDownloaded, priorDownloads)
      },
      accessRequests: {
        value: accessRequests.length,
        pending: accessRequests.filter(r => (r.status || 'pending') === 'pending').length,
        approved: accessRequests.filter(r => r.status === 'approved').length,
        label: 'Access Requests',
        subtitle: `${accessRequests.filter(r => (r.status || 'pending') === 'pending').length} pending review`,
        change: calcChange(accessRequests.length, priorAccessRequests.length)
      }
    },
    meta: {
      dateRange: {
        start: startDate.toISOString(),
        end: endDate.toISOString()
      },
      totalEventsCaptured: allEvents.length,
      trackingStartedAt: allEvents.length > 0 ? allEvents[allEvents.length - 1].timestamp : null
    }
  };
}

/**
 * Compute Daily Website Traffic Series
 */
export function computeTrafficSeries(startDate, endDate) {
  const allEvents = getAllAnalyticsEvents();
  const events = filterByDate(allEvents, 'timestamp', startDate, endDate);

  // Group by Date string (YYYY-MM-DD)
  const map = new Map();

  // Prepopulate all dates in range with 0s
  const cur = new Date(startDate);
  cur.setHours(0, 0, 0, 0);
  const end = new Date(endDate);
  while (cur <= end) {
    const key = cur.toISOString().split('T')[0];
    map.set(key, { date: key, pageViews: 0, visitorsSet: new Set(), calculatorStarts: 0 });
    cur.setDate(cur.getDate() + 1);
  }

  for (const e of events) {
    const key = new Date(e.timestamp).toISOString().split('T')[0];
    if (map.has(key)) {
      const entry = map.get(key);
      if (e.event_name === 'page_view') entry.pageViews += 1;
      if (e.visitor_id) entry.visitorsSet.add(e.visitor_id);
      if (e.event_name === 'calculator_started' || e.event_name === 'institutional_calculator_started') {
        entry.calculatorStarts += 1;
      }
    }
  }

  const series = [];
  for (const [key, data] of map.entries()) {
    series.push({
      date: key,
      pageViews: data.pageViews,
      visitors: data.visitorsSet.size,
      calculatorStarts: data.calculatorStarts
    });
  }

  series.sort((a, b) => a.date.localeCompare(b.date));
  return series;
}

/**
 * Compute Complete Conversion Funnel
 */
export function computeFunnel(startDate, endDate) {
  const allEvents = getAllAnalyticsEvents();
  const allLeads = getAllNormalizedLeads();

  const events = filterByDate(allEvents, 'timestamp', startDate, endDate);
  const leads = filterByDate(allLeads, 'created_at', startDate, endDate);

  const visitors = new Set(events.map(e => e.visitor_id)).size;
  const starts = events.filter(e => e.event_name === 'calculator_started' || e.event_name === 'institutional_calculator_started').length;
  const completed = events.filter(e => e.event_name === 'calculator_completed' || e.event_name === 'institutional_calculator_completed').length;
  const reports = events.filter(e => e.event_name === 'result_viewed' || e.event_name === 'report_generated' || e.event_name === 'institutional_result_viewed').length;
  const leadsSubmitted = leads.length;
  const downloads = events.filter(e => 
    e.event_name === 'report_downloaded' || 
    e.event_name === 'student_report_pdf_downloaded' || 
    e.event_name === 'certificate_downloaded' || 
    e.event_name === 'institutional_report_downloaded'
  ).length;

  const funnelSteps = [
    {
      step: 'Website Visitors',
      count: visitors,
      conversionPct: 100,
      dropoffPct: 0
    },
    {
      step: 'Calculator Started',
      count: starts,
      conversionPct: visitors > 0 ? Number(((starts / visitors) * 100).toFixed(1)) : 0,
      dropoffPct: visitors > 0 ? Number((Math.max(0, (visitors - starts) / visitors) * 100).toFixed(1)) : 0
    },
    {
      step: 'Calculator Completed',
      count: completed,
      conversionPct: starts > 0 ? Number(((completed / starts) * 100).toFixed(1)) : 0,
      dropoffPct: starts > 0 ? Number((Math.max(0, (starts - completed) / starts) * 100).toFixed(1)) : 0
    },
    {
      step: 'Report Generated',
      count: reports,
      conversionPct: completed > 0 ? Number(((reports / completed) * 100).toFixed(1)) : 0,
      dropoffPct: completed > 0 ? Number((Math.max(0, (completed - reports) / completed) * 100).toFixed(1)) : 0
    },
    {
      step: 'Lead Submitted',
      count: leadsSubmitted,
      conversionPct: reports > 0 ? Number(((leadsSubmitted / reports) * 100).toFixed(1)) : 0,
      dropoffPct: reports > 0 ? Number((Math.max(0, (reports - leadsSubmitted) / reports) * 100).toFixed(1)) : 0
    },
    {
      step: 'Report Downloaded',
      count: downloads,
      conversionPct: leadsSubmitted > 0 ? Number(((downloads / leadsSubmitted) * 100).toFixed(1)) : 0,
      dropoffPct: leadsSubmitted > 0 ? Number((Math.max(0, (leadsSubmitted - downloads) / leadsSubmitted) * 100).toFixed(1)) : 0
    }
  ];

  return {
    steps: funnelSteps,
    overallConversionRate: visitors > 0 ? Number(((leadsSubmitted / visitors) * 100).toFixed(2)) : 0
  };
}

/**
 * Compute Reports & Score Intelligence
 */
export function computeReportActivity(startDate, endDate) {
  const allEvents = getAllAnalyticsEvents();
  const allLeads = getAllNormalizedLeads();

  const events = filterByDate(allEvents, 'timestamp', startDate, endDate);
  const leads = filterByDate(allLeads, 'created_at', startDate, endDate);

  const studentReports = events.filter(e => (e.event_name === 'result_viewed' || e.event_name === 'report_generated' || e.event_name === 'detailed_report_viewed') && e.calculator_type !== 'institutional_impact').length;
  const institutionReports = events.filter(e => (e.event_name === 'institutional_result_viewed' || e.event_name === 'institutional_detailed_report_viewed') || (e.event_name === 'result_viewed' && e.calculator_type === 'institutional_impact')).length;
  const reportsSent = leads.filter(l => l.report_sent).length;
  const reportsDownloaded = events.filter(e => 
    e.event_name === 'report_downloaded' || 
    e.event_name === 'student_report_pdf_downloaded' || 
    e.event_name === 'certificate_downloaded' || 
    e.event_name === 'institutional_report_downloaded'
  ).length;

  // Student Score Distribution (0-39, 40-59, 60-74, 75-89, 90-100)
  const studentLeads = leads.filter(l => l.lead_type === 'student');
  const scoreBuckets = {
    '0-39': 0,
    '40-59': 0,
    '60-74': 0,
    '75-89': 0,
    '90-100': 0
  };

  for (const s of studentLeads) {
    const sc = s.score;
    if (sc < 40) scoreBuckets['0-39'] += 1;
    else if (sc < 60) scoreBuckets['40-59'] += 1;
    else if (sc < 75) scoreBuckets['60-74'] += 1;
    else if (sc < 90) scoreBuckets['75-89'] += 1;
    else scoreBuckets['90-100'] += 1;
  }

  // Traffic sources
  const sourceCounts = {
    Direct: 0,
    Google: 0,
    LinkedIn: 0,
    Instagram: 0,
    Other: 0
  };

  for (const e of events) {
    const ref = (e.metadata?.referrer || '').toLowerCase();
    if (!ref || ref.includes('localhost') || ref.includes('way2better.com')) {
      sourceCounts.Direct += 1;
    } else if (ref.includes('google')) {
      sourceCounts.Google += 1;
    } else if (ref.includes('linkedin')) {
      sourceCounts.LinkedIn += 1;
    } else if (ref.includes('instagram')) {
      sourceCounts.Instagram += 1;
    } else {
      sourceCounts.Other += 1;
    }
  }

  return {
    studentReports,
    institutionReports,
    reportsSent,
    reportsDownloaded,
    scoreDistribution: Object.entries(scoreBuckets).map(([range, count]) => ({ range, count })),
    trafficSources: Object.entries(sourceCounts).map(([source, count]) => ({ source, count }))
  };
}

/**
 * Filtered and Paginated Leads
 */
export function getPaginatedLeads({
  type = 'all',
  search = '',
  reportStatus = 'all',
  sortBy = 'date',
  sortOrder = 'desc',
  page = 1,
  limit = 20,
  startDate,
  endDate
}) {
  let leads = getAllNormalizedLeads();

  if (startDate && endDate) {
    leads = filterByDate(leads, 'created_at', startDate, endDate);
  }

  // Filter by Type
  if (type === 'student') {
    leads = leads.filter(l => l.lead_type === 'student');
  } else if (type === 'institution') {
    leads = leads.filter(l => l.lead_type === 'institution');
  }

  // Filter by Report Status
  if (reportStatus === 'sent') {
    leads = leads.filter(l => l.report_sent);
  } else if (reportStatus === 'downloaded') {
    leads = leads.filter(l => l.report_downloaded);
  }

  // Search
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    leads = leads.filter(l => 
      (l.name && l.name.toLowerCase().includes(q)) ||
      (l.email && l.email.toLowerCase().includes(q)) ||
      (l.institution_name && l.institution_name.toLowerCase().includes(q)) ||
      (l.phone && l.phone.toLowerCase().includes(q))
    );
  }

  // Sorting
  leads.sort((a, b) => {
    if (sortBy === 'score') {
      return sortOrder === 'asc' ? a.score - b.score : b.score - a.score;
    }
    const tA = new Date(a.created_at).getTime();
    const tB = new Date(b.created_at).getTime();
    return sortOrder === 'asc' ? tA - tB : tB - tA;
  });

  const total = leads.length;
  const pageNum = Math.max(1, parseInt(page) || 1);
  const pageLimit = Math.max(1, Math.min(100, parseInt(limit) || 20));
  const startIndex = (pageNum - 1) * pageLimit;
  const paginated = leads.slice(startIndex, startIndex + pageLimit);

  return {
    leads: paginated,
    pagination: {
      total,
      page: pageNum,
      limit: pageLimit,
      totalPages: Math.ceil(total / pageLimit)
    }
  };
}

// ==========================================
// PLATFORM ACCESS REQUESTS PERSISTENCE
// ==========================================

const ACCESS_ROLE_LABELS = {
  student: 'Student',
  institution: 'Institution / Placement Cell',
  faculty: 'Faculty / Mentor',
  professional: 'Working Professional'
};

const VALID_ACCESS_STATUSES = new Set(['pending', 'under_review', 'approved', 'rejected']);
const DEFAULT_TRIAL_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Dynamically computes the 3-day trial lifecycle state for an access request record.
 * The 3-day window always begins at `approvalDate` / `trialStartAt`, NOT registration time.
 */
export function computeTrialState(record, nowMs = Date.now()) {
  const durationDays = Number(record?.trialDurationDays) || DEFAULT_TRIAL_DAYS;
  const status = record?.status || 'pending';

  if (status === 'rejected') {
    return {
      accountType: record?.accountType || 'trial',
      trialDurationDays: durationDays,
      accessStatus: 'rejected',
      trialPhase: 'Rejected',
      trialDayNumber: 0,
      daysRemaining: 0,
      hoursRemaining: 0,
      isTrialActive: false,
      isExpired: false
    };
  }

  if (status !== 'approved' || !record?.trialStartAt || !record?.trialExpiresAt) {
    return {
      accountType: record?.accountType || 'trial',
      trialDurationDays: durationDays,
      accessStatus: 'not_activated',
      trialPhase: 'Pending Approval',
      trialDayNumber: 0,
      daysRemaining: 0,
      hoursRemaining: 0,
      isTrialActive: false,
      isExpired: false
    };
  }

  const startMs = Date.parse(record.trialStartAt);
  const expiresMs = Date.parse(record.trialExpiresAt);

  if (Number.isNaN(startMs) || Number.isNaN(expiresMs) || nowMs >= expiresMs) {
    return {
      accountType: record?.accountType || 'trial',
      trialDurationDays: durationDays,
      accessStatus: 'expired',
      trialPhase: 'Expired',
      trialDayNumber: durationDays,
      daysRemaining: 0,
      hoursRemaining: 0,
      isTrialActive: false,
      isExpired: true
    };
  }

  const elapsedMs = Math.max(0, nowMs - startMs);
  const remainingMs = Math.max(0, expiresMs - nowMs);
  const trialDayNumber = Math.min(durationDays, Math.floor(elapsedMs / DAY_MS) + 1);
  const daysRemaining = Math.ceil(remainingMs / DAY_MS);
  const hoursRemaining = Math.ceil(remainingMs / (60 * 60 * 1000));
  const trialPhase =
    trialDayNumber >= durationDays
      ? `Day ${durationDays} – Final Trial Day`
      : `Day ${trialDayNumber} of ${durationDays} – Active`;

  return {
    accountType: record?.accountType || 'trial',
    trialDurationDays: durationDays,
    accessStatus: 'active',
    trialPhase,
    trialDayNumber,
    daysRemaining,
    hoursRemaining,
    isTrialActive: true,
    isExpired: false
  };
}

export function getAllAccessRequests(nowMs = Date.now()) {
  ensureDataDir();
  if (!fs.existsSync(ACCESS_REQUESTS_FILE)) return [];
  try {
    const raw = fs.readFileSync(ACCESS_REQUESTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    let changed = false;
    const enriched = parsed.map((item) => {
      const trialState = computeTrialState(item, nowMs);
      if (item.status === 'approved' && item.accessStatus === 'active' && trialState.isExpired) {
        changed = true;
      }
      return {
        ...item,
        accountType: trialState.accountType,
        trialDurationDays: trialState.trialDurationDays,
        accessStatus: trialState.accessStatus,
        trialPhase: trialState.trialPhase,
        trialDayNumber: trialState.trialDayNumber,
        daysRemaining: trialState.daysRemaining,
        hoursRemaining: trialState.hoursRemaining,
        isTrialActive: trialState.isTrialActive,
        isExpired: trialState.isExpired
      };
    });

    if (changed) {
      try {
        fs.writeFileSync(ACCESS_REQUESTS_FILE, JSON.stringify(enriched, null, 2), 'utf8');
      } catch {
        // Non-blocking expiry sync
      }
    }

    return enriched;
  } catch {
    return [];
  }
}

export async function saveAccessRequest(rawRequest = {}) {
  ensureDataDir();
  const existing = getAllAccessRequests();
  const roleKey = ACCESS_ROLE_LABELS[rawRequest.role] ? rawRequest.role : 'student';
  const normalizedEmail = sanitizeText(rawRequest.email || '', 140).toLowerCase();
  const isNewCustomer = !existing.some(r => (r.email || '').trim().toLowerCase() === normalizedEmail);
  const nowIso = new Date().toISOString();

  const record = {
    id: `REQ-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    fullName: sanitizeText(rawRequest.fullName || rawRequest.name || '', 100),
    email: normalizedEmail,
    phone: sanitizeText(rawRequest.phone || '', 30),
    role: roleKey,
    roleLabel: ACCESS_ROLE_LABELS[roleKey],
    institution: sanitizeText(rawRequest.institution || rawRequest.college || '', 160),
    program: sanitizeText(rawRequest.program || rawRequest.degree || rawRequest.department || '', 140),
    graduationYear: sanitizeText(rawRequest.graduationYear || '', 24),
    city: sanitizeText(rawRequest.city || '', 100),
    purpose: sanitizeText(rawRequest.purpose || rawRequest.notes || '', 800),
    source: sanitizeText(rawRequest.source || 'website', 60),
    isNewCustomer,
    accountType: 'trial',
    trialDurationDays: DEFAULT_TRIAL_DAYS,
    accessStatus: 'not_activated',
    status: 'pending',
    approvalDate: null,
    trialStartAt: null,
    trialExpiresAt: null,
    accessToken: null,
    platformAccessUrl: null,
    adminNotes: '',
    emailNotifications: {
      userSent: false,
      teamSent: false,
      welcomeSent: false,
      approvalSent: false,
      supportCc: []
    },
    createdAt: nowIso,
    updatedAt: nowIso
  };

  existing.unshift(record);
  const capped = existing.length > 5000 ? existing.slice(0, 5000) : existing;
  await writeAtomicJson(ACCESS_REQUESTS_FILE, capped);
  return {
    ...record,
    ...computeTrialState(record)
  };
}

export async function updateAccessRequestEmailStatus(id, emailNotifications) {
  ensureDataDir();
  const existing = getAllAccessRequests();
  const idx = existing.findIndex(r => r.id === id);
  if (idx === -1) return null;

  existing[idx] = {
    ...existing[idx],
    emailNotifications: {
      ...(existing[idx].emailNotifications || {}),
      ...emailNotifications
    },
    updatedAt: new Date().toISOString()
  };
  await writeAtomicJson(ACCESS_REQUESTS_FILE, existing);
  return existing[idx];
}

export async function updateAccessRequestStatus(id, { status, adminNotes, updatedBy } = {}) {
  ensureDataDir();
  const existing = getAllAccessRequests();
  const idx = existing.findIndex(r => r.id === id);
  if (idx === -1) return null;

  const current = existing[idx];
  const prevStatus = current.status || 'pending';
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const durationDays = Number(current.trialDurationDays) || DEFAULT_TRIAL_DAYS;

  const updates = {
    updatedAt: nowIso
  };

  if (status && VALID_ACCESS_STATUSES.has(status)) {
    updates.status = status;
  }
  if (typeof adminNotes === 'string') {
    updates.adminNotes = sanitizeText(adminNotes, 500);
  }
  if (updatedBy) {
    updates.reviewedBy = sanitizeText(updatedBy, 80);
  }

  let newlyApproved = false;
  if (updates.status === 'approved' && prevStatus !== 'approved') {
    newlyApproved = true;
    const accessToken = crypto.randomBytes(24).toString('hex');
    const baseLoginUrl = process.env.PLATFORM_LOGIN_URL || 'https://app.way2better.com/login';
    const sep = baseLoginUrl.includes('?') ? '&' : '?';
    updates.accountType = 'trial';
    updates.trialDurationDays = durationDays;
    updates.accessStatus = 'active';
    updates.approvalDate = nowIso;
    updates.trialStartAt = nowIso;
    updates.trialExpiresAt = new Date(nowMs + durationDays * DAY_MS).toISOString();
    updates.accessToken = accessToken;
    updates.platformAccessUrl = `${baseLoginUrl}${sep}trial_token=${accessToken}&email=${encodeURIComponent(current.email || '')}`;
  } else if (updates.status === 'rejected') {
    updates.accessStatus = 'rejected';
    updates.accessToken = null;
    updates.platformAccessUrl = null;
  } else if (updates.status === 'pending' || updates.status === 'under_review') {
    updates.accessStatus = 'not_activated';
  }

  const merged = {
    ...current,
    ...updates
  };
  const trialState = computeTrialState(merged, nowMs);

  existing[idx] = {
    ...merged,
    ...trialState
  };

  await writeAtomicJson(ACCESS_REQUESTS_FILE, existing);
  return {
    ...existing[idx],
    _newlyApproved: newlyApproved
  };
}

/**
 * Verifies whether a user's 3-day trial token/account is currently active.
 * Automatically denies access once the 3-day window from approval timestamp has elapsed.
 */
export function verifyTrialAccess({ token, email }, nowMs = Date.now()) {
  const requests = getAllAccessRequests(nowMs);
  const normalizedEmail = email ? String(email).trim().toLowerCase() : '';
  const match = requests.find((r) => {
    if (token && r.accessToken && r.accessToken === token) return true;
    if (!token && normalizedEmail && r.email === normalizedEmail) return true;
    return false;
  });

  if (!match) {
    return { valid: false, reason: 'NOT_FOUND', accessStatus: 'not_found', trialPhase: 'Not Found' };
  }

  const trialState = computeTrialState(match, nowMs);
  if (match.status !== 'approved') {
    return {
      valid: false,
      reason: match.status === 'rejected' ? 'REJECTED' : 'PENDING_APPROVAL',
      ...trialState
    };
  }

  if (trialState.isExpired) {
    return {
      valid: false,
      reason: 'TRIAL_EXPIRED',
      email: match.email,
      approvalDate: match.approvalDate,
      trialStartAt: match.trialStartAt,
      trialExpiresAt: match.trialExpiresAt,
      ...trialState
    };
  }

  return {
    valid: true,
    reason: 'ACTIVE_TRIAL',
    id: match.id,
    fullName: match.fullName,
    email: match.email,
    approvalDate: match.approvalDate,
    trialStartAt: match.trialStartAt,
    trialExpiresAt: match.trialExpiresAt,
    ...trialState
  };
}

export function getPaginatedAccessRequests({
  status = 'all',
  role = 'all',
  verification = 'all',
  moderation = 'all',
  search = '',
  sortOrder = 'desc',
  page = 1,
  limit = 20,
  startDate,
  endDate
} = {}) {
  let requests = getAllAccessRequests().map((r) => {
    const isVerified = Boolean(r.emailVerified === true);
    const {
      verificationToken: _vt,
      otpHash: _oh,
      verificationTokenHash: _vth,
      ...safeRec
    } = r;
    return {
      ...safeRec,
      emailVerified: isVerified,
      emailVerifiedAt: isVerified ? (r.emailVerifiedAt || null) : null,
      emailVerificationStatus: isVerified ? 'verified' : 'legacy_unverified',
      spamStatus: r.spamStatus || 'clean',
      spamScore: Number(r.spamScore) || 0,
      spamReasons: Array.isArray(r.spamReasons) ? r.spamReasons : []
    };
  });

  if (startDate && endDate) {
    requests = filterByDate(requests, 'createdAt', startDate, endDate);
  }

  const summary = {
    total: requests.length,
    pending: requests.filter(r => (r.status || 'pending') === 'pending').length,
    under_review: requests.filter(r => r.status === 'under_review').length,
    approved: requests.filter(r => r.status === 'approved').length,
    rejected: requests.filter(r => r.status === 'rejected').length,
    activeTrials: requests.filter(r => r.accessStatus === 'active').length,
    expiredTrials: requests.filter(r => r.accessStatus === 'expired').length,
    emailVerified: requests.filter(r => r.emailVerified === true).length,
    legacyUnverified: requests.filter(r => r.emailVerified !== true).length,
    flaggedReview: requests.filter(r => r.spamStatus === 'flagged_review').length
  };

  if (status && status !== 'all') {
    if (status === 'expired') {
      requests = requests.filter(r => r.accessStatus === 'expired');
    } else if (status === 'active') {
      requests = requests.filter(r => r.accessStatus === 'active');
    } else {
      requests = requests.filter(r => (r.status || 'pending') === status);
    }
  }

  if (role && role !== 'all') {
    requests = requests.filter(r => r.role === role);
  }

  if (verification === 'verified') {
    requests = requests.filter(r => r.emailVerified === true);
  } else if (verification === 'legacy_unverified' || verification === 'unverified') {
    requests = requests.filter(r => r.emailVerified !== true);
  }

  if (moderation === 'flagged_review' || moderation === 'suspicious') {
    requests = requests.filter(r => r.spamStatus === 'flagged_review');
  } else if (moderation === 'clean') {
    requests = requests.filter(r => (r.spamStatus || 'clean') === 'clean');
  }

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    requests = requests.filter(r =>
      (r.id && r.id.toLowerCase().includes(q)) ||
      (r.fullName && r.fullName.toLowerCase().includes(q)) ||
      (r.email && r.email.toLowerCase().includes(q)) ||
      (r.phone && r.phone.toLowerCase().includes(q)) ||
      (r.institution && r.institution.toLowerCase().includes(q)) ||
      (r.program && r.program.toLowerCase().includes(q)) ||
      (r.city && r.city.toLowerCase().includes(q))
    );
  }

  requests.sort((a, b) => {
    const tA = new Date(a.createdAt).getTime();
    const tB = new Date(b.createdAt).getTime();
    return sortOrder === 'asc' ? tA - tB : tB - tA;
  });

  const total = requests.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const pageLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
  const startIndex = (pageNum - 1) * pageLimit;
  const paginated = requests.slice(startIndex, startIndex + pageLimit);

  return {
    requests: paginated,
    summary,
    pagination: {
      total,
      page: pageNum,
      limit: pageLimit,
      totalPages: Math.max(1, Math.ceil(total / pageLimit))
    }
  };
}
