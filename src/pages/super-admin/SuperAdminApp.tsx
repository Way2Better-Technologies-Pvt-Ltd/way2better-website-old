import { useState, useEffect, useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import { lazyNamed } from '../../utils/lazyWithRetry';
import { LazyBoundary, PageSkeleton } from '../../components/LazyBoundary';
import { SuperAdminThemeProvider, useSuperAdminTheme } from './theme/SuperAdminThemeContext';
import './styles/super-admin.css';

const SuperAdminLogin = lazyNamed(() => import('./SuperAdminLogin'), 'SuperAdminLogin');
const SuperAdminAnalytics = lazyNamed(() => import('./SuperAdminAnalytics'), 'SuperAdminAnalytics');
const SuperAdminLeads = lazyNamed(() => import('./SuperAdminLeads'), 'SuperAdminLeads');
const SuperAdminAccessRequests = lazyNamed(() => import('./SuperAdminAccessRequests'), 'SuperAdminAccessRequests');
const SuperAdminWebsiteCRM = lazyNamed(() => import('./SuperAdminWebsiteCRM'), 'SuperAdminWebsiteCRM');
const SuperAdminSecurity = lazyNamed(() => import('./SuperAdminSecurity'), 'SuperAdminSecurity');

function SuperAdminAppInner() {
  const { resolvedTheme } = useSuperAdminTheme();
  const [currentUser, setCurrentUser] = useState<{ username: string; role: string } | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [subRoute, setSubRoute] = useState<'login' | 'analytics' | 'leads' | 'access-requests' | 'website-crm' | 'security'>('login');

  const updateRouteFromLocation = useCallback(() => {
    const path = window.location.pathname.replace(/\/$/, '');
    if (path === '/super-admin/leads') {
      setSubRoute('leads');
    } else if (path === '/super-admin/website-crm') {
      setSubRoute('website-crm');
    } else if (path === '/super-admin/access-requests') {
      setSubRoute('access-requests');
    } else if (path === '/super-admin/security') {
      setSubRoute('security');
    } else if (path === '/super-admin/login') {
      setSubRoute('login');
    } else {
      setSubRoute('analytics');
    }
  }, []);

  const navigateTo = useCallback((route: 'login' | 'analytics' | 'leads' | 'access-requests' | 'website-crm' | 'security') => {
    setSubRoute(route);
    const targetPath = `/super-admin/${route}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  }, []);

  const prefetchRoute = useCallback((route: 'analytics' | 'leads' | 'access-requests' | 'website-crm' | 'security') => {
    if (route === 'analytics') SuperAdminAnalytics.preload();
    else if (route === 'website-crm') SuperAdminWebsiteCRM.preload();
    else if (route === 'access-requests') SuperAdminAccessRequests.preload();
    else if (route === 'security') SuperAdminSecurity.preload();
    else SuperAdminLeads.preload();
  }, []);

  // Verify server-side session on mount
  useEffect(() => {
    updateRouteFromLocation();

    fetch('/api/super-admin/auth/session', {
      method: 'GET',
      credentials: 'include'
    })
      .then(res => res.json())
      .then(data => {
        if (data.success && data.authenticated && data.user) {
          setCurrentUser(data.user);
          const path = window.location.pathname.replace(/\/$/, '');
          if (path === '/super-admin/login' || path === '/super-admin') {
            navigateTo('analytics');
          }
        } else {
          setCurrentUser(null);
          navigateTo('login');
        }
      })
      .catch(() => {
        setCurrentUser(null);
        navigateTo('login');
      })
      .finally(() => {
        setLoadingSession(false);
      });

    const handlePopState = () => {
      updateRouteFromLocation();
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [navigateTo, updateRouteFromLocation]);

  const handleLoginSuccess = (user: { username: string; role: string }) => {
    setCurrentUser(user);
    navigateTo('analytics');
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/super-admin/auth/logout', {
        method: 'POST',
        credentials: 'include'
      });
    } catch {
      // Non-blocking
    } finally {
      setCurrentUser(null);
      navigateTo('login');
    }
  };

  if (loadingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: 'var(--sa-bg)' }}>
        <div className="flex flex-col items-center gap-2.5">
          <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--sa-brand)' }} />
          <span className="text-xs font-medium" style={{ color: 'var(--sa-text-muted)' }}>
            Loading Super Admin Session...
          </span>
        </div>
      </div>
    );
  }

  if (!currentUser || subRoute === 'login') {
    return (
      <LazyBoundary
        theme={resolvedTheme}
        label="Super Admin Sign In"
        minHeight="100vh"
        fallback={<PageSkeleton theme={resolvedTheme} label="Loading Super Admin Login..." />}
      >
        <SuperAdminLogin onLoginSuccess={handleLoginSuccess} />
      </LazyBoundary>
    );
  }

  if (subRoute === 'website-crm') {
    return (
      <LazyBoundary
        theme={resolvedTheme}
        label="Website Applications & Leads"
        minHeight="100vh"
        fallback={<PageSkeleton theme={resolvedTheme} label="Loading Website Applications & Leads..." />}
      >
        <SuperAdminWebsiteCRM
          user={currentUser}
          onNavigate={navigateTo}
          onPrefetchRoute={prefetchRoute}
          onLogout={handleLogout}
        />
      </LazyBoundary>
    );
  }

  if (subRoute === 'access-requests') {
    return (
      <LazyBoundary
        theme={resolvedTheme}
        label="Platform Access Requests"
        minHeight="100vh"
        fallback={<PageSkeleton theme={resolvedTheme} label="Loading Access Requests..." />}
      >
        <SuperAdminAccessRequests
          user={currentUser}
          onNavigate={navigateTo}
          onPrefetchRoute={prefetchRoute}
          onLogout={handleLogout}
        />
      </LazyBoundary>
    );
  }

  if (subRoute === 'security') {
    return (
      <LazyBoundary
        theme={resolvedTheme}
        label="Spam & Security Monitoring"
        minHeight="100vh"
        fallback={<PageSkeleton theme={resolvedTheme} label="Loading Spam & Security Monitoring..." />}
      >
        <SuperAdminSecurity
          user={currentUser}
          onNavigate={navigateTo}
          onPrefetchRoute={prefetchRoute}
          onLogout={handleLogout}
        />
      </LazyBoundary>
    );
  }

  if (subRoute === 'leads') {
    return (
      <LazyBoundary
        theme={resolvedTheme}
        label="Leads Directory"
        minHeight="100vh"
        fallback={<PageSkeleton theme={resolvedTheme} label="Loading Leads Management..." />}
      >
        <SuperAdminLeads
          user={currentUser}
          onNavigate={navigateTo}
          onPrefetchRoute={prefetchRoute}
          onLogout={handleLogout}
        />
      </LazyBoundary>
    );
  }

  return (
    <LazyBoundary
      theme={resolvedTheme}
      label="Analytics Dashboard"
      minHeight="100vh"
      fallback={<PageSkeleton theme={resolvedTheme} label="Loading Analytics Dashboard..." />}
    >
      <SuperAdminAnalytics
        user={currentUser}
        onNavigate={navigateTo}
        onPrefetchRoute={prefetchRoute}
        onLogout={handleLogout}
      />
    </LazyBoundary>
  );
}

export function SuperAdminApp() {
  return (
    <SuperAdminThemeProvider>
      <SuperAdminAppInner />
    </SuperAdminThemeProvider>
  );
}
