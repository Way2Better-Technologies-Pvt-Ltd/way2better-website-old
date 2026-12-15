import { applyCors } from './api/utils/cors.js';
import { handleCheckout } from './api/checkout/http.js';
import contactHandler from './api/contact.js';
import subscribeHandler from './api/subscribe.js';
import accessRequestHandler from './api/access-request.js';
import collegeInquiryHandler from './api/college-inquiry.js';
import emailOtpHandler from './api/email-otp.js';
import authHandler from './api/auth/index.js';
import superAdminCrmHandler from './api/super-admin/crm.js';
import superAdminSecurityHandler from './api/super-admin/security.js';
import studentEmailReportHandler from './api/student-assessment/email-report.js';
import institutionEmailReportHandler from './api/institution-calculator/email-report.js';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import {
  calculateInstitutionWorkload,
  DEFAULT_ASSUMPTIONS,
  INSTITUTIONAL_PRICING_CONFIG
} from './Institutions Recruitment/utils/institutionCalculatorEngine.js';
import {
  calculateStudentReadiness,
  CATEGORY_CONFIGS,
  ASSESSMENT_QUESTIONS
} from './src/data/studentAssessmentQuestions.js';
import {
  sendEmail,
  processInquiryEmails,
  processStudentReportEmail,
  processExecutiveReportEmail,
  processAccessRequestEmails,
  processTrialApprovalEmail,
  generateContactTeamAlertEmail,
  generateContactConfirmationEmail,
  generateNewsletterConfirmationEmail,
  saveLeadRecord
} from './api/utils/emailService.js';
import {
  checkRateLimit,
  recordRateLimitSuccess,
  validateEmail
} from './api/utils/security.js';
import {
  getOrCreateSuperAdminConfig,
  verifyPassword,
  createAdminSession,
  validateAdminSession,
  destroyAdminSession,
  getSessionIdFromRequest,
  buildSessionCookie,
  saveAnalyticsEvent,
  parseDateFilter,
  computeAnalyticsSummary,
  computeTrafficSeries,
  computeFunnel,
  computeReportActivity,
  getPaginatedLeads,
  saveAccessRequest,
  updateAccessRequestEmailStatus,
  updateAccessRequestStatus,
  getPaginatedAccessRequests,
  verifyTrialAccess
} from './api/utils/superAdminService.js';

// Simple .env parser to avoid external dependencies (loads gitignored .env.local first)
function loadEnv() {
  const candidates = ['.env.local', fs.existsSync('.env.production') ? '.env.production' : '.env'];
  for (const envFile of candidates) {
    if (!envFile || !fs.existsSync(envFile)) continue;
    const content = fs.readFileSync(envFile, 'utf8');
    content.split('\n').forEach(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx !== -1) {
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim();
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    });
  }
}
loadEnv();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT || '5500', 10);
const HOST = process.env.HOST || '127.0.0.1';

