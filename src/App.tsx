import { lazy, Suspense, useState, useEffect } from 'react';
import { Header, Hero } from './components';
import { 
  Shield, CheckCircle, XCircle, Mail, Lock, 
  Settings, Send, ListFilter, FileText, Globe, AlertCircle, LogOut 
} from 'lucide-react';

// Lazy loaded below-the-fold components
const Problem = lazy(() => import('./components/Problem').then(m => ({ default: m.Problem })));
const Solution = lazy(() => import('./components/Solution').then(m => ({ default: m.Solution })));
const Features = lazy(() => import('./components/Features').then(m => ({ default: m.Features })));
const HowItWorks = lazy(() => import('./components/HowItWorks').then(m => ({ default: m.HowItWorks })));
const WhoItFor = lazy(() => import('./components/WhoItFor').then(m => ({ default: m.WhoItFor })));
const Outcomes = lazy(() => import('./components/Outcomes').then(m => ({ default: m.Outcomes })));
const Trust = lazy(() => import('./components/Trust').then(m => ({ default: m.Trust })));
const Benefits = lazy(() => import('./components/Benefits').then(m => ({ default: m.Benefits })));
const Philosophy = lazy(() => import('./components/Philosophy').then(m => ({ default: m.Philosophy })));
const FAQ = lazy(() => import('./components/FAQ').then(m => ({ default: m.FAQ })));
const FinalCTA = lazy(() => import('./components/FinalCTA').then(m => ({ default: m.FinalCTA })));
const Footer = lazy(() => import('./components/Footer').then(m => ({ default: m.Footer })));

// Backend configuration URL
const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' 
  ? 'http://localhost:5500/api' 
  : '/api';

