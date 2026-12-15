import { processAccessRequestEmails } from './utils/emailService.js';
import {
  updateAccessRequestEmailStatus,
  saveAnalyticsEvent,
  getAllAccessRequests
} from './utils/superAdminService.js';
import { saveEnhancedApplication } from './utils/crmStore.js';
import { stripDangerousMarkup } from './utils/spamProtection.js';
import { runFormSecurityPipeline } from './utils/formSecurityGuard.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const body = req.body || {};

    // Validate business-specific fields before consuming verification token
    const phone = stripDangerousMarkup(body.phone || '', 30);
    if (!phone || phone.replace(/\D/g, '').length < 7) {
      return res.status(400).json({ success: false, message: 'Please enter a valid mobile number.' });
    }
    if (body.password && String(body.password).length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters long.' });
    }
    if (body.password && body.confirmPassword && body.password !== body.confirmPassword) {
      return res.status(400).json({ success: false, message: 'Passwords do not match.' });
    }
    if (body.termsAccepted === false || body.privacyAccepted === false) {
      return res.status(400).json({
        success: false,
        message: 'Please accept the Terms & Conditions and Privacy Policy to continue.'
      });
    }

    const existingRequests = getAllAccessRequests();

    // Centralized multi-layer security pipeline:
    // Turnstile + Mandatory Email OTP (bound to email+session+access_request) + Intelligent Name/Message Spam + Rate Limit + Honeypot + Duplicate Check
    const guard = await runFormSecurityPipeline(req, {
      formType: 'access_request',
      rateLimitAction: 'form_submission',
      requireOtp: true,
      requireTurnstile: true,
      requireName: true,
      requireMessage: false,
      existingRecords: existingRequests,
      turnstileAction: 'access_request'
    });

    if (!guard.ok) {
      return res.status(guard.status).json(guard.response);
    }

    // Tier 2: Suspicious submission quarantined for Super Admin review — NO admin/welcome email dispatched!
    if (guard.quarantined) {
      return res.status(guard.status).json(guard.response);
    }

    const { cleanBody, fullName, email, message: purpose, securityEval, consumedToken, sessionId } = guard;
    const institution = stripDangerousMarkup(
      cleanBody.institution || cleanBody.college || cleanBody.organization || cleanBody.companyName || '',
      160
    );

    let savedRequest;
    try {
      savedRequest = await saveEnhancedApplication({
        ...cleanBody,
        fullName,
        email,
        phone,
        institution,
        purpose,
        emailVerified: true,
        emailVerifiedAt: consumedToken?.verifiedAt || new Date().toISOString(),
        verificationChallengeId: consumedToken?.challengeId || null,
        spamStatus: securityEval.spamStatus,
        spamScore: securityEval.spamScore,
        spamReasons: securityEval.spamReasons
      });
    } catch (persistErr) {
      await guard.rollbackOnPersistError();
      throw persistErr;
    }

    await guard.finalizeSuccess(savedRequest.id);

    // Track analytics event (non-blocking)
    try {
      await saveAnalyticsEvent({
        event: 'access_request_submitted',
        visitor_id: cleanBody.visitorId || 'anonymous',
        session_id: sessionId || 'session',
        path: '/request-access',
        source: cleanBody.source || 'website',
        metadata: {
          role: savedRequest.role,
          requestId: savedRequest.id,
          email: savedRequest.email,
          emailVerified: true,
          spamStatus: securityEval.spamStatus
        }
      });
    } catch (analyticsErr) {
      console.warn('⚠️ Non-blocking analytics error for access request:', analyticsErr.message);
    }

    // Phase 11: Send branded Registration/Welcome email + team notification ONLY after verified & approved submission + idempotency lock
    let emailNotifications = {
      userSent: false,
      teamSent: false,
      welcomeSent: false,
      deliveryStatus: 'failed',
      provider: null,
      providerResponse: null,
      error: null,
      supportCc: []
    };

    const idempLock = await guard.acquireEmailDispatchLock(`access_request_${savedRequest.id}`);
    if (idempLock.acquired) {
      try {
        const emailDispatcher =
          typeof req._accessEmailDispatcher === 'function'
            ? req._accessEmailDispatcher
            : processAccessRequestEmails;
        const emailResult = await emailDispatcher(savedRequest);
        const delivered = Boolean(emailResult?.user?.success);
        emailNotifications = {
          userSent: delivered,
          teamSent: delivered,
          welcomeSent: delivered,
          deliveryStatus: emailResult?.user?.deliveryStatus || (delivered ? 'accepted_by_provider' : 'failed'),
          provider: emailResult?.user?.mode || 'failed',
          providerResponse: emailResult?.user?.providerResponse || null,
          error: emailResult?.user?.error || null,
          deliveredAt: delivered ? new Date().toISOString() : null,
          supportCc: emailResult?.supportCc || []
        };
        await updateAccessRequestEmailStatus(savedRequest.id, emailNotifications);
      } catch (mailErr) {
        emailNotifications.error = mailErr?.message || 'Email dispatch failed';
        console.error('⚠️ Non-blocking error dispatching access request emails:', mailErr?.message);
      }
    }

    return res.status(200).json({
      success: true,
      requestId: savedRequest.id,
      message: 'Your Free Trial request has been submitted successfully.',
      data: {
        ...savedRequest,
        emailNotifications
      },
      emailNotifications
    });
  } catch (err) {
    console.error('Error processing platform access request:', err?.message || err);
    return res.status(500).json({
      success: false,
      message: 'We could not process your access request right now. Please try again or contact support@way2better.com.'
    });
  }
}
