import {
  sendEmail,
  generateContactTeamAlertEmail,
  generateContactConfirmationEmail
} from './utils/emailService.js';
import { saveContactEnquiry, getAllContactEnquiries } from './utils/crmStore.js';
import { saveAnalyticsEvent } from './utils/superAdminService.js';
import { runFormSecurityPipeline } from './utils/formSecurityGuard.js';
import { stripDangerousMarkup } from './utils/spamProtection.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const existingEnquiries = getAllContactEnquiries();

    // Centralized multi-layer security pipeline:
    // Turnstile + Mandatory Email OTP (bound to email+session+contact) + Intelligent Name & Message Spam + Rate Limit + Honeypot
    const guard = await runFormSecurityPipeline(req, {
      formType: 'contact',
      rateLimitAction: 'form_submission',
      requireOtp: true,
      requireTurnstile: true,
      requireName: true,
      requireMessage: true,
      existingRecords: existingEnquiries,
      turnstileAction: ['contact', 'contact_form']
    });

    if (!guard.ok) {
      return res.status(guard.status).json(guard.response);
    }

    // Tier 2: Suspicious enquiry quarantined for Super Admin review — NO admin/user notification emails sent!
    if (guard.quarantined) {
      return res.status(guard.status).json(guard.response);
    }

    const { cleanBody, fullName, email, message, securityEval, consumedToken, sessionId } = guard;
    const phone = stripDangerousMarkup(cleanBody.phone || '', 30);

    let saved;
    try {
      saved = await saveContactEnquiry({
        ...cleanBody,
        name: fullName,
        fullName,
        email,
        phone,
        message,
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

    await guard.finalizeSuccess(saved.id);

    try {
      await saveAnalyticsEvent({
        event: 'contact_form_submitted',
        visitor_id: cleanBody.visitorId || 'anonymous',
        session_id: sessionId || 'session',
        path: '/contact',
        source: cleanBody.source || 'contact_page',
        metadata: {
          enquiryId: saved.id,
          category: saved.category,
          emailVerified: true,
          spamScore: securityEval.spamScore
        }
      });
    } catch {
      // Non-blocking analytics
    }

    // Phase 11: Trigger administrative & confirmation emails ONLY after all security checks + DB persistence + idempotency lock
    let emailDelivery = { teamSent: false, userSent: false };
    const idempLock = await guard.acquireEmailDispatchLock(`contact_${saved.id}`);
    if (idempLock.acquired) {
      try {
        const mailSender = typeof req._mailSender === 'function' ? req._mailSender : sendEmail;
        const teamMail = generateContactTeamAlertEmail({
          name: saved.fullName,
          email: saved.email,
          phone: saved.phone,
          intent: saved.category,
          message: saved.message
        });
        const teamRes = await mailSender({
          to: process.env.NOTIFICATION_EMAIL || 'info@way2better.com',
          toName: 'Way2Better Team',
          replyTo: saved.email,
          subject: `New Contact Submission: ${saved.fullName} (${saved.category})`,
          type: 'CONTACT_TEAM_ALERT',
          html: teamMail.html,
          text: teamMail.text
        });

        const userMail = generateContactConfirmationEmail({
          name: saved.fullName,
          email: saved.email,
          intent: saved.category,
          message: saved.message
        });
        const userRes = await mailSender({
          to: saved.email,
          toName: saved.fullName,
          replyTo: 'info@way2better.com',
          subject: 'Thank you for contacting Way2Better',
          type: 'CONTACT_CONFIRMATION',
          html: userMail.html,
          text: userMail.text
        });

        emailDelivery = {
          teamSent: Boolean(teamRes?.success),
          userSent: Boolean(userRes?.success)
        };
      } catch (mailErr) {
        console.warn('⚠️ Contact email dispatch failed (enquiry still persisted):', mailErr?.message);
      }
    }

    return res.status(200).json({
      success: true,
      enquiryId: saved.id,
      message: 'Thank you for your enquiry. Our team has received your verified message and will respond shortly.',
      emailDelivery
    });
  } catch (err) {
    console.error('Error processing contact form:', err?.message || err);
    return res.status(500).json({
      success: false,
      message: 'Unable to submit your enquiry right now. Please try again or email info@way2better.com.'
    });
  }
}
