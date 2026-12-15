import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Bot,
  AlertTriangle,
  Ban,
  KeyRound,
  Gauge,
  Copy,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Lock,
  Unlock,
  Plus
} from 'lucide-react';
import { SuperAdminShell } from './components/SuperAdminShell';
import type { SuperAdminRoute } from './crm/types';

interface SecurityMetrics {
  totalAttempts: number;
  verifiedEnquiries: number;
  blockedBots: number;
  suspiciousQuarantined: number;
  rejectedSpam: number;
  failedOtpAttempts: number;
  rateLimitViolations: number;
  duplicateSubmissions: number;
  pendingQuarantineReview: number;
  activeTempBlocks: number;
}

interface SecurityEvent {
  id: string;
  eventType: string;
  formSource: string;
  riskScore: number;
  disposition: string;
  reasons: string[];
  maskedEmail: string;
  maskedIp: string;
  timestamp: string;
}

interface QuarantinedItem {
  id: string;
  formSource: string;
  status: 'quarantined' | 'approved' | 'rejected';
  fullName: string;
  email: string;
  phone: string;
  message: string;
  emailVerified: boolean;
  riskScore: number;
  reasons: string[];
  maskedIp: string;
  createdAt: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
}

interface TemporaryBlock {
  id: string;
  targetType: 'ip' | 'email' | 'session';
  maskedTarget: string;
  reason: string;
  status: 'active' | 'expired' | 'lifted';
  createdBy: string;
  createdAt: string;
  expiresAt: string;
}

interface SuperAdminSecurityProps {
  user: { username: string; role: string };
  onNavigate: (route: SuperAdminRoute) => void;
  onPrefetchRoute?: (route: SuperAdminRoute) => void;
  onLogout: () => void;
}