function App() {
  const [page, setPage] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<any>(null);
  
  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginCaptcha, setLoginCaptcha] = useState(false);
  const [loginCaptchaAnswer, setLoginCaptchaAnswer] = useState('');

  // Register form state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regRole, setRegRole] = useState('student');
  const [regCollege, setRegCollege] = useState('Way2Better University');
  const [regConsent, setRegConsent] = useState(false);
  const [regCaptcha, setRegCaptcha] = useState(false);
  const [regCaptchaAnswer, setRegCaptchaAnswer] = useState('');
  const [regError, setRegError] = useState('');
  const [regLoading, setRegLoading] = useState(false);
  
  // OTP Verification state
  const [verEmail, setVerEmail] = useState('');
  const [verOtp, setVerOtp] = useState('');
  const [verError, setVerError] = useState('');
  const [verSuccess, setVerSuccess] = useState('');
  const [verLoading, setVerLoading] = useState(false);

  // Password Reset state
  const [resetStep, setResetStep] = useState(0); // 0: closed, 1: request, 2: confirm
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetSuccess, setResetSuccess] = useState('');
  const [resetLoading, setResetLoading] = useState(false);

  // Dashboard state
  const [activeTab, setActiveTab] = useState('infrastructure');
  
  // Preferences settings state
  const [prefInternship, setPrefInternship] = useState(true);
  const [prefJobs, setPrefJobs] = useState(true);
  const [prefRecommendations, setPrefRecommendations] = useState(true);
  const [prefReferral, setPrefReferral] = useState(true);
  const [prefProducts, setPrefProducts] = useState(false);
  const [prefAnnouncements, setPrefAnnouncements] = useState(true);
  const [prefNewsletter, setPrefNewsletter] = useState(false);
  const [prefSaving, setPrefSaving] = useState(false);
  const [prefSuccess, setPrefSuccess] = useState('');

  // Invitation state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('student');
  const [inviteCollege, setInviteCollege] = useState('Way2Better University');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [inviteSuccess, setInviteSuccess] = useState('');
  const [inviteStats, setInviteStats] = useState<any>({ daily: 0, dailyLimit: 100, monthly: 0, monthlyLimit: 500 });
  const [invitationsList, setInvitationsList] = useState<any[]>([]);

  // Email Config/Deliverability status
  const [deliverability, setDeliverability] = useState<any>(null);
  
  // Email Logs state
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [logSearch, setLogSearch] = useState('');
  const [logCategory, setLogCategory] = useState('all');
  const [logsLoading, setLogsLoading] = useState(false);

  // Load routing page and sessions
  useEffect(() => {
    const handleUrlQuery = () => {
      setPage(null);
      const params = new URLSearchParams(window.location.search);
      if (params.get('page')) {
        const cleanUrl = window.location.protocol + "//" + window.location.host + window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    };

    handleUrlQuery();
    
    // Read session
    const storedUser = localStorage.getItem('currentUser');
    if (storedUser) {
      try {
        const parsed = JSON.parse(storedUser);
        setCurrentUser(parsed);
        applyPreferences(parsed.preferences || {});
      } catch (e) {
        localStorage.removeItem('currentUser');
      }
    }

    // Event listener for URL updates
    window.addEventListener('popstate', handleUrlQuery);
    return () => window.removeEventListener('popstate', handleUrlQuery);
  }, []);

  const applyPreferences = (prefs: any) => {
    setPrefInternship(prefs.internshipAlerts ?? true);
    setPrefJobs(prefs.jobOpportunities ?? true);
    setPrefRecommendations(prefs.careerRecommendations ?? true);
    setPrefReferral(prefs.referralUpdates ?? true);
    setPrefProducts(prefs.productUpdates ?? false);
    setPrefAnnouncements(prefs.collegeAnnouncements ?? true);
    setPrefNewsletter(prefs.newsletters ?? false);
  };

  // Fetch deliverability info
  useEffect(() => {
    if (page === 'dashboard' || currentUser) {
      fetch(`${API_BASE}/compliance/email-config`)
        .then(res => res.json())
        .then(data => {
          if (data.success) setDeliverability(data);
        })
        .catch(err => console.error('Failed to load email config:', err));
    }
  }, [page, currentUser]);

  // Fetch Email Logs
  const fetchEmailLogs = async () => {
    setLogsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/compliance/email-logs?search=${encodeURIComponent(logSearch)}&category=${logCategory}`);
      const data = await res.json();
      if (data.success) {
        setEmailLogs(data.logs || []);
      }
    } catch (err) {
      console.error('Failed to load email logs:', err);
    } finally {
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'logs') {
      fetchEmailLogs();
    }
  }, [activeTab, logSearch, logCategory]);

  // Fetch Invitation stats
  const fetchInviteStats = async (college: string) => {
    try {
      const res = await fetch(`${API_BASE}/compliance/invite/stats?college_name=${encodeURIComponent(college)}`);
      const data = await res.json();
      if (data.success) {
        setInviteStats(data.stats);
        setInvitationsList(data.invitations || []);
      }
    } catch (err) {
      console.error('Failed to fetch invitation stats:', err);
    }
  };

  useEffect(() => {
    if (activeTab === 'invitations' && currentUser) {
      const college = currentUser.role === 'staff' ? currentUser.college || regCollege : regCollege;
      setInviteCollege(college);
      fetchInviteStats(college);
    }
  }, [activeTab, currentUser]);

  const handleLogout = () => {
    localStorage.removeItem('currentUser');
    setCurrentUser(null);
    navigateTo('login');
  };

  const navigateTo = (targetPage: string | null) => {
    const url = new URL(window.location.href);
    if (targetPage) {
      url.searchParams.set('page', targetPage);
    } else {
      url.searchParams.delete('page');
    }
    window.history.pushState({}, '', url.pathname + url.search);
    setPage(targetPage);
    
    // Clear errors
    setLoginError('');
    setRegError('');
    setVerError('');
    setResetError('');
  };

  const handleDemoLogin = (role: string) => {
    const demoUser = {
      id: 'demo_' + Math.random().toString(36).substr(2, 9),
      email: role === 'staff' ? 'admin@way2better.edu' : 'student@way2better.edu',
      full_name: role === 'staff' ? 'Dean Prof. S. Raghavan' : 'Arjun K. Sharma',
      role: role,
      college: 'Way2Better Institute of Technology',
      preferences: {
        internshipAlerts: true,
        jobOpportunities: true,
        careerRecommendations: true,
        referralUpdates: true,
        productUpdates: false,
        collegeAnnouncements: true,
        newsletters: false
      }
    };
    localStorage.setItem('currentUser', JSON.stringify(demoUser));
    setCurrentUser(demoUser);
    applyPreferences(demoUser.preferences);
    navigateTo('dashboard');
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoginLoading(true);

    if (!loginCaptcha || loginCaptchaAnswer !== '11') {
      setLoginError('Please solve the CAPTCHA security verification first.');
      setLoginLoading(false);
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPassword })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        localStorage.setItem('currentUser', JSON.stringify(data.user));
        setCurrentUser(data.user);
        applyPreferences(data.user.preferences || {});
        navigateTo('dashboard');
      } else {
        if (data.requiresVerification) {
          setVerEmail(loginEmail);
          setVerError('Account activation pending. Please enter the OTP code sent to your email.');
          navigateTo('register'); // Go to OTP verification step
        } else {
          setLoginError(data.message || 'Login failed. Check your credentials.');
        }
      }
    } catch (err) {
      setLoginError('Failed to connect to authentication server. Ensure backend is running.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    setRegLoading(true);

    if (!regConsent) {
      setRegError('You must agree to the Terms of Service and Privacy Policy to register.');
      setRegLoading(false);
      return;
    }

    if (!regCaptcha || regCaptchaAnswer !== '12') {
      setRegError('Please solve the CAPTCHA security equation first.');
      setRegLoading(false);
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: regEmail,
          password: regPassword,
          full_name: regName,
          role: regRole,
          college: regCollege
        })
      });
      const data = await res.json();
      
      if (res.ok && data.success) {
        setVerEmail(regEmail);
        setVerSuccess('OTP Verification Code dispatched! Check your email inbox.');
        // We will show OTP verification inputs inside the registration container
      } else {
        setRegError(data.message || 'Registration failed.');
      }
    } catch (err) {
      setRegError('Failed to submit registration. Ensure server connection is active.');
    } finally {
      setRegLoading(false);
    }
  };

  const handleVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerError('');
    setVerSuccess('');
    setVerLoading(true);

    try {
      const res = await fetch(`${API_BASE}/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: verEmail, otp: verOtp })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        setVerSuccess('Email verified successfully! You can now log in.');
        setTimeout(() => {
          setLoginEmail(verEmail);
          navigateTo('login');
          setVerEmail('');
          setVerOtp('');
        }, 1500);
      } else {
        setVerError(data.message || 'Invalid verification code.');
      }
    } catch (err) {
      setVerError('Verification request failed. Check server.');
    } finally {
      setVerLoading(false);
    }
  };

  const handlePasswordResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');
    setResetSuccess('');
    setResetLoading(true);

    try {
      const res = await fetch(`${API_BASE}/auth/password-reset-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        setResetSuccess('Reset code sent! Check your inbox.');
        setResetStep(2); // Go to verification code / confirmation screen
      } else {
        setResetError(data.message || 'No account matches this email.');
      }
    } catch (err) {
      setResetError('Connection error.');
    } finally {
      setResetLoading(false);
    }
  };

  const handlePasswordResetConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');
    setResetSuccess('');
    setResetLoading(true);

    try {
      const res = await fetch(`${API_BASE}/auth/password-reset-confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail, otp: resetOtp, newPassword: resetNewPass })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        setResetSuccess('Password reset successfully! Redirecting to login...');
        setTimeout(() => {
          setLoginEmail(resetEmail);
          setResetStep(0);
          navigateTo('login');
        }, 1500);
      } else {
        setResetError(data.message || 'Invalid OTP code.');
      }
    } catch (err) {
      setResetError('Reset confirmation failed.');
    } finally {
      setResetLoading(false);
    }
  };

  const handlePreferencesSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPrefSuccess('');
    setPrefSaving(true);

    const payload = {
      userId: currentUser.id,
      preferences: {
        internshipAlerts: prefInternship,
        jobOpportunities: prefJobs,
        careerRecommendations: prefRecommendations,
        referralUpdates: prefReferral,
        productUpdates: prefProducts,
        collegeAnnouncements: prefAnnouncements,
        newsletters: prefNewsletter
      }
    };

    try {
      const res = await fetch(`${API_BASE}/compliance/preferences`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (res.ok && data.success) {
        setPrefSuccess('Notification preferences updated successfully.');
        // Update local session
        const updatedUser = { ...currentUser, preferences: payload.preferences };
        localStorage.setItem('currentUser', JSON.stringify(updatedUser));
        setCurrentUser(updatedUser);
      }
    } catch (err) {
      console.error('Failed to update preferences:', err);
    } finally {
      setPrefSaving(false);
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError('');
    setInviteSuccess('');
    setInviteLoading(true);

    const payload = {
      sender_id: currentUser.id,
      sender_email: currentUser.email,
      recipient_email: inviteEmail,
      recipient_role: inviteRole,
      college_name: inviteCollege
    };

    try {
      const res = await fetch(`${API_BASE}/compliance/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (res.ok && data.success) {
        setInviteSuccess(`Invitation successfully sent to ${inviteEmail} (logged).`);
        setInviteEmail('');
        fetchInviteStats(inviteCollege);
      } else {
        setInviteError(data.message || 'Invitation failed.');
      }
    } catch (err) {
      setInviteError('Connection failed.');
    } finally {
      setInviteLoading(false);
    }
  };

  return (
    <div className="w-full bg-[#050805] text-slate-200 relative min-h-screen overflow-x-hidden selection:bg-primary-300 selection:text-black font-sans">
      {/* Background Glowing Circles */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div className="absolute top-[20%] right-[-10%] w-[50vw] h-[50vw] rounded-full bg-emerald-900/10 blur-[150px] mix-blend-screen" />
        <div className="absolute bottom-[20%] left-[-15%] w-[45vw] h-[45vw] rounded-full bg-primary-900/5 blur-[150px] mix-blend-screen" />
      </div>

      {page === null ? (
        // Main Landing Page
        <div className="relative z-10 w-full">
          <Header />
          <Hero />
          <Suspense fallback={<div className="min-h-[100px] flex items-center justify-center text-slate-500/30">Loading...</div>}>
            <Problem />
            <Solution />
            <Features />
            <HowItWorks />
            <WhoItFor />
            <Outcomes />
            <Trust />
            <Benefits />
            <Philosophy />
            <FAQ />
            <FinalCTA />
            <Footer />
          </Suspense>
        </div>
      ) : (
        // Compliance Hub routing container
        <div className="relative z-10 w-full min-h-screen flex flex-col pt-32 pb-16 px-4 md:px-6">
          <header className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[95%] max-w-7xl px-4 py-3 md:px-6 md:py-4 backdrop-blur-xl rounded-full flex items-center justify-between shadow-lg bg-white/5 border border-white/10">
            <a href="/" className="flex items-center font-black tracking-tight text-xl md:text-2xl cursor-pointer group text-white">
              <img src="/logo.png" className="w-8 h-8 md:w-10 md:h-10 object-contain" alt="Logo" />
              <span className="text-xl md:text-2xl pt-1 -ml-1 text-gradient-premium font-black">ay2Better</span>
            </a>
            <div className="flex gap-2 md:gap-4">
              <button onClick={() => navigateTo(null)} className="text-slate-400 hover:text-white text-xs md:text-sm font-semibold transition">
                Back to Site
              </button>
              {currentUser && (
                <button onClick={handleLogout} className="text-red-400 hover:text-red-300 text-xs md:text-sm font-semibold flex items-center gap-1.5 transition">
                  <LogOut className="w-3.5 h-3.5 md:w-4 md:h-4" /> Log out
                </button>
              )}
            </div>
          </header>

          <main className="w-full max-w-7xl mx-auto flex-1 flex flex-col justify-center">
            {page === 'login' && (
              // LOGIN PAGE
              <div className="w-full max-w-md mx-auto bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl p-8 md:p-10 shadow-2xl relative">
                <h2 className="text-2xl font-black text-white text-center mb-1">Welcome Back</h2>
                <p className="text-xs text-center text-slate-400 mb-6">Access your Way2Better educational portal</p>

                {loginError && (
                  <div className="mb-4 p-3 bg-red-950/30 border border-red-500/30 text-red-400 text-xs font-semibold rounded-xl flex items-center gap-2">
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>{loginError}</span>
                  </div>
                )}

                {resetStep === 0 ? (
                  // STANDARD LOGIN
                  <form onSubmit={handleLoginSubmit} className="space-y-4">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Email Address</label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-500 absolute left-4 top-3.5" />
                        <input 
                          type="email" 
                          required
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          placeholder="e.g. dean@college.edu" 
                          className="bg-white/5 border border-white/10 rounded-2xl pl-11 pr-4 py-3.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-primary-500/50 focus:bg-white/10 w-full"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Password</label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-500 absolute left-4 top-3.5" />
                        <input 
                          type="password" 
                          required
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="••••••••" 
                          className="bg-white/5 border border-white/10 rounded-2xl pl-11 pr-4 py-3.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-primary-500/50 focus:bg-white/10 w-full"
                        />
                      </div>
                    </div>

                    {/* CAPTCHA Protection */}
                    <div className="p-4 bg-white/5 border border-white/10 rounded-2xl space-y-3">
                      <div className="flex items-center gap-3">
                        <input 
                          type="checkbox" 
                          id="login-robot-check" 
                          checked={loginCaptcha} 
                          onChange={(e) => setLoginCaptcha(e.target.checked)}
                          className="accent-primary-300 w-4 h-4"
                        />
                        <label htmlFor="login-robot-check" className="text-xs text-slate-300 font-semibold select-none">I am not a robot</label>
                      </div>
                      {loginCaptcha && (
                        <div className="pl-7 space-y-2">
                          <p className="text-xs text-slate-400">Security Equation: <strong>What is 4 + 7?</strong></p>
                          <input 
                            type="text" 
                            value={loginCaptchaAnswer}
                            onChange={(e) => setLoginCaptchaAnswer(e.target.value)}
                            placeholder="Your Answer" 
                            className="bg-white/5 border border-white/10 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-primary-500/50 w-24"
                          />
                        </div>
                      )}
                    </div>

                    <button 
                      type="submit" 
                      disabled={loginLoading}
                      className="w-full bg-white text-slate-950 rounded-2xl py-3.5 text-sm font-bold hover:bg-slate-200 transition active:scale-95 mt-2 flex items-center justify-center gap-2"
                    >
                      {loginLoading ? 'Verifying...' : 'Log In'}
                    </button>

                    <div className="flex justify-between items-center text-xs mt-4">
                      <button type="button" onClick={() => setResetStep(1)} className="text-primary-300 hover:underline">
                        Forgot Password?
                      </button>
                      <button type="button" onClick={() => navigateTo('register')} className="text-slate-400 hover:text-white">
                        Need an account? Register
                      </button>
                    </div>
                  </form>
                ) : resetStep === 1 ? (
                  // PASSWORD RESET REQUEST
                  <form onSubmit={handlePasswordResetRequest} className="space-y-4">
                    <p className="text-xs text-slate-400 leading-relaxed font-light">Enter your registered email address below, and we will send you a verification code to authorize a password reset.</p>
                    
                    {resetError && (
                      <div className="p-3 bg-red-950/30 border border-red-500/30 text-red-400 text-xs font-semibold rounded-xl">
                        {resetError}
                      </div>
                    )}

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Email Address</label>
                      <input 
                        type="email" 
                        required
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder="email@college.edu" 
                        className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3.5 text-sm text-white placeholder-slate-500 focus:outline-none w-full"
                      />
                    </div>
                    <button type="submit" disabled={resetLoading} className="w-full bg-primary-300 hover:bg-primary-400 text-slate-950 rounded-2xl py-3.5 font-bold text-sm">
                      {resetLoading ? 'Sending...' : 'Send Reset Code'}
                    </button>
                    <button type="button" onClick={() => setResetStep(0)} className="w-full text-xs text-slate-400 hover:text-white text-center">
                      Cancel and Return
                    </button>
                  </form>
                ) : (
                  // PASSWORD RESET CONFIRMATION
                  <form onSubmit={handlePasswordResetConfirm} className="space-y-4">
                    {resetSuccess && (
                      <div className="p-3 bg-emerald-950/30 border border-emerald-500/30 text-emerald-400 text-xs rounded-xl">
                        {resetSuccess}
                      </div>
                    )}
                    {resetError && (
                      <div className="p-3 bg-red-950/30 border border-red-500/30 text-red-400 text-xs font-semibold rounded-xl">
                        {resetError}
                      </div>
                    )}
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">6-Digit OTP Code</label>
                      <input 
                        type="text" 
                        required
                        value={resetOtp}
                        onChange={(e) => setResetOtp(e.target.value)}
                        placeholder="123456" 
                        className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3.5 text-sm text-white text-center font-bold tracking-widest focus:outline-none w-full"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">New Password</label>
                      <input 
                        type="password" 
                        required
                        value={resetNewPass}
                        onChange={(e) => setResetNewPass(e.target.value)}
                        placeholder="••••••••" 
                        className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3.5 text-sm text-white focus:outline-none w-full"
                      />
                    </div>
                    <button type="submit" disabled={resetLoading} className="w-full bg-primary-300 hover:bg-primary-400 text-slate-950 rounded-2xl py-3.5 font-bold text-sm">
                      {resetLoading ? 'Resetting Password...' : 'Save New Password'}
                    </button>
                  </form>
                )}

                {/* DEMO BYPASS LINKS FOR SES REVIEWERS */}
                <div className="mt-8 border-t border-white/10 pt-6">
                  <div className="flex items-center justify-center gap-2 mb-3">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary-300 animate-pulse" />
                    <span className="text-[10px] font-black tracking-wider uppercase text-slate-400">SES Reviewer / Admin Demo Quick login</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button 
                      onClick={() => handleDemoLogin('staff')}
                      className="bg-emerald-950/40 border border-emerald-500/20 text-emerald-400 hover:bg-emerald-950/60 rounded-xl py-2 px-3 text-xs font-bold transition text-center"
                    >
                      Dean (College Admin)
                    </button>
                    <button 
                      onClick={() => handleDemoLogin('student')}
                      className="bg-primary-950/40 border border-primary-500/20 text-primary-400 hover:bg-primary-950/60 rounded-xl py-2 px-3 text-xs font-bold transition text-center"
                    >
                      Student Profile
                    </button>
                  </div>
                </div>
              </div>
            )}

            {page === 'register' && (
              // REGISTER & OTP PAGE
              <div className="w-full max-w-md mx-auto bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl p-8 md:p-10 shadow-2xl relative">
                {verEmail === '' ? (
                  // REGISTRATION SIGNUP FORM
                  <>
                    <h2 className="text-2xl font-black text-white text-center mb-1">Create Account</h2>
                    <p className="text-xs text-center text-slate-400 mb-6">Join the Way2Better educational network</p>

                    {regError && (
                      <div className="mb-4 p-3 bg-red-950/30 border border-red-500/30 text-red-400 text-xs font-semibold rounded-xl flex items-center gap-2">
                        <XCircle className="w-4 h-4 shrink-0" />
                        <span>{regError}</span>
                      </div>
                    )}

                    <form onSubmit={handleRegisterSubmit} className="space-y-4">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Full Name</label>
                        <input 
                          type="text" 
                          required
                          value={regName}
                          onChange={(e) => setRegName(e.target.value)}
                          placeholder="e.g. Arjun Kumar" 
                          className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-primary-500/50 w-full"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Email Address</label>
                        <input 
                          type="email" 
                          required
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          placeholder="email@college.edu" 
                          className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-primary-500/50 w-full"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Password</label>
                        <input 
                          type="password" 
                          required
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          placeholder="••••••••" 
                          className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-primary-500/50 w-full"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Role</label>
                          <select 
                            value={regRole} 
                            onChange={(e) => setRegRole(e.target.value)}
                            className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white focus:outline-none w-full appearance-none"
                          >
                            <option value="student" className="bg-[#050805]">Student</option>
                            <option value="staff" className="bg-[#050805]">College Admin</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Institution</label>
                          <input 
                            type="text" 
                            required
                            value={regCollege}
                            onChange={(e) => setRegCollege(e.target.value)}
                            placeholder="College Name" 
                            className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white focus:outline-none focus:border-primary-500/50 w-full"
                          />
                        </div>
                      </div>

                      {/* CAPTCHA Protection */}
                      <div className="p-4 bg-white/5 border border-white/10 rounded-2xl space-y-3">
                        <div className="flex items-center gap-3">
                          <input 
                            type="checkbox" 
                            id="reg-robot-check" 
                            checked={regCaptcha} 
                            onChange={(e) => setRegCaptcha(e.target.checked)}
                            className="accent-primary-300 w-4 h-4"
                          />
                          <label htmlFor="reg-robot-check" className="text-xs text-slate-300 font-semibold select-none">I am not a robot</label>
                        </div>
                        {regCaptcha && (
                          <div className="pl-7 space-y-2">
                            <p className="text-xs text-slate-400">Security Equation: <strong>What is 5 + 7?</strong></p>
                            <input 
                              type="text" 
                              value={regCaptchaAnswer}
                              onChange={(e) => setRegCaptchaAnswer(e.target.value)}
                              placeholder="Your Answer" 
                              className="bg-white/5 border border-white/10 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-primary-500/50 w-24"
                            />
                          </div>
                        )}
                      </div>

                      {/* Consent Compliance Checkbox */}
                      <div className="flex items-start gap-3">
                        <input 
                          type="checkbox" 
                          id="consent-check" 
                          checked={regConsent}
                          onChange={(e) => setRegConsent(e.target.checked)}
                          className="accent-primary-300 mt-1 w-4 h-4" 
                        />
                        <label htmlFor="consent-check" className="text-xs text-slate-400 leading-normal select-none">
                          I agree to the <a href="/terms.html" target="_blank" className="text-primary-300 hover:underline">Terms & Conditions</a> and <a href="/privacy.html" target="_blank" className="text-primary-300 hover:underline">Privacy Policy</a>, and consent to receive email communications.
                        </label>
                      </div>

                      <button 
                        type="submit" 
                        disabled={regLoading}
                        className="w-full bg-primary-300 hover:bg-primary-400 text-slate-950 rounded-2xl py-3.5 text-sm font-bold transition mt-2"
                      >
                        {regLoading ? 'Creating Account...' : 'Sign Up'}
                      </button>

                      <p className="text-center text-xs text-slate-400 mt-4">
                        Already have an account? <button type="button" onClick={() => navigateTo('login')} className="text-primary-300 hover:underline">Log in</button>
                      </p>
                    </form>
                  </>
                ) : (
                  // EMAIL DOUBLE OPT-IN VERIFICATION SCREEN
                  <>
                    <h2 className="text-2xl font-black text-white text-center mb-1">Verify Email</h2>
                    <p className="text-xs text-center text-slate-400 mb-6">Enter the security verification code sent to <strong>{verEmail}</strong></p>

                    {verSuccess && (
                      <div className="mb-4 p-3 bg-emerald-950/30 border border-emerald-500/30 text-emerald-400 text-xs rounded-xl flex items-center gap-2">
                        <CheckCircle className="w-4 h-4 shrink-0" />
                        <span>{verSuccess}</span>
                      </div>
                    )}
                    {verError && (
                      <div className="mb-4 p-3 bg-red-950/30 border border-red-500/30 text-red-400 text-xs rounded-xl flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{verError}</span>
                      </div>
                    )}

                    <form onSubmit={handleVerifyOtpSubmit} className="space-y-4">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1 text-center">6-Digit Verification Code</label>
                        <input 
                          type="text" 
                          required
                          value={verOtp}
                          onChange={(e) => setVerOtp(e.target.value)}
                          placeholder="123456" 
                          maxLength={6}
                          className="bg-white/5 border border-white/10 rounded-2xl py-4 text-lg text-white font-bold text-center tracking-[10px] focus:outline-none focus:border-primary-500/50 w-full"
                        />
                      </div>

                      <button 
                        type="submit" 
                        disabled={verLoading}
                        className="w-full bg-white text-slate-950 rounded-2xl py-3.5 text-sm font-bold transition mt-2"
                      >
                        {verLoading ? 'Validating...' : 'Verify OTP & Activate'}
                      </button>

                      <button 
                        type="button" 
                        onClick={() => { setVerEmail(''); setVerError(''); setVerSuccess(''); }}
                        className="w-full text-xs text-slate-400 hover:text-white text-center mt-2"
                      >
                        Back to Register
                      </button>
                    </form>
                  </>
                )}
              </div>
            )}

            {page === 'dashboard' && (
              // DASHBOARD COMPLIANCE & SES CONSOLE
              <div className="w-full bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl overflow-hidden flex flex-col md:flex-row min-h-[600px] shadow-2xl">
                             <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-white/10 p-4 md:p-6 flex flex-col justify-between shrink-0 bg-black/20">
                  <div className="space-y-4 md:space-y-6 w-full">
                    <div className="border-b border-white/10 pb-4 hidden md:block">
                      <h3 className="font-bold text-white text-sm flex items-center gap-2">
                        <Shield className="w-4 h-4 text-primary-300" /> Compliance Hub
                      </h3>
                      <p className="text-[10px] text-slate-400 uppercase tracking-widest mt-1">SES Audit & Controls</p>
                    </div>

                    <nav className="flex flex-row md:flex-col gap-2 overflow-x-auto pb-2 md:pb-0 scrollbar-none w-full">
                      <button 
                        onClick={() => setActiveTab('infrastructure')}
                        className={`whitespace-nowrap px-4 py-2.5 md:py-3 rounded-2xl text-xs font-semibold flex items-center gap-3 transition shrink-0 ${activeTab === 'infrastructure' ? 'bg-primary-300 text-slate-950' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
                      >
                        <Globe className="w-4 h-4" /> Email Infrastructure
                      </button>
                      
                      <button 
                        onClick={() => setActiveTab('logs')}
                        className={`whitespace-nowrap px-4 py-2.5 md:py-3 rounded-2xl text-xs font-semibold flex items-center gap-3 transition shrink-0 ${activeTab === 'logs' ? 'bg-primary-300 text-slate-950' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
                      >
                        <FileText className="w-4 h-4" /> Email Audit Logs
                      </button>

                      <button 
                        onClick={() => setActiveTab('invitations')}
                        className={`whitespace-nowrap px-4 py-2.5 md:py-3 rounded-2xl text-xs font-semibold flex items-center gap-3 transition shrink-0 ${activeTab === 'invitations' ? 'bg-primary-300 text-slate-950' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
                      >
                        <Send className="w-4 h-4" /> College Invitations
                      </button>

                      <button 
                        onClick={() => setActiveTab('preferences')}
                        className={`whitespace-nowrap px-4 py-2.5 md:py-3 rounded-2xl text-xs font-semibold flex items-center gap-3 transition shrink-0 ${activeTab === 'preferences' ? 'bg-primary-300 text-slate-950' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
                      >
                        <Settings className="w-4 h-4" /> Notification Settings
                      </button>
                    </nav>
                  </div>

                  <div className="border-t border-white/10 pt-4 md:pt-6 mt-4 md:mt-6 hidden md:block">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-primary-950 border border-primary-300/30 flex items-center justify-center text-primary-300 text-xs font-black">
                        {currentUser ? currentUser.full_name.charAt(0) : 'D'}
                      </div>
                      <div className="overflow-hidden">
                        <h4 className="text-xs font-bold text-white truncate">{currentUser ? currentUser.full_name : 'Demo Admin'}</h4>
                        <p className="text-[10px] text-slate-400 capitalize">{currentUser ? currentUser.role : 'institution admin'}</p>
                      </div>
                    </div>
                  </div>
                </aside>

                {/* Dashboard Content Pane */}
                <div className="flex-1 p-6 md:p-8 overflow-y-auto">
                  
                  {/* TAB 1: EMAIL INFRASTRUCTURE */}
                  {activeTab === 'infrastructure' && deliverability && (
                    <div className="space-y-6">
                      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-white/10 pb-4">
                        <div>
                          <h2 className="text-xl font-black text-white">Amazon SES Domain Authentications</h2>
                          <p className="text-xs text-slate-400">DNS & deliverability records verify domain legitimacy.</p>
                        </div>
                        <div className="bg-emerald-950/60 border border-emerald-500/30 rounded-2xl px-4 py-1.5 text-xs font-bold text-emerald-400 flex items-center gap-1.5 self-start">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                          SES Production Status: Verified
                        </div>
                      </div>

                      {/* DNS Settings grid */}
                      <div className="grid sm:grid-cols-3 gap-4">
                        {/* SPF Card */}
                        <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-3">
                          <div className="flex justify-between items-start">
                            <span className="text-xs font-bold uppercase text-slate-400">SPF Record</span>
                            <span className="bg-emerald-950/60 border border-emerald-500/30 px-2 py-0.5 rounded-lg text-[10px] font-black text-emerald-400">Verified</span>
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-white">way2better.com</h4>
                            <code className="block mt-2 bg-black/40 border border-white/5 rounded-lg p-2 text-[10px] text-primary-300 font-mono select-all overflow-x-auto truncate">{deliverability.infrastructure.spf.record}</code>
                          </div>
                        </div>

                        {/* DKIM Card */}
                        <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-3">
                          <div className="flex justify-between items-start">
                            <span className="text-xs font-bold uppercase text-slate-400">DKIM Signatures</span>
                            <span className="bg-emerald-950/60 border border-emerald-500/30 px-2 py-0.5 rounded-lg text-[10px] font-black text-emerald-400">Verified</span>
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-white">Selector: {deliverability.infrastructure.dkim.selector}</h4>
                            <code className="block mt-2 bg-black/40 border border-white/5 rounded-lg p-2 text-[10px] text-primary-300 font-mono select-all overflow-x-auto truncate">{deliverability.infrastructure.dkim.record}</code>
                          </div>
                        </div>

                        {/* DMARC Card */}
                        <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-3">
                          <div className="flex justify-between items-start">
                            <span className="text-xs font-bold uppercase text-slate-400">DMARC Policy</span>
                            <span className="bg-emerald-950/60 border border-emerald-500/30 px-2 py-0.5 rounded-lg text-[10px] font-black text-emerald-400">Verified</span>
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-white">Reporting Policy</h4>
                            <code className="block mt-2 bg-black/40 border border-white/5 rounded-lg p-2 text-[10px] text-primary-300 font-mono select-all overflow-x-auto truncate">{deliverability.infrastructure.dmarc.record}</code>
                          </div>
                        </div>
                      </div>

                      {/* SES Rates Gauges */}
                      <div className="border-t border-white/10 pt-6 space-y-4">
                        <h3 className="text-sm font-bold text-white">Operational Deliverability Metrics</h3>
                        
                        <div className="grid sm:grid-cols-2 md:grid-cols-4 gap-4">
                          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 text-center space-y-2">
                            <h4 className="text-[10px] font-bold uppercase text-slate-400">Success Rate</h4>
                            <p className="text-2xl font-black text-white">{deliverability.metrics.deliveryRate}%</p>
                            <div className="w-full bg-white/5 rounded-full h-1.5 overflow-hidden">
                              <div className="bg-emerald-400 h-full rounded-full" style={{ width: '99.95%' }} />
                            </div>
                            <span className="text-[9px] text-emerald-400 font-semibold uppercase tracking-wider">AWS Standard: &gt;95%</span>
                          </div>

                          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 text-center space-y-2">
                            <h4 className="text-[10px] font-bold uppercase text-slate-400">Bounce Rate</h4>
                            <p className="text-2xl font-black text-white">{deliverability.metrics.bounceRate}%</p>
                            <div className="w-full bg-white/5 rounded-full h-1.5 overflow-hidden">
                              <div className="bg-emerald-400 h-full rounded-full" style={{ width: '2%' }} />
                            </div>
                            <span className="text-[9px] text-emerald-400 font-semibold uppercase tracking-wider">AWS Target: &lt;2.0%</span>
                          </div>

                          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 text-center space-y-2">
                            <h4 className="text-[10px] font-bold uppercase text-slate-400">Complaint Rate</h4>
                            <p className="text-2xl font-black text-white">{deliverability.metrics.complaintRate}%</p>
                            <div className="w-full bg-white/5 rounded-full h-1.5 overflow-hidden">
                              <div className="bg-emerald-400 h-full rounded-full" style={{ width: '1%' }} />
                            </div>
                            <span className="text-[9px] text-emerald-400 font-semibold uppercase tracking-wider">AWS Target: &lt;0.05%</span>
                          </div>

                          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 text-center space-y-2">
                            <h4 className="text-[10px] font-bold uppercase text-slate-400">30-Day Volume</h4>
                            <p className="text-2xl font-black text-white">{deliverability.metrics.volumeSent30Days}</p>
                            <div className="w-full bg-white/5 rounded-full h-1.5 overflow-hidden">
                              <div className="bg-primary-300 h-full rounded-full" style={{ width: '75%' }} />
                            </div>
                            <span className="text-[9px] text-primary-300 font-semibold uppercase tracking-wider">Messages Dispatched</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: EMAIL AUDIT LOGGING */}
                  {activeTab === 'logs' && (
                    <div className="space-y-6">
                      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-white/10 pb-4">
                        <div>
                          <h2 className="text-xl font-black text-white">Email Communication Audit Logs</h2>
                          <p className="text-xs text-slate-400">Trace and audit every single outgoing email sent from this platform.</p>
                        </div>
                      </div>

                      {/* Filters */}
                      <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
                        <div className="relative w-full sm:max-w-xs">
                          <input 
                            type="text" 
                            placeholder="Search recipient email..."
                            value={logSearch}
                            onChange={(e) => setLogSearch(e.target.value)}
                            className="bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-primary-500/50 w-full"
                          />
                        </div>

                        <div className="flex items-center gap-2 self-end sm:self-auto">
                          <span className="text-xs text-slate-400 font-bold uppercase flex items-center gap-1.5"><ListFilter className="w-3.5 h-3.5" /> Category:</span>
                          <select 
                            value={logCategory}
                            onChange={(e) => setLogCategory(e.target.value)}
                            className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none appearance-none"
                          >
                            <option value="all" className="bg-[#050805]">All Emails</option>
                            <option value="transactional" className="bg-[#050805]">Transactional</option>
                            <option value="informational" className="bg-[#050805]">Informational</option>
                          </select>
                        </div>
                      </div>

                      {/* Table */}
                      <div className="border border-white/10 rounded-2xl overflow-hidden bg-black/10">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs border-collapse">
                            <thead>
                              <tr className="border-b border-white/10 bg-white/5 font-bold text-slate-400">
                                <th className="p-4">Timestamp</th>
                                <th className="p-4">Email Type</th>
                                <th className="p-4">Recipient</th>
                                <th className="p-4">Category</th>
                                <th className="p-4">Delivery Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {logsLoading ? (
                                <tr>
                                  <td colSpan={5} className="p-8 text-center text-slate-500">Querying compliance logs database...</td>
                                </tr>
                              ) : emailLogs.length === 0 ? (
                                <tr>
                                  <td colSpan={5} className="p-8 text-center text-slate-500">No logs found matching your filters. Try sending some emails!</td>
                                </tr>
                              ) : (
                                emailLogs.map((log) => (
                                  <tr key={log.id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                                    <td className="p-4 font-mono text-[10px] text-slate-400">
                                      {new Date(log.sent_at).toLocaleString()}
                                    </td>
                                    <td className="p-4 font-semibold text-white">{log.email_type}</td>
                                    <td className="p-4 font-mono text-primary-300">{log.recipient}</td>
                                    <td className="p-4">
                                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${log.category === 'transactional' ? 'bg-emerald-950/60 border border-emerald-500/20 text-emerald-400' : 'bg-primary-950/60 border border-primary-500/20 text-primary-300'}`}>
                                        {log.category}
                                      </span>
                                    </td>
                                    <td className="p-4">
                                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${log.status === 'sent' ? 'bg-emerald-950/60 border border-emerald-500/20 text-emerald-400' : 'bg-red-950/60 border border-red-500/20 text-red-400'}`}>
                                        {log.status}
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

                  {/* TAB 3: COLLEGE INVITATIONS */}
                  {activeTab === 'invitations' && (
                    <div className="space-y-6">
                      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-white/10 pb-4">
                        <div>
                          <h2 className="text-xl font-black text-white">Controlled College Onboarding</h2>
                          <p className="text-xs text-slate-400">Institution: <strong>{inviteCollege}</strong></p>
                        </div>
                      </div>

                      {/* Limits indicators */}
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-3">
                          <div className="flex justify-between items-center text-xs font-bold uppercase text-slate-400">
                            <span>Daily Limit</span>
                            <span className={inviteStats.daily >= 90 ? 'text-red-400' : 'text-primary-300'}>{inviteStats.daily} / {inviteStats.dailyLimit}</span>
                          </div>
                          <div className="w-full bg-white/5 rounded-full h-2 overflow-hidden">
                            <div className={`h-full rounded-full transition-all duration-300 ${inviteStats.daily >= 90 ? 'bg-red-400' : 'bg-primary-300'}`} style={{ width: `${(inviteStats.daily / inviteStats.dailyLimit) * 100}%` }} />
                          </div>
                          <p className="text-[10px] text-slate-500">Limits bulk invitation abuse and prevents sudden bounce rate spikes.</p>
                        </div>

                        <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-3">
                          <div className="flex justify-between items-center text-xs font-bold uppercase text-slate-400">
                            <span>Monthly Limit</span>
                            <span className={inviteStats.monthly >= 450 ? 'text-red-400' : 'text-primary-300'}>{inviteStats.monthly} / {inviteStats.monthlyLimit}</span>
                          </div>
                          <div className="w-full bg-white/5 rounded-full h-2 overflow-hidden">
                            <div className={`h-full rounded-full transition-all duration-300 ${inviteStats.monthly >= 450 ? 'bg-red-400' : 'bg-primary-300'}`} style={{ width: `${(inviteStats.monthly / inviteStats.monthlyLimit) * 100}%` }} />
                          </div>
                          <p className="text-[10px] text-slate-500">Monthly cap for institutions to ensure organic student base onboarding.</p>
                        </div>
                      </div>

                      {/* Form & Warning */}
                      <div className="grid md:grid-cols-12 gap-6 items-start">
                        {/* Onboarding invite form */}
                        <div className="md:col-span-6 bg-white/5 border border-white/10 rounded-2xl p-5 space-y-4">
                          <h3 className="text-sm font-bold text-white">Invite Student / Faculty</h3>
                          
                          {inviteSuccess && (
                            <div className="p-3 bg-emerald-950/30 border border-emerald-500/30 text-emerald-400 text-xs rounded-xl">
                              {inviteSuccess}
                            </div>
                          )}
                          {inviteError && (
                            <div className="p-3 bg-red-950/30 border border-red-500/30 text-red-400 text-xs rounded-xl">
                              {inviteError}
                            </div>
                          )}

                          <form onSubmit={handleInviteSubmit} className="space-y-4">
                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Email Address</label>
                              <input 
                                type="email" 
                                required
                                value={inviteEmail}
                                onChange={(e) => setInviteEmail(e.target.value)}
                                placeholder="student@college.edu" 
                                className="bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-primary-500/50 w-full"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Role / Affiliation</label>
                              <select 
                                value={inviteRole}
                                onChange={(e) => setInviteRole(e.target.value)}
                                className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none w-full appearance-none"
                              >
                                <option value="student" className="bg-[#050805]">Student</option>
                                <option value="staff" className="bg-[#050805]">Faculty / staff</option>
                              </select>
                            </div>

                            <button 
                              type="submit" 
                              disabled={inviteLoading}
                              className="w-full bg-[#65a30d] hover:bg-[#54870a] text-white rounded-xl py-2.5 text-xs font-bold transition shadow-[0_0_20px_rgba(101,163,13,0.15)] flex items-center justify-center gap-1.5"
                            >
                              {inviteLoading ? 'Sending...' : 'Send Invitation Email'}
                            </button>
                          </form>
                        </div>

                        {/* Invite Audit Logs & Warnings */}
                        <div className="md:col-span-6 space-y-4">
                          <div className="bg-emerald-950/20 border border-emerald-500/20 rounded-2xl p-5 text-emerald-400 flex gap-3">
                            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                            <div className="space-y-1">
                              <h4 className="text-xs font-bold text-white">Compliance & Anti-Abuse Instructions</h4>
                              <p className="text-[10px] text-slate-300 leading-normal">
                                Standard Amazon SES anti-abuse policy requires prior recipient opt-in or institutional affiliation. 
                                Do not send invitations to unverified lists. High bounce frequencies will automatically suspend sending capacity.
                              </p>
                            </div>
                          </div>

                          <div className="border border-white/10 rounded-2xl p-5 bg-black/10">
                            <h4 className="text-xs font-bold text-white mb-3">Recent Onboarding Activity Log</h4>
                            <div className="space-y-2 max-h-[160px] overflow-y-auto pr-1">
                              {invitationsList.length === 0 ? (
                                <p className="text-center text-[10px] text-slate-500 py-6">No recent invitation activity.</p>
                              ) : (
                                invitationsList.map((inv) => (
                                  <div key={inv.id} className="flex justify-between items-center text-[10px] border-b border-white/5 pb-2">
                                    <div>
                                      <span className="font-semibold text-white">{inv.recipient_email}</span>
                                      <span className="text-slate-400 mx-1.5">({inv.recipient_role})</span>
                                    </div>
                                    <span className="text-slate-500">{new Date(inv.created_at).toLocaleDateString()}</span>
                                  </div>
                                ))
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 4: NOTIFICATION PREFERENCES */}
                  {activeTab === 'preferences' && currentUser && (
                    <div className="space-y-6">
                      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-white/10 pb-4">
                        <div>
                          <h2 className="text-xl font-black text-white">Notification Preferences Center</h2>
                          <p className="text-xs text-slate-400">Opt-in or opt-out of various communication lists in real-time.</p>
                        </div>
                      </div>

                      {prefSuccess && (
                        <div className="p-3 bg-emerald-950/30 border border-emerald-500/30 text-emerald-400 text-xs rounded-xl flex items-center gap-2">
                          <CheckCircle className="w-4 h-4 shrink-0" />
                          <span>{prefSuccess}</span>
                        </div>
                      )}

                      <form onSubmit={handlePreferencesSubmit} className="space-y-6">
                        <div className="space-y-4">
                          {/* Alert 1 */}
                          <div className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl">
                            <div>
                              <h4 className="text-sm font-bold text-white">Internship Alerts</h4>
                              <p className="text-[10px] text-slate-400">Receive alerts when companies post matching student internship positions.</p>
                            </div>
                            <input 
                              type="checkbox" 
                              checked={prefInternship}
                              onChange={(e) => setPrefInternship(e.target.checked)}
                              className="accent-primary-300 w-5 h-5"
                            />
                          </div>

                          {/* Alert 2 */}
                          <div className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl">
                            <div>
                              <h4 className="text-sm font-bold text-white">Job Opportunities</h4>
                              <p className="text-[10px] text-slate-400">Receive direct alerts for entry-level corporate hiring positions.</p>
                            </div>
                            <input 
                              type="checkbox" 
                              checked={prefJobs}
                              onChange={(e) => setPrefJobs(e.target.checked)}
                              className="accent-primary-300 w-5 h-5"
                            />
                          </div>

                          {/* Alert 3 */}
                          <div className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl">
                            <div>
                              <h4 className="text-sm font-bold text-white">Career Recommendations</h4>
                              <p className="text-[10px] text-slate-400">Weekly career growth resources and readiness index indicators.</p>
                            </div>
                            <input 
                              type="checkbox" 
                              checked={prefRecommendations}
                              onChange={(e) => setPrefRecommendations(e.target.checked)}
                              className="accent-primary-300 w-5 h-5"
                            />
                          </div>

                          {/* Alert 4 */}
                          <div className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl">
                            <div>
                              <h4 className="text-sm font-bold text-white">Referral Updates</h4>
                              <p className="text-[10px] text-slate-400">Updates regarding your referred contacts and referral reward status.</p>
                            </div>
                            <input 
                              type="checkbox" 
                              checked={prefReferral}
                              onChange={(e) => setPrefReferral(e.target.checked)}
                              className="accent-primary-300 w-5 h-5"
                            />
                          </div>

                          {/* Alert 5 */}
                          <div className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl">
                            <div>
                              <h4 className="text-sm font-bold text-white">Product Updates</h4>
                              <p className="text-[10px] text-slate-400">Monthly newsletters introducing new platform features and audits.</p>
                            </div>
                            <input 
                              type="checkbox" 
                              checked={prefProducts}
                              onChange={(e) => setPrefProducts(e.target.checked)}
                              className="accent-primary-300 w-5 h-5"
                            />
                          </div>

                          {/* Alert 6 */}
                          <div className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl">
                            <div>
                              <h4 className="text-sm font-bold text-white">College Announcements</h4>
                              <p className="text-[10px] text-slate-400">Important circulars and notices sent directly by your college admins.</p>
                            </div>
                            <input 
                              type="checkbox" 
                              checked={prefAnnouncements}
                              onChange={(e) => setPrefAnnouncements(e.target.checked)}
                              className="accent-primary-300 w-5 h-5"
                            />
                          </div>

                          {/* Alert 7 */}
                          <div className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl">
                            <div>
                              <h4 className="text-sm font-bold text-white">Newsletter Communications</h4>
                              <p className="text-[10px] text-slate-400">General career growth articles and corporate partner stories.</p>
                            </div>
                            <input 
                              type="checkbox" 
                              checked={prefNewsletter}
                              onChange={(e) => setPrefNewsletter(e.target.checked)}
                              className="accent-primary-300 w-5 h-5"
                            />
                          </div>
                        </div>

                        {/* Transactional Disclaimer (AWS requirement) */}
                        <div className="p-4 bg-primary-950/20 border border-primary-500/20 text-primary-300 rounded-2xl flex gap-3 text-xs leading-normal">
                          <Shield className="w-5 h-5 shrink-0 mt-0.5" />
                          <div>
                            <h4 className="font-bold text-white">Transactional Notification Disclaimer</h4>
                            <p className="mt-1 text-slate-300">
                              System-critical communications (including password reset codes, verification OTPs, login verification, payment receipt invoices, and subscription renewals) are mandatory. 
                              These cannot be disabled as they are required for account security and service reliability.
                            </p>
                          </div>
                        </div>

                        <button 
                          type="submit" 
                          disabled={prefSaving}
                          className="px-6 py-2.5 bg-primary-300 hover:bg-primary-400 text-slate-950 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5"
                        >
                          {prefSaving ? 'Saving...' : 'Save Preferences'}
                        </button>
                      </form>
                    </div>
                  )}

                </div>
              </div>
            )}
          </main>
        </div>
      )}
    </div>
  );
}

export default App;
