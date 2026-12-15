import React, { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard,
  Inbox,
  UserCheck,
  MessageSquare,
  MailCheck,
  Filter,
  Search,
  FileSpreadsheet,
  RefreshCw,
  Bell,
  CheckCircle2,
  AlertCircle,
  Eye,
  Send,
  Trash2,
  Plus,
  Loader2
} from 'lucide-react';
import { SuperAdminShell } from './components/SuperAdminShell';
import { DateRangeFilter, PresetKey, computePresetDates } from './components/DateRangeFilter';
import { User360Drawer } from './crm/User360Drawer';
import {
  SuperAdminRoute,
  CrmOverviewData,
  UnifiedSubmission,
  EnrichedApplication,
  ContactEnquiryItem,
  NewsletterSubscriberItem,
  formatStatusBadge
} from './crm/types';

type CrmSubTab = 'overview' | 'submissions' | 'applications' | 'enquiries' | 'newsletter' | 'segments';

const VALID_SUB_TABS: CrmSubTab[] = ['overview', 'submissions', 'applications', 'enquiries', 'newsletter', 'segments'];

function getInitialSubTab(): CrmSubTab {
  if (typeof window === 'undefined') return 'overview';
  const param = new URLSearchParams(window.location.search).get('tab') as CrmSubTab | null;
  if (param && VALID_SUB_TABS.includes(param)) return param;
  try {
    const saved = sessionStorage.getItem('w2b_sa_crm_tab') as CrmSubTab | null;
    if (saved && VALID_SUB_TABS.includes(saved)) return saved;
  } catch {
    // Ignore
  }
  return 'overview';
}

interface Props {
  user: { username: string; role: string };
  onNavigate: (route: SuperAdminRoute) => void;
  onPrefetchRoute?: (route: SuperAdminRoute) => void;
  onLogout: () => void;
}

