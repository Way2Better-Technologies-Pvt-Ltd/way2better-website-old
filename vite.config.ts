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
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

// Load server-side env vars (.env.local, .env.production, .env) for Vite dev API middleware
(function loadDevBackendEnv() {
  const candidates = ['.env.local', fs.existsSync('.env.production') ? '.env.production' : '.env'];
  for (const envFile of candidates) {
    if (!envFile || !fs.existsSync(envFile)) continue;
    const content = fs.readFileSync(envFile, 'utf8');
    content.split('\n').forEach((line) => {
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
})();
import { calculateInstitutionWorkload, DEFAULT_ASSUMPTIONS, INSTITUTIONAL_PRICING_CONFIG } from './Institutions Recruitment/utils/institutionCalculatorEngine.js';
import { calculateStudentReadiness, CATEGORY_CONFIGS, ASSESSMENT_QUESTIONS } from './src/data/studentAssessmentQuestions';
import { processInquiryEmails, processStudentReportEmail, processExecutiveReportEmail, processAccessRequestEmails, processTrialApprovalEmail } from './api/utils/emailService.js';
import { checkRateLimit, recordRateLimitSuccess, validateEmail } from './api/utils/security.js';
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

function cleanUrlsPlugin(): Plugin {
  return {
    name: 'vite-plugin-clean-urls',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url) return next();
        const [pathname, search] = req.url.split('?');
        const query = search ? `?${search}` : '';

        // Redirect *.html to clean URL (except /index.html)
        if (pathname.endsWith('.html') && pathname !== '/index.html') {
          const cleanPath = pathname.slice(0, -5);
          res.writeHead(301, { Location: cleanPath + query });
          return res.end();
        }

        // Route /signup, /login, and /request-access to SPA Access Request page
        if (pathname === '/signup' || pathname === '/signup/') {
          const nextQuery = query ? `${query}&source=get-started` : '?source=get-started';
          res.writeHead(302, { Location: `/request-access${nextQuery}` });
          return res.end();
        }
        if (pathname === '/login' || pathname === '/login/') {
          const nextQuery = query ? `${query}&source=login` : '?source=login';
          res.writeHead(302, { Location: `/request-access${nextQuery}` });
          return res.end();
        }
        if (pathname === '/request-access' || pathname === '/request-access/') {
          req.url = '/index.html' + query;
          return next();
        }

        // Route /super-admin paths to SPA index.html
        if (pathname.startsWith('/super-admin')) {
          req.url = '/index.html' + query;
          return next();
        }

        // Rewrite clean URL to .html if corresponding file exists in public or root
        const potentialHtml = `${pathname.replace(/\/$/, '')}.html`;
        const publicFilePath = path.resolve(__dirname, 'public', potentialHtml.slice(1));
        const rootFilePath = path.resolve(__dirname, potentialHtml.slice(1));

        if (fs.existsSync(publicFilePath) || fs.existsSync(rootFilePath)) {
          req.url = potentialHtml + query;
        }

        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url) return next();
        const [pathname, search] = req.url.split('?');
        const query = search ? `?${search}` : '';

        // Redirect *.html to clean URL (except /index.html)
        if (pathname.endsWith('.html') && pathname !== '/index.html') {
          const cleanPath = pathname.slice(0, -5);
          res.writeHead(301, { Location: cleanPath + query });
          return res.end();
        }

        // Route /signup, /login, and /request-access to SPA Access Request page
        if (pathname === '/signup' || pathname === '/signup/') {
          const nextQuery = query ? `${query}&source=get-started` : '?source=get-started';
          res.writeHead(302, { Location: `/request-access${nextQuery}` });
          return res.end();
        }
        if (pathname === '/login' || pathname === '/login/') {
          const nextQuery = query ? `${query}&source=login` : '?source=login';
          res.writeHead(302, { Location: `/request-access${nextQuery}` });
          return res.end();
        }
        if (pathname === '/request-access' || pathname === '/request-access/') {
          req.url = '/index.html' + query;
          return next();
        }

        // Route /super-admin paths to SPA index.html
        if (pathname.startsWith('/super-admin')) {
          req.url = '/index.html' + query;
          return next();
        }

        // In preview server, dist directory is served
        const potentialHtml = `${pathname.replace(/\/$/, '')}.html`;
        const distFilePath = path.resolve(__dirname, 'dist', potentialHtml.slice(1));
        if (fs.existsSync(distFilePath)) {
          req.url = potentialHtml + query;
        }

        next();
      });
    },
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      if (!fs.existsSync(distDir)) return;

      const files = fs.readdirSync(distDir);
      for (const file of files) {
        if (file.endsWith('.html') && file !== 'index.html') {
          const name = file.slice(0, -5);
          const targetDir = path.join(distDir, name);
          if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
          }
          fs.copyFileSync(path.join(distDir, file), path.join(targetDir, 'index.html'));
        }
      }

      // Generate super-admin and request-access static index.html fallbacks for static hosting
      const spaPaths = [
        'super-admin',
        'super-admin/login',
        'super-admin/analytics',
        'super-admin/leads',
        'super-admin/access-requests',
        'request-access'
      ];
      const indexHtmlPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtmlPath)) {
        for (const sub of spaPaths) {
          const dir = path.join(distDir, sub);
          if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
          }
          fs.copyFileSync(indexHtmlPath, path.join(dir, 'index.html'));
        }
      }

      // Ensure dist/signup/index.html and dist/login/index.html redirect to /request-access
      const redirectTargets = [
        { dir: 'signup', source: 'get-started', title: 'Request Access | Way2Better' },
        { dir: 'login', source: 'login', title: 'Platform Access | Way2Better' }
      ];
      for (const target of redirectTargets) {
        const targetDir = path.join(distDir, target.dir);
        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }
        const redirectHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="refresh" content="0;url=/request-access?source=${target.source}">
  <link rel="canonical" href="https://way2better.com/request-access">
  <script>window.location.replace("/request-access?source=${target.source}" + (window.location.search ? "&" + window.location.search.slice(1) : "") + window.location.hash);</script>
  <title>${target.title}</title>
