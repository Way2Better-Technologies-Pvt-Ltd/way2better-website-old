import { processExecutiveReportEmail, saveLeadRecord } from '../utils/emailService.js';
import { saveAnalyticsEvent } from '../utils/superAdminService.js';
import { stripDangerousMarkup } from '../utils/spamProtection.js';
import { runFormSecurityPipeline } from '../utils/formSecurityGuard.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const guard = await runFormSecurityPipeline(req, {
      formType: 'institution_report',
      rateLimitAction: 'report_email',
      requireOtp: false,
      requireTurnstile: true,
      requireName: false,
      requireMessage: false,
      turnstileAction: 'institution_report'
    });

    if (!guard.ok) {
      return res.status(guard.status).json(guard.response);
    }

    if (guard.quarantined) {
      return res.status(guard.status).json(guard.response);
    }

    const { cleanBody, email, fullName, sessionId } = guard;
    const institutionName = stripDangerousMarkup(cleanBody.institutionName || cleanBody.collegeName || '', 160);
    if (!institutionName) {
      return res.status(400).json({ success: false, message: 'Please provide your institution name.' });
    }

    const result = await processExecutiveReportEmail({
      ...cleanBody,
      email,
      institutionName,
      contactPerson: fullName || cleanBody.contactPerson || 'Institution Lead'
    });

    await guard.finalizeSuccess(result.leadRecord?.id || `inst_report:${email}`);

    if (result.success) {
      try {
        saveLeadRecord({
          lead_type: 'institution',
          contact_name: fullName || cleanBody.contactPerson || 'Institution Lead',
          email,
          phone: cleanBody.phone || '',
          college_name: institutionName,
          student_count: cleanBody.studentCohort || 0,
          report_downloaded: true,
          source: 'institution_calculator'
        });
        await saveAnalyticsEvent({
          event_type: 'report_downloaded',
          visitor_id: cleanBody.visitorId || 'v_unknown',
          session_id: sessionId || 's_unknown',
          metadata: { type: 'institution_calculator', email }
        });
      } catch {
        // Non-blocking
      }
    }

    return res.status(result.success ? 200 : 500).json({
      success: Boolean(result.success),
      message: result.success
        ? `Your Executive Institutional Impact Report has been sent to ${email}.`
        : 'We could not send your executive report right now. Please try again.',
      leadId: result.leadRecord?.id,
      emailSent: result.leadRecord?.email_sent
    });
  } catch (err) {
    console.error('Error in institutional report dispatch:', err?.message || err);
    return res.status(500).json({
      success: false,
      message: 'We could not send your executive report right now. Please try again.'
    });
  }
}
