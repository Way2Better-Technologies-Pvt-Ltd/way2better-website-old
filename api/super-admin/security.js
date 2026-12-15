/**
 * Way2Better Super Admin Spam & Security Monitoring API (Phase 10)
 *
 * Protected by Super Admin session authentication.
 * Endpoints:
 * - GET   /api/super-admin/security?resource=overview|events|quarantine|blocks
 * - POST  /api/super-admin/security { action: 'approve_quarantine' | 'reject_quarantine' | 'add_block' | 'remove_block', ... }
 *
 * Security invariants:
 * - Never exposes OTP codes, verification tokens, secret keys, or raw unmasked IPs.
 * - Approving a quarantined enquiry promotes it to the real enquiry store AND dispatches
 *   the normal administrative & confirmation emails idempotently.
 */

import fs from 'fs';
import path from 'path';
import { validateAdminSession, getSessionIdFromRequest } from '../utils/superAdminService.js';
import {
  getSecurityMonitoringOverview,
  listQuarantinedSubmissions,
  getQuarantinedSubmissionById,
  updateQuarantinedSubmissionStatus,
  acquireEmailIdempotencyKey
} from '../utils/securityMonitor.js';
import {
  addTemporaryBlock,
  removeTemporaryBlock,
  listTemporaryBlocks
} from '../utils/rateLimiter.js';
import {
  saveContactEnquiry,
  saveEnhancedApplication,
  recordAdminAuditLog
} from '../utils/crmStore.js';
import {
  sendEmail,
  generateContactTeamAlertEmail,
  generateContactConfirmationEmail,
  processAccessRequestEmails,
  processInquiryEmails
} from '../utils/emailService.js';
import { writeAtomicJson } from '../utils/security.js';

const DATA_DIR = path.resolve(process.cwd(), 'Institutions Recruitment/data');
const INQUIRIES_FILE = path.join(DATA_DIR, 'college_inquiries.json');

