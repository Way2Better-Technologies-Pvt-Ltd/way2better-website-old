import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Search,
  Download,
  CheckCircle2,
  Clock,
  GraduationCap,
  Building2,
  AlertCircle,
  FileSpreadsheet
} from 'lucide-react';
import { SuperAdminShell } from './components/SuperAdminShell';
import { DateRangeFilter, PresetKey, computePresetDates } from './components/DateRangeFilter';

interface LeadItem {
  id: string;
  lead_type: 'student' | 'institution';
  name: string;
  email: string;
  phone?: string;
  institution_name: string;
  designation?: string | null;
  degree?: string | null;
  score: number;
  classification?: string;
  calculator_type: string;
  report_generated: boolean;
  report_sent: boolean;
  report_downloaded: boolean;
  created_at: string;
}

interface Props {
  user: { username: string; role: string };
  onNavigate: (route: 'analytics' | 'leads' | 'access-requests' | 'website-crm' | 'security') => void;
  onPrefetchRoute?: (route: 'analytics' | 'leads' | 'access-requests' | 'website-crm' | 'security') => void;
  onLogout: () => void;
}

export function SuperAdminLeads({ user, onNavigate, onPrefetchRoute, onLogout }: Props) {
  const [activeTab, setActiveTab] = useState<'all' | 'student' | 'institution'>('all');
  const [search, setSearch] = useState('');
  const [reportStatus, setReportStatus] = useState<'all' | 'sent' | 'downloaded'>('all');
  const [sortBy, setSortBy] = useState<'date' | 'score'>('date');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [selectedPreset, setSelectedPreset] = useState<PresetKey>('last30');
  const [dateRange, setDateRange] = useState(() => computePresetDates('last30'));

  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const params = new URLSearchParams({
        type: activeTab,
        search: search.trim(),
        reportStatus,
        sortBy,
        sortOrder,
        page: String(page),
        limit: String(limit),
        from: dateRange.from,
        to: dateRange.to
      });

      const res = await fetch(`/api/super-admin/leads?${params.toString()}`, {
        credentials: 'include'
      });

      if (res.status === 401) {
        onLogout();
        return;
      }

      const data = await res.json();
      if (data.success) {
        setLeads(data.leads || []);
        if (data.pagination) setPagination(data.pagination);
      } else {
        setError(data.message || 'Failed to fetch leads');
      }
    } catch {
      setError('Unable to fetch leads. Ensure server is running.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, search, reportStatus, sortBy, sortOrder, page, limit, dateRange, onLogout]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchLeads();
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

  const handleExportCSV = () => {
    if (!leads || leads.length === 0) return;

    const headers = [
      'ID',
      'Lead Type',
      'Date',
      'Contact Name',
      'Email',
      'Phone',
      'Institution',
      'Designation / Degree',
      'Readiness Score / Savings (Lakhs)',
      'Classification',
      'Report Generated',
      'Report Sent',
      'Report Downloaded'
    ];

    const rows = leads.map((l) => [
      `"${l.id}"`,
      `"${l.lead_type}"`,
      `"${new Date(l.created_at).toISOString().split('T')[0]}"`,
      `"${(l.name || '').replace(/"/g, '""')}"`,
      `"${(l.email || '').replace(/"/g, '""')}"`,
      `"${(l.phone || '').replace(/"/g, '""')}"`,
      `"${(l.institution_name || '').replace(/"/g, '""')}"`,
      `"${(l.lead_type === 'student' ? l.degree || '' : l.designation || '').replace(/"/g, '""')}"`,
      `"${l.score}"`,
      `"${(l.classification || '').replace(/"/g, '""')}"`,
      `"${l.report_generated ? 'Yes' : 'No'}"`,
      `"${l.report_sent ? 'Yes' : 'No'}"`,
      `"${l.report_downloaded ? 'Yes' : 'No'}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `way2better_leads_${activeTab}_${dateRange.from}_to_${dateRange.to}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <SuperAdminShell
      currentTab="leads"
      username={user?.username}
      pageTitle="All Leads"
      pageSubtitle="Student career readiness & institutional inquiries"
      headerActions={
        <button
          type="button"
          disabled={leads.length === 0}
          onClick={handleExportCSV}
          className="sa-btn sa-btn-secondary sa-btn-sm"
          title="Export filtered leads as CSV"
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
        onRefresh={fetchLeads}
        isLoading={loading}
      />

      {error && (
        <div className="sa-alert sa-alert-danger" role="alert">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Compact Tabs + Search & Filter Toolbar */}
      <div className="sa-card p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="sa-segment-bar" role="tablist" aria-label="Lead type filter">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'all'}
              onClick={() => { setActiveTab('all'); setPage(1); }}
              className={`sa-segment-btn ${activeTab === 'all' ? 'is-active' : ''}`}
            >
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
              <span>All Leads</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'student'}
              onClick={() => { setActiveTab('student'); setPage(1); }}
              className={`sa-segment-btn ${activeTab === 'student' ? 'is-active' : ''}`}
            >
              <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Student Leads</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'institution'}
              onClick={() => { setActiveTab('institution'); setPage(1); }}
              className={`sa-segment-btn ${activeTab === 'institution' ? 'is-active' : ''}`}
            >
              <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Institution Leads</span>
            </button>
          </div>

          <span className="text-[11.5px] font-medium" style={{ color: 'var(--sa-text-muted)' }}>
            <strong style={{ color: 'var(--sa-text-primary)' }}>{pagination.total}</strong> total record{pagination.total === 1 ? '' : 's'}
          </span>
        </div>

        <div
          className="flex flex-wrap items-center gap-2 pt-2.5"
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
              placeholder="Search by name, email, institution..."
              aria-label="Search leads"
              className="sa-input w-full pl-8 pr-3"
            />
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by report status"
              value={reportStatus}
              onChange={(e) => { setReportStatus(e.target.value as any); setPage(1); }}
              className="sa-select"
            >
              <option value="all">Report Status: All</option>
              <option value="sent">Report Sent</option>
              <option value="downloaded">Report Downloaded</option>
            </select>

            <select
              aria-label="Sort leads"
              value={`${sortBy}_${sortOrder}`}
              onChange={(e) => {
                const [field, order] = e.target.value.split('_');
                setSortBy(field as any);
                setSortOrder(order as any);
                setPage(1);
              }}
              className="sa-select"
            >
              <option value="date_desc">Newest First</option>
              <option value="date_asc">Oldest First</option>
              <option value="score_desc">Highest Score / Savings</option>
              <option value="score_asc">Lowest Score / Savings</option>
            </select>
          </div>
        </div>
      </div>

      {/* High-Density Data Table + Mobile Card View */}
      <div className="sa-card overflow-hidden">
        {loading ? (
          <div className="py-14 text-center flex flex-col items-center justify-center gap-2.5">
            <div
              className="w-6 h-6 rounded-full border-2 animate-spin"
              style={{ borderColor: 'var(--sa-border)', borderTopColor: 'var(--sa-brand)' }}
            />
            <span className="text-xs font-medium" style={{ color: 'var(--sa-text-muted)' }}>
              Loading leads data...
            </span>
          </div>
        ) : leads.length === 0 ? (
          <div className="py-14 text-center px-4">
            <div
              className="w-10 h-10 rounded-lg flex items-center justify-center mx-auto mb-2.5"
              style={{
                backgroundColor: 'var(--sa-surface-subtle)',
                border: '1px solid var(--sa-border)',
                color: 'var(--sa-text-muted)',
              }}
            >
              <Users className="w-5 h-5" />
            </div>
            <h4 className="text-sm font-bold mb-1">No Leads Found</h4>
            <p className="text-xs max-w-sm mx-auto" style={{ color: 'var(--sa-text-muted)' }}>
              {search
                ? `No leads matched your search query "${search}".`
                : 'No leads captured for the selected date range and filter criteria.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div
              className="hidden md:block sa-table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Leads directory table"
            >
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Contact Person</th>
                    <th>Institution / Campus</th>
                    {activeTab !== 'student' && <th>Phone</th>}
                    <th>Score / Impact</th>
                    <th>Classification</th>
                    <th className="text-center">Generated</th>
                    <th className="text-center">Sent</th>
                    <th className="text-right">Downloaded</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map((lead) => {
                    const isStudent = lead.lead_type === 'student';
                    const dateStr = new Date(lead.created_at).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    });

                    return (
                      <tr key={lead.id}>
                        <td className="font-mono text-[11.5px] whitespace-nowrap" style={{ color: 'var(--sa-text-muted)' }}>
                          {dateStr}
                        </td>
                        <td className="whitespace-nowrap">
                          <span className={`sa-badge ${isStudent ? 'sa-badge-success' : 'sa-badge-brand'}`}>
                            {isStudent ? 'Student' : 'Institution'}
                          </span>
                        </td>
                        <td>
                          <div className="font-semibold max-w-[190px] truncate">{lead.name}</div>
                          <div className="text-[11px] max-w-[190px] truncate" style={{ color: 'var(--sa-text-muted)' }}>
                            {lead.email}
                          </div>
                        </td>
                        <td>
                          <div className="font-medium max-w-[190px] truncate">{lead.institution_name || '—'}</div>
                          <div className="text-[11px] truncate" style={{ color: 'var(--sa-text-muted)' }}>
                            {isStudent ? lead.degree || 'Degree Candidate' : lead.designation || 'Institutional Leadership'}
                          </div>
                        </td>
                        {activeTab !== 'student' && (
                          <td className="font-mono text-[11.5px] whitespace-nowrap" style={{ color: 'var(--sa-text-secondary)' }}>
                            {lead.phone || '—'}
                          </td>
                        )}
                        <td className="whitespace-nowrap font-mono">
                          {isStudent ? (
                            <span className="font-bold text-xs" style={{ color: 'var(--sa-success-text)' }}>
                              {lead.score}
                              <span className="text-[10px] font-normal" style={{ color: 'var(--sa-text-muted)' }}>/100</span>
                            </span>
                          ) : (
                            <span className="font-bold text-xs" style={{ color: 'var(--sa-brand-text)' }}>
                              {lead.score > 0 ? `₹${lead.score}L Net` : 'Consultation'}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap">
                          <span className="sa-badge sa-badge-neutral">
                            {lead.classification || (isStudent ? 'Career Candidate' : 'Executive Analysis')}
                          </span>
                        </td>
                        <td className="text-center">
                          {lead.report_generated ? (
                            <CheckCircle2 className="w-4 h-4 mx-auto" style={{ color: 'var(--sa-success)' }} aria-label="Generated" />
                          ) : (
                            <span style={{ color: 'var(--sa-text-muted)' }}>—</span>
                          )}
                        </td>
                        <td className="text-center whitespace-nowrap">
                          {lead.report_sent ? (
                            <span className="sa-badge sa-badge-success">
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              Sent
                            </span>
                          ) : (
                            <span className="sa-badge sa-badge-neutral">
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              No
                            </span>
                          )}
                        </td>
                        <td className="text-right whitespace-nowrap">
                          {lead.report_downloaded ? (
                            <span className="sa-badge sa-badge-purple">
                              <Download className="w-3 h-3" aria-hidden="true" />
                              Yes
                            </span>
                          ) : (
                            <span className="text-[11px]" style={{ color: 'var(--sa-text-muted)' }}>No</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y" style={{ borderColor: 'var(--sa-border-subtle)' }}>
              {leads.map((lead) => {
                const isStudent = lead.lead_type === 'student';
                const dateStr = new Date(lead.created_at).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                });
                return (
                  <div key={lead.id} className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[13px] truncate">{lead.name}</div>
                        <div className="text-[11.5px] truncate" style={{ color: 'var(--sa-brand-text)' }}>
                          {lead.email}
                        </div>
                      </div>
                      <span className={`sa-badge shrink-0 ${isStudent ? 'sa-badge-success' : 'sa-badge-brand'}`}>
                        {isStudent ? 'Student' : 'Institution'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-[11.5px]" style={{ color: 'var(--sa-text-secondary)' }}>
                      <div className="truncate">
                        <span style={{ color: 'var(--sa-text-muted)' }}>Org: </span>
                        {lead.institution_name || '—'}
                      </div>
                      <div className="text-right font-mono font-bold" style={{ color: isStudent ? 'var(--sa-success-text)' : 'var(--sa-brand-text)' }}>
                        {isStudent ? `${lead.score}/100` : lead.score > 0 ? `₹${lead.score}L Net` : 'Consultation'}
                      </div>
                      {lead.phone && (
                        <div className="font-mono text-[11px] truncate">{lead.phone}</div>
                      )}
                      <div className="text-[11px] text-right font-mono" style={{ color: 'var(--sa-text-muted)' }}>
                        {dateStr}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="sa-badge sa-badge-neutral">
                        {lead.classification || (isStudent ? 'Career Candidate' : 'Executive Analysis')}
                      </span>
                      <span className={`sa-badge ${lead.report_sent ? 'sa-badge-success' : 'sa-badge-neutral'}`}>
                        {lead.report_sent ? 'Sent' : 'Not Sent'}
                      </span>
                      {lead.report_downloaded && <span className="sa-badge sa-badge-purple">Downloaded</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Compact Pagination */}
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
              <strong style={{ color: 'var(--sa-text-primary)' }}>{pagination.total}</strong> leads
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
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
                onClick={() => setPage((prev) => prev + 1)}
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