// Paths
const DATA_DIR = path.resolve(__dirname, 'Institutions Recruitment/data');
const CALCULATIONS_FILE = path.join(DATA_DIR, 'institution_calculations.json');
const INQUIRIES_FILE = path.join(DATA_DIR, 'college_inquiries.json');
const STUDENT_ASSESSMENTS_FILE = path.join(DATA_DIR, 'student_assessments.json');
const SUBSCRIBERS_FILE = path.join(DATA_DIR, 'newsletter_subscribers.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const MAX_BODY_BYTES = 128 * 1024; // 128 KB max JSON request body

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        const err = new Error('Request payload too large');
        err.status = 413;
        return reject(err);
      }
      body += chunk;
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}'));
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (!req.url) return res.end();
  // Baseline security headers on all backend responses
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (await handleCheckout(req, res)) return;
  if (!applyCors(req, res)) return;
  const [pathname, search] = req.url.split('?');
  const params = new URLSearchParams(search || '');

  // Helper for JSON response
  const sendJson = (status, data, extraHeaders = {}) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
    res.end(JSON.stringify(data));
  };

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  const requireAdminAuth = () => {
    const sessionId = getSessionIdFromRequest(req);
    const session = validateAdminSession(sessionId);
    if (!session) {
      sendJson(401, { success: false, message: 'Unauthorized. Super Admin session required or expired.' });
      return null;
    }
    return session;
  };

  try {
    // Health Check
    if ((pathname === '/health' || pathname === '/api/health') && req.method === 'GET') {
      return sendJson(200, { status: 'ok', service: 'way2better-marketing-api', timestamp: new Date().toISOString() });
    }

    // 1. GET /api/institution-calculator/assumptions
    if (pathname === '/api/institution-calculator/assumptions' && req.method === 'GET') {
      return sendJson(200, {
        success: true,
        assumptions: DEFAULT_ASSUMPTIONS,
        pricingConfig: INSTITUTIONAL_PRICING_CONFIG
      });
    }

    // 2. POST /api/institution-calculator/calculate
    if (pathname === '/api/institution-calculator/calculate' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const result = calculateInstitutionWorkload(body || {});
      return sendJson(200, { success: true, ...result });
    }

    // 3. POST /api/institution-calculator/save
    if (pathname === '/api/institution-calculator/save' && req.method === 'POST') {
      const calculationData = await parseJsonBody(req);
      let calculations = [];
      if (fs.existsSync(CALCULATIONS_FILE)) {
        try {
          calculations = JSON.parse(fs.readFileSync(CALCULATIONS_FILE, 'utf8'));
        } catch {
          calculations = [];
        }
      }

      const newCalc = {
        id: `CALC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        ...calculationData,
        createdAt: new Date().toISOString()
      };

      calculations.unshift(newCalc);
      if (calculations.length > 500) calculations = calculations.slice(0, 500);
      fs.writeFileSync(CALCULATIONS_FILE, JSON.stringify(calculations, null, 2), 'utf8');

      if (calculationData.contactEmail) {
        saveLeadRecord({
          lead_type: 'institution',
          contact_name: calculationData.contactPerson || 'Institution Lead',
          email: calculationData.contactEmail,
          phone: calculationData.contactPhone || '',
          college_name: calculationData.collegeName || calculationData.institutionName || 'Unknown Institution',
          student_count: calculationData.studentCohort || 0,
          report_generated: true,
          report_data: newCalc,
          source: 'institution_calculator'
        });
      }

      saveAnalyticsEvent({
        event_type: 'calculator_completed',
        visitor_id: calculationData.visitorId || 'v_unknown',
        session_id: calculationData.sessionId || 's_unknown',
        metadata: { type: 'institution', calculationId: newCalc.id }
      });

      return sendJson(200, { success: true, calculationId: newCalc.id });
    }

    // Helper to adapt Express/Vercel-style API handlers to Node http req/res
    const runApiHandler = async (handlerFn) => {
      const body = req.method === 'GET' || req.method === 'HEAD' ? {} : await parseJsonBody(req);
      const queryObj = Object.fromEntries(params.entries());
      const adaptedReq = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        socket: req.socket,
        query: queryObj,
        body
      };
      const adaptedRes = {
        status(code) {
          res.statusCode = code;
          return {
            json(payload) {
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(payload));
              return payload;
            }
          };
        }
      };
      return handlerFn(adaptedReq, adaptedRes);
    };

    // 4. POST /api/college-inquiry (delegated to unified secured handler)
    if (pathname === '/api/college-inquiry' && req.method === 'POST') {
      return runApiHandler(collegeInquiryHandler);
    }

    // 5. POST /api/contact (General Contact Form — unified secured handler)
    if (pathname === '/api/contact' && req.method === 'POST') {
      return runApiHandler(contactHandler);
    }

    // 6. POST|GET /api/subscribe (Newsletter — confirmed opt-in + Turnstile + rate limit)
    if (pathname === '/api/subscribe' && (req.method === 'POST' || req.method === 'GET')) {
      return runApiHandler(subscribeHandler);
    }

    // 6b. POST /api/auth (Platform User Login, Activation, Resend Activation, Forgot Password)
    if (pathname === '/api/auth' && req.method === 'POST') {
      return runApiHandler(authHandler);
    }

    // 6c. /api/super-admin/crm (Website Applications & Leads CRM API)
    if (pathname === '/api/super-admin/crm') {
      return runApiHandler(superAdminCrmHandler);
    }

    // 6d. /api/super-admin/security (Spam & Security Monitoring API)
    if (pathname === '/api/super-admin/security') {
      return runApiHandler(superAdminSecurityHandler);
    }

    // 7. GET /api/student-assessment/config
    if (pathname === '/api/student-assessment/config' && req.method === 'GET') {
      return sendJson(200, {
        success: true,
        categories: CATEGORY_CONFIGS,
        questions: ASSESSMENT_QUESTIONS,
        totalQuestions: ASSESSMENT_QUESTIONS.length
      });
    }

    // 8. POST /api/student-assessment/calculate
    if (pathname === '/api/student-assessment/calculate' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const result = calculateStudentReadiness(body.responses || {});
      return sendJson(200, { success: true, ...result });
    }

    // 9. POST /api/student-assessment/save
    if (pathname === '/api/student-assessment/save' && req.method === 'POST') {
      const assessmentData = await parseJsonBody(req);
      let assessments = [];
      if (fs.existsSync(STUDENT_ASSESSMENTS_FILE)) {
        try {
          assessments = JSON.parse(fs.readFileSync(STUDENT_ASSESSMENTS_FILE, 'utf8'));
        } catch {
          assessments = [];
        }
      }

      const newAssessment = {
        id: `STU-ASSESS-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        ...assessmentData,
        createdAt: new Date().toISOString()
      };

      assessments.unshift(newAssessment);
      if (assessments.length > 500) assessments = assessments.slice(0, 500);
      fs.writeFileSync(STUDENT_ASSESSMENTS_FILE, JSON.stringify(assessments, null, 2), 'utf8');

      if (assessmentData.studentInfo?.email) {
        saveLeadRecord({
          lead_type: 'student',
          contact_name: assessmentData.studentInfo.name || 'Student Candidate',
          email: assessmentData.studentInfo.email,
          phone: assessmentData.studentInfo.phone || '',
          college_name: assessmentData.studentInfo.college || 'Self Directed',
          score: assessmentData.scores?.overall || 0,
          report_generated: true,
          report_data: newAssessment,
          source: 'student_career_assessment'
        });
      }

      saveAnalyticsEvent({
        event_type: 'calculator_completed',
        visitor_id: assessmentData.visitorId || 'v_unknown',
        session_id: assessmentData.sessionId || 's_unknown',
        metadata: { type: 'student_assessment', assessmentId: newAssessment.id }
      });

      return sendJson(200, { success: true, assessmentId: newAssessment.id });
    }

    // 10. POST /api/student-assessment/email-report (delegated to unified secured handler)
    if (pathname === '/api/student-assessment/email-report' && req.method === 'POST') {
      return runApiHandler(studentEmailReportHandler);
    }

    // 11. POST /api/institution-calculator/email-report (delegated to unified secured handler)
    if (pathname === '/api/institution-calculator/email-report' && req.method === 'POST') {
      return runApiHandler(institutionEmailReportHandler);
    }

    // 12. POST /api/analytics/track
    if (pathname === '/api/analytics/track' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const record = saveAnalyticsEvent({
        event_type: body.event || body.event_type || 'custom',
        visitor_id: body.visitor_id || body.visitorId || 'v_unknown',
        session_id: body.session_id || body.sessionId || 's_unknown',
        page_path: body.path || body.page_path || '/',
        page_title: body.title || body.page_title || '',
        referrer: body.referrer || '',
        duration_seconds: body.duration_seconds || 0,
        metadata: body.metadata || body.data || {}
      });

      return sendJson(200, { success: true, eventId: record.id });
    }

    // 13. Super Admin Authentication Routes
    if (pathname === '/api/super-admin/auth/login' && req.method === 'POST') {
      const body = await parseJsonBody(req);
      const username = (body.username || '').trim();
      const password = (body.password || '').trim();

      if (!username || !password) {
        return sendJson(400, { success: false, message: 'Username and password are required.' });
      }

      const config = getOrCreateSuperAdminConfig();
      const salt = config.salt || config.passwordSalt;
      const hash = config.hash || config.passwordHash;
      const isValid = username === config.username && verifyPassword(password, salt, hash);

      if (!isValid) {
        return sendJson(401, { success: false, message: 'Invalid admin credentials.' });
      }

      const { sessionId, maxAgeSeconds } = createAdminSession(username);
      const cookieHeader = buildSessionCookie(sessionId, maxAgeSeconds);
      return sendJson(200, { success: true, message: 'Login successful.', user: { username, role: 'super_admin' } }, { 'Set-Cookie': cookieHeader });
    }

    if (pathname === '/api/super-admin/auth/logout' && req.method === 'POST') {
      const sessionId = getSessionIdFromRequest(req);
      if (sessionId) destroyAdminSession(sessionId);
      const clearCookie = buildSessionCookie('', 0);
      return sendJson(200, { success: true, message: 'Logged out successfully.' }, { 'Set-Cookie': clearCookie });
    }

    if (pathname === '/api/super-admin/auth/session' && req.method === 'GET') {
      const sessionId = getSessionIdFromRequest(req);
      const session = validateAdminSession(sessionId);
      if (!session) {
        return sendJson(401, { success: false, authenticated: false, message: 'Session expired or not found.' });
      }
      return sendJson(200, { success: true, authenticated: true, user: { username: session.username, role: 'super_admin' } });
    }

    // 14. Super Admin Protected Analytics & Leads
    if (pathname === '/api/super-admin/analytics/summary' && req.method === 'GET') {
      if (!requireAdminAuth()) return;
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));
      const summary = computeAnalyticsSummary(startDate, endDate);
      return sendJson(200, { success: true, ...summary });
    }

    if (pathname === '/api/super-admin/analytics/traffic' && req.method === 'GET') {
      if (!requireAdminAuth()) return;
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));
      const traffic = computeTrafficSeries(startDate, endDate);
      return sendJson(200, { success: true, ...traffic });
    }

    if (pathname === '/api/super-admin/analytics/funnel' && req.method === 'GET') {
      if (!requireAdminAuth()) return;
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));
      const funnel = computeFunnel(startDate, endDate);
      return sendJson(200, { success: true, ...funnel });
    }

    if (pathname === '/api/super-admin/analytics/reports' && req.method === 'GET') {
      if (!requireAdminAuth()) return;
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));
      const reports = computeReportActivity(startDate, endDate);
      return sendJson(200, { success: true, ...reports });
    }

    if (pathname === '/api/super-admin/leads' && req.method === 'GET') {
      if (!requireAdminAuth()) return;
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));
      const result = getPaginatedLeads({
        type: params.get('type') || 'all',
        search: params.get('search') || '',
        reportStatus: params.get('reportStatus') || 'all',
        sortBy: params.get('sortBy') || 'date',
        sortOrder: params.get('sortOrder') || 'desc',
        page: parseInt(params.get('page') || '1', 10),
        limit: parseInt(params.get('limit') || '20', 10),
        startDate,
        endDate
      });
      return sendJson(200, { success: true, ...result });
    }

    if (pathname === '/api/super-admin/leads/students' && req.method === 'GET') {
      if (!requireAdminAuth()) return;
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));
      const result = getPaginatedLeads({
        type: 'student',
        search: params.get('search') || '',
        reportStatus: params.get('reportStatus') || 'all',
        sortBy: params.get('sortBy') || 'date',
        sortOrder: params.get('sortOrder') || 'desc',
        page: parseInt(params.get('page') || '1', 10),
        limit: parseInt(params.get('limit') || '20', 10),
        startDate,
        endDate
      });
      return sendJson(200, { success: true, ...result });
    }

    if (pathname === '/api/super-admin/leads/institutions' && req.method === 'GET') {
      if (!requireAdminAuth()) return;
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));
      const result = getPaginatedLeads({
        type: 'institution',
        search: params.get('search') || '',
        reportStatus: params.get('reportStatus') || 'all',
        sortBy: params.get('sortBy') || 'date',
        sortOrder: params.get('sortOrder') || 'desc',
        page: parseInt(params.get('page') || '1', 10),
        limit: parseInt(params.get('limit') || '20', 10),
        startDate,
        endDate
      });
      return sendJson(200, { success: true, ...result });
    }

    // 15. Email OTP Verification API (/api/email-otp and /api/email-otp/:action)
    if (pathname === '/api/email-otp' || pathname.startsWith('/api/email-otp/')) {
      return runApiHandler(emailOtpHandler);
    }

    // 15b. POST /api/access-request (Platform Free Access Request / Enhanced Multi-Step Registration)
    if (pathname === '/api/access-request' && req.method === 'POST') {
      return runApiHandler(accessRequestHandler);
    }

    // 16. Super Admin Access Requests Management
    if (pathname === '/api/super-admin/access-requests' && req.method === 'GET') {
      if (!requireAdminAuth()) return;
      const hasRange = Boolean(params.get('from') && params.get('to'));
      const dateFilter = hasRange ? parseDateFilter(params.get('from'), params.get('to')) : { startDate: undefined, endDate: undefined };
      const result = getPaginatedAccessRequests({
        status: params.get('status') || 'all',
        role: params.get('role') || 'all',
        verification: params.get('verification') || 'all',
        moderation: params.get('moderation') || 'all',
        search: params.get('search') || '',
        sortOrder: params.get('sortOrder') || 'desc',
        page: parseInt(params.get('page') || '1', 10),
        limit: parseInt(params.get('limit') || '20', 10),
        startDate: dateFilter.startDate,
        endDate: dateFilter.endDate
      });
      return sendJson(200, { success: true, ...result });
    }

    if (pathname === '/api/super-admin/access-requests' && req.method === 'PATCH') {
      const session = requireAdminAuth();
      if (!session) return;
      const body = await parseJsonBody(req);
      if (!body.id) {
        return sendJson(400, { success: false, message: 'Access request ID is required.' });
      }
      const updated = await updateAccessRequestStatus(body.id, {
        status: body.status,
        adminNotes: body.adminNotes,
        updatedBy: session.username
      });
      if (!updated) {
        return sendJson(404, { success: false, message: 'Access request not found.' });
      }

      let approvalEmail = null;
      if (updated._newlyApproved) {
        try {
          const emailRes = await processTrialApprovalEmail(updated);
          const delivered = Boolean(emailRes?.success);
          approvalEmail = {
            sent: delivered,
            deliveryStatus: emailRes?.deliveryStatus || (delivered ? 'accepted_by_provider' : 'failed'),
            mode: emailRes?.mode || 'failed',
            providerResponse: emailRes?.providerResponse || null,
            error: emailRes?.error || null
          };
          await updateAccessRequestEmailStatus(updated.id, {
            approvalSent: approvalEmail.sent,
            approvalDeliveryStatus: approvalEmail.deliveryStatus,
            approvalMode: approvalEmail.mode,
            approvalProviderResponse: approvalEmail.providerResponse,
            approvalError: approvalEmail.error
          });
        } catch (mailErr) {
          console.error('⚠️ Non-blocking trial approval email error:', mailErr);
        }
      }

      const { _newlyApproved, ...cleanRequest } = updated;
      return sendJson(200, {
        success: true,
        request: cleanRequest,
        newlyApproved: Boolean(_newlyApproved),
        approvalEmail
      });
    }

    // 17. GET /api/trial-access/verify (Verify 3-day trial token / auto-expiry)
    if (pathname === '/api/trial-access/verify' && req.method === 'GET') {
      const token = params.get('token') || '';
      const email = params.get('email') || '';
      if (!token && !email) {
        return sendJson(400, { success: false, valid: false, message: 'Trial token or email is required.' });
      }
      const result = verifyTrialAccess({ token, email });
      return sendJson(result.valid ? 200 : 403, { success: result.valid, ...result });
    }

    // 404 for other routes
    return sendJson(404, { success: false, message: `Route ${req.method} ${pathname} not found.` });

  } catch (err) {
    console.error('Server error handling request:', err);
    return sendJson(err.status || 500, { success: false, message: err.status === 503 ? err.message : 'Internal Server Error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`=======================================================`);
  console.log(`🚀 Way2Better Marketing Backend running on http://${HOST}:${PORT}`);
  console.log(`📡 Endpoints: /api/contact, /api/subscribe, /api/college-inquiry, etc.`);
  console.log(`=======================================================`);
});

export default server;