function downloadCsv(filename: string, headers: string[], rows: (string | number | boolean | null | undefined)[][]) {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.setAttribute('download', filename);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SuperAdminWebsiteCRM({ user, onNavigate, onPrefetchRoute, onLogout }: Props) {
  const [subTab, setSubTabState] = useState<CrmSubTab>(getInitialSubTab);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);

  const setSubTab = useCallback((next: CrmSubTab) => {
    setSubTabState(next);
    try {
      sessionStorage.setItem('w2b_sa_crm_tab', next);
      const url = new URL(window.location.href);
      url.searchParams.set('tab', next);
      window.history.replaceState({}, '', url.pathname + url.search);
    } catch {
      // Non-blocking
    }
  }, []);

  // Date range
  const [selectedPreset, setSelectedPreset] = useState<PresetKey>('last30');
  const [dateRange, setDateRange] = useState(() => computePresetDates('last30'));

  // 3.1 Executive Overview state
  const [overview, setOverview] = useState<CrmOverviewData | null>(null);

  // 3.2 All Form Submissions state
  const [submissions, setSubmissions] = useState<UnifiedSubmission[]>([]);
  const [subPagination, setSubPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [subSearch, setSubSearch] = useState('');
  const [subFormType, setSubFormType] = useState('all');
  const [subStatus, setSubStatus] = useState('all');
  const [subConsent, setSubConsent] = useState('all');
  const [subVerification, setSubVerification] = useState('all');
  const [subModeration, setSubModeration] = useState('all');
  const [subSort, setSubSort] = useState<'desc' | 'asc'>('desc');
  const [subPage, setSubPage] = useState(1);

  // 3.3 User Applications state
  const [applications, setApplications] = useState<EnrichedApplication[]>([]);
  const [appCounts, setAppCounts] = useState<Record<string, number>>({});
  const [appStatusView, setAppStatusView] = useState('all');
  const [appCategory, setAppCategory] = useState('all');
  const [appVerification, setAppVerification] = useState('all');
  const [appModeration, setAppModeration] = useState('all');
  const [appSearch, setAppSearch] = useState('');
  const [appPage, setAppPage] = useState(1);
  const [appPagination, setAppPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [selectedAppIds, setSelectedAppIds] = useState<string[]>([]);

  // 3.4 Contact Enquiries state
  const [enquiries, setEnquiries] = useState<ContactEnquiryItem[]>([]);
  const [enqStatus, setEnqStatus] = useState('all');
  const [enqSearch, setEnqSearch] = useState('');
  const [replyTarget, setReplyTarget] = useState<ContactEnquiryItem | null>(null);
  const [replySubject, setReplySubject] = useState('');
  const [replyBody, setReplyBody] = useState('');

  // 3.5 Newsletter & Marketing Leads state
  const [subscribers, setSubscribers] = useState<NewsletterSubscriberItem[]>([]);
  const [subSummary, setSubSummary] = useState({ total: 0, active: 0, unsubscribed: 0 });
  const [newsStatus, setNewsStatus] = useState('all');
  const [newsSearch, setNewsSearch] = useState('');

  // 3.6 Lead Segmentation state
  const [segCriteria, setSegCriteria] = useState({
    userCategory: 'all',
    applicationStatus: 'all',
    marketingConsent: 'consented',
    graduationYear: '',
    region: '',
    department: '',
    careerInterest: '',
    featureInterest: '',
    source: 'all'
  });
  const [segPreview, setSegPreview] = useState<{ totalMatches: number; consentedMatches: number; leads: any[] }>({
    totalMatches: 0,
    consentedMatches: 0,
    leads: []
  });
  const [savedSegments, setSavedSegments] = useState<any[]>([]);
  const [newSegName, setNewSegName] = useState('');
  const [newSegDesc, setNewSegDesc] = useState('');

  const apiFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const res = await fetch(url, { credentials: 'include', ...init });
      if (res.status === 401) {
        onLogout();
        return null;
      }
      return res.json();
    },
    [onLogout]
  );

  const loadActiveTab = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (subTab === 'overview') {
        const data = await apiFetch('/api/super-admin/crm?resource=overview');
        if (data?.success) setOverview(data);
      } else if (subTab === 'submissions') {
        const q = new URLSearchParams({
          resource: 'submissions',
          formType: subFormType,
          status: subStatus,
          consent: subConsent,
          verification: subVerification,
          moderation: subModeration,
          search: subSearch,
          sortOrder: subSort,
          page: String(subPage),
          limit: '20'
        });
        const data = await apiFetch(`/api/super-admin/crm?${q.toString()}`);
        if (data?.success) {
          setSubmissions(data.submissions || []);
          setSubPagination(data.pagination || { total: 0, page: 1, limit: 20, totalPages: 1 });
        }
      } else if (subTab === 'applications') {
        const q = new URLSearchParams({
          resource: 'applications',
          statusView: appStatusView,
          category: appCategory,
          verification: appVerification,
          moderation: appModeration,
          search: appSearch,
          page: String(appPage),
          limit: '20'
        });
        const data = await apiFetch(`/api/super-admin/crm?${q.toString()}`);
        if (data?.success) {
          setApplications(data.applications || []);
          setAppCounts(data.counts || {});
          setAppPagination(data.pagination || { total: 0, page: 1, limit: 20, totalPages: 1 });
        }
      } else if (subTab === 'enquiries') {
        const q = new URLSearchParams({
          resource: 'enquiries',
          status: enqStatus,
          search: enqSearch
        });
        const data = await apiFetch(`/api/super-admin/crm?${q.toString()}`);
        if (data?.success) setEnquiries(data.enquiries || []);
      } else if (subTab === 'newsletter') {
        const q = new URLSearchParams({
          resource: 'newsletter',
          status: newsStatus,
          search: newsSearch
        });
        const data = await apiFetch(`/api/super-admin/crm?${q.toString()}`);
        if (data?.success) {
          setSubscribers(data.subscribers || []);
          setSubSummary(data.summary || { total: 0, active: 0, unsubscribed: 0 });
        }
      } else if (subTab === 'segments') {
        const q = new URLSearchParams({
          resource: 'segments',
          ...segCriteria
        });
        const data = await apiFetch(`/api/super-admin/crm?${q.toString()}`);
        if (data?.success) {
          setSegPreview(data.preview || { totalMatches: 0, consentedMatches: 0, leads: [] });
          setSavedSegments(data.savedSegments || []);
        }
      }
    } catch {
      setError('Unable to load CRM data. Please ensure the backend server is running.');
    } finally {
      setLoading(false);
    }
  }, [
    subTab,
    apiFetch,
    subFormType,
    subStatus,
    subConsent,
    subVerification,
    subModeration,
    subSearch,
    subSort,
    subPage,
    appStatusView,
    appCategory,
    appVerification,
    appModeration,
    appSearch,
    appPage,
    enqStatus,
    enqSearch,
    newsStatus,
    newsSearch,
    segCriteria
  ]);

  useEffect(() => {
    loadActiveTab();
  }, [loadActiveTab]);

  const handleBulkAction = async (action: string) => {
    if (selectedAppIds.length === 0) return;
    if (!window.confirm(`Apply "${action.replace(/_/g, ' ')}" to ${selectedAppIds.length} selected application(s)?`)) return;
    setNotice('');
    setError('');
    const data = await apiFetch('/api/super-admin/crm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resource: 'bulk-action', ids: selectedAppIds, action })
    });
    if (data?.success) {
      setNotice(`Bulk action "${action.replace(/_/g, ' ')}" completed: ${data.processed} processed, ${data.failed} failed.`);
      setSelectedAppIds([]);
      loadActiveTab();
    } else {
      setError(data?.message || 'Bulk action failed.');
    }
  };

  const handleEnquiryStatusChange = async (id: string, resolutionStatus: string) => {
    const data = await apiFetch('/api/super-admin/crm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resource: 'enquiry-update', id, resolutionStatus })
    });
    if (data?.success) {
      setNotice(`Enquiry ${id} marked as ${resolutionStatus.replace(/_/g, ' ')}.`);
      loadActiveTab();
    }
  };

  const handleSendEnquiryReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyTarget || !replyBody.trim()) return;
    const data = await apiFetch('/api/super-admin/crm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resource: 'enquiry-reply',
        id: replyTarget.id,
        recipientEmail: replyTarget.email,
        recipientName: replyTarget.fullName,
        subject: replySubject.trim() || `Re: ${replyTarget.subject}`,
        message: replyBody.trim()
      })
    });
    if (data?.success) {
      setNotice(`Response email sent to ${replyTarget.email} and logged.`);
      setReplyTarget(null);
      setReplySubject('');
      setReplyBody('');
      loadActiveTab();
    }
  };

  const handleToggleUnsubscribe = async (sub: NewsletterSubscriberItem) => {
    const next = sub.subscriptionStatus === 'active' ? 'unsubscribed' : 'active';
    const data = await apiFetch('/api/super-admin/crm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resource: 'newsletter-status', id: sub.id, email: sub.email, subscriptionStatus: next })
    });
    if (data?.success) {
      setNotice(`Updated ${sub.email} to ${next}.`);
      loadActiveTab();
    }
  };

  const handleSaveSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSegName.trim()) return;
    const data = await apiFetch('/api/super-admin/crm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resource: 'segment-save',
        name: newSegName.trim(),
        description: newSegDesc.trim(),
        criteria: segCriteria
      })
    });
    if (data?.success) {
      setNewSegName('');
      setNewSegDesc('');
      setNotice(`Audience segment "${data.segment.name}" saved.`);
      loadActiveTab();
    }
  };

  const handleDeleteSegment = async (id: string) => {
    if (!window.confirm('Delete this saved audience segment?')) return;
    const data = await apiFetch('/api/super-admin/crm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resource: 'segment-delete', id })
    });
    if (data?.success) {
      loadActiveTab();
    }
  };

  const handleMarkNotifRead = async (id: string) => {
    await apiFetch('/api/super-admin/crm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resource: 'notification-read', id })
    });
    loadActiveTab();
  };

  const SUB_TABS: { id: CrmSubTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Executive Overview', icon: LayoutDashboard },
    { id: 'submissions', label: 'All Form Submissions', icon: Inbox },
    { id: 'applications', label: 'User Applications & Access', icon: UserCheck },
    { id: 'enquiries', label: 'Contact & Enquiries', icon: MessageSquare },
    { id: 'newsletter', label: 'Newsletter & Marketing', icon: MailCheck },
    { id: 'segments', label: 'Lead Segmentation', icon: Filter }
  ];

  const APP_STATUS_VIEWS = [
    { key: 'all', label: 'All' },
    { key: 'new', label: 'New' },
    { key: 'under_review', label: 'Under Review' },
    { key: 'approved', label: 'Approved' },
    { key: 'invitation_sent', label: 'Invitation Sent' },
    { key: 'access_granted', label: 'Access Granted' },
    { key: 'account_activated', label: 'Account Activated' },
    { key: 'on_hold', label: 'On Hold' },
    { key: 'rejected', label: 'Rejected' },
    { key: 'revoked', label: 'Access Revoked' }
  ];

  const handleSubTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSubTab(SUB_TABS[(idx + 1) % SUB_TABS.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSubTab(SUB_TABS[(idx - 1 + SUB_TABS.length) % SUB_TABS.length].id);
    }
  };

  return (
    <SuperAdminShell
      currentTab="website-crm"
      username={user?.username}
      unreadNotifications={overview?.notifications?.unreadCount || 0}
      pageTitle="Website Applications & Leads"
      pageSubtitle="Unified submissions, provisioning, enquiries & audience intelligence"
      headerActions={
        <button
          type="button"
          onClick={loadActiveTab}
          disabled={loading}
          className="sa-btn sa-btn-secondary sa-btn-sm"
          title="Refresh CRM Data"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      }
      onNavigate={onNavigate}
      onPrefetchRoute={onPrefetchRoute}
      onLogout={onLogout}
    >
      {/* Compact Single-Row Scrollable Sub-Tab Navigation */}
      <div className="sa-tablist" role="tablist" aria-label="Website CRM sections">
        {SUB_TABS.map((t, idx) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onKeyDown={(e) => handleSubTabKeyDown(e, idx)}
              onClick={() => setSubTab(t.id)}
              className={`sa-tab ${active ? 'is-active' : ''}`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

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

      {/* ================================================================= */}
      {/* 3.1 EXECUTIVE OVERVIEW                                            */}
      {/* ================================================================= */}
      {subTab === 'overview' && overview && (
        <div className="space-y-3.5">
          {/* 15 Compact KPI Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {[
              { label: 'Total Submissions', val: overview.kpis.totalSubmissions, color: 'var(--sa-text-primary)' },
              { label: 'Registered Users', val: overview.kpis.totalRegisteredUsers, color: 'var(--sa-brand-text)' },
              { label: 'New Applications', val: overview.kpis.newApplications, color: 'var(--sa-info-text)' },
              { label: 'Pending Access', val: overview.kpis.pendingAccessRequests, color: 'var(--sa-warning-text)' },
              { label: 'Approved Apps', val: overview.kpis.approvedApplications, color: 'var(--sa-success-text)' },
              { label: 'Access Granted', val: overview.kpis.accessGranted, color: 'var(--sa-purple-text)' },
              { label: 'Activated Accounts', val: overview.kpis.activatedAccounts, color: 'var(--sa-success-text)' },
              { label: 'Rejected Apps', val: overview.kpis.rejectedApplications, color: 'var(--sa-danger-text)' },
              { label: 'Contact Enquiries', val: overview.kpis.contactEnquiries, color: 'var(--sa-text-primary)' },
              { label: 'Newsletter Subs', val: overview.kpis.newsletterSubscribers, color: 'var(--sa-brand-text)' },
              { label: 'Pending Follow-ups', val: overview.kpis.pendingFollowUps, color: 'var(--sa-warning-text)' },
              { label: 'Conversion Rate', val: `${overview.kpis.leadToUserConversionRate}%`, color: 'var(--sa-success-text)' },
              { label: 'Institution Enquiries', val: overview.kpis.institutionEnquiries, color: 'var(--sa-purple-text)' },
              { label: 'Student Enquiries', val: overview.kpis.studentEnquiries, color: 'var(--sa-info-text)' },
              {
                label: 'Overdue Alerts',
                val: overview.kpis.overdueFollowUps,
                color: overview.kpis.overdueFollowUps > 0 ? 'var(--sa-danger-text)' : 'var(--sa-text-muted)'
              }
            ].map((kpi) => (
              <div key={kpi.label} className="sa-card px-3 py-2.5">
                <div className="text-[10px] font-bold uppercase tracking-wider truncate" style={{ color: 'var(--sa-text-muted)' }}>
                  {kpi.label}
                </div>
                <div className="text-xl font-extrabold font-mono mt-0.5 leading-tight" style={{ color: kpi.color }}>
                  {kpi.val}
                </div>
              </div>
            ))}
          </div>

          {/* Conversion Funnel + 35-Day Heatmap */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
            <div className="lg:col-span-6 sa-card p-3.5 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider m-0">
                Lead-to-Activation Conversion Funnel
              </h3>
              <div className="space-y-2">
                {overview.conversionFunnel.map((step, i) => {
                  const max = Math.max(1, overview.conversionFunnel[0]?.count || 1);
                  const pct = Math.round((step.count / max) * 100);
                  return (
                    <div key={step.stage} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold" style={{ color: 'var(--sa-text-secondary)' }}>
                          {i + 1}. {step.stage}
                        </span>
                        <span className="font-mono font-bold" style={{ color: 'var(--sa-text-primary)' }}>
                          {step.count} ({pct}%)
                        </span>
                      </div>
                      <div
                        className="h-2 rounded-full overflow-hidden"
                        style={{ backgroundColor: 'var(--sa-surface-subtle)' }}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(pct, step.count > 0 ? 4 : 0)}%`,
                            backgroundColor: 'var(--sa-brand)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-6 sa-card p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider m-0">
                  35-Day Submission Activity Heatmap
                </h3>
                <span className="text-[10.5px]" style={{ color: 'var(--sa-text-muted)' }}>Daily real submissions</span>
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {overview.calendarHeatmap.map((cell) => {
                  const style: React.CSSProperties =
                    cell.count === 0
                      ? { backgroundColor: 'var(--sa-surface-subtle)', color: 'var(--sa-text-muted)' }
                      : cell.count <= 2
                        ? { backgroundColor: 'var(--sa-brand-soft)', color: 'var(--sa-brand-text)', border: '1px solid var(--sa-brand-border)' }
                        : cell.count <= 5
                          ? { backgroundColor: '#3b82f6', color: '#ffffff' }
                          : { backgroundColor: '#1d4ed8', color: '#ffffff' };
                  return (
                    <div
                      key={cell.date}
                      title={`${cell.date}: ${cell.count} submission(s)`}
                      className="rounded py-1.5 text-center text-[10.5px] font-bold font-mono"
                      style={style}
                    >
                      {cell.count}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Segmentation Matrix + Live Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
            <div className="lg:col-span-7 sa-card overflow-hidden">
              <div className="px-3.5 py-2.5" style={{ borderBottom: '1px solid var(--sa-border)' }}>
                <h3 className="text-xs font-bold uppercase tracking-wider m-0">
                  Category &times; Status Segmentation Matrix
                </h3>
              </div>
              <div className="sa-table-wrap" tabIndex={0} role="region" aria-label="Segmentation matrix">
                <table className="sa-table">
                  <thead>
                    <tr>
                      <th>User Category</th>
                      <th className="text-center">Total</th>
                      <th className="text-center">New / Review</th>
                      <th className="text-center">Approved</th>
                      <th className="text-center">Activated</th>
                      <th className="text-center">Rejected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.segmentationMatrix.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center" style={{ color: 'var(--sa-text-muted)' }}>
                          No applications recorded yet.
                        </td>
                      </tr>
                    ) : (
                      overview.segmentationMatrix.map((row) => (
                        <tr key={row.category}>
                          <td className="font-semibold">{row.category}</td>
                          <td className="text-center font-mono font-bold">{row.total}</td>
                          <td className="text-center font-mono" style={{ color: 'var(--sa-warning-text)' }}>{row.new}</td>
                          <td className="text-center font-mono" style={{ color: 'var(--sa-brand-text)' }}>{row.approved}</td>
                          <td className="text-center font-mono" style={{ color: 'var(--sa-success-text)' }}>{row.activated}</td>
                          <td className="text-center font-mono" style={{ color: 'var(--sa-danger-text)' }}>{row.rejected}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 sa-card p-3.5 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider m-0 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5" style={{ color: 'var(--sa-brand)' }} aria-hidden="true" />
                <span>Administrative Alerts ({overview.notifications?.unreadCount || 0} unread)</span>
              </h3>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {(overview.notifications?.notifications || []).length === 0 ? (
                  <div className="text-xs py-4 text-center" style={{ color: 'var(--sa-text-muted)' }}>
                    All caught up! No pending alerts.
                  </div>
                ) : (
                  overview.notifications?.notifications.slice(0, 10).map((n) => (
                    <div
                      key={n.id}
                      className="p-2.5 rounded-lg text-xs flex items-start justify-between gap-2"
                      style={
                        n.read
                          ? { backgroundColor: 'var(--sa-surface-subtle)', border: '1px solid var(--sa-border)', opacity: 0.72 }
                          : { backgroundColor: 'var(--sa-brand-soft)', border: '1px solid var(--sa-brand-border)' }
                      }
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{n.title}</div>
                        <div className="text-[11px]" style={{ color: 'var(--sa-text-secondary)' }}>{n.description}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setActiveProfileId(n.email || n.entityId)}
                          className="sa-btn sa-btn-secondary sa-btn-xs"
                        >
                          View
                        </button>
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() => handleMarkNotifRead(n.id)}
                            className="sa-btn sa-btn-primary sa-btn-xs"
                          >
                            Ack
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Recent Submission Activities */}
          <div className="sa-card overflow-hidden">
            <div className="px-3.5 py-2.5" style={{ borderBottom: '1px solid var(--sa-border)' }}>
              <h3 className="text-xs font-bold uppercase tracking-wider m-0">
                Recent Website Submission Activities
              </h3>
            </div>
            <div className="sa-table-wrap" tabIndex={0} role="region" aria-label="Recent website submission activities">
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Name &amp; Email</th>
                    <th>Form Type</th>
                    <th>App Status</th>
                    <th>Access Status</th>
                    <th className="text-right">Profile</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.recentActivities.map((act) => {
                    const ab = formatStatusBadge(act.applicationStatus);
                    const cb = formatStatusBadge(act.accessStatus);
                    return (
                      <tr key={act.id}>
                        <td className="whitespace-nowrap font-mono text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>
                          {new Date(act.createdAt).toLocaleDateString('en-IN')}
                        </td>
                        <td>
                          <div className="font-semibold">{act.fullName}</div>
                          <div className="text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>{act.email}</div>
                        </td>
                        <td style={{ color: 'var(--sa-text-secondary)' }}>{act.formTypeLabel}</td>
                        <td><span className={ab.className}>{ab.label}</span></td>
                        <td><span className={cb.className}>{cb.label}</span></td>
                        <td className="text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setActiveProfileId(act.email || act.id)}
                            className="sa-btn sa-btn-brand-soft sa-btn-xs"
                          >
                            360 Profile
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 3.2 ALL FORM SUBMISSIONS                                          */}
      {/* ================================================================= */}
      {subTab === 'submissions' && (
        <div className="space-y-3">
          <DateRangeFilter
            selectedPreset={selectedPreset}
            dateRange={dateRange}
            onSelectPreset={(p, custom) => {
              setSelectedPreset(p);
              setDateRange(custom || computePresetDates(p));
            }}
            onRefresh={loadActiveTab}
            isLoading={loading}
          />

          <div className="sa-card p-3 flex flex-wrap items-center gap-2 justify-between">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--sa-text-muted)' }}
                aria-hidden="true"
              />
              <input
                type="text"
                value={subSearch}
                onChange={(e) => { setSubSearch(e.target.value); setSubPage(1); }}
                placeholder="Search ID, name, email, phone, institution..."
                aria-label="Search form submissions"
                className="sa-input w-full pl-8 pr-3"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Form type" value={subFormType} onChange={(e) => { setSubFormType(e.target.value); setSubPage(1); }} className="sa-select">
                <option value="all">Form: All Types</option>
                <option value="platform_application">Registration / Access</option>
                <option value="contact_enquiry">Contact Form</option>
                <option value="college_inquiry">Institutional Demo</option>
                <option value="newsletter_subscription">Newsletter</option>
                <option value="student_assessment">Student Assessment</option>
              </select>
              <select aria-label="Application status" value={subStatus} onChange={(e) => { setSubStatus(e.target.value); setSubPage(1); }} className="sa-select">
                <option value="all">Status: All</option>
                <option value="new">New</option>
                <option value="under_review">Under Review</option>
                <option value="approved">Approved</option>
                <option value="on_hold">On Hold</option>
                <option value="rejected">Rejected</option>
                <option value="resolved">Resolved</option>
              </select>
              <select aria-label="Marketing consent" value={subConsent} onChange={(e) => { setSubConsent(e.target.value); setSubPage(1); }} className="sa-select">
                <option value="all">Consent: All</option>
                <option value="yes">Consented</option>
                <option value="no">Not Consented</option>
              </select>
              <select aria-label="Email verification" value={subVerification} onChange={(e) => { setSubVerification(e.target.value); setSubPage(1); }} className="sa-select">
                <option value="all">Email: All</option>
                <option value="verified">Email Verified</option>
                <option value="legacy_unverified">Legacy / Unverified</option>
              </select>
              <select aria-label="Moderation status" value={subModeration} onChange={(e) => { setSubModeration(e.target.value); setSubPage(1); }} className="sa-select">
                <option value="all">Moderation: All</option>
                <option value="clean">Clean</option>
                <option value="flagged_review">Flagged / Suspicious</option>
              </select>
              <select aria-label="Sort submissions" value={subSort} onChange={(e) => setSubSort(e.target.value as 'desc' | 'asc')} className="sa-select">
                <option value="desc">Newest First</option>
                <option value="asc">Oldest First</option>
              </select>
              <button
                type="button"
                disabled={submissions.length === 0}
                onClick={() =>
                  downloadCsv(
                    'way2better_all_form_submissions.csv',
                    ['ID', 'Form Type', 'Full Name', 'Email', 'Phone', 'Category', 'Institution', 'App Status', 'Access Status', 'Marketing Consent', 'Submitted At'],
                    submissions.map((s) => [s.id, s.formTypeLabel, s.fullName, s.email, s.phone, s.userCategoryLabel, s.institution, s.applicationStatus, s.accessStatus, s.marketingConsent ? 'Yes' : 'No', s.createdAt])
                  )
                }
                className="sa-btn sa-btn-primary sa-btn-sm"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> Export CSV
              </button>
            </div>
          </div>

          <div className="sa-card overflow-hidden">
            <div className="sa-table-wrap" tabIndex={0} role="region" aria-label="All form submissions table">
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>Submission ID &amp; Date</th>
                    <th>Applicant</th>
                    <th>Form &amp; Category</th>
                    <th>Institution</th>
                    <th>Status / Access</th>
                    <th>Consent</th>
                    <th className="text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center" style={{ color: 'var(--sa-text-muted)' }}>
                        <Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading submissions...
                      </td>
                    </tr>
                  ) : submissions.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center" style={{ color: 'var(--sa-text-muted)' }}>
                        No form submissions match your filters.
                      </td>
                    </tr>
                  ) : (
                    submissions.map((s) => {
                      const ab = formatStatusBadge(s.applicationStatus);
                      const cb = formatStatusBadge(s.accessStatus);
                      return (
                        <tr key={`${s.formType}-${s.id}`}>
                          <td className="whitespace-nowrap">
                            <div className="font-mono text-[11px] font-bold" style={{ color: 'var(--sa-brand-text)' }}>{s.id}</div>
                            <div className="text-[10.5px]" style={{ color: 'var(--sa-text-muted)' }}>
                              {new Date(s.createdAt).toLocaleString('en-IN')}
                            </div>
                          </td>
                          <td>
                            <div className="font-semibold">{s.fullName}</div>
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[11px]" style={{ color: 'var(--sa-brand-text)' }}>{s.email}</span>
                              {s.formType === 'platform_application' && (
                                s.emailVerified ? (
                                  <span
                                    className="sa-badge sa-badge-success text-[10px]"
                                    title={s.emailVerifiedAt ? `Verified: ${new Date(s.emailVerifiedAt).toLocaleString('en-IN')}` : 'Email Verified'}
                                  >
                                    Email Verified
                                  </span>
                                ) : (
                                  <span className="sa-badge sa-badge-neutral text-[10px]">Legacy / Unverified</span>
                                )
                              )}
                            </div>
                            {s.phone && <div className="text-[10.5px] font-mono" style={{ color: 'var(--sa-text-muted)' }}>{s.phone}</div>}
                            {s.spamStatus === 'flagged_review' && (
                              <span className="sa-badge sa-badge-warning text-[10px] mt-0.5 inline-block">Flagged for Review</span>
                            )}
                          </td>
                          <td>
                            <div className="font-medium">{s.formTypeLabel}</div>
                            <div className="text-[10.5px]" style={{ color: 'var(--sa-text-muted)' }}>{s.userCategoryLabel}</div>
                          </td>
                          <td style={{ color: 'var(--sa-text-secondary)' }}>{s.institution || '—'}</td>
                          <td className="space-y-1">
                            <div><span className={ab.className}>{ab.label}</span></div>
                            <div><span className={cb.className}>{cb.label}</span></div>
                          </td>
                          <td>
                            <span className={`sa-badge ${s.marketingConsent ? 'sa-badge-success' : 'sa-badge-neutral'}`}>
                              {s.marketingConsent ? 'Opted In' : 'No'}
                            </span>
                          </td>
                          <td className="text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setActiveProfileId(s.email || s.id)}
                              className="sa-btn sa-btn-brand-soft sa-btn-xs"
                            >
                              <Eye className="w-3 h-3" aria-hidden="true" /> View
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {subPagination.totalPages > 1 && (
              <div
                className="px-3 py-2 flex justify-between items-center text-xs"
                style={{
                  backgroundColor: 'var(--sa-surface-subtle)',
                  borderTop: '1px solid var(--sa-border)',
                  color: 'var(--sa-text-secondary)',
                }}
              >
                <span>Total: <strong style={{ color: 'var(--sa-text-primary)' }}>{subPagination.total}</strong> submissions</span>
                <div className="flex gap-1.5 items-center">
                  <button type="button" disabled={subPage <= 1} onClick={() => setSubPage((p) => p - 1)} className="sa-btn sa-btn-secondary sa-btn-xs">Prev</button>
                  <span className="font-mono" style={{ color: 'var(--sa-text-primary)' }}>{subPage} / {subPagination.totalPages}</span>
                  <button type="button" disabled={subPage >= subPagination.totalPages} onClick={() => setSubPage((p) => p + 1)} className="sa-btn sa-btn-secondary sa-btn-xs">Next</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 3.3 USER APPLICATIONS & ACCESS REQUESTS                           */}
      {/* ================================================================= */}
      {subTab === 'applications' && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5" role="tablist" aria-label="Application status views">
            {APP_STATUS_VIEWS.map((v) => {
              const active = appStatusView === v.key;
              return (
                <button
                  key={v.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => { setAppStatusView(v.key); setAppPage(1); }}
                  className={`sa-chip ${active ? 'is-active' : ''}`}
                >
                  <span>{v.label}</span>
                  <span className="sa-chip-count">{appCounts[v.key] ?? 0}</span>
                </button>
              );
            })}
          </div>

          <div className="sa-card p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
              <div className="relative min-w-[200px] flex-1 max-w-md">
                <Search
                  className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--sa-text-muted)' }}
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={appSearch}
                  onChange={(e) => { setAppSearch(e.target.value); setAppPage(1); }}
                  placeholder="Search applicant name, email, institution..."
                  aria-label="Search applications"
                  className="sa-input w-full pl-8 pr-3"
                />
              </div>
              <select aria-label="Filter by applicant category" value={appCategory} onChange={(e) => { setAppCategory(e.target.value); setAppPage(1); }} className="sa-select">
                <option value="all">Category: All</option>
                <option value="student">Student</option>
                <option value="fresh_graduate">Fresh Graduate</option>
                <option value="working_professional">Working Professional</option>
                <option value="faculty">Faculty Member</option>
                <option value="college_admin">College Administrator</option>
                <option value="placement_officer">Placement Officer</option>
                <option value="corporate_recruiter">Corporate Recruiter</option>
              </select>
              <select aria-label="Filter applications by email verification" value={appVerification} onChange={(e) => { setAppVerification(e.target.value); setAppPage(1); }} className="sa-select">
                <option value="all">Email: All</option>
                <option value="verified">Email Verified</option>
                <option value="legacy_unverified">Legacy / Unverified</option>
              </select>
              <select aria-label="Filter applications by moderation status" value={appModeration} onChange={(e) => { setAppModeration(e.target.value); setAppPage(1); }} className="sa-select">
                <option value="all">Moderation: All</option>
                <option value="clean">Clean</option>
                <option value="flagged_review">Flagged / Suspicious</option>
              </select>
            </div>

            {selectedAppIds.length > 0 && (
              <div
                className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg"
                style={{ backgroundColor: 'var(--sa-brand-soft)', border: '1px solid var(--sa-brand-border)' }}
              >
                <span className="text-xs font-bold" style={{ color: 'var(--sa-brand-text)' }}>
                  {selectedAppIds.length} selected:
                </span>
                <button type="button" onClick={() => handleBulkAction('approve')} className="sa-btn sa-btn-success sa-btn-xs">Bulk Approve</button>
                <button type="button" onClick={() => handleBulkAction('grant_access')} className="sa-btn sa-btn-primary sa-btn-xs">Grant &amp; Invite</button>
                <button type="button" onClick={() => handleBulkAction('on_hold')} className="sa-btn sa-btn-warning-soft sa-btn-xs">Hold</button>
                <button type="button" onClick={() => handleBulkAction('reject')} className="sa-btn sa-btn-danger-soft sa-btn-xs">Reject</button>
              </div>
            )}
          </div>

          <div className="sa-card overflow-hidden">
            <div className="sa-table-wrap" tabIndex={0} role="region" aria-label="User applications table">
              <table className="sa-table">
                <thead>
                  <tr>
                    <th className="w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all applications"
                        checked={applications.length > 0 && selectedAppIds.length === applications.length}
                        onChange={(e) => setSelectedAppIds(e.target.checked ? applications.map((a) => a.id) : [])}
                      />
                    </th>
                    <th>Ref &amp; Submitted</th>
                    <th>Applicant &amp; Category</th>
                    <th>Institution</th>
                    <th>Application Status</th>
                    <th>Account Access Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {applications.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center" style={{ color: 'var(--sa-text-muted)' }}>
                        No applications in this status view.
                      </td>
                    </tr>
                  ) : (
                    applications.map((app) => {
                      const ab = formatStatusBadge(app.applicationStatus);
                      const cb = formatStatusBadge(app.crmAccessStatus);
                      return (
                        <tr key={app.id}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${app.fullName}`}
                              checked={selectedAppIds.includes(app.id)}
                              onChange={(e) =>
                                setSelectedAppIds((prev) =>
                                  e.target.checked ? [...prev, app.id] : prev.filter((id) => id !== app.id)
                                )
                              }
                            />
                          </td>
                          <td className="whitespace-nowrap">
                            <div className="font-mono text-[11px] font-bold" style={{ color: 'var(--sa-brand-text)' }}>{app.id}</div>
                            <div className="text-[10.5px]" style={{ color: 'var(--sa-text-muted)' }}>
                              {new Date(app.createdAt).toLocaleDateString('en-IN')}
                            </div>
                          </td>
                          <td>
                            <div className="font-semibold">{app.fullName}</div>
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[11px]" style={{ color: 'var(--sa-brand-text)' }}>{app.email}</span>
                              {app.emailVerified ? (
                                <span
                                  className="sa-badge sa-badge-success text-[10px]"
                                  title={app.emailVerifiedAt ? `Verified: ${new Date(app.emailVerifiedAt).toLocaleString('en-IN')}` : 'Email Verified'}
                                >
                                  Email Verified
                                </span>
                              ) : (
                                <span className="sa-badge sa-badge-neutral text-[10px]">Legacy / Unverified</span>
                              )}
                            </div>
                            <div className="text-[10.5px]" style={{ color: 'var(--sa-text-muted)' }}>
                              {app.roleLabel}
                              {app.emailVerifiedAt ? ` • Verified ${new Date(app.emailVerifiedAt).toLocaleString('en-IN')}` : ''}
                            </div>
                            {app.spamStatus === 'flagged_review' && (
                              <span className="sa-badge sa-badge-warning text-[10px] mt-0.5 inline-block">Flagged for Review</span>
                            )}
                          </td>
                          <td style={{ color: 'var(--sa-text-secondary)' }}>{app.institution || '—'}</td>
                          <td><span className={ab.className}>{ab.label}</span></td>
                          <td><span className={cb.className}>{cb.label}</span></td>
                          <td className="text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setActiveProfileId(app.id)}
                              className="sa-btn sa-btn-primary sa-btn-xs"
                            >
                              Review &amp; Provision
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {appPagination.totalPages > 1 && (
              <div
                className="px-3 py-2 flex justify-between items-center text-xs"
                style={{
                  backgroundColor: 'var(--sa-surface-subtle)',
                  borderTop: '1px solid var(--sa-border)',
                  color: 'var(--sa-text-secondary)',
                }}
              >
                <span>Total: <strong style={{ color: 'var(--sa-text-primary)' }}>{appPagination.total}</strong> applications</span>
                <div className="flex gap-1.5 items-center">
                  <button type="button" disabled={appPage <= 1} onClick={() => setAppPage((p) => p - 1)} className="sa-btn sa-btn-secondary sa-btn-xs">Prev</button>
                  <span className="font-mono" style={{ color: 'var(--sa-text-primary)' }}>{appPage} / {appPagination.totalPages}</span>
                  <button type="button" disabled={appPage >= appPagination.totalPages} onClick={() => setAppPage((p) => p + 1)} className="sa-btn sa-btn-secondary sa-btn-xs">Next</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 3.4 CONTACT & ENQUIRY MANAGEMENT                                  */}
      {/* ================================================================= */}
      {subTab === 'enquiries' && (
        <div className="space-y-3">
          <div className="sa-card p-3 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--sa-text-muted)' }}
                aria-hidden="true"
              />
              <input
                type="text"
                value={enqSearch}
                onChange={(e) => setEnqSearch(e.target.value)}
                placeholder="Search contact name, email, subject, message..."
                aria-label="Search contact enquiries"
                className="sa-input w-full pl-8 pr-3"
              />
            </div>
            <select aria-label="Filter by resolution status" value={enqStatus} onChange={(e) => setEnqStatus(e.target.value)} className="sa-select">
              <option value="all">Resolution: All</option>
              <option value="new">New</option>
              <option value="in_progress">In Progress</option>
              <option value="awaiting_reply">Awaiting Reply</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </select>
          </div>

          {replyTarget && (
            <form
              onSubmit={handleSendEnquiryReply}
              className="p-3.5 rounded-lg space-y-2"
              style={{ backgroundColor: 'var(--sa-brand-soft)', border: '1px solid var(--sa-brand-border)' }}
            >
              <div className="flex justify-between items-center gap-2">
                <div className="text-xs font-bold" style={{ color: 'var(--sa-brand-text)' }}>
                  Reply to {replyTarget.fullName} ({replyTarget.email}) &mdash; {replyTarget.id}
                </div>
                <button type="button" onClick={() => setReplyTarget(null)} className="sa-btn sa-btn-ghost sa-btn-xs">
                  Cancel
                </button>
              </div>
              <input
                type="text"
                value={replySubject}
                onChange={(e) => setReplySubject(e.target.value)}
                placeholder={`Re: ${replyTarget.subject}`}
                className="sa-input w-full"
              />
              <textarea
                rows={3}
                required
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder="Write your official Way2Better response..."
                className="sa-textarea w-full"
              />
              <div className="flex justify-end">
                <button type="submit" className="sa-btn sa-btn-primary sa-btn-sm">
                  <Send className="w-3.5 h-3.5" aria-hidden="true" /> Send Response Email
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2.5">
            {enquiries.length === 0 ? (
              <div className="sa-card py-12 text-center text-xs" style={{ color: 'var(--sa-text-muted)' }}>
                No contact enquiries found.
              </div>
            ) : (
              enquiries.map((enq) => {
                const sb = formatStatusBadge(enq.resolutionStatus);
                return (
                  <div key={enq.id} className="sa-card p-3.5 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] font-bold" style={{ color: 'var(--sa-brand-text)' }}>{enq.id}</span>
                          <span className={sb.className}>{sb.label}</span>
                          <span className="sa-badge sa-badge-neutral">{enq.category}</span>
                        </div>
                        <h4 className="text-[13.5px] font-bold mt-1 m-0">{enq.subject}</h4>
                        <div className="text-xs mt-0.5" style={{ color: 'var(--sa-text-secondary)' }}>
                          <strong style={{ color: 'var(--sa-text-primary)' }}>{enq.fullName}</strong> &bull; {enq.email}
                          {enq.phone ? ` • ${enq.phone}` : ''}
                          {enq.institution ? ` • ${enq.institution}` : ''}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label={`Resolution status for ${enq.id}`}
                          value={enq.resolutionStatus}
                          onChange={(e) => handleEnquiryStatusChange(enq.id, e.target.value)}
                          className="sa-select"
                          style={{ height: '28px', fontSize: '12px' }}
                        >
                          <option value="new">New</option>
                          <option value="in_progress">In Progress</option>
                          <option value="awaiting_reply">Awaiting Reply</option>
                          <option value="resolved">Resolved</option>
                          <option value="closed">Closed</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => { setReplyTarget(enq); setReplySubject(`Re: ${enq.subject}`); }}
                          className="sa-btn sa-btn-primary sa-btn-sm"
                        >
                          <Send className="w-3 h-3" aria-hidden="true" /> Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveProfileId(enq.email || enq.id)}
                          className="sa-btn sa-btn-secondary sa-btn-sm"
                        >
                          360 Profile
                        </button>
                      </div>
                    </div>
                    <div className="sa-card-subtle p-2.5 text-xs whitespace-pre-line" style={{ color: 'var(--sa-text-secondary)' }}>
                      {enq.message}
                    </div>
                    <div className="flex flex-wrap items-center justify-between text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>
                      <span>Received: {new Date(enq.createdAt).toLocaleString('en-IN')}</span>
                      <span>Replies sent: {enq.communicationHistory?.length || 0}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 3.5 NEWSLETTER & MARKETING LEADS                                  */}
      {/* ================================================================= */}
      {subTab === 'newsletter' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sa-card p-3">
              <div className="text-[10px] uppercase font-bold" style={{ color: 'var(--sa-text-muted)' }}>Total Subscribers</div>
              <div className="text-xl font-extrabold font-mono mt-0.5">{subSummary.total}</div>
            </div>
            <div className="sa-card p-3">
              <div className="text-[10px] uppercase font-bold" style={{ color: 'var(--sa-success-text)' }}>Active Consented</div>
              <div className="text-xl font-extrabold font-mono mt-0.5" style={{ color: 'var(--sa-success-text)' }}>{subSummary.active}</div>
            </div>
            <div className="sa-card p-3">
              <div className="text-[10px] uppercase font-bold" style={{ color: 'var(--sa-text-muted)' }}>Unsubscribed (Excluded)</div>
              <div className="text-xl font-extrabold font-mono mt-0.5" style={{ color: 'var(--sa-text-secondary)' }}>{subSummary.unsubscribed}</div>
            </div>
          </div>

          <div className="sa-card p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
              <input
                type="text"
                value={newsSearch}
                onChange={(e) => setNewsSearch(e.target.value)}
                placeholder="Search subscriber email or name..."
                aria-label="Search newsletter subscribers"
                className="sa-input flex-1 min-w-[180px] max-w-sm"
              />
              <select aria-label="Filter newsletter status" value={newsStatus} onChange={(e) => setNewsStatus(e.target.value)} className="sa-select">
                <option value="all">Status: All</option>
                <option value="active">Active Only</option>
                <option value="unsubscribed">Unsubscribed Only</option>
              </select>
            </div>
            <button
              type="button"
              disabled={subscribers.filter((s) => s.subscriptionStatus === 'active').length === 0}
              onClick={() => {
                const activeOnly = subscribers.filter((s) => s.subscriptionStatus === 'active');
                downloadCsv(
                  'way2better_consented_newsletter_subscribers.csv',
                  ['Name', 'Email', 'Source', 'Consent Status', 'Consent Timestamp', 'Policy Version'],
                  activeOnly.map((s) => [s.name, s.email, s.source, s.consentStatus, s.consentTimestamp, s.policyVersion])
                );
              }}
              className="sa-btn sa-btn-primary sa-btn-sm"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> Export Consented CSV
            </button>
          </div>

          <div className="sa-card overflow-hidden">
            <div className="sa-table-wrap" tabIndex={0} role="region" aria-label="Newsletter subscribers table">
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>Subscriber</th>
                    <th>Source</th>
                    <th>Consent Timestamp</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {subscribers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center" style={{ color: 'var(--sa-text-muted)' }}>
                        No newsletter subscribers yet.
                      </td>
                    </tr>
                  ) : (
                    subscribers.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <div className="font-semibold">{s.name || 'Subscriber'}</div>
                          <div className="text-[11px]" style={{ color: 'var(--sa-brand-text)' }}>{s.email}</div>
                        </td>
                        <td style={{ color: 'var(--sa-text-secondary)' }}>{s.source}</td>
                        <td className="text-[11px] whitespace-nowrap" style={{ color: 'var(--sa-text-muted)' }}>
                          {new Date(s.consentTimestamp).toLocaleString('en-IN')} ({s.policyVersion})
                        </td>
                        <td>
                          <span className={`sa-badge ${s.subscriptionStatus === 'active' ? 'sa-badge-success' : 'sa-badge-neutral'}`}>
                            {s.subscriptionStatus}
                          </span>
                        </td>
                        <td className="text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleToggleUnsubscribe(s)}
                            className="sa-btn sa-btn-secondary sa-btn-xs"
                          >
                            {s.subscriptionStatus === 'active' ? 'Unsubscribe' : 'Re-activate'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 3.6 LEAD SEGMENTATION & MARKETING INTELLIGENCE                    */}
      {/* ================================================================= */}
      {subTab === 'segments' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          <div className="lg:col-span-5 space-y-3">
            <div className="sa-card p-3.5 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider m-0">Audience Segment Builder</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="sa-label">User Category</label>
                  <select value={segCriteria.userCategory} onChange={(e) => setSegCriteria({ ...segCriteria, userCategory: e.target.value })} className="sa-select w-full">
                    <option value="all">All Categories</option>
                    <option value="student">Students</option>
                    <option value="fresh_graduate">Fresh Graduates</option>
                    <option value="working_professional">Working Professionals</option>
                    <option value="faculty">Faculty Members</option>
                    <option value="college_admin">College Administrators</option>
                    <option value="placement_officer">Placement Officers</option>
                    <option value="corporate_recruiter">Corporate Recruiters</option>
                  </select>
                </div>
                <div>
                  <label className="sa-label">Marketing Consent</label>
                  <select value={segCriteria.marketingConsent} onChange={(e) => setSegCriteria({ ...segCriteria, marketingConsent: e.target.value })} className="sa-select w-full">
                    <option value="consented">Explicitly Consented Only</option>
                    <option value="all">All Leads (Analytics)</option>
                    <option value="non_consented">Non-Consented</option>
                  </select>
                </div>
                <div>
                  <label className="sa-label">Application Status</label>
                  <select value={segCriteria.applicationStatus} onChange={(e) => setSegCriteria({ ...segCriteria, applicationStatus: e.target.value })} className="sa-select w-full">
                    <option value="all">All Statuses</option>
                    <option value="new">New</option>
                    <option value="approved">Approved</option>
                    <option value="on_hold">On Hold</option>
                  </select>
                </div>
                <div>
                  <label className="sa-label">Graduation Year</label>
                  <input type="text" value={segCriteria.graduationYear} onChange={(e) => setSegCriteria({ ...segCriteria, graduationYear: e.target.value })} placeholder="e.g. 2026" className="sa-input w-full" />
                </div>
                <div>
                  <label className="sa-label">City / State</label>
                  <input type="text" value={segCriteria.region} onChange={(e) => setSegCriteria({ ...segCriteria, region: e.target.value })} placeholder="e.g. Chennai" className="sa-input w-full" />
                </div>
                <div>
                  <label className="sa-label">Department</label>
                  <input type="text" value={segCriteria.department} onChange={(e) => setSegCriteria({ ...segCriteria, department: e.target.value })} placeholder="e.g. CSE, MBA" className="sa-input w-full" />
                </div>
                <div className="sm:col-span-2">
                  <label className="sa-label">Platform Feature Interest</label>
                  <input type="text" value={segCriteria.featureInterest} onChange={(e) => setSegCriteria({ ...segCriteria, featureInterest: e.target.value })} placeholder="e.g. AI mock interviews, Career discovery" className="sa-input w-full" />
                </div>
              </div>

              <form onSubmit={handleSaveSegment} className="pt-2.5 space-y-2" style={{ borderTop: '1px solid var(--sa-border)' }}>
                <input type="text" required value={newSegName} onChange={(e) => setNewSegName(e.target.value)} placeholder="Segment name (e.g. 2026 Consented CSE Students)" className="sa-input w-full" />
                <input type="text" value={newSegDesc} onChange={(e) => setNewSegDesc(e.target.value)} placeholder="Optional campaign notes..." className="sa-input w-full" />
                <button type="submit" className="sa-btn sa-btn-primary w-full">
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Save Audience Segment ({segPreview.totalMatches} matches)
                </button>
              </form>
            </div>

            <div className="sa-card p-3.5 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider m-0">
                Saved Audience Segments ({savedSegments.length})
              </h3>
              {savedSegments.length === 0 ? (
                <p className="text-xs m-0" style={{ color: 'var(--sa-text-muted)' }}>No saved segments yet.</p>
              ) : (
                savedSegments.map((s) => (
                  <div key={s.id} className="sa-card-subtle p-2.5 flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setSegCriteria({ ...segCriteria, ...(s.criteria || {}) })}
                      className="text-left cursor-pointer bg-transparent border-0 p-0 min-w-0 flex-1"
                    >
                      <div className="font-bold truncate" style={{ color: 'var(--sa-text-primary)' }}>{s.name}</div>
                      <div className="text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>{s.liveCount} matching leads</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSegment(s.id)}
                      aria-label={`Delete segment ${s.name}`}
                      className="sa-btn sa-btn-ghost sa-btn-icon"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-7 sa-card overflow-hidden flex flex-col">
            <div
              className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
              style={{ borderBottom: '1px solid var(--sa-border)' }}
            >
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider m-0">Matching Audience Preview</h3>
                <p className="text-[11px] m-0 mt-0.5" style={{ color: 'var(--sa-text-muted)' }}>
                  {segPreview.totalMatches} total matches &bull; {segPreview.consentedMatches} campaign-eligible
                </p>
              </div>
              <button
                type="button"
                disabled={segPreview.leads.length === 0}
                onClick={() =>
                  downloadCsv(
                    'way2better_segment_export.csv',
                    ['Name', 'Email', 'Category', 'Institution', 'Department', 'Graduation Year', 'City', 'Marketing Consent'],
                    segPreview.leads.map((l) => [l.fullName, l.email, l.userCategoryLabel, l.institution, l.department, l.graduationYear, l.city, l.marketingConsent ? 'Yes' : 'No'])
                  )
                }
                className="sa-btn sa-btn-primary sa-btn-sm"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> Export Segment
              </button>
            </div>
            <div className="sa-table-wrap max-h-[520px]" tabIndex={0} role="region" aria-label="Matching audience preview">
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>Category</th>
                    <th>Institution / Dept</th>
                    <th>Consent</th>
                  </tr>
                </thead>
                <tbody>
                  {segPreview.leads.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center" style={{ color: 'var(--sa-text-muted)' }}>
                        No leads match the current segment criteria.
                      </td>
                    </tr>
                  ) : (
                    segPreview.leads.map((l) => (
                      <tr key={l.email} className="cursor-pointer" onClick={() => setActiveProfileId(l.email)}>
                        <td>
                          <div className="font-semibold">{l.fullName}</div>
                          <div className="text-[11px]" style={{ color: 'var(--sa-brand-text)' }}>{l.email}</div>
                        </td>
                        <td style={{ color: 'var(--sa-text-secondary)' }}>{l.userCategoryLabel}</td>
                        <td style={{ color: 'var(--sa-text-secondary)' }}>
                          {l.institution || '—'} {l.department ? `(${l.department})` : ''}
                        </td>
                        <td>
                          <span className={`sa-badge ${l.marketingConsent ? 'sa-badge-success' : 'sa-badge-neutral'}`}>
                            {l.marketingConsent ? 'Consented' : 'No'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <User360Drawer
        profileIdOrEmail={activeProfileId}
        onClose={() => setActiveProfileId(null)}
        onActionCompleted={loadActiveTab}
      />
    </SuperAdminShell>
  );
}
