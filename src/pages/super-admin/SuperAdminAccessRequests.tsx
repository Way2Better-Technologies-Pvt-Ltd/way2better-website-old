import React, { useState, useEffect, useCallback } from 'react';
import {
  UserCheck,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileSpreadsheet,
  Mail,
  XCircle,
  GraduationCap,
  Building2,
  Users,
  Briefcase,
  Copy,
  Check,
  Timer
} from 'lucide-react';
import { SuperAdminShell } from './components/SuperAdminShell';
import { DateRangeFilter, PresetKey, computePresetDates } from './components/DateRangeFilter';

export interface AccessRequestItem {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: 'student' | 'institution' | 'faculty' | 'professional';
  roleLabel: string;
  institution: string;
  program?: string;
  graduationYear?: string;
  city?: string;
  purpose?: string;
  platformInterests?: string[];
  source?: string;
  emailVerified?: boolean;
  emailVerifiedAt?: string | null;
  emailVerificationStatus?: 'verified' | 'legacy_unverified';
  spamStatus?: 'clean' | 'flagged_review' | 'blocked';
  spamScore?: number;
  spamReasons?: string[];
  accountType?: string;
  trialDurationDays?: number;
  accessStatus?: 'not_activated' | 'active' | 'expired' | 'rejected';
  trialPhase?: string;
  trialDayNumber?: number;
  daysRemaining?: number;
  isTrialActive?: boolean;
  isExpired?: boolean;
  approvalDate?: string | null;
  trialStartAt?: string | null;
  trialExpiresAt?: string | null;
  platformAccessUrl?: string | null;
  status: 'pending' | 'under_review' | 'approved' | 'rejected';
  adminNotes?: string;
  reviewedBy?: string;
  emailNotifications?: {
    userSent?: boolean;
    teamSent?: boolean;
    welcomeSent?: boolean;
    approvalSent?: boolean;
    supportCc?: string[];
  };
  createdAt: string;
  updatedAt?: string;
}

interface Props {
  user: { username: string; role: string };
  onNavigate: (route: 'analytics' | 'leads' | 'access-requests' | 'website-crm' | 'security') => void;
  onPrefetchRoute?: (route: 'analytics' | 'leads' | 'access-requests' | 'website-crm' | 'security') => void;
  onLogout: () => void;
}

