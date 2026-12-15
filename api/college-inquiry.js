import fs from 'fs';
import path from 'path';
import { processInquiryEmails, saveLeadRecord } from './utils/emailService.js';
import { saveAnalyticsEvent } from './utils/superAdminService.js';
import { writeAtomicJson } from './utils/security.js';
import { stripDangerousMarkup } from './utils/spamProtection.js';
import { runFormSecurityPipeline } from './utils/formSecurityGuard.js';

const DATA_DIR = path.resolve(process.cwd(), 'Institutions Recruitment/data');
const INQUIRIES_FILE = path.join(DATA_DIR, 'college_inquiries.json');

function readInquiries() {
  if (!fs.existsSync(INQUIRIES_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(INQUIRIES_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const existingInquiries = readInquiries();

    // Centralized multi-layer security pipeline:
    // Turnstile + Mandatory Email OTP (bound to email+session+college_inquiry) + Name/Message Spam + Rate Limit + Honeypot
    const guard = await runFormSecurityPipeline(req, {
      formType: 'college_inquiry',
      rateLimitAction: 'form_submission',
      requireOtp: true,
      requireTurnstile: true,
      requireName: false,
      requireMessage: false,
      existingRecords: existingInquiries,
      turnstileAction: 'college_inquiry'
    });

    if (!guard.ok) {
      return res.status(guard.status).json(guard.response);
    }

    // Tier 2: Suspicious submission quarantined for Super Admin review — NO admin/client emails sent!
    if (guard.quarantined) {
      return res.status(guard.status).json(guard.response);
    }

    const { cleanBody, email, fullName, message, securityEval, consumedToken, sessionId } = guard;
    const collegeName = stripDangerousMarkup(
      cleanBody.collegeName || cleanBody.institutionName || cleanBody.institution || '',
      160
    );
    const contactName = stripDangerousMarkup(
      fullName || cleanBody.contactName || cleanBody.contactPerson || 'College Representative',
      120
    );
    const phone = stripDangerousMarkup(cleanBody.phone || '', 30);

    if (!collegeName || collegeName.length < 2) {
      await guard.rollbackOnPersistError();
      return res.status(400).json({
        success: false,
        code: 'COLLEGE_NAME_REQUIRED',
        message: 'Please provide your institution or college name.'
      });
    }

    const newInquiry = {
      id: `INQ-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      ...cleanBody,
      collegeName,
      contactName,
      email,
      phone,
      notes: message,
      emailVerified: true,
      emailVerifiedAt: consumedToken?.verifiedAt || new Date().toISOString(),
      verificationChallengeId: consumedToken?.challengeId || null,
      spamStatus: securityEval.spamStatus,
      spamScore: securityEval.spamScore,
      spamReasons: securityEval.spamReasons,
      createdAt: new Date().toISOString(),
      status: 'NEW_LEAD'
    };

    try {
      const inquiries = readInquiries();
      inquiries.unshift(newInquiry);
      await writeAtomicJson(INQUIRIES_FILE, inquiries.slice(0, 500));

      saveLeadRecord({
        lead_type: 'institution',
        contact_name: contactName,
        email,
        phone,
        college_name: collegeName,
        notes: message,
        source: cleanBody.source || 'college_inquiry'
      });
    } catch (persistErr) {
      await guard.rollbackOnPersistError();
      throw persistErr;
    }

    await guard.finalizeSuccess(newInquiry.id);

    try {
      await saveAnalyticsEvent({
        event_type: 'lead_submitted',
        visitor_id: cleanBody.visitorId || 'v_unknown',
        session_id: sessionId || 's_unknown',
        metadata: { type: 'institution_demo_request', inquiryId: newInquiry.id, emailVerified: true }
      });
    } catch {
      // Non-blocking
    }

    // Phase 11: Trigger emails ONLY after security verification + persistence + idempotency lock
    let emailStatus = { alert: false, acknowledgement: false };
    const idempLock = await guard.acquireEmailDispatchLock(`college_inquiry_${newInquiry.id}`);
    if (idempLock.acquired) {
      try {
        const dispatcher =
          typeof req._inquiryEmailDispatcher === 'function'
            ? req._inquiryEmailDispatcher
            : processInquiryEmails;
        const emailResult = await dispatcher(newInquiry);
        emailStatus = {
          alert: Boolean(emailResult?.alert?.success || emailResult?.alert?.mode || emailResult?.alert?.auditId),
          acknowledgement: Boolean(
            emailResult?.acknowledgement?.success ||
              emailResult?.acknowledgement?.mode ||
              emailResult?.acknowledgement?.auditId
          )
        };
      } catch (mailErr) {
        console.error('⚠️ Non-blocking error during institutional inquiry email processing:', mailErr?.message);
      }
    }

    return res.status(200).json({
      success: true,
      inquiryId: newInquiry.id,
      message: 'Executive consultation request received successfully. Confirmation email has been dispatched.',
      data: newInquiry,
      emailNotifications: emailStatus
    });
  } catch (err) {
    console.error('Error recording college inquiry:', err?.message || err);
    return res.status(500).json({
      success: false,
      message: 'Internal server error processing request.'
    });
  }
}