</head>
<body>
  <p>Redirecting to <a href="/request-access?source=${target.source}">Way2Better Access Request</a>...</p>
</body>
</html>`;
        fs.writeFileSync(path.join(targetDir, 'index.html'), redirectHtml, 'utf8');
      }
    },
  };
}

function institutionsApiPlugin(): Plugin {
  const DATA_DIR = path.resolve(__dirname, 'Institutions Recruitment/data');
  const INQUIRIES_FILE = path.join(DATA_DIR, 'college_inquiries.json');
  const CALCULATIONS_FILE = path.join(DATA_DIR, 'institution_calculations.json');

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const handleApiRequest = async (req: any, res: any, next: any) => {
    if (!req.url) return next();
    const [pathname] = req.url.split('?');
    if (pathname.startsWith('/api/') && !applyCors(req, res)) return;

    // CORS & JSON Headers helper with cookie credentials support
    const sendJson = (status: number, data: any, extraHeaders: Record<string, string | string[]> = {}) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      for (const [k, v] of Object.entries(extraHeaders)) {
        res.setHeader(k, v);
      }
      res.end(JSON.stringify(data));
    };

    if (req.method === 'OPTIONS' && pathname.startsWith('/api/')) {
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

    const parseJsonBody = (): Promise<any> => {
      return new Promise((resolve) => {
        let body = '';
        req.on('data', (chunk: any) => { body += chunk; });
        req.on('end', () => {
          try {
            resolve(JSON.parse(body || '{}'));
          } catch {
            resolve({});
          }
        });
      });
    };

    const runApiHandler = async (handlerFn: any) => {
      const body = req.method === 'GET' || req.method === 'HEAD' ? {} : await parseJsonBody();
      const queryPart = (req.url || '').split('?')[1] || '';
      const queryObj = Object.fromEntries(new URLSearchParams(queryPart).entries());
      const adaptedReq = {
        method: req.method,
        headers: req.headers,
        socket: req.socket,
        query: queryObj,
        body
      };
      const adaptedRes = {
        status(code: number) {
          res.statusCode = code;
          return {
            json(payload: any) {
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(payload));
              return payload;
            }
          };
        }
      };
      return handlerFn(adaptedReq, adaptedRes);
    };

    if (pathname === '/api/contact' && req.method === 'POST') {
      return runApiHandler(contactHandler);
    }
    if (pathname === '/api/subscribe' && (req.method === 'POST' || req.method === 'GET')) {
      return runApiHandler(subscribeHandler);
    }
    if (pathname === '/api/email-otp' || pathname.startsWith('/api/email-otp/')) {
      return runApiHandler(emailOtpHandler);
    }
    if (pathname === '/api/access-request' && req.method === 'POST') {
      return runApiHandler(accessRequestHandler);
    }
    if (pathname === '/api/college-inquiry' && req.method === 'POST') {
      return runApiHandler(collegeInquiryHandler);
    }
    if (pathname === '/api/student-assessment/email-report' && req.method === 'POST') {
      return runApiHandler(studentEmailReportHandler);
    }
    if (pathname === '/api/institution-calculator/email-report' && req.method === 'POST') {
      return runApiHandler(institutionEmailReportHandler);
    }
    if (pathname === '/api/auth' && req.method === 'POST') {
      return runApiHandler(authHandler);
    }
    if (pathname === '/api/super-admin/crm') {
      return runApiHandler(superAdminCrmHandler);
    }
    if (pathname === '/api/super-admin/security') {
      return runApiHandler(superAdminSecurityHandler);
    }

    // 1. GET /api/institution-calculator/assumptions
    if (pathname === '/api/institution-calculator/assumptions' && req.method === 'GET') {
      try {
        return sendJson(200, {
          success: true,
          assumptions: DEFAULT_ASSUMPTIONS,
          pricingConfig: INSTITUTIONAL_PRICING_CONFIG
        });
      } catch (err: any) {
        return sendJson(500, { success: false, message: 'Failed to retrieve assumptions: ' + err.message });
      }
    }

    // 2. POST /api/institution-calculator/calculate
    if (pathname === '/api/institution-calculator/calculate' && req.method === 'POST') {
      try {
        const body = await parseJsonBody();
        const { inputs, customAssumptions } = body || {};
        const result = calculateInstitutionWorkload(inputs || {}, customAssumptions || {});
        return sendJson(200, { success: true, ...result });
      } catch (err: any) {
        return sendJson(500, { success: false, message: 'Calculation failed: ' + err.message });
      }
    }

    // 3. POST /api/institution-calculator/save
    if (pathname === '/api/institution-calculator/save' && req.method === 'POST') {
      try {
        const body = await parseJsonBody();
        const { calculation, metadata } = body || {};
        if (!calculation) {
          return sendJson(400, { success: false, message: 'No calculation data provided.' });
        }

        let calcs: any[] = [];
        if (fs.existsSync(CALCULATIONS_FILE)) {
          try {
            calcs = JSON.parse(fs.readFileSync(CALCULATIONS_FILE, 'utf8'));
          } catch {
            calcs = [];
          }
        }

        const record = {
          id: `CALC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          calculationVersion: calculation.version || 'INST-CALC-V1.2',
          metadata: metadata || {},
          calculation,
          savedAt: new Date().toISOString()
        };

        calcs.push(record);
        fs.writeFileSync(CALCULATIONS_FILE, JSON.stringify(calcs, null, 2), 'utf8');

        return sendJson(200, {
          success: true,
          message: 'Calculation snapshot saved successfully.',
          recordId: record.id
        });
      } catch (err: any) {
        return sendJson(500, { success: false, message: 'Failed to save record: ' + err.message });
      }
    }

    // 4. POST /api/college-inquiry
    if (pathname === '/api/college-inquiry' && req.method === 'POST') {
      try {
        const inquiryData = await parseJsonBody();
        if (!inquiryData || !inquiryData.collegeName || !inquiryData.email) {
          return sendJson(400, { success: false, message: 'Missing required inquiry fields (collegeName, email).' });
        }

        let inquiries: any[] = [];
        if (fs.existsSync(INQUIRIES_FILE)) {
          try {
            inquiries = JSON.parse(fs.readFileSync(INQUIRIES_FILE, 'utf8'));
          } catch {
            inquiries = [];
          }
        }

        const newInquiry = {
          id: `INQ-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          ...inquiryData,
          createdAt: new Date().toISOString(),
          status: 'NEW_LEAD'
        };

        inquiries.unshift(newInquiry);
        fs.writeFileSync(INQUIRIES_FILE, JSON.stringify(inquiries, null, 2), 'utf8');

        // Process email notifications (Team Alert & Client Acknowledgement)
        let emailStatus = { alert: false, acknowledgement: false };
        try {
          const emailResult = await processInquiryEmails(newInquiry);
          emailStatus = {
            alert: Boolean(emailResult.alert?.success || emailResult.alert?.mode || emailResult.alert?.auditId),
            acknowledgement: Boolean(emailResult.acknowledgement?.success || emailResult.acknowledgement?.mode || emailResult.acknowledgement?.auditId)
          };
        } catch (mailErr: any) {
          console.error('⚠️ Non-blocking email processing error:', mailErr);
        }

        return sendJson(200, {
          success: true,
          message: 'Executive consultation request received successfully. Confirmation email has been dispatched.',
          data: newInquiry,
          emailNotifications: emailStatus
        });
      } catch (err: any) {
        return sendJson(500, { success: false, message: 'Internal server error processing request: ' + err.message });
      }
    }

    // 5. GET /api/student-assessment/config
    if (pathname === '/api/student-assessment/config' && req.method === 'GET') {
      try {
        return sendJson(200, {
          success: true,
          categories: CATEGORY_CONFIGS,
          questionsCount: ASSESSMENT_QUESTIONS.length,
          version: '2026.1'
        });
      } catch (err: any) {
        return sendJson(500, { success: false, message: 'Failed to retrieve assessment config: ' + err.message });
      }
    }

    // 6. POST /api/student-assessment/calculate
    if (pathname === '/api/student-assessment/calculate' && req.method === 'POST') {
      try {
        const body = await parseJsonBody();
        const { input, customWeights } = body || {};
        if (!input || !input.answers) {
          return sendJson(400, { success: false, message: 'Invalid or missing assessment inputs.' });
        }
        const result = calculateStudentReadiness(input, customWeights);
        return sendJson(200, { success: true, result });
      } catch (err: any) {
        return sendJson(500, { success: false, message: 'Calculation failed: ' + err.message });
      }
    }

    // 7. POST /api/student-assessment/save
    if (pathname === '/api/student-assessment/save' && req.method === 'POST') {
      try {
        const body = await parseJsonBody();
        const { assessmentResult, student, metadata } = body || {};
        if (!assessmentResult || !student) {
          return sendJson(400, { success: false, message: 'No student assessment data provided.' });
        }

        const STUDENT_ASSESSMENTS_FILE = path.join(DATA_DIR, 'student_assessments.json');
        let assessments: any[] = [];
        if (fs.existsSync(STUDENT_ASSESSMENTS_FILE)) {
          try {
            assessments = JSON.parse(fs.readFileSync(STUDENT_ASSESSMENTS_FILE, 'utf8'));
          } catch {
            assessments = [];
          }
        }

        const record = {
          id: assessmentResult.id || `STUDENT-ASSESS-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          student,
          overallScore: assessmentResult.overallScore,
          readinessLevel: assessmentResult.readinessLevel,
          categoryScores: assessmentResult.categoryScores,
          certificateRef: assessmentResult.certificateRef,
          metadata: metadata || {},
          savedAt: new Date().toISOString()
        };

        assessments.unshift(record);
        fs.writeFileSync(STUDENT_ASSESSMENTS_FILE, JSON.stringify(assessments, null, 2), 'utf8');

        return sendJson(200, {
          success: true,
          message: 'Student career readiness assessment recorded successfully.',
          recordId: record.id
        });
      } catch (err: any) {
        return sendJson(500, { success: false, message: 'Failed to save student record: ' + err.message });
      }
    }

    // 8. POST /api/student-assessment/email-report
    if (pathname === '/api/student-assessment/email-report' && req.method === 'POST') {
      try {
        const body = await parseJsonBody();
        const email = (body.email || body.student?.email || '').trim();
        const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1';

        if (!validateEmail(email)) {
          return sendJson(400, { success: false, message: 'Please provide a valid email address.' });
        }

        const rateCheck = checkRateLimit({ ip: clientIp, email, action: 'student_report' });
        if (!rateCheck.allowed) {
          return sendJson(429, {
            success: false,
            message: rateCheck.message,
            retryAfter: rateCheck.retryAfter
          });
        }

        const result = await processStudentReportEmail(body);
        recordRateLimitSuccess({ ip: clientIp, email });

        return sendJson(200, {
          success: true,
          message: `Your Career Readiness Report has been sent to ${email}.`,
          leadId: result.leadRecord?.id,
          emailSent: result.leadRecord?.email_sent
        });
      } catch (err: any) {
        return sendJson(500, {
          success: false,
          message: 'We could not send your report right now. Please try again.'
        });
      }
    }

    // 9. POST /api/institution-calculator/email-report
    if (pathname === '/api/institution-calculator/email-report' && req.method === 'POST') {
      try {
        const body = await parseJsonBody();
        const email = (body.email || '').trim();
        const institutionName = (body.institutionName || body.collegeName || '').trim();
        const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1';

        if (!validateEmail(email)) {
          return sendJson(400, { success: false, message: 'Please provide a valid official work email address.' });
        }

        if (!institutionName) {
          return sendJson(400, { success: false, message: 'Please provide your institution name.' });
        }

        const rateCheck = checkRateLimit({ ip: clientIp, email, action: 'institution_report' });
        if (!rateCheck.allowed) {
          return sendJson(429, {
            success: false,
            message: rateCheck.message,
            retryAfter: rateCheck.retryAfter
          });
        }

        const result = await processExecutiveReportEmail(body);
        recordRateLimitSuccess({ ip: clientIp, email });

        return sendJson(200, {
          success: true,
          message: `Your Executive Institutional Impact Report has been sent to ${email}.`,
          leadId: result.leadRecord?.id,
          emailSent: result.leadRecord?.email_sent
        });
      } catch (err: any) {
        return sendJson(500, {
          success: false,
          message: 'We could not send your executive report right now. Please try again.'
        });
      }
    }

    // 10. POST /api/analytics/track (Public event capture)
    if (pathname === '/api/analytics/track' && req.method === 'POST') {
      try {
        const body = await parseJsonBody();
        if (!body || (!body.event && !body.event_name)) {
          return sendJson(400, { success: false, message: 'Invalid analytics payload: event name required.' });
        }
        const record = await saveAnalyticsEvent(body);
        return sendJson(200, { success: true, eventId: record.id });
      } catch (err: any) {
        return sendJson(500, { success: false, message: 'Failed to record event: ' + err.message });
      }
    }

    // 11. POST /api/super-admin/auth/login (Admin authentication with secure cookie)
    if (pathname === '/api/super-admin/auth/login' && req.method === 'POST') {
      try {
        const body = await parseJsonBody();
        const username = (body.username || '').trim();
        const password = (body.password || '').trim();

        if (!username || !password) {
          return sendJson(400, { success: false, message: 'Username and password are required.' });
        }

        const config = getOrCreateSuperAdminConfig();
        const isValid = username === config.username && verifyPassword(password, config.salt, config.hash);

        if (!isValid) {
          return sendJson(401, { success: false, message: 'Invalid username or password.' });
        }

        const { sessionId, maxAgeSeconds } = createAdminSession(username);
        const cookieStr = buildSessionCookie(sessionId, maxAgeSeconds);

        return sendJson(
          200,
          {
            success: true,
            message: 'Super Admin authentication successful.',
            user: { username, role: 'super_admin' }
          },
          { 'Set-Cookie': cookieStr }
        );
      } catch (err: any) {
        return sendJson(err.status || 500, { success: false, message: err.status === 503 ? err.message : 'Authentication is temporarily unavailable.' });
      }
    }

    // 12. POST /api/super-admin/auth/logout (Session invalidation & cookie clear)
    if (pathname === '/api/super-admin/auth/logout' && req.method === 'POST') {
      try {
        const sessionId = getSessionIdFromRequest(req);
        if (sessionId) {
          destroyAdminSession(sessionId);
        }
        const clearCookie = buildSessionCookie('', 0);
        return sendJson(
          200,
          { success: true, message: 'Logged out successfully.' },
          { 'Set-Cookie': clearCookie }
        );
      } catch (err: any) {
        return sendJson(500, { success: false, message: 'Logout error: ' + err.message });
      }
    }

    // 13. GET /api/super-admin/auth/session (Verify session validity)
    if (pathname === '/api/super-admin/auth/session' && req.method === 'GET') {
      const session = requireAdminAuth();
      if (!session) return;
      return sendJson(200, {
        success: true,
        authenticated: true,
        user: { username: session.username, role: session.role }
      });
    }

    // 14. GET /api/super-admin/analytics/summary (Dashboard 6-8 KPI Cards)
    if (pathname === '/api/super-admin/analytics/summary' && req.method === 'GET') {
      const session = requireAdminAuth();
      if (!session) return;

      const [_, search] = req.url.split('?');
      const params = new URLSearchParams(search || '');
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));

      const summary = computeAnalyticsSummary(startDate, endDate);
      return sendJson(200, { success: true, ...summary });
    }

    // 15. GET /api/super-admin/analytics/traffic (Daily traffic line series)
    if (pathname === '/api/super-admin/analytics/traffic' && req.method === 'GET') {
      const session = requireAdminAuth();
      if (!session) return;

      const [_, search] = req.url.split('?');
      const params = new URLSearchParams(search || '');
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));

      const traffic = computeTrafficSeries(startDate, endDate);
      return sendJson(200, { success: true, traffic });
    }

    // 16. GET /api/super-admin/analytics/funnel (Acquisition conversion funnel)
    if (pathname === '/api/super-admin/analytics/funnel' && req.method === 'GET') {
      const session = requireAdminAuth();
      if (!session) return;

      const [_, search] = req.url.split('?');
      const params = new URLSearchParams(search || '');
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));

      const funnel = computeFunnel(startDate, endDate);
      return sendJson(200, { success: true, ...funnel });
    }

    // 17. GET /api/super-admin/analytics/reports (Report activity & score distributions)
    if (pathname === '/api/super-admin/analytics/reports' && req.method === 'GET') {
      const session = requireAdminAuth();
      if (!session) return;

      const [_, search] = req.url.split('?');
      const params = new URLSearchParams(search || '');
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));

      const reports = computeReportActivity(startDate, endDate);
      return sendJson(200, { success: true, ...reports });
    }

    // 18. GET /api/super-admin/leads (All leads with search, filter, pagination)
    if (pathname === '/api/super-admin/leads' && req.method === 'GET') {
      const session = requireAdminAuth();
      if (!session) return;

      const [_, search] = req.url.split('?');
      const params = new URLSearchParams(search || '');
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));

      const result = getPaginatedLeads({
        type: params.get('type') || 'all',
        search: params.get('search') || '',
        reportStatus: params.get('reportStatus') || 'all',
        sortBy: params.get('sortBy') || 'date',
        sortOrder: params.get('sortOrder') || 'desc',
        page: parseInt(params.get('page') || '1'),
        limit: parseInt(params.get('limit') || '20'),
        startDate,
        endDate
      });

      return sendJson(200, { success: true, ...result });
    }

    // 19. GET /api/super-admin/leads/students
    if (pathname === '/api/super-admin/leads/students' && req.method === 'GET') {
      const session = requireAdminAuth();
      if (!session) return;

      const [_, search] = req.url.split('?');
      const params = new URLSearchParams(search || '');
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));

      const result = getPaginatedLeads({
        type: 'student',
        search: params.get('search') || '',
        reportStatus: params.get('reportStatus') || 'all',
        sortBy: params.get('sortBy') || 'date',
        sortOrder: params.get('sortOrder') || 'desc',
        page: parseInt(params.get('page') || '1'),
        limit: parseInt(params.get('limit') || '20'),
        startDate,
        endDate
      });

      return sendJson(200, { success: true, ...result });
    }

    // 20. GET /api/super-admin/leads/institutions
    if (pathname === '/api/super-admin/leads/institutions' && req.method === 'GET') {
      const session = requireAdminAuth();
      if (!session) return;

      const [_, search] = req.url.split('?');
      const params = new URLSearchParams(search || '');
      const { startDate, endDate } = parseDateFilter(params.get('from'), params.get('to'));

      const result = getPaginatedLeads({
        type: 'institution',
        search: params.get('search') || '',
        reportStatus: params.get('reportStatus') || 'all',
        sortBy: params.get('sortBy') || 'date',
        sortOrder: params.get('sortOrder') || 'desc',
        page: parseInt(params.get('page') || '1'),
        limit: parseInt(params.get('limit') || '20'),
        startDate,
        endDate
      });

      return sendJson(200, { success: true, ...result });
    }

    // 21. POST /api/access-request
    if (pathname === '/api/access-request' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk: any) => { body += chunk.toString(); });
      req.on('end', async () => {
        try {
          const clientIp = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').toString().split(',')[0].trim();
          const rateCheck = checkRateLimit(`access_request:${clientIp}`, 10, 15 * 60 * 1000);
          if (!rateCheck.allowed) {
            return sendJson(429, { success: false, message: 'Too many access requests from this connection. Please try again in a few minutes.' });
          }

          const payload = JSON.parse(body || '{}');
          const fullName = String(payload.fullName || payload.name || '').trim();
          const email = String(payload.email || '').trim();
          const phone = String(payload.phone || '').trim();
          const institution = String(payload.institution || payload.college || '').trim();

          if (!fullName || fullName.length < 2) {
            return sendJson(400, { success: false, message: 'Please enter your full name.' });
          }
          if (!email || !validateEmail(email)) {
            return sendJson(400, { success: false, message: 'Please enter a valid email address.' });
          }
          if (!phone || phone.replace(/\D/g, '').length < 7) {
            return sendJson(400, { success: false, message: 'Please enter a valid phone number.' });
          }
          if (!institution || institution.length < 2) {
            return sendJson(400, { success: false, message: 'Please enter your college, university, or organization name.' });
          }

          const savedRequest = await saveAccessRequest({
            fullName,
            email,
            phone,
            role: payload.role || 'student',
            institution,
            program: payload.program || payload.degree || '',
            graduationYear: payload.graduationYear || '',
            city: payload.city || '',
            purpose: payload.purpose || payload.notes || '',
            source: payload.source || 'website'
          });

          recordRateLimitSuccess(`access_request:${clientIp}`);

          try {
            await saveAnalyticsEvent({
              event: 'access_request_submitted',
              visitor_id: payload.visitorId || 'anonymous',
              session_id: payload.sessionId || 'session',
              path: '/request-access',
              source: payload.source || 'website',
              metadata: { role: savedRequest.role, requestId: savedRequest.id, email: savedRequest.email }
            });
          } catch {
            // Non-blocking
          }

          let emailNotifications: any = {
            userSent: false,
            teamSent: false,
            welcomeSent: false,
            deliveryStatus: 'failed',
            provider: null,
            providerResponse: null,
            error: null,
            supportCc: []
          };
          try {
            const emailResult = await processAccessRequestEmails(savedRequest);
            const delivered = Boolean(emailResult.user?.success);
            emailNotifications = {
              userSent: delivered,
              teamSent: delivered,
              welcomeSent: delivered,
              deliveryStatus: emailResult.user?.deliveryStatus || (delivered ? 'accepted_by_provider' : 'failed'),
              provider: emailResult.user?.mode || 'failed',
              providerResponse: emailResult.user?.providerResponse || null,
              error: emailResult.user?.error || null,
              deliveredAt: delivered ? new Date().toISOString() : null,
              supportCc: emailResult.supportCc || []
            };
            await updateAccessRequestEmailStatus(savedRequest.id, emailNotifications);
          } catch (mailErr: any) {
            emailNotifications.error = mailErr?.message || 'Email dispatch failed';
            console.error('⚠️ Non-blocking access request email error:', mailErr);
          }

          return sendJson(200, {
            success: true,
            requestId: savedRequest.id,
            message: 'Your access request has been received. A confirmation email has been sent to you, and our onboarding & support team has been notified.',
            data: { ...savedRequest, emailNotifications },
            emailNotifications
          });
        } catch (err: any) {
          console.error('Error handling /api/access-request:', err);
          return sendJson(500, { success: false, message: 'Internal server error processing access request.' });
        }
      });
      return;
    }

    // 22. GET /api/super-admin/access-requests
    if (pathname === '/api/super-admin/access-requests' && req.method === 'GET') {
      const session = requireAdminAuth();
      if (!session) return;

      const [_, search] = req.url.split('?');
      const params = new URLSearchParams(search || '');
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

    // 23. PATCH /api/super-admin/access-requests
    if (pathname === '/api/super-admin/access-requests' && req.method === 'PATCH') {
      const session = requireAdminAuth();
      if (!session) return;

      let body = '';
      req.on('data', (chunk: any) => { body += chunk.toString(); });
      req.on('end', async () => {
        try {
          const payload = JSON.parse(body || '{}');
          if (!payload.id) {
            return sendJson(400, { success: false, message: 'Access request ID is required.' });
          }
          const updated = await updateAccessRequestStatus(payload.id, {
            status: payload.status,
            adminNotes: payload.adminNotes,
            updatedBy: session.username
          });
          if (!updated) {
            return sendJson(404, { success: false, message: 'Access request not found.' });
          }

          let approvalEmail: any = null;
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
        } catch (err: any) {
          return sendJson(500, { success: false, message: 'Failed to update access request: ' + err.message });
        }
      });
      return;
    }

    // 24. GET /api/trial-access/verify
    if (pathname === '/api/trial-access/verify' && req.method === 'GET') {
      const [_, search] = req.url.split('?');
      const params = new URLSearchParams(search || '');
      const token = params.get('token') || '';
      const email = params.get('email') || '';
      if (!token && !email) {
        return sendJson(400, { success: false, valid: false, message: 'Trial token or email is required.' });
      }
      const result = verifyTrialAccess({ token, email });
      return sendJson(result.valid ? 200 : 403, { success: result.valid, ...result });
    }

    next();
  };

  return {
    name: 'vite-plugin-institutions-api',
    configureServer(server) {
      server.middlewares.use(handleApiRequest);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleApiRequest);
    }
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), { name: 'checkout-api', configureServer(server) { server.middlewares.use(async (req, res, next) => { if (!await handleCheckout(req, res)) next(); }); }, configurePreviewServer(server) { server.middlewares.use(async (req, res, next) => { if (!await handleCheckout(req, res)) next(); }); } }, cleanUrlsPlugin(), institutionsApiPlugin()],
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/scheduler/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/framer-motion/')) {
            return 'vendor-motion';
          }
          if (id.includes('node_modules/lucide-react/')) {
            return 'vendor-lucide';
          }
          if (id.includes('node_modules/html2pdf.js/') || id.includes('node_modules/jspdf/') || id.includes('node_modules/html2canvas/')) {
            return 'vendor-pdf';
          }
          if (id.includes('src/assets/certLogoBase64')) {
            return 'cert-assets';
          }
        },
      },
    },
  },
});