export function SuperAdminAccessRequests({ user, onNavigate, onPrefetchRoute, onLogout }: Props) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'active' | 'expired' | 'rejected'>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'student' | 'institution' | 'faculty' | 'professional'>('all');
  const [verificationFilter, setVerificationFilter] = useState<'all' | 'verified' | 'legacy_unverified'>('all');
  const [moderationFilter, setModerationFilter] = useState<'all' | 'clean' | 'flagged_review'>('all');
  const [search, setSearch] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [selectedPreset, setSelectedPreset] = useState<PresetKey>('last30');
  const [dateRange, setDateRange] = useState(() => computePresetDates('last30'));

  const [requests, setRequests] = useState<AccessRequestItem[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    pending: 0,
    under_review: 0,
    approved: 0,
    rejected: 0,
    activeTrials: 0,
    expiredTrials: 0
  });
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        status: statusFilter,
        role: roleFilter,
        verification: verificationFilter,
        moderation: moderationFilter,
        search: search.trim(),
        sortOrder,
        page: String(page),
        limit: String(limit),
        from: dateRange.from,
        to: dateRange.to
      });

      const res = await fetch(`/api/super-admin/access-requests?${params.toString()}`, {
        credentials: 'include'
      });

      if (res.status === 401) {
        onLogout();
        return;
      }

      const data = await res.json();
      if (data.success) {
        setRequests(data.requests || []);
        if (data.summary) setSummary(data.summary);
        if (data.pagination) setPagination(data.pagination);
      } else {
        setError(data.message || 'Failed to fetch access requests.');
      }
    } catch {
      setError('Unable to fetch access requests. Ensure the server is running.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, roleFilter, verificationFilter, moderationFilter, search, sortOrder, page, limit, dateRange, onLogout]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const handleStatusChange = async (reqItem: AccessRequestItem, nextStatus: AccessRequestItem['status']) => {
    setUpdatingId(reqItem.id);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/super-admin/access-requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ id: reqItem.id, status: nextStatus })
      });

      if (res.status === 401) {
        onLogout();
        return;
      }

      const data = await res.json();
      if (!data.success) {
        setError(data.message || 'Failed to update status.');
        return;
      }

      if (nextStatus === 'approved' && data.newlyApproved) {
        setNotice(`Approved ${reqItem.email}: 3-day trial activated and approval email dispatched.`);
      } else if (nextStatus === 'rejected') {
        setNotice(`Rejected access request for ${reqItem.email}.`);
      }

      await fetchRequests();
    } catch {
      setError('Failed to update access request status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCopyAccessUrl = async (item: AccessRequestItem) => {
    if (!item.platformAccessUrl) return;
    try {
      await navigator.clipboard.writeText(item.platformAccessUrl);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleDatePresetChange = (preset: PresetKey, customRange?: { from: string; to: string }) => {
    setSelectedPreset(preset);
    setPage(1);
    if (customRange) {
      setDateRange(customRange);
    } else {
      setDateRange(computePresetDates(preset));
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchRequests();
  };

  const handleExportCSV = () => {
    if (!requests.length) return;
    const headers = [
      'Reference ID',
      'Submitted At',
      'Approval Status',
      'Account Type',
      'Trial Duration (Days)',
      'Access Status',
      'Trial Phase',
      'Approval Date',
      'Trial Expiry Date',
      'Full Name',
      'Email',
      'Phone',
      'Category',
      'Institution / Organization',
      'Ack Email',
      'Welcome Email',
      'Approval Email',
      'Team Alert',
      'Support CC'
    ];

    const rows = requests.map((r) => [
      `"${r.id}"`,
      `"${new Date(r.createdAt).toISOString()}"`,
      `"${r.status}"`,
      `"${r.accountType || 'trial'}"`,
      `"${r.trialDurationDays || 3}"`,
      `"${r.accessStatus || 'not_activated'}"`,
      `"${r.trialPhase || 'Pending Approval'}"`,
      `"${r.approvalDate || ''}"`,
      `"${r.trialExpiresAt || ''}"`,
      `"${(r.fullName || '').replace(/"/g, '""')}"`,
      `"${(r.email || '').replace(/"/g, '""')}"`,
      `"${(r.phone || '').replace(/"/g, '""')}"`,
      `"${(r.roleLabel || r.role || '').replace(/"/g, '""')}"`,
      `"${(r.institution || '').replace(/"/g, '""')}"`,
      `"${r.emailNotifications?.userSent ? 'Yes' : 'No'}"`,
      `"${r.emailNotifications?.welcomeSent ? 'Yes' : 'No'}"`,
      `"${r.emailNotifications?.approvalSent ? 'Yes' : 'No'}"`,
      `"${r.emailNotifications?.teamSent ? 'Yes' : 'No'}"`,
      `"${(r.emailNotifications?.supportCc || []).join('; ')}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `way2better_trial_approvals_${dateRange.from}_to_${dateRange.to}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const renderRoleChip = (role: AccessRequestItem['role'], label: string) => {
    const map = {
      institution: { icon: Building2, cls: 'sa-badge-brand' },
      faculty: { icon: Users, cls: 'sa-badge-purple' },
      professional: { icon: Briefcase, cls: 'sa-badge-info' },
      student: { icon: GraduationCap, cls: 'sa-badge-success' }
    };
    const cfg = map[role] || map.student;
    const Icon = cfg.icon;
    return (
      <span className={`sa-badge ${cfg.cls}`}>
        <Icon className="w-2.5 h-2.5" aria-hidden="true" />
        <span>{label || 'Student'}</span>
      </span>
    );
  };

  const renderTrialChip = (item: AccessRequestItem) => {
    if (item.accessStatus === 'active') {
      return (
        <span className="sa-badge sa-badge-success">
          <Timer className="w-2.5 h-2.5" aria-hidden="true" />
          <span>{item.trialPhase || 'Active Trial'}</span>
        </span>
      );
    }
    if (item.accessStatus === 'expired') {
      return (
        <span className="sa-badge sa-badge-neutral">
          <Clock className="w-2.5 h-2.5" aria-hidden="true" />
          <span>Trial Expired</span>
        </span>
      );
    }
    if (item.status === 'rejected') {
      return (
        <span className="sa-badge sa-badge-danger">
          <XCircle className="w-2.5 h-2.5" aria-hidden="true" />
          <span>Rejected</span>
        </span>
      );
    }
    return (
      <span className="sa-badge sa-badge-warning">
        <Clock className="w-2.5 h-2.5" aria-hidden="true" />
        <span>Pending Approval</span>
      </span>
    );
  };

  return (
    <SuperAdminShell
      currentTab="access-requests"
      username={user?.username}
      pageTitle="3-Day Trial Access Approvals"
      pageSubtitle="Approve registrations & dispatch activation credentials"
      footerText="Way2Better Internal Super Admin • 3-Day Trial Access Governance"
      headerActions={
        <button
          type="button"
          disabled={requests.length === 0}
          onClick={handleExportCSV}
          className="sa-btn sa-btn-secondary sa-btn-sm"
          title="Export registrations to CSV"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" style={{ color: 'var(--sa-brand)' }} aria-hidden="true" />
          <span className="hidden sm:inline">Export CSV</span>
        </button>
      }
      onNavigate={onNavigate}
      onPrefetchRoute={onPrefetchRoute}
      onLogout={onLogout}
    >
      <DateRangeFilter
        selectedPreset={selectedPreset}
        dateRange={dateRange}
        onSelectPreset={handleDatePresetChange}
        onRefresh={fetchRequests}
        isLoading={loading}
      />

      {notice && (
        <div className="sa-alert sa-alert-success" role="status">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="sa-alert sa-alert-danger" role="alert">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Compact Filter Chips + Search & Sort Toolbar */}
      <div className="sa-card p-3 space-y-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5" role="tablist" aria-label="Approval status filter">
          {[
            { key: 'all', label: 'All Registrations', count: summary.total },
            { key: 'pending', label: 'Pending Approval', count: summary.pending },
            { key: 'active', label: 'Active 3-Day Trials', count: summary.activeTrials },
            { key: 'expired', label: 'Expired Trials', count: summary.expiredTrials },
            { key: 'rejected', label: 'Rejected', count: summary.rejected }
          ].map((chip) => {
            const active = statusFilter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => { setStatusFilter(chip.key as any); setPage(1); }}
                className={`sa-chip ${active ? 'is-active' : ''}`}
              >
                <span>{chip.label}</span>
                <span className="sa-chip-count">{chip.count}</span>
              </button>
            );
          })}
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 pt-2.5"
          style={{ borderTop: '1px solid var(--sa-border-subtle)' }}
        >
          <form onSubmit={handleSearchSubmit} className="flex-1 min-w-[200px] max-w-md relative">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--sa-text-muted)' }}
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Ref ID, name, email, institution..."
              aria-label="Search access requests"
              className="sa-input w-full pl-8 pr-3"
            />
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by user category"
              value={roleFilter}
              onChange={(e) => { setRoleFilter(e.target.value as any); setPage(1); }}
              className="sa-select"
            >
              <option value="all">Category: All</option>
              <option value="student">Students</option>
              <option value="institution">Institutions</option>
              <option value="faculty">Faculty / Mentors</option>
              <option value="professional">Professionals</option>
            </select>

            <select
              aria-label="Filter by email verification"
              value={verificationFilter}
              onChange={(e) => { setVerificationFilter(e.target.value as any); setPage(1); }}
              className="sa-select"
            >
              <option value="all">Email: All</option>
              <option value="verified">Email Verified</option>
              <option value="legacy_unverified">Legacy / Unverified</option>
            </select>

            <select
              aria-label="Filter by moderation status"
              value={moderationFilter}
              onChange={(e) => { setModerationFilter(e.target.value as any); setPage(1); }}
              className="sa-select"
            >
              <option value="all">Moderation: All</option>
              <option value="clean">Clean</option>
              <option value="flagged_review">Flagged / Suspicious</option>
            </select>

            <select
              aria-label="Sort registrations"
              value={sortOrder}
              onChange={(e) => { setSortOrder(e.target.value as 'desc' | 'asc'); setPage(1); }}
              className="sa-select"
            >
              <option value="desc">Newest First</option>
              <option value="asc">Oldest First</option>
            </select>
          </div>
        </div>
      </div>

      {/* User Approval Table + Mobile Cards */}
      <div className="sa-card overflow-hidden">
        {loading ? (
          <div className="py-14 text-center flex flex-col items-center justify-center gap-2">
            <div
              className="w-6 h-6 rounded-full border-2 animate-spin"
              style={{ borderColor: 'var(--sa-border)', borderTopColor: 'var(--sa-brand)' }}
            />
            <span className="text-xs font-medium" style={{ color: 'var(--sa-text-muted)' }}>
              Loading registrations...
            </span>
          </div>
        ) : requests.length === 0 ? (
          <div className="py-14 text-center px-4">
            <div
              className="w-10 h-10 rounded-lg flex items-center justify-center mx-auto mb-2.5"
              style={{
                backgroundColor: 'var(--sa-surface-subtle)',
                border: '1px solid var(--sa-border)',
                color: 'var(--sa-text-muted)',
              }}
            >
              <UserCheck className="w-5 h-5" />
            </div>
            <h4 className="text-sm font-bold mb-1">No Registrations Found</h4>
            <p className="text-xs max-w-sm mx-auto" style={{ color: 'var(--sa-text-muted)' }}>
              {search ? `No registrations matched "${search}".` : 'No access requests captured for the selected filter criteria.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div
              className="hidden md:block sa-table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Access requests approval table"
            >
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>Date &amp; Ref</th>
                    <th>User &amp; Institution</th>
                    <th>Trial Details</th>
                    <th>Trial Window</th>
                    <th>Emails</th>
                    <th className="text-right">Approval Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((reqItem) => {
                    const createdStr = new Date(reqItem.createdAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric'
                    });
                    const startStr = reqItem.trialStartAt
                      ? new Date(reqItem.trialStartAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                      : null;
                    const expiryStr = reqItem.trialExpiresAt
                      ? new Date(reqItem.trialExpiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                      : null;

                    return (
                      <tr key={reqItem.id}>
                        <td className="whitespace-nowrap align-top">
                          <div className="font-mono text-[11px]" style={{ color: 'var(--sa-text-secondary)' }}>{createdStr}</div>
                          <div className="font-mono text-[11px] font-bold mt-0.5" style={{ color: 'var(--sa-brand-text)' }}>{reqItem.id}</div>
                          <div className="mt-1">{renderRoleChip(reqItem.role, reqItem.roleLabel)}</div>
                        </td>

                        <td className="align-top">
                          <div className="font-semibold">{reqItem.fullName}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <a
                              href={`mailto:${reqItem.email}`}
                              className="text-[11px] hover:underline truncate max-w-[200px]"
                              style={{ color: 'var(--sa-brand-text)' }}
                            >
                              {reqItem.email}
                            </a>
                            {reqItem.emailVerified ? (
                              <span
                                className="sa-badge sa-badge-success inline-flex items-center gap-1 text-[10px]"
                                title={reqItem.emailVerifiedAt ? `Verified at ${new Date(reqItem.emailVerifiedAt).toLocaleString('en-IN')}` : 'Email Verified'}
                              >
                                <CheckCircle2 className="w-2.5 h-2.5" aria-hidden="true" />
                                Email Verified
                              </span>
                            ) : (
                              <span className="sa-badge sa-badge-neutral text-[10px]">
                                Legacy / Unverified
                              </span>
                            )}
                          </div>
                          {reqItem.emailVerifiedAt && (
                            <div className="text-[10px] mt-0.5" style={{ color: 'var(--sa-text-muted)' }}>
                              Verified: {new Date(reqItem.emailVerifiedAt).toLocaleString('en-IN')}
                            </div>
                          )}
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--sa-text-secondary)' }}>
                            {reqItem.institution || '—'}
                          </div>
                          {reqItem.phone && (
                            <div className="text-[10.5px] font-mono" style={{ color: 'var(--sa-text-muted)' }}>
                              {reqItem.phone}
                            </div>
                          )}
                          {reqItem.purpose && (
                            <div
                              className="text-[10.5px] mt-1 line-clamp-2 max-w-[260px]"
                              style={{ color: 'var(--sa-text-secondary)' }}
                              title={reqItem.purpose}
                            >
                              {reqItem.purpose}
                            </div>
                          )}
                          {reqItem.spamStatus === 'flagged_review' && (
                            <div className="mt-1">
                              <span className="sa-badge sa-badge-warning inline-flex items-center gap-1 text-[10px]">
                                <AlertCircle className="w-2.5 h-2.5" aria-hidden="true" />
                                Flagged for Review
                              </span>
                            </div>
                          )}
                        </td>

                        <td className="whitespace-nowrap align-top space-y-1">
                          <div>{renderTrialChip(reqItem)}</div>
                          <div className="text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>
                            Trial: <strong style={{ color: 'var(--sa-text-primary)' }}>{reqItem.trialDurationDays || 3}d</strong> &bull;{' '}
                            <strong style={{ color: reqItem.accessStatus === 'active' ? 'var(--sa-success-text)' : 'var(--sa-text-secondary)' }}>
                              {reqItem.accessStatus === 'active'
                                ? 'Activated'
                                : reqItem.accessStatus === 'expired'
                                  ? 'Expired'
                                  : reqItem.accessStatus === 'rejected'
                                    ? 'Rejected'
                                    : 'Not activated'}
                            </strong>
                          </div>
                        </td>

                        <td className="whitespace-nowrap align-top text-[11px]">
                          {startStr && expiryStr ? (
                            <div className="space-y-1">
                              <div style={{ color: 'var(--sa-text-secondary)' }}>
                                {startStr} &rarr; <strong style={{ color: 'var(--sa-brand-text)' }}>{expiryStr}</strong>
                              </div>
                              {reqItem.platformAccessUrl && reqItem.accessStatus === 'active' && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyAccessUrl(reqItem)}
                                  className="sa-btn sa-btn-brand-soft sa-btn-xs"
                                >
                                  {copiedId === reqItem.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                  <span>{copiedId === reqItem.id ? 'Copied link' : 'Copy link'}</span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <span style={{ color: 'var(--sa-text-muted)' }}>Starts on approval</span>
                          )}
                        </td>

                        <td className="whitespace-nowrap align-top">
                          <div className="flex flex-col gap-0.5 text-[10.5px]">
                            <span
                              className="inline-flex items-center gap-1 font-medium"
                              style={{ color: reqItem.emailNotifications?.welcomeSent ? 'var(--sa-success-text)' : 'var(--sa-text-muted)' }}
                            >
                              <Mail className="w-2.5 h-2.5" aria-hidden="true" />
                              Welcome: {reqItem.emailNotifications?.welcomeSent ? 'Sent' : '—'}
                            </span>
                            <span
                              className="inline-flex items-center gap-1 font-medium"
                              style={{ color: reqItem.emailNotifications?.userSent ? 'var(--sa-brand-text)' : 'var(--sa-text-muted)' }}
                            >
                              <Mail className="w-2.5 h-2.5" aria-hidden="true" />
                              Ack: {reqItem.emailNotifications?.userSent ? 'Sent' : '—'}
                            </span>
                            <span
                              className="inline-flex items-center gap-1 font-medium"
                              style={{ color: reqItem.emailNotifications?.approvalSent ? 'var(--sa-success-text)' : 'var(--sa-text-muted)' }}
                            >
                              <Mail className="w-2.5 h-2.5" aria-hidden="true" />
                              Approval: {reqItem.emailNotifications?.approvalSent ? 'Sent' : 'Pending'}
                            </span>
                          </div>
                        </td>

                        <td className="text-right whitespace-nowrap align-top">
                          <div className="inline-flex items-center gap-1.5">
                            {reqItem.status !== 'approved' && (
                              <button
                                type="button"
                                disabled={updatingId === reqItem.id}
                                onClick={() => handleStatusChange(reqItem, 'approved')}
                                className="sa-btn sa-btn-success sa-btn-xs"
                              >
                                {updatingId === reqItem.id ? '...' : 'Approve'}
                              </button>
                            )}
                            {reqItem.status !== 'rejected' && (
                              <button
                                type="button"
                                disabled={updatingId === reqItem.id}
                                onClick={() => handleStatusChange(reqItem, 'rejected')}
                                className="sa-btn sa-btn-danger-soft sa-btn-xs"
                              >
                                Reject
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y" style={{ borderColor: 'var(--sa-border-subtle)' }}>
              {requests.map((reqItem) => {
                const createdStr = new Date(reqItem.createdAt).toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric'
                });
                const expiryStr = reqItem.trialExpiresAt
                  ? new Date(reqItem.trialExpiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
                  : null;
                return (
                  <div key={reqItem.id} className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[13px] truncate">{reqItem.fullName}</div>
                        <a href={`mailto:${reqItem.email}`} className="text-[11.5px] block truncate" style={{ color: 'var(--sa-brand-text)' }}>
                          {reqItem.email}
                        </a>
                      </div>
                      {renderTrialChip(reqItem)}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: 'var(--sa-text-secondary)' }}>
                      <span className="font-mono font-bold" style={{ color: 'var(--sa-brand-text)' }}>{reqItem.id}</span>
                      <span>&bull;</span>
                      {renderRoleChip(reqItem.role, reqItem.roleLabel)}
                      <span>&bull;</span>
                      <span>{createdStr}</span>
                    </div>

                    <div className="text-[11.5px] truncate" style={{ color: 'var(--sa-text-secondary)' }}>
                      {reqItem.institution || '—'} {reqItem.phone ? `• ${reqItem.phone}` : ''}
                    </div>

                    {expiryStr && (
                      <div className="text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>
                        Trial expires: <strong style={{ color: 'var(--sa-brand-text)' }}>{expiryStr}</strong>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {reqItem.status !== 'approved' && (
                        <button
                          type="button"
                          disabled={updatingId === reqItem.id}
                          onClick={() => handleStatusChange(reqItem, 'approved')}
                          className="sa-btn sa-btn-success sa-btn-sm sa-touch-target flex-1"
                        >
                          {updatingId === reqItem.id ? '...' : 'Approve'}
                        </button>
                      )}
                      {reqItem.status !== 'rejected' && (
                        <button
                          type="button"
                          disabled={updatingId === reqItem.id}
                          onClick={() => handleStatusChange(reqItem, 'rejected')}
                          className="sa-btn sa-btn-danger-soft sa-btn-sm sa-touch-target flex-1"
                        >
                          Reject
                        </button>
                      )}
                      {reqItem.platformAccessUrl && reqItem.accessStatus === 'active' && (
                        <button
                          type="button"
                          onClick={() => handleCopyAccessUrl(reqItem)}
                          className="sa-btn sa-btn-brand-soft sa-btn-sm sa-touch-target"
                        >
                          {copiedId === reqItem.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedId === reqItem.id ? 'Copied' : 'Copy Link'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {pagination.totalPages > 1 && (
          <div
            className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{
              backgroundColor: 'var(--sa-surface-subtle)',
              borderTop: '1px solid var(--sa-border)',
              color: 'var(--sa-text-secondary)',
            }}
          >
            <div>
              Showing {(pagination.page - 1) * pagination.limit + 1}–
              {Math.min(pagination.total, pagination.page * pagination.limit)} of{' '}
              <strong style={{ color: 'var(--sa-text-primary)' }}>{pagination.total}</strong> registrations
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="sa-btn sa-btn-secondary sa-btn-sm"
              >
                Previous
              </button>
              <span className="font-mono text-xs px-1.5" style={{ color: 'var(--sa-text-primary)' }}>
                {pagination.page} / {pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="sa-btn sa-btn-secondary sa-btn-sm"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </SuperAdminShell>
  );
}