export function SuperAdminSecurity({ user, onNavigate, onPrefetchRoute, onLogout }: SuperAdminSecurityProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'quarantine' | 'events' | 'blocks'>('quarantine');
  const [metrics, setMetrics] = useState<SecurityMetrics | null>(null);
  const [byFormSource, setByFormSource] = useState<Record<string, { total: number; verified: number; quarantined: number; blocked: number }>>({});
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [quarantine, setQuarantine] = useState<QuarantinedItem[]>([]);
  const [blocks, setBlocks] = useState<TemporaryBlock[]>([]);
  const [eventFilter, setEventFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Add temporary block form state
  const [newBlockType, setNewBlockType] = useState<'email' | 'ip' | 'session'>('email');
  const [newBlockValue, setNewBlockValue] = useState('');
  const [newBlockReason, setNewBlockReason] = useState('');
  const [newBlockDuration, setNewBlockDuration] = useState(60);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        resource: 'overview',
        limit: '100',
        eventType: eventFilter,
        formSource: sourceFilter
      });
      const res = await fetch(`/api/super-admin/security?${qs.toString()}`, { credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to load security telemetry');
      }
      setMetrics(data.metrics || null);
      setByFormSource(data.byFormSource || {});
      setEvents(data.recentEvents || []);
      setQuarantine(data.quarantinedItems || []);
      setBlocks(data.temporaryBlocks || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch security monitoring data.');
    } finally {
      setLoading(false);
    }
  }, [eventFilter, sourceFilter]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const handleQuarantineAction = async (id: string, action: 'approve_quarantine' | 'reject_quarantine') => {
    setBusyId(id);
    try {
      const res = await fetch('/api/super-admin/security', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, id })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Action failed');
      }
      showToast(data.message || 'Updated successfully.');
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update quarantined item.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBlockValue.trim()) return;
    setBusyId('add_block');
    try {
      const res = await fetch('/api/super-admin/security', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_block',
          targetType: newBlockType,
          targetValue: newBlockValue.trim(),
          reason: newBlockReason.trim() || 'Manual temporary block by Super Admin',
          durationMinutes: newBlockDuration
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Unable to add temporary block.');
      }
      setNewBlockValue('');
      setNewBlockReason('');
      showToast('Temporary block added.');
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add temporary block.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveBlock = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch('/api/super-admin/security', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'remove_block', id })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Unable to lift block.');
      }
      showToast('Temporary block lifted.');
      await fetchOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to lift block.');
    } finally {
      setBusyId(null);
    }
  };

  const kpiCards = [
    { label: 'Total Attempts', value: metrics?.totalAttempts ?? 0, icon: ShieldAlert, tone: 'var(--sa-brand)' },
    { label: 'Verified Enquiries', value: metrics?.verifiedEnquiries ?? 0, icon: ShieldCheck, tone: 'var(--sa-success)' },
    { label: 'Blocked Bots', value: metrics?.blockedBots ?? 0, icon: Bot, tone: 'var(--sa-danger)' },
    { label: 'Suspicious Quarantined', value: metrics?.suspiciousQuarantined ?? 0, icon: AlertTriangle, tone: 'var(--sa-warning)' },
    { label: 'Rejected Spam', value: metrics?.rejectedSpam ?? 0, icon: Ban, tone: 'var(--sa-danger)' },
    { label: 'Failed OTP Attempts', value: metrics?.failedOtpAttempts ?? 0, icon: KeyRound, tone: 'var(--sa-warning)' },
    { label: 'Rate-Limit Violations', value: metrics?.rateLimitViolations ?? 0, icon: Gauge, tone: 'var(--sa-danger)' },
    { label: 'Duplicate Attempts', value: metrics?.duplicateSubmissions ?? 0, icon: Copy, tone: 'var(--sa-text-muted)' }
  ];

  return (
    <SuperAdminShell
      currentTab="security"
      username={user.username}
      pageTitle="Spam & Security Monitoring"
      pageSubtitle="Bot prevention, OTP verification telemetry, quarantine review & temporary blocks"
      onNavigate={onNavigate}
      onPrefetchRoute={onPrefetchRoute}
      onLogout={onLogout}
      headerActions={
        <button
          type="button"
          onClick={fetchOverview}
          disabled={loading}
          className="sa-btn sa-btn-secondary sa-btn-sm"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      }
    >
      {toast && (
        <div
          className="sa-card p-3 text-xs font-semibold flex items-center gap-2"
          style={{ borderColor: 'var(--sa-success)', color: 'var(--sa-success)' }}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {error && (
        <div
          className="sa-card p-3 text-xs font-semibold flex items-center gap-2"
          style={{ borderColor: 'var(--sa-danger)', color: 'var(--sa-danger)' }}
        >
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="sa-card p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider truncate" style={{ color: 'var(--sa-text-muted)' }}>
                  {card.label}
                </p>
                <p className="text-xl font-extrabold mt-1" style={{ color: 'var(--sa-text-primary)' }}>
                  {card.value}
                </p>
              </div>
              <Icon className="w-5 h-5 shrink-0" style={{ color: card.tone }} />
            </div>
          );
        })}
      </div>

      {/* Form Source Breakdown */}
      {Object.keys(byFormSource).length > 0 && (
        <div className="sa-card p-4">
          <h2 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: 'var(--sa-text-muted)' }}>
            Security Telemetry by Form Source
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {Object.entries(byFormSource).map(([source, counts]) => (
              <div
                key={source}
                className="p-3 rounded-lg text-xs"
                style={{ backgroundColor: 'var(--sa-surface-subtle)', border: '1px solid var(--sa-border)' }}
              >
                <div className="font-bold capitalize mb-1.5" style={{ color: 'var(--sa-text-primary)' }}>
                  {source.replace(/_/g, ' ')}
                </div>
                <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--sa-text-secondary)' }}>
                  <span>Verified: <strong style={{ color: 'var(--sa-success)' }}>{counts.verified}</strong></span>
                  <span>Quarantined: <strong style={{ color: 'var(--sa-warning)' }}>{counts.quarantined}</strong></span>
                  <span>Blocked: <strong style={{ color: 'var(--sa-danger)' }}>{counts.blocked}</strong></span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveSubTab('quarantine')}
          className={`sa-btn sa-btn-sm ${activeSubTab === 'quarantine' ? 'sa-btn-primary' : 'sa-btn-secondary'}`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Quarantined Enquiries ({metrics?.pendingQuarantineReview ?? 0} pending)</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('events')}
          className={`sa-btn sa-btn-sm ${activeSubTab === 'events' ? 'sa-btn-primary' : 'sa-btn-secondary'}`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>Security Event Logs ({events.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('blocks')}
          className={`sa-btn sa-btn-sm ${activeSubTab === 'blocks' ? 'sa-btn-primary' : 'sa-btn-secondary'}`}
        >
          <Lock className="w-3.5 h-3.5" />
          <span>Temporary Blocks ({metrics?.activeTempBlocks ?? 0} active)</span>
        </button>
      </div>

      {/* Tab 1: Quarantined Enquiries */}
      {activeSubTab === 'quarantine' && (
        <div className="sa-card overflow-hidden">
          <div className="p-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--sa-border)' }}>
            <div>
              <h3 className="text-sm font-bold" style={{ color: 'var(--sa-text-primary)' }}>
                Suspicious Submissions Quarantine Queue
              </h3>
              <p className="text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>
                Quarantined enquiries do not trigger admin emails until approved by a Super Admin.
              </p>
            </div>
          </div>
          {quarantine.length === 0 ? (
            <div className="p-8 text-center text-xs" style={{ color: 'var(--sa-text-muted)' }}>
              No quarantined submissions found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr style={{ backgroundColor: 'var(--sa-surface-subtle)', borderBottom: '1px solid var(--sa-border)' }}>
                    <th className="p-3 font-semibold">Timestamp</th>
                    <th className="p-3 font-semibold">Form Source</th>
                    <th className="p-3 font-semibold">Sender</th>
                    <th className="p-3 font-semibold">Message</th>
                    <th className="p-3 font-semibold">Risk Score & Reasons</th>
                    <th className="p-3 font-semibold">Status</th>
                    <th className="p-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {quarantine.map((item) => (
                    <tr key={item.id} style={{ borderBottom: '1px solid var(--sa-border)' }}>
                      <td className="p-3 whitespace-nowrap" style={{ color: 'var(--sa-text-muted)' }}>
                        {new Date(item.createdAt).toLocaleString()}
                      </td>
                      <td className="p-3 capitalize font-medium">{item.formSource.replace(/_/g, ' ')}</td>
                      <td className="p-3">
                        <div className="font-semibold">{item.fullName || '—'}</div>
                        <div className="text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>
                          {item.email} {item.emailVerified ? '✓ OTP' : ''}
                        </div>
                      </td>
                      <td className="p-3 max-w-xs truncate" title={item.message}>
                        {item.message || '—'}
                      </td>
                      <td className="p-3">
                        <span className="sa-badge sa-badge-warning mr-1">Risk {item.riskScore}/100</span>
                        <div className="text-[10px] mt-1" style={{ color: 'var(--sa-text-muted)' }}>
                          {item.reasons.join(', ') || 'suspicious_signals'}
                        </div>
                      </td>
                      <td className="p-3 capitalize">
                        <span
                          className={`sa-badge ${
                            item.status === 'approved'
                              ? 'sa-badge-success'
                              : item.status === 'rejected'
                                ? 'sa-badge-danger'
                                : 'sa-badge-warning'
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        {item.status === 'quarantined' ? (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => handleQuarantineAction(item.id, 'approve_quarantine')}
                              className="sa-btn sa-btn-sm sa-btn-primary"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => handleQuarantineAction(item.id, 'reject_quarantine')}
                              className="sa-btn sa-btn-sm sa-btn-danger-soft"
                            >
                              Reject Spam
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>
                            By {item.reviewedBy || 'admin'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Security Event Logs */}
      {activeSubTab === 'events' && (
        <div className="sa-card overflow-hidden">
          <div className="p-3.5 border-b flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--sa-border)' }}>
            <h3 className="text-sm font-bold" style={{ color: 'var(--sa-text-primary)' }}>
              Recent Security Telemetry (Sensitive Tokens & OTPs Redacted)
            </h3>
            <div className="flex items-center gap-2">
              <select
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                className="sa-input text-xs h-8"
              >
                <option value="all">All Events</option>
                <option value="verified_enquiry">Verified Enquiries</option>
                <option value="turnstile_failed">Turnstile Failed</option>
                <option value="honeypot_triggered">Honeypot Triggered</option>
                <option value="quarantined_suspicious">Quarantined</option>
                <option value="rejected_spam">Rejected Spam</option>
                <option value="failed_otp">Failed OTP</option>
                <option value="rate_limit_violation">Rate Limit</option>
                <option value="duplicate_submission">Duplicate</option>
              </select>
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="sa-input text-xs h-8"
              >
                <option value="all">All Forms</option>
                <option value="contact">Contact Us</option>
                <option value="access_request">Free Trial</option>
                <option value="college_inquiry">Demo / College Inquiry</option>
                <option value="newsletter">Newsletter</option>
              </select>
            </div>
          </div>
          {events.length === 0 ? (
            <div className="p-8 text-center text-xs" style={{ color: 'var(--sa-text-muted)' }}>
              No security events recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr style={{ backgroundColor: 'var(--sa-surface-subtle)', borderBottom: '1px solid var(--sa-border)' }}>
                    <th className="p-3 font-semibold">Timestamp</th>
                    <th className="p-3 font-semibold">Event</th>
                    <th className="p-3 font-semibold">Form Source</th>
                    <th className="p-3 font-semibold">Risk Score</th>
                    <th className="p-3 font-semibold">Reasons</th>
                    <th className="p-3 font-semibold">Masked Actor</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((ev) => (
                    <tr key={ev.id} style={{ borderBottom: '1px solid var(--sa-border)' }}>
                      <td className="p-3 whitespace-nowrap" style={{ color: 'var(--sa-text-muted)' }}>
                        {new Date(ev.timestamp).toLocaleString()}
                      </td>
                      <td className="p-3 font-semibold">{ev.eventType.replace(/_/g, ' ')}</td>
                      <td className="p-3 capitalize">{ev.formSource.replace(/_/g, ' ')}</td>
                      <td className="p-3">{ev.riskScore}/100</td>
                      <td className="p-3 text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>
                        {ev.reasons.join(', ') || '—'}
                      </td>
                      <td className="p-3 text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>
                        {[ev.maskedEmail, ev.maskedIp].filter(Boolean).join(' • ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Temporary Blocks Manager */}
      {activeSubTab === 'blocks' && (
        <div className="space-y-3">
          <form onSubmit={handleAddBlock} className="sa-card p-4 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold mb-1">Target Type</label>
              <select
                value={newBlockType}
                onChange={(e) => setNewBlockType(e.target.value as 'email' | 'ip' | 'session')}
                className="sa-input w-full text-xs h-9"
              >
                <option value="email">Email</option>
                <option value="ip">IP (Temp Max 24h)</option>
                <option value="session">Session ID</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold mb-1">Target Value</label>
              <input
                type="text"
                required
                value={newBlockValue}
                onChange={(e) => setNewBlockValue(e.target.value)}
                placeholder="spammer@domain.com or IP"
                className="sa-input w-full text-xs h-9"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold mb-1">Reason</label>
              <input
                type="text"
                value={newBlockReason}
                onChange={(e) => setNewBlockReason(e.target.value)}
                placeholder="Automated spam flood"
                className="sa-input w-full text-xs h-9"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-[11px] font-semibold mb-1">Mins</label>
              <input
                type="number"
                min={5}
                max={1440}
                value={newBlockDuration}
                onChange={(e) => setNewBlockDuration(Number(e.target.value))}
                className="sa-input w-full text-xs h-9"
              />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" disabled={busyId === 'add_block'} className="sa-btn sa-btn-primary w-full h-9 text-xs">
                <Plus className="w-3.5 h-3.5" />
                <span>Add Block</span>
              </button>
            </div>
          </form>

          <div className="sa-card overflow-hidden">
            {blocks.length === 0 ? (
              <div className="p-8 text-center text-xs" style={{ color: 'var(--sa-text-muted)' }}>
                No temporary blocks recorded.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--sa-surface-subtle)', borderBottom: '1px solid var(--sa-border)' }}>
                      <th className="p-3 font-semibold">Type</th>
                      <th className="p-3 font-semibold">Target</th>
                      <th className="p-3 font-semibold">Reason</th>
                      <th className="p-3 font-semibold">Expires</th>
                      <th className="p-3 font-semibold">Status</th>
                      <th className="p-3 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {blocks.map((blk) => (
                      <tr key={blk.id} style={{ borderBottom: '1px solid var(--sa-border)' }}>
                        <td className="p-3 uppercase font-semibold">{blk.targetType}</td>
                        <td className="p-3 font-mono">{blk.maskedTarget}</td>
                        <td className="p-3">{blk.reason}</td>
                        <td className="p-3 whitespace-nowrap">{new Date(blk.expiresAt).toLocaleString()}</td>
                        <td className="p-3">
                          <span className={`sa-badge ${blk.status === 'active' ? 'sa-badge-danger' : 'sa-badge-neutral'}`}>
                            {blk.status}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          {blk.status === 'active' && (
                            <button
                              type="button"
                              disabled={busyId === blk.id}
                              onClick={() => handleRemoveBlock(blk.id)}
                              className="sa-btn sa-btn-sm sa-btn-secondary"
                            >
                              <Unlock className="w-3 h-3" />
                              <span>Lift Block</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </SuperAdminShell>
  );
}
