import {
  validateAdminSession,
  getSessionIdFromRequest,
  parseDateFilter,
  getPaginatedAccessRequests,
  updateAccessRequestStatus,
  updateAccessRequestEmailStatus
} from '../../utils/superAdminService.js';
import { processTrialApprovalEmail } from '../../utils/emailService.js';

export default async function handler(req, res) {
  const sessionId = getSessionIdFromRequest(req);
  const session = validateAdminSession(sessionId);
  if (!session) {
    return res.status(401).json({ success: false, message: 'Unauthorized. Super Admin session required.' });
  }

  if (req.method === 'GET') {
    try {
      const { from, to, status, role, verification, moderation, search, sortOrder, page, limit } = req.query || {};
      const dateFilter = from && to ? parseDateFilter(from, to) : { startDate: undefined, endDate: undefined };

      const result = getPaginatedAccessRequests({
        status: status || 'all',
        role: role || 'all',
        verification: verification || 'all',
        moderation: moderation || 'all',
        search: search || '',
        sortOrder: sortOrder || 'desc',
        page: parseInt(page || '1', 10),
        limit: parseInt(limit || '20', 10),
        startDate: dateFilter.startDate,
        endDate: dateFilter.endDate
      });

      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, message: 'Failed to retrieve access requests: ' + err.message });
    }
  }

  if (req.method === 'PATCH') {
    try {
      const { id, status, adminNotes } = req.body || {};
      if (!id) {
        return res.status(400).json({ success: false, message: 'Access request ID is required.' });
      }
      const updated = await updateAccessRequestStatus(id, {
        status,
        adminNotes,
        updatedBy: session.username
      });
      if (!updated) {
        return res.status(404).json({ success: false, message: 'Access request not found.' });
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
      return res.status(200).json({
        success: true,
        request: cleanRequest,
        newlyApproved: Boolean(_newlyApproved),
        approvalEmail
      });
    } catch (err) {
      return res.status(500).json({ success: false, message: 'Failed to update access request: ' + err.message });
    }
  }

  return res.status(405).json({ success: false, message: 'Method not allowed' });
}
