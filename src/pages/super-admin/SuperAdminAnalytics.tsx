import { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Eye,
  PlayCircle,
  FileText,
  Target,
  GraduationCap,
  Building2,
  Download,
  AlertCircle,
  UserCheck
} from 'lucide-react';
import { SuperAdminShell } from './components/SuperAdminShell';
import { DateRangeFilter, PresetKey, computePresetDates } from './components/DateRangeFilter';
import { KpiCard } from './components/KpiCard';
import type { LeadItem } from './components/RecentLeadsTable';
import { lazyNamed } from '../../utils/lazyWithRetry';
import { LazyBoundary, ChartSkeleton, TableSkeleton } from '../../components/LazyBoundary';
import { ViewportLazy } from '../../components/ViewportLazy';
import { useSuperAdminTheme } from './theme/SuperAdminThemeContext';

const TrafficChart = lazyNamed(() => import('./components/TrafficChart'), 'TrafficChart');
const FunnelChart = lazyNamed(() => import('./components/FunnelChart'), 'FunnelChart');
const LeadOverviewSection = lazyNamed(() => import('./components/LeadOverviewSection'), 'LeadOverviewSection');
const RecentLeadsTable = lazyNamed(() => import('./components/RecentLeadsTable'), 'RecentLeadsTable');

interface Props {
  user: { username: string; role: string };
  onNavigate: (route: 'analytics' | 'leads' | 'access-requests' | 'website-crm' | 'security') => void;
  onPrefetchRoute?: (route: 'analytics' | 'leads' | 'access-requests' | 'website-crm' | 'security') => void;
  onLogout: () => void;
}

