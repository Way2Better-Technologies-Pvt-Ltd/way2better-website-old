import {
  validateAdminSession,
  getSessionIdFromRequest,
  parseDateFilter
} from '../utils/superAdminService.js';
import {
  computeCrmOverview,
  getUnifiedSubmissions,
  getEnrichedApplications,
  performApplicationAction,
  getAllContactEnquiries,
  updateContactEnquiry,
  getAllNewsletterSubscribers,
  updateNewsletterSubscriberStatus,
  getUser360Profile,
  addAdminNote,
  createFollowUp,
  completeFollowUp,
  queryLeadSegment,
  getSavedSegments,
  saveLeadSegment,
  deleteLeadSegment,
  getAdminNotifications,
  markNotificationRead,
  getAdminAuditLogs,
  recordAdminAuditLog
} from '../utils/crmStore.js';
import {
  sendEmail,
  generateTrialApprovalEmail,
  generateContactEnquiryResponseEmail,
  renderMasterEmailTemplate
} from '../utils/emailService.js';
import { escapeHtml } from '../utils/security.js';

export default async function handler(req, res) {
  const sessionId = getSessionIdFromRequest(req);
  const session = validateAdminSession(sessionId);
  if (!session) {
    return res.status(401).json({ success: false, message: 'Unauthorized. Super Admin session required.' });
  }

  const query = req.query || {};
  const body = req.body || {};
  const resource = String(query.resource || body.resource || 'overview').toLowerCase();
  const adminUser = session.username || 'super_admin';

  try {
    // =========================================================================
    // GET READ ENDPOINTS
    // =========================================================================
    if (req.method === 'GET') {
      if (resource === 'overview') {
        const overview = computeCrmOverview();
        const notifications = getAdminNotifications();
        return res.status(200).json({ success: true, ...overview, notifications });
      }

      if (resource === 'submissions') {
        const { from, to, formType, status, accessStatus, consent, verification, moderation, search, sortOrder, page, limit } = query;
        const dateRange = from && to ? parseDateFilter(from, to) : { startDate: null, endDate: null };
        const data = getUnifiedSubmissions({
          formType: formType || 'all',
          status: status || 'all',
          accessStatus: accessStatus || 'all',
          consent: consent || 'all',
          verification: verification || 'all',
          moderation: moderation || 'all',
          search: search || '',
          sortOrder: sortOrder || 'desc',
          startDate: dateRange.startDate,
          endDate: dateRange.endDate,
          page: parseInt(page || '1', 10),
          limit: parseInt(limit || '20', 10)
        });
        return res.status(200).json({ success: true, ...data });
      }

      if (resource === 'applications') {
        const { from, to, statusView, category, verification, moderation, search, sortOrder, page, limit } = query;
        const dateRange = from && to ? parseDateFilter(from, to) : { startDate: null, endDate: null };
        const data = getEnrichedApplications({
          statusView: statusView || 'all',
          category: category || 'all',
          verification: verification || 'all',
          moderation: moderation || 'all',
          search: search || '',
          sortOrder: sortOrder || 'desc',
          startDate: dateRange.startDate,
          endDate: dateRange.endDate,
          page: parseInt(page || '1', 10),
          limit: parseInt(limit || '20', 10)
        });
        return res.status(200).json({ success: true, ...data });
      }

      if (resource === 'profile') {
        const idOrEmail = query.id || query.email || '';
        if (!idOrEmail) {
          return res.status(400).json({ success: false, message: 'Profile ID or email is required.' });
        }
        const profile = getUser360Profile(idOrEmail);
        if (!profile) {
          return res.status(404).json({ success: false, message: 'User profile not found.' });
        }
        return res.status(200).json({ success: true, profile });
      }

      if (resource === 'enquiries') {
        const enquiries = getAllContactEnquiries({
          status: query.status || 'all',
          category: query.category || 'all',
          search: query.search || ''
        });
        return res.status(200).json({ success: true, enquiries });
      }

      if (resource === 'newsletter') {
        const subscribers = getAllNewsletterSubscribers({
          status: query.status || 'all',
          search: query.search || ''
        });
        const summary = {
          total: subscribers.length,
          active: subscribers.filter((s) => s.subscriptionStatus === 'active').length,
          unsubscribed: subscribers.filter((s) => s.subscriptionStatus === 'unsubscribed').length
        };
        return res.status(200).json({ success: true, subscribers, summary });
      }

      if (resource === 'segments') {
        const criteria = {
          userCategory: query.userCategory || 'all',
          applicationStatus: query.applicationStatus || 'all',
          marketingConsent: query.marketingConsent || 'all',
          graduationYear: query.graduationYear || '',
          region: query.region || '',
          department: query.department || '',
          careerInterest: query.careerInterest || '',
          featureInterest: query.featureInterest || '',
          source: query.source || 'all',
          excludeUnsubscribed: query.excludeUnsubscribed !== 'false'
        };
        const preview = queryLeadSegment(criteria);
        const savedSegments = getSavedSegments();
        return res.status(200).json({ success: true, preview, savedSegments });
      }

      if (resource === 'notifications') {
        const data = getAdminNotifications();
        return res.status(200).json({ success: true, ...data });
      }

      if (resource === 'audit-logs') {
        const logs = getAdminAuditLogs({
          limit: parseInt(query.limit || '100', 10),
          entityId: query.entityId || '',
          email: query.email || ''
        });
        return res.status(200).json({ success: true, logs });
      }

      return res.status(400).json({ success: false, message: `Unknown CRM resource: ${resource}` });
    }

    // =========================================================================
    // POST / PATCH / DELETE MUTATION ENDPOINTS
    // =========================================================================
    if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'DELETE') {
      // 1. Individual Application Action / Manual Provisioning
      if (resource === 'application-action') {
        const result = await performApplicationAction(body.applicationId || body.id, {
          action: body.action,
          role: body.role,
          institution: body.institution,
          licenseType: body.licenseType,
          permissions: body.permissions,
          durationDays: body.durationDays,
          reason: body.reason || '',
          assignedAdmin: body.assignedAdmin,
          adminUser
        });

        let emailResult = null;
        if (result.shouldSendInviteEmail && result.activationLink) {
          try {
            const mail = generateTrialApprovalEmail({
              fullName: result.application.fullName,
              email: result.application.email,
              platformAccessUrl: result.activationLink,
              trialDurationDays: result.application.trialDurationDays || 3,
              approvalDate: result.application.approvalDate,
              trialStartAt: result.application.trialStartAt,
              trialExpiresAt: result.application.trialExpiresAt
            });
            emailResult = await sendEmail({
              to: result.application.email,
              toName: result.application.fullName,
              cc: process.env.SUPPORT_CC_EMAIL || 'support@way2better.com',
              subject: 'Your Way2Better Account Has Been Approved – Activate Access',
              type: 'PLATFORM_ACCESS_INVITATION',
              html: mail.html,
              text: mail.text
            });
          } catch (mailErr) {
            emailResult = { success: false, error: mailErr?.message || 'Email dispatch failed' };
          }
        }

        return res.status(200).json({
          success: true,
          application: result.application,
          account: result.account,
          invitationDispatched: Boolean(emailResult?.success),
          emailResult: emailResult
            ? { success: emailResult.success, mode: emailResult.mode, error: emailResult.error }
            : null
        });
      }

      // 2. Bulk Application Actions
      if (resource === 'bulk-action') {
        const ids = Array.isArray(body.ids) ? body.ids : [];
        if (ids.length === 0) {
          return res.status(400).json({ success: false, message: 'At least one application ID is required.' });
        }
        const results = [];
        for (const id of ids.slice(0, 50)) {
          try {
            const resItem = await performApplicationAction(id, {
              action: body.action,
              role: body.role,
              licenseType: body.licenseType,
              durationDays: body.durationDays,
              reason: body.reason || `Bulk action: ${body.action}`,
              adminUser
            });
            if (resItem.shouldSendInviteEmail && resItem.activationLink) {
              try {
                const mail = generateTrialApprovalEmail({
                  fullName: resItem.application.fullName,
                  email: resItem.application.email,
                  platformAccessUrl: resItem.activationLink,
                  trialDurationDays: resItem.application.trialDurationDays || 3,
                  approvalDate: resItem.application.approvalDate,
                  trialStartAt: resItem.application.trialStartAt,
                  trialExpiresAt: resItem.application.trialExpiresAt
                });
                await sendEmail({
                  to: resItem.application.email,
                  toName: resItem.application.fullName,
                  cc: process.env.SUPPORT_CC_EMAIL || 'support@way2better.com',
                  subject: 'Your Way2Better Account Has Been Approved – Activate Access',
                  type: 'PLATFORM_ACCESS_INVITATION',
                  html: mail.html,
                  text: mail.text
                });
              } catch {
                // Non-blocking per item
              }
            }
            results.push({ id, success: true });
          } catch (err) {
            results.push({ id, success: false, error: err.message });
          }
        }
        return res.status(200).json({
          success: true,
          processed: results.filter((r) => r.success).length,
          failed: results.filter((r) => !r.success).length,
          results
        });
      }

      // 3. Contact Enquiry Update or Reply
      if (resource === 'enquiry-update') {
        const updated = await updateContactEnquiry(body.id, {
          resolutionStatus: body.resolutionStatus,
          assignedAdmin: body.assignedAdmin,
          followUpDate: body.followUpDate,
          note: body.note,
          adminUser
        });
        if (!updated) return res.status(404).json({ success: false, message: 'Enquiry not found.' });
        return res.status(200).json({ success: true, enquiry: updated });
      }

      if (resource === 'enquiry-reply') {
        const { id, recipientEmail, recipientName, subject, message } = body;
        if (!id || !recipientEmail || !message) {
          return res.status(400).json({ success: false, message: 'Enquiry ID, recipient email, and message are required.' });
        }
        const mail = generateContactEnquiryResponseEmail({
          name: recipientName || 'there',
          referenceId: id,
          responseMessage: message,
          responderName: `${adminUser} • Way2Better Support`
        });
        const mailRes = await sendEmail({
          to: recipientEmail,
          toName: recipientName || '',
          replyTo: 'info@way2better.com',
          subject: subject || `Re: Your Way2Better Enquiry (${id})`,
          type: 'ADMIN_ENQUIRY_RESPONSE',
          html: mail.html,
          text: mail.text
        });
        const updated = await updateContactEnquiry(id, {
          resolutionStatus: body.resolutionStatus || 'awaiting_reply',
          replyRecord: {
            subject: subject || `Re: Your Way2Better Enquiry (${id})`,
            messagePreview: String(message).slice(0, 500),
            delivered: Boolean(mailRes?.success),
            auditEmailId: mailRes?.auditId || null
          },
          adminUser
        });
        return res.status(200).json({
          success: true,
          enquiry: updated,
          emailDelivered: Boolean(mailRes?.success)
        });
      }

      // 4. Send Custom Administrative Email from User 360 Profile
      if (resource === 'send-email') {
        const { to, name, subject, message } = body;
        if (!to || !subject || !message) {
          return res.status(400).json({ success: false, message: 'Recipient, subject, and message are required.' });
        }
        const html = renderMasterEmailTemplate({
          title: subject,
          preheader: String(message).slice(0, 120),
          category: 'contact_response',
          badge: 'Way2Better Communication',
          heading: subject,
          greeting: name ? `Dear ${name},` : 'Hello,',
          bodyHtml: `<p style="margin:0 0 16px; color:#334155; white-space:pre-line;">${escapeHtml(String(message))}</p><p style="margin:18px 0 0; color:#0f172a;">Warm regards,<br><strong>Team Way2Better</strong></p>`
        });
        const mailRes = await sendEmail({
          to,
          toName: name || '',
          replyTo: 'support@way2better.com',
          subject,
          type: 'ADMIN_DIRECT_EMAIL',
          html,
          text: String(message)
        });
        await recordAdminAuditLog({
          actor: adminUser,
          action: 'ADMIN_DIRECT_EMAIL_SENT',
          entityType: 'communication',
          targetEmail: to,
          details: { subject, delivered: Boolean(mailRes?.success) }
        });
        return res.status(200).json({ success: true, delivered: Boolean(mailRes?.success), auditId: mailRes?.auditId });
      }

      // 5. Newsletter Status Update (Unsubscribe / Re-subscribe)
      if (resource === 'newsletter-status') {
        const updated = await updateNewsletterSubscriberStatus(body.id || body.email, {
          subscriptionStatus: body.subscriptionStatus,
          adminUser
        });
        if (!updated) return res.status(404).json({ success: false, message: 'Subscriber not found.' });
        return res.status(200).json({ success: true, subscriber: updated });
      }

      // 6. Notes & Follow-ups
      if (resource === 'note') {
        const note = await addAdminNote({
          entityType: body.entityType || 'application',
          entityId: body.entityId,
          email: body.email || '',
          note: body.note,
          adminUser
        });
        return res.status(200).json({ success: true, note });
      }

      if (resource === 'followup') {
        const followUp = await createFollowUp({
          entityType: body.entityType || 'application',
          entityId: body.entityId,
          email: body.email || '',
          title: body.title,
          dueDate: body.dueDate,
          assignedTo: body.assignedTo || adminUser,
          adminUser
        });
        return res.status(200).json({ success: true, followUp });
      }

      if (resource === 'followup-complete') {
        const updated = await completeFollowUp(body.id, adminUser);
        if (!updated) return res.status(404).json({ success: false, message: 'Follow-up not found.' });
        return res.status(200).json({ success: true, followUp: updated });
      }

      // 7. Lead Segments
      if (resource === 'segment-save') {
        const segment = await saveLeadSegment({
          name: body.name,
          description: body.description || '',
          criteria: body.criteria || {},
          adminUser
        });
        return res.status(200).json({ success: true, segment });
      }

      if (resource === 'segment-delete') {
        const deleted = await deleteLeadSegment(body.id || query.id, adminUser);
        return res.status(200).json({ success: deleted });
      }

      // 8. Notification Acknowledgement
      if (resource === 'notification-read') {
        await markNotificationRead(body.id);
        return res.status(200).json({ success: true });
      }

      return res.status(400).json({ success: false, message: `Unsupported CRM mutation resource: ${resource}` });
    }

    return res.status(405).json({ success: false, message: 'Method not allowed' });
  } catch (err) {
    const status = err.status || 500;
    console.error(`CRM API error (${resource}):`, err);
    return res.status(status).json({
      success: false,
      message: err.message || 'Internal CRM server error.'
    });
  }
}
