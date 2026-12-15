import { processStudentReportEmail, saveLeadRecord } from '../utils/emailService.js';
import { saveAnalyticsEvent } from '../utils/superAdminService.js';
import { runFormSecurityPipeline } from '../utils/formSecurityGuard.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const guard = await runFormSecurityPipeline(req, {
      formType: 'student_report',
      rateLimitAction: 'report_email',
      requireOtp: false,
      requireTurnstile: true,
      requireName: false,
      requireMessage: false,
      turnstileAction: 'student_report'
    });

    if (!guard.ok) {
      return res.status(guard.status).json(guard.response);
    }

    if (guard.quarantined) {
      return res.status(guard.status).json(guard.response);
    }

    const { cleanBody, email, fullName, sessionId } = guard;
    const result = await processStudentReportEmail({ ...cleanBody, email, name: fullName || cleanBody.name });

    await guard.finalizeSuccess(result.leadRecord?.id || `student_report:${email}`);

    if (result.success) {
      try {
        saveLeadRecord({
          lead_type: 'student',
          contact_name: fullName || cleanBody.name || 'Student Candidate',
          email,
          phone: cleanBody.phone || '',
          college_name: cleanBody.college || '',
          score: cleanBody.scores?.overall || 0,
          report_downloaded: true,
          source: 'student_career_assessment'
        });
        await saveAnalyticsEvent({
          event_type: 'report_downloaded',
          visitor_id: cleanBody.visitorId || 'v_unknown',
          session_id: sessionId || 's_unknown',
          metadata: { type: 'student_assessment', email }
        });
      } catch {
        // Non-blocking
      }
    }

    return res.status(result.success ? 200 : 500).json({
      success: Boolean(result.success),
      message: result.success
        ? `Your Career Readiness Report has been sent to ${email}.`
        : 'We could not send your report right now. Please try again.',
      leadId: result.leadRecord?.id,
      emailSent: result.leadRecord?.email_sent
    });
  } catch (err) {
    console.error('Error in student report dispatch:', err?.message || err);
    return res.status(500).json({
      success: false,
      message: 'We could not send your report right now. Please try again.'
    });
  }
}