export function SuperAdminAnalytics({ user, onNavigate, onPrefetchRoute, onLogout }: Props) {
  const { resolvedTheme } = useSuperAdminTheme();
  const [selectedPreset, setSelectedPreset] = useState<PresetKey>('last30');
  const [dateRange, setDateRange] = useState(() => computePresetDates('last30'));

  // Dashboard API state
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [summaryData, setSummaryData] = useState<any>(null);
  const [trafficData, setTrafficData] = useState<any[]>([]);
  const [funnelData, setFunnelData] = useState<any>(null);
  const [reportsData, setReportsData] = useState<any>(null);
  const [recentLeads, setRecentLeads] = useState<LeadItem[]>([]);

  const fetchDashboardData = useCallback(async (from: string, to: string) => {
    setLoading(true);
    setError('');

    try {
      const query = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

      const [sumRes, trafRes, funRes, repRes, leadsRes] = await Promise.all([
        fetch(`/api/super-admin/analytics/summary?${query}`, { credentials: 'include' }),
        fetch(`/api/super-admin/analytics/traffic?${query}`, { credentials: 'include' }),
        fetch(`/api/super-admin/analytics/funnel?${query}`, { credentials: 'include' }),
        fetch(`/api/super-admin/analytics/reports?${query}`, { credentials: 'include' }),
        fetch(`/api/super-admin/leads?${query}&limit=15`, { credentials: 'include' })
      ]);

      if (sumRes.status === 401 || trafRes.status === 401) {
        onLogout();
        return;
      }

      const [sumJson, trafJson, funJson, repJson, leadsJson] = await Promise.all([
        sumRes.json(),
        trafRes.json(),
        funRes.json(),
        repRes.json(),
        leadsRes.json()
      ]);

      if (sumJson.success) setSummaryData(sumJson);
      if (trafJson.success) setTrafficData(trafJson.traffic || []);
      if (funJson.success) setFunnelData(funJson);
      if (repJson.success) setReportsData(repJson);
      if (leadsJson.success) setRecentLeads(leadsJson.leads || []);
    } catch (err: any) {
      console.error('Failed to load dashboard data:', err);
      setError('Unable to load analytics metrics. Please check network connectivity.');
    } finally {
      setLoading(false);
    }
  }, [onLogout]);

  useEffect(() => {
    fetchDashboardData(dateRange.from, dateRange.to);
  }, [dateRange, fetchDashboardData]);

  const handleDatePresetChange = (preset: PresetKey, customRange?: { from: string; to: string }) => {
    setSelectedPreset(preset);
    if (customRange) {
      setDateRange(customRange);
    } else {
      setDateRange(computePresetDates(preset));
    }
  };

  const kpis = summaryData?.kpis;

  return (
    <SuperAdminShell
      currentTab="analytics"
      username={user?.username}
      pageTitle="Lead & Analytics"
      pageSubtitle="Website, Calculator & Lead Intelligence"
      onNavigate={onNavigate}
      onPrefetchRoute={onPrefetchRoute}
      onLogout={onLogout}
    >
      {/* Compact Date Filter Bar */}
      <DateRangeFilter
        selectedPreset={selectedPreset}
        dateRange={dateRange}
        onSelectPreset={handleDatePresetChange}
        onRefresh={() => fetchDashboardData(dateRange.from, dateRange.to)}
        isLoading={loading}
      />

      {error && (
        <div className="sa-alert sa-alert-danger" role="alert">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* High-Density 9-KPI Executive Grid */}
      <section aria-label="Executive KPI Overview">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
          <KpiCard
            title="Unique Visitors"
            value={kpis?.uniqueVisitors?.value ?? 0}
            subtitle="Distinct devices/browsers"
            change={kpis?.uniqueVisitors?.change}
            icon={<Users className="w-3.5 h-3.5" />}
            accentColor="emerald"
          />

          <KpiCard
            title="Total Page Views"
            value={kpis?.pageViews?.value ?? 0}
            subtitle="All website page hits"
            change={kpis?.pageViews?.change}
            icon={<Eye className="w-3.5 h-3.5" />}
            accentColor="blue"
          />

          <KpiCard
            title="Calculator Starts"
            value={kpis?.calculatorStarts?.value ?? 0}
            subtitle={`${kpis?.calculatorStarts?.student ?? 0} stu • ${kpis?.calculatorStarts?.institution ?? 0} inst`}
            change={kpis?.calculatorStarts?.change}
            icon={<PlayCircle className="w-3.5 h-3.5" />}
            accentColor="purple"
          />

          <KpiCard
            title="Reports Generated"
            value={kpis?.reportsGenerated?.value ?? 0}
            subtitle={`${kpis?.reportsGenerated?.student ?? 0} stu • ${kpis?.reportsGenerated?.institution ?? 0} inst`}
            change={kpis?.reportsGenerated?.change}
            icon={<FileText className="w-3.5 h-3.5" />}
            accentColor="amber"
          />

          <KpiCard
            title="Total Leads"
            value={kpis?.totalLeads?.value ?? 0}
            subtitle="Identifiable prospects"
            change={kpis?.totalLeads?.change}
            icon={<Target className="w-3.5 h-3.5" />}
            accentColor="emerald"
          />

          <KpiCard
            title="Student Leads"
            value={kpis?.studentLeads?.value ?? 0}
            subtitle="Career readiness leads"
            change={kpis?.studentLeads?.change}
            icon={<GraduationCap className="w-3.5 h-3.5" />}
            accentColor="teal"
          />

          <KpiCard
            title="Institution Leads"
            value={kpis?.institutionLeads?.value ?? 0}
            subtitle="Campus inquiries"
            change={kpis?.institutionLeads?.change}
            icon={<Building2 className="w-3.5 h-3.5" />}
            accentColor="blue"
          />

          <KpiCard
            title="Reports Downloaded"
            value={kpis?.reportsDownloaded?.value ?? 0}
            subtitle="PDFs & certificates"
            change={kpis?.reportsDownloaded?.change}
            icon={<Download className="w-3.5 h-3.5" />}
            accentColor="purple"
          />

          <div
            role="button"
            tabIndex={0}
            onClick={() => onNavigate('access-requests')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onNavigate('access-requests');
              }
            }}
            className="cursor-pointer rounded-lg col-span-2 sm:col-span-1"
            title="Open Access Requests Manager"
          >
            <KpiCard
              title="Access Requests"
              value={kpis?.accessRequests?.value ?? 0}
              subtitle={kpis?.accessRequests?.subtitle ?? '0 pending review'}
              change={kpis?.accessRequests?.change}
              icon={<UserCheck className="w-3.5 h-3.5" />}
              accentColor="teal"
            />
          </div>
        </div>
      </section>

      {/* Traffic Trends + Conversion Funnel side-by-side on wide screens */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 sm:gap-4">
        <section aria-label="Website Traffic Trends" className="xl:col-span-7 min-w-0">
          <LazyBoundary
            theme={resolvedTheme}
            label="Website Traffic Chart"
            minHeight="256px"
            fallback={<ChartSkeleton theme={resolvedTheme} height="256px" label="Loading website traffic trends..." />}
          >
            <TrafficChart data={trafficData} isLoading={loading} />
          </LazyBoundary>
        </section>

        <section aria-label="Conversion Funnel" className="xl:col-span-5 min-w-0">
          <LazyBoundary
            theme={resolvedTheme}
            label="Conversion Funnel"
            minHeight="256px"
            fallback={<ChartSkeleton theme={resolvedTheme} height="256px" label="Loading conversion funnel..." />}
          >
            <FunnelChart
              steps={funnelData?.steps || []}
              overallConversionRate={funnelData?.overallConversionRate}
              isLoading={loading}
            />
          </LazyBoundary>
        </section>
      </div>

      {/* Lead Overview & Mix + Report Delivery Activity */}
      <section aria-label="Lead & Report Intelligence">
        <ViewportLazy
          minHeight="260px"
          idleMountMs={200}
          fallback={<ChartSkeleton theme={resolvedTheme} height="260px" label="Loading lead intelligence..." />}
        >
          <LazyBoundary
            theme={resolvedTheme}
            label="Lead & Report Intelligence"
            minHeight="260px"
            fallback={<ChartSkeleton theme={resolvedTheme} height="260px" label="Loading lead intelligence..." />}
          >
            <LeadOverviewSection
              studentLeads={kpis?.studentLeads?.value ?? 0}
              institutionLeads={kpis?.institutionLeads?.value ?? 0}
              totalLeads={kpis?.totalLeads?.value ?? 0}
              studentReports={reportsData?.studentReports ?? 0}
              institutionReports={reportsData?.institutionReports ?? 0}
              reportsSent={reportsData?.reportsSent ?? 0}
              reportsDownloaded={reportsData?.reportsDownloaded ?? 0}
              scoreDistribution={reportsData?.scoreDistribution || []}
              trafficSources={reportsData?.trafficSources || []}
            />
          </LazyBoundary>
        </ViewportLazy>
      </section>

      {/* Recent Leads Table */}
      <section aria-label="Recent Leads">
        <ViewportLazy
          minHeight="280px"
          idleMountMs={250}
          fallback={<TableSkeleton theme={resolvedTheme} rows={5} label="Loading recent leads..." />}
        >
          <LazyBoundary
            theme={resolvedTheme}
            label="Recent Leads Table"
            minHeight="280px"
            fallback={<TableSkeleton theme={resolvedTheme} rows={5} label="Loading recent leads..." />}
          >
            <RecentLeadsTable
              leads={recentLeads}
              onViewAllLeads={() => onNavigate('leads')}
              isLoading={loading}
            />
          </LazyBoundary>
        </ViewportLazy>
      </section>
    </SuperAdminShell>
  );
}