export default async function handler(req, res) {
  const sessionId = getSessionIdFromRequest(req);
  const session = validateAdminSession(sessionId);
  if (!session) {
    return res.status(401).json({ success: false, message: 'Unauthorized. Super Admin session required.' });
  }

  const adminUser = session.username || 'super_admin';
  const query = req.query || {};
  const body = req.body || {};

  try {
    if (req.method === 'GET') {
      const resource = String(query.resource || 'overview').toLowerCase();
      if (resource === 'quarantine') {
        const items = listQuarantinedSubmissions({
          status: query.status || 'all',
          formSource: query.formSource || 'all',
          search: query.search || ''
        });
        return res.status(200).json({ success: true, items });
      }
      if (resource === 'blocks') {
        return res.status(200).json({ success: true, blocks: listTemporaryBlocks() });
      }
      const overview = getSecurityMonitoringOverview({
        limit: parseInt(query.limit || '50', 10),
        eventType: query.eventType || 'all',
        formSource: query.formSource || 'all'
      });
      return res.status(200).json({ success: true, ...overview });
    }

    if (req.method === 'POST' || req.method === 'PATCH') {
      const action = String(body.action || '').toLowerCase();

      // 1. Approve a quarantined enquiry -> promote to real enquiry store + send notifications idempotently
      if (action === 'approve_quarantine') {
        const id = String(body.id || '').trim();
        const item = getQuarantinedSubmissionById(id);
        if (!item) {
          return res.status(404).json({ success: false, message: 'Quarantined submission not found.' });
        }
        if (item.status !== 'quarantined') {
          return res.status(409).json({ success: false, message: `Submission is already ${item.status}.` });
        }

        let promotedId = null;
        const mailSender = typeof req._mailSender === 'function' ? req._mailSender : sendEmail;

        if (item.formSource === 'contact') {
          const saved = await saveContactEnquiry({
            ...(item.payload || {}),
            name: item.fullName,
            fullName: item.fullName,
            email: item.email,
            phone: item.phone,
            message: item.message,
            emailVerified: item.emailVerified,
            spamStatus: 'approved_by_admin',
            spamScore: item.riskScore
          });
          promotedId = saved.id;
          const lock = await acquireEmailIdempotencyKey(`quarantine_approve_${item.id}`);
          if (lock.acquired) {
            try {
              const teamMail = generateContactTeamAlertEmail({
                name: saved.fullName,
                email: saved.email,
                phone: saved.phone,
                intent: saved.category,
                message: saved.message
              });
              await mailSender({
                to: process.env.NOTIFICATION_EMAIL || 'info@way2better.com',
                toName: 'Way2Better Team',
                replyTo: saved.email,
                subject: `Approved Contact Submission: ${saved.fullName} (${saved.category})`,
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
              await mailSender({
                to: saved.email,
                toName: saved.fullName,
                replyTo: 'info@way2better.com',
                subject: 'Thank you for contacting Way2Better',
                type: 'CONTACT_CONFIRMATION',
                html: userMail.html,
                text: userMail.text
              });
            } catch {
              // Non-blocking
            }
          }
        } else if (item.formSource === 'access_request') {
          const saved = await saveEnhancedApplication({
            ...(item.payload || {}),
            fullName: item.fullName,
            email: item.email,
            phone: item.phone,
            purpose: item.message,
            emailVerified: item.emailVerified,
            spamStatus: 'approved_by_admin',
            spamScore: item.riskScore
          });
          promotedId = saved.id;
          const lock = await acquireEmailIdempotencyKey(`quarantine_approve_${item.id}`);
          if (lock.acquired) {
            try {
              await processAccessRequestEmails(saved);
            } catch {
              // Non-blocking
            }
          }
        } else if (item.formSource === 'college_inquiry') {
          const newInq = {
            id: `INQ-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            ...(item.payload || {}),
            email: item.email,
            contactName: item.fullName,
            phone: item.phone,
            notes: item.message,
            emailVerified: item.emailVerified,
            spamStatus: 'approved_by_admin',
            createdAt: new Date().toISOString(),
            status: 'NEW_LEAD'
          };
          let inquiries = [];
          try {
            if (fs.existsSync(INQUIRIES_FILE)) {
              inquiries = JSON.parse(fs.readFileSync(INQUIRIES_FILE, 'utf8'));
            }
          } catch {
            inquiries = [];
          }
          inquiries.unshift(newInq);
          await writeAtomicJson(INQUIRIES_FILE, inquiries.slice(0, 500));
          promotedId = newInq.id;
          const lock = await acquireEmailIdempotencyKey(`quarantine_approve_${item.id}`);
          if (lock.acquired) {
            try {
              await processInquiryEmails(newInq);
            } catch {
              // Non-blocking
            }
          }
        }

        const updated = await updateQuarantinedSubmissionStatus(id, {
          status: 'approved',
          reviewedBy: adminUser,
          reviewNotes: body.notes || 'Approved as genuine enquiry',
          promotedEntityId: promotedId
        });

        await recordAdminAuditLog({
          action: 'quarantine_approved',
          entityType: 'security_quarantine',
          entityId: id,
          email: item.email,
          adminUser,
          details: { formSource: item.formSource, promotedEntityId: promotedId }
        });

        return res.status(200).json({
          success: true,
          item: updated,
          promotedEntityId: promotedId,
          message: 'Quarantined enquiry approved and promoted.'
        });
      }

      // 2. Reject a quarantined enquiry as confirmed spam
      if (action === 'reject_quarantine') {
        const id = String(body.id || '').trim();
        const item = getQuarantinedSubmissionById(id);
        if (!item) {
          return res.status(404).json({ success: false, message: 'Quarantined submission not found.' });
        }
        const updated = await updateQuarantinedSubmissionStatus(id, {
          status: 'rejected',
          reviewedBy: adminUser,
          reviewNotes: body.notes || 'Rejected as spam'
        });
        await recordAdminAuditLog({
          action: 'quarantine_rejected',
          entityType: 'security_quarantine',
          entityId: id,
          email: item.email,
          adminUser,
          details: { formSource: item.formSource }
        });
        return res.status(200).json({
          success: true,
          item: updated,
          message: 'Quarantined submission rejected as spam.'
        });
      }

      // 3. Add a temporary block (email / ip / session)
      if (action === 'add_block') {
        const block = await addTemporaryBlock({
          targetType: body.targetType,
          targetValue: body.targetValue,
          reason: body.reason || 'Blocked by Super Admin',
          durationMinutes: Number(body.durationMinutes) || 60,
          createdBy: adminUser
        });
        await recordAdminAuditLog({
          action: 'temp_block_added',
          entityType: 'security_block',
          entityId: block.id,
          adminUser,
          details: { targetType: block.targetType, maskedTarget: block.maskedTarget, expiresAt: block.expiresAt }
        });
        return res.status(200).json({ success: true, block, message: 'Temporary block created.' });
      }

      // 4. Lift / remove a temporary block
      if (action === 'remove_block') {
        const lifted = await removeTemporaryBlock(String(body.id || '').trim(), adminUser);
        if (!lifted) {
          return res.status(404).json({ success: false, message: 'Temporary block not found.' });
        }
        await recordAdminAuditLog({
          action: 'temp_block_lifted',
          entityType: 'security_block',
          entityId: lifted.id,
          adminUser,
          details: { targetType: lifted.targetType, maskedTarget: lifted.maskedTarget }
        });
        return res.status(200).json({ success: true, block: lifted, message: 'Temporary block lifted.' });
      }

      return res.status(400).json({ success: false, message: `Unsupported security action: ${action}` });
    }

    return res.status(405).json({ success: false, message: 'Method not allowed.' });
  } catch (err) {
    console.error('Error in /api/super-admin/security:', err?.message || err);
    return res.status(500).json({ success: false, message: 'Security monitoring request failed.' });
  }
}
