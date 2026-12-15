import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  GraduationCap,
  Mail,
  ShieldCheck,
  Users,
  Briefcase,
  AlertCircle,
  Loader2,
  Home,
  Compass,
  Eye,
  EyeOff,
  Award,
  UserCheck,
  Sparkles,
  ChevronDown,
  KeyRound,
  RefreshCw,
  ShieldAlert
} from 'lucide-react';
import { Header } from '../components/Header';
import { Footer } from '../components/Footer';
import { fetchFormSecurityConfig, loadTurnstileScript } from '../utils/formSecurity';

const CLIENT_DISPOSABLE_DOMAINS = new Set([
  '10minutemail.com',
  '10minutemail.net',
  '10minmail.com',
  '20minutemail.com',
  'burnermail.io',
  'discard.email',
  'dispostable.com',
  'dropmail.me',
  'emailondeck.com',
  'fakeinbox.com',
  'getairmail.com',
  'getnada.com',
  'grr.la',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'harakirimail.com',
  'mail.tm',
  'maildrop.cc',
  'mailinator.com',
  'mailinator.net',
  'mailnesia.com',
  'mailsac.com',
  'mintemail.com',
  'moakt.com',
  'mohmal.com',
  'mytemp.email',
  'nada.email',
  'sharklasers.com',
  'spam4.me',
  'spamgourmet.com',
  'temp-mail.io',
  'temp-mail.org',
  'tempail.com',
  'tempmail.com',
  'tempmail.net',
  'tempmailo.com',
  'throwaway.email',
  'trashmail.com',
  'trashmail.net',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net'
]);

const EMAIL_FORMAT_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

function isClientDisposableEmail(email: string): boolean {
  const clean = email.trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx === -1) return false;
  const domain = clean.slice(atIdx + 1);
  const parts = domain.split('.');
  for (let i = 0; i <= parts.length - 2; i++) {
    if (CLIENT_DISPOSABLE_DOMAINS.has(parts.slice(i).join('.'))) return true;
  }
  return false;
}

function getOrCreateClientSessionId(): string {
  if (typeof window === 'undefined') return 'ssr-session';
  try {
    const key = 'w2b_trial_otp_session_id';
    let existing = window.sessionStorage.getItem(key);
    if (!existing) {
      existing =
        typeof window.crypto?.randomUUID === 'function'
          ? window.crypto.randomUUID()
          : `sess_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
      window.sessionStorage.setItem(key, existing);
    }
    return existing;
  } catch {
    return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

type UserCategory =
  | 'student'
  | 'fresh_graduate'
  | 'working_professional'
  | 'faculty'
  | 'college_admin'
  | 'placement_officer'
  | 'corporate_recruiter'
  | 'other';

interface SubmittedRequest {
  id: string;
  fullName: string;
  email: string;
  roleLabel: string;
  institution: string;
  createdAt: string;
}

const USER_CATEGORIES: { id: UserCategory; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'student', label: 'Student', icon: GraduationCap },
  { id: 'fresh_graduate', label: 'Fresh Graduate', icon: Award },
  { id: 'working_professional', label: 'Working Professional', icon: Briefcase },
  { id: 'faculty', label: 'Faculty Member', icon: Users },
  { id: 'college_admin', label: 'College Administrator', icon: Building2 },
  { id: 'placement_officer', label: 'Placement Officer', icon: UserCheck },
  { id: 'corporate_recruiter', label: 'Corporate Recruiter', icon: Briefcase },
  { id: 'other', label: 'Other', icon: Sparkles }
];

const PLATFORM_INTEREST_OPTIONS = [
  'AI-powered academic learning',
  'Career discovery',
  'Personalized 90-day career roadmaps',
  'Skill development',
  'AI mock interviews',
  'Job and placement preparation',
  'Student performance analytics',
  'Institutional management',
  'Recruitment solutions',
  'Other'
];

const STEPS = [
  { id: 1, title: 'Basic Info' },
  { id: 2, title: 'Profile Details' },
  { id: 3, title: 'Interests' },
  { id: 4, title: 'Consent & Submit' }
];

export function AccessRequestPage() {
  const urlParams = useMemo(() => {
    if (typeof window === 'undefined') return new URLSearchParams();
    return new URLSearchParams(window.location.search);
  }, []);

  const entrySource = urlParams.get('source') || urlParams.get('ref') || 'website';
  const initialCat: UserCategory =
    entrySource === 'college-admin-login' || entrySource === 'institution' ? 'college_admin' : 'student';

  const [step, setStep] = useState(1);

  // Step 1 – Basic Information
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [phone, setPhone] = useState('');
  const [userCategory, setUserCategory] = useState<UserCategory>(initialCat);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);

  // Step 2 – Dynamic Academic / Professional Information
  const [institution, setInstitution] = useState('');
  const [degree, setDegree] = useState('');
  const [department, setDepartment] = useState('');
  const [academicYear, setAcademicYear] = useState('');
  const [graduationYear, setGraduationYear] = useState('');
  const [careerDomain, setCareerDomain] = useState('');
  const [targetJobRole, setTargetJobRole] = useState('');
  const [organization, setOrganization] = useState('');
  const [currentJobRole, setCurrentJobRole] = useState('');
  const [experienceRange, setExperienceRange] = useState('');
  const [institutionalEmail, setInstitutionalEmail] = useState('');
  const [institutionLocation, setInstitutionLocation] = useState('');
  const [industry, setIndustry] = useState('');
  const [recruitmentInterests, setRecruitmentInterests] = useState('');

  // Step 3 – Platform Interests & Preferences (Optional)
  const [platformInterests, setPlatformInterests] = useState<string[]>([]);
  const [discoverySource, setDiscoverySource] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState('English');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [additionalRequirements, setAdditionalRequirements] = useState('');

  // Step 4 – Consent & Submission (Marketing & Newsletter strictly unchecked by default!)
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [newsletterOptIn, setNewsletterOptIn] = useState(false);

  // Email OTP Verification state
  const sessionId = useMemo(() => getOrCreateClientSessionId(), []);
  const formLoadedAtRef = useRef<number>(Date.now());
  const otpInputRef = useRef<HTMLInputElement | null>(null);
  const [honeypot, setHoneypot] = useState('');
  const [otpChallengeId, setOtpChallengeId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [emailVerified, setEmailVerified] = useState(false);
  const [verifiedEmailAddress, setVerifiedEmailAddress] = useState('');
  const [verificationToken, setVerificationToken] = useState('');
  const [otpStatusMessage, setOtpStatusMessage] = useState('');
  const [otpErrorMessage, setOtpErrorMessage] = useState('');

  // Adaptive CAPTCHA & Cloudflare Turnstile state
  const [captchaPrompt, setCaptchaPrompt] = useState<{ question: string; challengeToken: string } | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [formSessionToken, setFormSessionToken] = useState('');
  const [turnstileEnabled, setTurnstileEnabled] = useState(false);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

  const resetTurnstileWidget = () => {
    setTurnstileToken('');
    if (window.turnstile && turnstileWidgetIdRef.current) {
      try {
        window.turnstile.reset(turnstileWidgetIdRef.current);
      } catch {
        // Ignore reset errors if widget was unmounted
      }
    }
  };

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [submitted, setSubmitted] = useState<SubmittedRequest | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    document.title = 'Free Trial & Platform Access Request | Way2Better';
    let active = true;
    fetchFormSecurityConfig('access_request', sessionId).then((cfg) => {
      if (!active) return;
      if (cfg.formSessionToken) setFormSessionToken(cfg.formSessionToken);
      if (cfg.turnstileEnabled && cfg.turnstileSiteKey) {
        setTurnstileSiteKey(cfg.turnstileSiteKey);
        setTurnstileEnabled(true);
      }
    });
    return () => { active = false; };
  }, [sessionId]);

  // Mount Cloudflare Turnstile widget strictly after the container ref is in the DOM
  useEffect(() => {
    if (!turnstileEnabled || !turnstileSiteKey) return;
    let active = true;
    loadTurnstileScript().then((ok) => {
      if (!active || !ok || !window.turnstile || !turnstileRef.current || turnstileWidgetIdRef.current) return;
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: turnstileSiteKey,
        theme: 'light',
        action: 'access_request',
        callback: (tok) => setTurnstileToken(tok),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken('')
      });
    });
    return () => {
      active = false;
      if (window.turnstile && turnstileWidgetIdRef.current) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // Ignore cleanup errors
        }
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [turnstileEnabled, turnstileSiteKey]);

  // Resend OTP 60-second countdown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const normalizedEmail = email.trim().toLowerCase();
  const isEmailFormatValid = EMAIL_FORMAT_REGEX.test(normalizedEmail);
  const isDisposableDomain = isEmailFormatValid && isClientDisposableEmail(normalizedEmail);
  const isEmailCurrentlyVerified =
    emailVerified && Boolean(verificationToken) && verifiedEmailAddress === normalizedEmail;

  const handleEmailChange = (nextVal: string) => {
    const nextNormalized = nextVal.trim().toLowerCase();
    setEmail(nextVal);
    setOtpErrorMessage('');
    if (errorMessage) setErrorMessage('');

    // Immediately invalidate prior verification or pending OTP if email changes
    if (emailVerified && nextNormalized !== verifiedEmailAddress) {
      setEmailVerified(false);
      setVerifiedEmailAddress('');
      setVerificationToken('');
      setOtpSent(false);
      setOtpCode('');
      setOtpChallengeId('');
      setResendCooldown(0);
      setOtpStatusMessage('Email address changed. Please verify your new email address with a new OTP.');
    } else if (otpSent && nextNormalized !== verifiedEmailAddress && !emailVerified) {
      setOtpSent(false);
      setOtpCode('');
      setOtpChallengeId('');
      setOtpStatusMessage('');
    }
  };

  const handleSendOrResendOtp = async (isResend = false) => {
    setOtpErrorMessage('');
    setErrorMessage('');

    if (!normalizedEmail || !isEmailFormatValid) {
      setOtpErrorMessage('Please enter a valid email address.');
      return;
    }
    if (isDisposableDomain) {
      setOtpErrorMessage(
        'Temporary or disposable email addresses are not allowed. Please use a valid personal, institutional, or work email address.'
      );
      return;
    }

    setSendingOtp(true);
    try {
      const endpoint = isResend ? '/api/email-otp/resend' : '/api/email-otp/send';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-W2B-Session': sessionId
        },
        body: JSON.stringify({
          action: isResend ? 'resend' : 'send',
          email: normalizedEmail,
          fullName: fullName.trim() || undefined,
          sessionId,
          formType: 'access_request',
          formSessionToken,
          turnstileToken: turnstileToken || undefined,
          website_hp: honeypot,
          captchaToken: captchaPrompt?.challengeToken || undefined,
          captchaAnswer: captchaPrompt ? captchaAnswer.trim() : undefined
        })
      });

      const data = await response.json();
      // Reset single-use Turnstile widget so a fresh token is ready for final form submission (or retry)
      resetTurnstileWidget();

      if (response.status === 428 && data.captchaRequired && data.captcha) {
        setCaptchaPrompt({
          question: data.captcha.question,
          challengeToken: data.captcha.challengeToken
        });
        setCaptchaAnswer('');
        setOtpErrorMessage(data.message || 'Please complete the security check below to continue.');
        return;
      }

      if (!response.ok || !data.success) {
        if (typeof data.retryAfter === 'number' && data.retryAfter > 0 && data.code === 'RESEND_COOLDOWN') {
          setResendCooldown(data.retryAfter);
        }
        setOtpErrorMessage(data.message || 'Unable to send verification code. Please try again.');
        return;
      }

      setCaptchaPrompt(null);
      setCaptchaAnswer('');
      setOtpChallengeId(data.challengeId || '');
      setOtpSent(true);
      setOtpCode('');
      setEmailVerified(false);
      setVerifiedEmailAddress(normalizedEmail);
      setVerificationToken('');
      setResendCooldown(Number(data.resendCooldownSeconds) || 60);
      setOtpStatusMessage('Verification code sent to your email. Please check your inbox or spam folder.');
      window.setTimeout(() => otpInputRef.current?.focus(), 60);
    } catch {
      setOtpErrorMessage('Network error while sending verification code. Please check your connection and try again.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    setOtpErrorMessage('');
    setErrorMessage('');
    const cleanCode = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setOtpErrorMessage('Please enter the 6-digit verification code sent to your email.');
      return;
    }

    setVerifyingOtp(true);
    try {
      const response = await fetch('/api/email-otp/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-W2B-Session': sessionId
        },
        body: JSON.stringify({
          action: 'verify',
          email: normalizedEmail,
          otp: cleanCode,
          challengeId: otpChallengeId,
          sessionId
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success || !data.verificationToken) {
        setOtpErrorMessage(data.message || 'Incorrect verification code. Please try again.');
        return;
      }

      setEmailVerified(true);
      setVerifiedEmailAddress(normalizedEmail);
      setVerificationToken(data.verificationToken);
      setOtpSent(false);
      setOtpCode('');
      setOtpErrorMessage('');
      setOtpStatusMessage('Email verified successfully.');
    } catch {
      setOtpErrorMessage('Network error verifying your code. Please try again.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const toggleInterest = (item: string) => {
    setPlatformInterests((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const validateStep = (targetStep: number): boolean => {
    setErrorMessage('');
    if (targetStep === 1) {
      if (!fullName.trim() || fullName.trim().length < 2) {
        setErrorMessage('Please enter your full name.');
        return false;
      }
      if (!email.trim() || !EMAIL_FORMAT_REGEX.test(email.trim())) {
        setErrorMessage('Please enter a valid email address.');
        return false;
      }
      if (isClientDisposableEmail(email)) {
        setErrorMessage('Temporary or disposable email addresses are not allowed. Please use a valid personal, institutional, or work email address.');
        return false;
      }
      if (!isEmailCurrentlyVerified) {
        setErrorMessage('Please verify your email address before submitting.');
        return false;
      }
      const phoneDigits = phone.replace(/\D/g, '');
      if (!phoneDigits || phoneDigits.length < 7) {
        setErrorMessage('Please enter a valid mobile number.');
        return false;
      }
      if (password && password.length < 8) {
        setErrorMessage('Password must be at least 8 characters long.');
        return false;
      }
      if (password && password !== confirmPassword) {
        setErrorMessage('Passwords do not match.');
        return false;
      }
    }
    if (targetStep === 2) {
      const isStudentLike = userCategory === 'student' || userCategory === 'fresh_graduate';
      const isInstLike = userCategory === 'faculty' || userCategory === 'college_admin' || userCategory === 'placement_officer';
      if ((isStudentLike || isInstLike) && !institution.trim()) {
        setErrorMessage('Please enter your college, university, or institution name.');
        return false;
      }
      if (userCategory === 'corporate_recruiter' && !organization.trim()) {
        setErrorMessage('Please enter your company name.');
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (validateStep(step)) {
      setStep((s) => Math.min(4, s + 1));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    if (!isEmailCurrentlyVerified) {
      setErrorMessage('Please verify your email address before submitting.');
      setStep(1);
      return;
    }
    if (!termsAccepted || !privacyAccepted) {
      setErrorMessage('Please accept the Terms & Conditions and Privacy Policy to submit your registration.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/access-request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-W2B-Session': sessionId
        },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: normalizedEmail,
          verificationToken,
          sessionId,
          formType: 'access_request',
          formSessionToken,
          turnstileToken: turnstileToken || undefined,
          formLoadedAt: formLoadedAtRef.current,
          website_hp: honeypot,
          countryCode,
          phone: phone.trim() ? `${countryCode} ${phone.trim()}` : '',
          userCategory,
          password: password || undefined,
          confirmPassword: confirmPassword || undefined,
          institution: institution.trim() || organization.trim(),
          organization: organization.trim(),
          degree: degree.trim(),
          department: department.trim(),
          academicYear: academicYear.trim(),
          graduationYear: graduationYear.trim(),
          careerDomain: careerDomain.trim(),
          targetJobRole: targetJobRole.trim(),
          currentJobRole: currentJobRole.trim(),
          experienceRange: experienceRange.trim(),
          institutionalEmail: institutionalEmail.trim(),
          institutionLocation: institutionLocation.trim(),
          industry: industry.trim(),
          recruitmentInterests: recruitmentInterests.trim(),
          platformInterests,
          discoverySource,
          preferredLanguage,
          city: city.trim(),
          state: stateRegion.trim(),
          purpose: additionalRequirements.trim(),
          termsAccepted,
          privacyAccepted,
          marketingConsent,
          newsletterOptIn,
          policyVersion: '2026-v1',
          source: entrySource
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        if (
          response.status === 403 &&
          ['TOKEN_EXPIRED', 'TOKEN_ALREADY_USED', 'INVALID_VERIFICATION_TOKEN', 'EMAIL_MISMATCH', 'SESSION_MISMATCH'].includes(data.code)
        ) {
          setEmailVerified(false);
          setVerificationToken('');
          setOtpSent(false);
          setStep(1);
        }
        setErrorMessage(data.message || 'Unable to submit registration. Please try again.');
        return;
      }

      setSubmitted({
        id: data.requestId || data.data?.id || 'REQ-CONFIRMED',
        fullName: data.data?.fullName || fullName.trim(),
        email: data.data?.email || email.trim(),
        roleLabel: data.data?.roleLabel || USER_CATEGORIES.find((c) => c.id === userCategory)?.label || 'Applicant',
        institution: data.data?.institution || institution.trim() || organization.trim() || '—',
        createdAt: data.data?.createdAt || new Date().toISOString()
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setErrorMessage('Network error submitting your registration. Please try again or email support@way2better.com.');
    } finally {
      setSubmitting(false);
    }
  };

  const isStudentLike = userCategory === 'student' || userCategory === 'fresh_graduate';
  const isInstLike = userCategory === 'faculty' || userCategory === 'college_admin' || userCategory === 'placement_officer';
  const isPro = userCategory === 'working_professional';
  const isRecruiter = userCategory === 'corporate_recruiter';

  return (
    <div data-nav-theme="light" className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      <Header />

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pt-24 sm:pt-28 pb-16">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-4">
            <img src="/assets/images/W2B.png" alt="Way2Better" className="h-11 sm:h-12 w-auto object-contain" />
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[11px] font-bold uppercase tracking-wider mb-3">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Platform Registration &amp; Access Application</span>
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Create Your Way2Better Application
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1.5 max-w-xl mx-auto">
            Complete the quick 4-step registration below. Our team reviews every application and emails your secure activation link upon approval.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8">
          {submitted ? (
            <div className="space-y-5">
              <div className="flex items-start gap-3.5 pb-4 border-b border-slate-100">
                <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <span className="inline-flex px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold uppercase">
                    Application Received
                  </span>
                  <h2 className="text-lg font-extrabold text-slate-900 mt-1">Thank you, {submitted.fullName}!</h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Your Free Trial request has been submitted successfully. An acknowledgement email has been sent to <strong>{submitted.email}</strong>.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-slate-200/70">
                  <span className="text-slate-500">Application ID</span>
                  <span className="font-mono font-bold text-blue-700">{submitted.id}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-200/70">
                  <span className="text-slate-500">Category</span>
                  <span className="font-semibold text-slate-900">{submitted.roleLabel}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-200/70">
                  <span className="text-slate-500">Institution / Organization</span>
                  <span className="font-semibold text-slate-900">{submitted.institution}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Status</span>
                  <span className="font-bold text-amber-700">Pending Administrative Review</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <a href="/" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold">
                  <Home className="w-3.5 h-3.5" /> Return Home
                </a>
                <a href="/login" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-slate-300 text-slate-700 text-xs font-bold">
                  <Mail className="w-3.5 h-3.5 text-blue-600" /> Go to Sign In
                </a>
                <a href="/features" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-slate-300 text-slate-700 text-xs font-bold">
                  <Compass className="w-3.5 h-3.5 text-blue-600" /> Explore Features
                </a>
              </div>
            </div>
          ) : (
            <>
              {/* Stepper */}
              <div className="grid grid-cols-4 gap-2 mb-7 pb-5 border-b border-slate-100">
                {STEPS.map((s) => {
                  const active = step === s.id;
                  const completed = step > s.id;
                  return (
                    <div key={s.id} className="flex flex-col items-center text-center gap-1">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold border transition ${
                          completed
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : active
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-slate-100 text-slate-400 border-slate-200'
                        }`}
                      >
                        {completed ? '✓' : s.id}
                      </div>
                      <span className={`text-[11px] font-bold ${active ? 'text-blue-700' : completed ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {s.title}
                      </span>
                    </div>
                  );
                })}
              </div>

              {errorMessage && (
                <div className="mb-5 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="space-y-5">
                {/* Hidden honeypot field for automated bot protection (excluded from tab order & assistive tech) */}
                <div
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: '-9999px',
                    width: '1px',
                    height: '1px',
                    overflow: 'hidden'
                  }}
                >
                  <label htmlFor="w2b-company-website">Leave this field empty</label>
                  <input
                    id="w2b-company-website"
                    name="website_hp"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                  />
                </div>

                {/* STEP 1: BASIC INFORMATION */}
                {step === 1 && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600 mb-2">
                        Select Your Category *
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {USER_CATEGORIES.map((cat) => {
                          const Icon = cat.icon;
                          const active = userCategory === cat.id;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => setUserCategory(cat.id)}
                              className={`p-2.5 rounded-xl border text-left text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer ${
                                active
                                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                  : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                              }`}
                            >
                              <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-white' : 'text-blue-600'}`} />
                              <span className="truncate">{cat.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <label htmlFor="reg-name" className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Full Name *</label>
                        <input
                          id="reg-name"
                          name="fullName"
                          type="text"
                          autoComplete="name"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Enter your full name"
                          className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        />
                      </div>

                      {/* Email Address + Mandatory OTP Verification */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4 space-y-3">
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label htmlFor="reg-email" className="block text-[11px] font-bold uppercase text-slate-700">
                              Email Address *
                            </label>
                            {isEmailCurrentlyVerified && (
                              <span
                                data-testid="email-verified-badge"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Email Verified
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <div className="relative flex-1 min-w-0">
                              <input
                                id="reg-email"
                                name="email"
                                type="email"
                                required
                                autoComplete="email"
                                autoCorrect="off"
                                autoCapitalize="none"
                                spellCheck={false}
                                aria-invalid={Boolean(otpErrorMessage && !otpSent)}
                                value={email}
                                onChange={(e) => handleEmailChange(e.target.value)}
                                placeholder="you@college.edu or you@gmail.com"
                                className={`w-full bg-white rounded-lg px-3 py-2.5 text-sm text-slate-900 border focus:outline-none focus:ring-2 transition ${
                                  isEmailCurrentlyVerified
                                    ? 'border-emerald-400 pr-9 focus:ring-emerald-500/20 focus:border-emerald-500'
                                    : isDisposableDomain
                                      ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
                                      : 'border-slate-300 focus:ring-blue-500/30 focus:border-blue-500'
                                }`}
                              />
                              {isEmailCurrentlyVerified && (
                                <CheckCircle2
                                  className="w-4 h-4 text-emerald-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                                  aria-hidden="true"
                                />
                              )}
                            </div>

                            {!isEmailCurrentlyVerified && (
                              <button
                                type="button"
                                data-testid="send-otp-btn"
                                disabled={sendingOtp || !isEmailFormatValid || isDisposableDomain || (otpSent && resendCooldown > 0)}
                                onClick={() => handleSendOrResendOtp(otpSent)}
                                className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-[42px]"
                              >
                                {sendingOtp ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                    <span>Sending...</span>
                                  </>
                                ) : otpSent ? (
                                  <>
                                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}</span>
                                  </>
                                ) : (
                                  <>
                                    <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Send OTP</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>

                          {isDisposableDomain && (
                            <p className="mt-1.5 text-xs font-medium text-red-600 flex items-center gap-1.5" role="alert">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              Temporary or disposable email addresses are not allowed. Please use a personal, institutional, or work email.
                            </p>
                          )}
                        </div>

                        {/* Adaptive Security Check (shown only if backend detects suspicious activity) */}
                        {captchaPrompt && !isEmailCurrentlyVerified && (
                          <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 space-y-2">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                              <span>{captchaPrompt.question}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={captchaAnswer}
                                onChange={(e) => setCaptchaAnswer(e.target.value.replace(/[^\d-]/g, '').slice(0, 6))}
                                placeholder="Enter answer"
                                aria-label="Security verification answer"
                                className="w-32 bg-white border border-amber-300 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                              />
                              <button
                                type="button"
                                disabled={sendingOtp || !captchaAnswer.trim()}
                                onClick={() => handleSendOrResendOtp(otpSent)}
                                className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                              >
                                Continue
                              </button>
                            </div>
                          </div>
                        )}

                        {/* 6-Digit OTP Input & Verify Button */}
                        {otpSent && !isEmailCurrentlyVerified && (
                          <div className="rounded-lg bg-white border border-blue-200 p-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label htmlFor="reg-otp" className="text-[11px] font-bold uppercase tracking-wide text-slate-700 flex items-center gap-1.5">
                                <KeyRound className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                                <span>Enter 6-Digit Verification Code *</span>
                              </label>
                              <span className="text-[11px] text-slate-500">Valid for 5 minutes</span>
                            </div>

                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                              <input
                                ref={otpInputRef}
                                id="reg-otp"
                                name="otp"
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                autoCorrect="off"
                                autoCapitalize="none"
                                spellCheck={false}
                                pattern="\d{6}"
                                maxLength={6}
                                value={otpCode}
                                onChange={(e) => {
                                  const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                                  setOtpCode(digits);
                                  if (otpErrorMessage) setOtpErrorMessage('');
                                }}
                                onPaste={(e) => {
                                  const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
                                  if (pasted) {
                                    e.preventDefault();
                                    setOtpCode(pasted);
                                    if (otpErrorMessage) setOtpErrorMessage('');
                                  }
                                }}
                                placeholder="000000"
                                className="flex-1 bg-slate-50 border border-slate-300 rounded-lg px-3.5 py-2.5 text-center sm:text-left font-mono text-base font-bold tracking-[0.45em] text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                              />
                              <button
                                type="button"
                                data-testid="verify-otp-btn"
                                disabled={verifyingOtp || otpCode.length !== 6}
                                onClick={handleVerifyOtp}
                                className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-h-[42px]"
                              >
                                {verifyingOtp ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                    <span>Verifying...</span>
                                  </>
                                ) : (
                                  <>
                                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Verify OTP</span>
                                  </>
                                )}
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                              <span>Didn&apos;t receive the code? Check your spam/junk folder.</span>
                              <button
                                type="button"
                                disabled={sendingOtp || resendCooldown > 0}
                                onClick={() => handleSendOrResendOtp(true)}
                                className="font-bold text-blue-700 hover:underline disabled:text-slate-400 disabled:no-underline cursor-pointer disabled:cursor-not-allowed"
                              >
                                {resendCooldown > 0 ? `Resend OTP in ${resendCooldown}s` : 'Resend OTP'}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Live Status / Success / Error Feedback */}
                        {isEmailCurrentlyVerified && (
                          <div
                            role="status"
                            aria-live="polite"
                            className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800"
                          >
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                            <span>Email verified successfully.</span>
                          </div>
                        )}

                        {!isEmailCurrentlyVerified && otpStatusMessage && !otpErrorMessage && (
                          <div
                            role="status"
                            aria-live="polite"
                            className="flex items-center gap-2 rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 text-xs font-medium text-blue-800"
                          >
                            <Mail className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                            <span>{otpStatusMessage}</span>
                          </div>
                        )}

                        {otpErrorMessage && (
                          <div
                            role="alert"
                            aria-live="assertive"
                            className="flex items-center gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-700"
                          >
                            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                            <span>{otpErrorMessage}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <label htmlFor="reg-phone" className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Mobile Number *</label>
                      <div className="flex items-stretch gap-2">
                        <div className="relative shrink-0 w-[116px]">
                          <select
                            id="reg-country-code"
                            aria-label="Country code"
                            value={countryCode}
                            onChange={(e) => setCountryCode(e.target.value)}
                            className="w-full h-full appearance-none bg-white border border-slate-300 rounded-lg pl-3 pr-8 py-2 text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 cursor-pointer"
                          >
                            <option value="+91">+91 (IN)</option>
                            <option value="+1">+1 (US)</option>
                            <option value="+44">+44 (UK)</option>
                            <option value="+971">+971 (AE)</option>
                            <option value="+65">+65 (SG)</option>
                            <option value="+61">+61 (AU)</option>
                            <option value="+49">+49 (DE)</option>
                          </select>
                          <ChevronDown
                            className="w-4 h-4 text-slate-500 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
                            aria-hidden="true"
                          />
                        </div>
                        <input id="reg-phone" type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" className="min-w-0 flex-1 bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500" />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="reg-pwd" className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Account Password (Optional, min 8 chars)</label>
                        <div className="relative">
                          <input id="reg-pwd" type={showPwd ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Set password or set upon activation" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 pr-9 text-sm" />
                          <button type="button" onClick={() => setShowPwd((v) => !v)} className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer" aria-label="Toggle password visibility">
                            {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label htmlFor="reg-cpwd" className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Confirm Password</label>
                        <input id="reg-cpwd" type={showPwd ? 'text' : 'password'} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Re-enter password" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 2: DYNAMIC ACADEMIC OR PROFESSIONAL DETAILS */}
                {step === 2 && (
                  <div className="space-y-4">
                    {isStudentLike && (
                      <>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">College / University Name *</label>
                          <input type="text" required value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="e.g. Anna University, IIT Madras, VIT" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div className="grid sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Degree / Qualification</label>
                            <input type="text" value={degree} onChange={(e) => setDegree(e.target.value)} placeholder="e.g. B.Tech, B.Sc, MBA" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Department / Specialization</label>
                            <input type="text" value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="e.g. Computer Science, ECE" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Current Academic Year</label>
                            <input type="text" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} placeholder="e.g. 3rd Year / Final Year / Graduated" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Expected / Completed Graduation Year</label>
                            <input type="text" value={graduationYear} onChange={(e) => setGraduationYear(e.target.value)} placeholder="e.g. 2026" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Preferred Career Domain</label>
                            <input type="text" value={careerDomain} onChange={(e) => setCareerDomain(e.target.value)} placeholder="e.g. AI/ML, Full-Stack, Finance" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Target Job Role (Optional)</label>
                            <input type="text" value={targetJobRole} onChange={(e) => setTargetJobRole(e.target.value)} placeholder="e.g. Software Engineer, Data Analyst" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                          </div>
                        </div>
                      </>
                    )}

                    {isPro && (
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Organization Name (Optional)</label>
                          <input type="text" value={organization} onChange={(e) => setOrganization(e.target.value)} placeholder="e.g. TCS, Infosys, Independent" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Current Job Role</label>
                          <input type="text" value={currentJobRole} onChange={(e) => setCurrentJobRole(e.target.value)} placeholder="e.g. Backend Engineer, Analyst" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Experience Range</label>
                          <select value={experienceRange} onChange={(e) => setExperienceRange(e.target.value)} className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm">
                            <option value="">Select experience...</option>
                            <option value="0-2 years">0–2 years</option>
                            <option value="2-5 years">2–5 years</option>
                            <option value="5-10 years">5–10 years</option>
                            <option value="10+ years">10+ years</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Career Development Interests</label>
                          <input type="text" value={careerDomain} onChange={(e) => setCareerDomain(e.target.value)} placeholder="e.g. Role transition, Cloud, Leadership" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                      </div>
                    )}

                    {isInstLike && (
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Institution Name *</label>
                          <input type="text" required value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="e.g. St. Joseph's Institute of Technology" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Designation</label>
                          <input type="text" value={currentJobRole} onChange={(e) => setCurrentJobRole(e.target.value)} placeholder="e.g. Principal, HOD, Placement Director" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Department</label>
                          <input type="text" value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="e.g. Placement Cell, CSE" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Institutional Email (Optional)</label>
                          <input type="email" value={institutionalEmail} onChange={(e) => setInstitutionalEmail(e.target.value)} placeholder="office@college.edu" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Institution Location</label>
                          <input type="text" value={institutionLocation} onChange={(e) => setInstitutionLocation(e.target.value)} placeholder="e.g. Chennai, Tamil Nadu" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                      </div>
                    )}

                    {isRecruiter && (
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Company Name *</label>
                          <input type="text" required value={organization} onChange={(e) => setOrganization(e.target.value)} placeholder="Your company name" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Designation</label>
                          <input type="text" value={currentJobRole} onChange={(e) => setCurrentJobRole(e.target.value)} placeholder="e.g. Talent Acquisition Lead" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Industry</label>
                          <input type="text" value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="e.g. SaaS, FinTech, Manufacturing" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Recruitment Interests</label>
                          <input type="text" value={recruitmentInterests} onChange={(e) => setRecruitmentInterests(e.target.value)} placeholder="e.g. Campus hiring, Internships" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                      </div>
                    )}

                    {userCategory === 'other' && (
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Organization / Affiliation</label>
                          <input type="text" value={organization} onChange={(e) => setOrganization(e.target.value)} placeholder="Optional" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Role / Area of Interest</label>
                          <input type="text" value={currentJobRole} onChange={(e) => setCurrentJobRole(e.target.value)} placeholder="e.g. Career Coach, Parent, Partner" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 3: OPTIONAL PLATFORM INTERESTS & PREFERENCES */}
                {step === 3 && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-600 mb-2">
                        What brings you to Way2Better? (Optional, select all that apply)
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {PLATFORM_INTEREST_OPTIONS.map((item) => {
                          const selected = platformInterests.includes(item);
                          return (
                            <button
                              key={item}
                              type="button"
                              onClick={() => toggleInterest(item)}
                              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                                selected
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-blue-300'
                              }`}
                            >
                              {item}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">How did you hear about Way2Better?</label>
                        <select value={discoverySource} onChange={(e) => setDiscoverySource(e.target.value)} className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm">
                          <option value="">Select an option...</option>
                          <option value="College / Faculty">College / Faculty</option>
                          <option value="LinkedIn">LinkedIn</option>
                          <option value="Instagram">Instagram</option>
                          <option value="Google Search">Google Search</option>
                          <option value="Friend / Peer Referral">Friend / Peer Referral</option>
                          <option value="Event / Webinar">Event / Webinar</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Preferred Communication Language</label>
                        <select value={preferredLanguage} onChange={(e) => setPreferredLanguage(e.target.value)} className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm">
                          <option value="English">English</option>
                          <option value="Tamil">Tamil</option>
                          <option value="Hindi">Hindi</option>
                          <option value="Telugu">Telugu</option>
                          <option value="Kannada">Kannada</option>
                          <option value="Malayalam">Malayalam</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">City</label>
                        <input type="text" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Chennai" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">State</label>
                        <input type="text" value={stateRegion} onChange={(e) => setStateRegion(e.target.value)} placeholder="e.g. Tamil Nadu" className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">Additional Requirements or Expectations</label>
                      <textarea rows={3} value={additionalRequirements} onChange={(e) => setAdditionalRequirements(e.target.value)} placeholder="Optional notes about your learning goals or campus requirements..." className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm resize-none" />
                    </div>
                  </div>
                )}

                {/* STEP 4: CONSENT & SUBMISSION */}
                {step === 4 && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">Application Summary</span>
                        {isEmailCurrentlyVerified ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> Email Verified
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-bold">
                            <AlertCircle className="w-3 h-3" aria-hidden="true" /> Email Verification Required
                          </span>
                        )}
                      </div>
                      <div className="text-slate-600"><strong>Name:</strong> {fullName} ({email})</div>
                      <div className="text-slate-600"><strong>Category:</strong> {USER_CATEGORIES.find((c) => c.id === userCategory)?.label}</div>
                      {(institution || organization) && (
                        <div className="text-slate-600"><strong>Institution / Org:</strong> {institution || organization}</div>
                      )}
                    </div>

                    <div className="space-y-3 pt-1">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input type="checkbox" required checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} className="mt-0.5 accent-blue-600 w-4 h-4" />
                        <span className="text-xs text-slate-700 leading-relaxed">
                          <strong>Required:</strong> I agree to the <a href="/terms" target="_blank" className="text-blue-700 underline font-semibold">Terms and Conditions</a>. *
                        </span>
                      </label>

                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input type="checkbox" required checked={privacyAccepted} onChange={(e) => setPrivacyAccepted(e.target.checked)} className="mt-0.5 accent-blue-600 w-4 h-4" />
                        <span className="text-xs text-slate-700 leading-relaxed">
                          <strong>Required:</strong> I acknowledge the <a href="/privacy" target="_blank" className="text-blue-700 underline font-semibold">Privacy Policy</a> and consent to receiving transactional account and approval emails. *
                        </span>
                      </label>

                      <div className="pt-2 border-t border-slate-200 space-y-2.5">
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input type="checkbox" checked={marketingConsent} onChange={(e) => setMarketingConsent(e.target.checked)} className="mt-0.5 accent-blue-600 w-4 h-4" />
                          <span className="text-xs text-slate-600 leading-relaxed">
                            <strong>Optional:</strong> I agree to receive promotional updates, career guides, and platform announcements from Way2Better.
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input type="checkbox" checked={newsletterOptIn} onChange={(e) => setNewsletterOptIn(e.target.checked)} className="mt-0.5 accent-blue-600 w-4 h-4" />
                          <span className="text-xs text-slate-600 leading-relaxed">
                            <strong>Optional:</strong> Subscribe me to the Way2Better Career Intelligence Newsletter.
                          </span>
                        </label>
                      </div>
                    </div>
                  </div>
                )}

                {/* Navigation Buttons */}
                {turnstileEnabled && (
                  <div className="pt-2">
                    <div ref={turnstileRef} />
                  </div>
                )}

                <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                  <div>
                    {step > 1 ? (
                      <button type="button" onClick={() => setStep((s) => s - 1)} className="px-4 py-2 rounded-full bg-white border border-slate-300 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                        <ArrowLeft className="w-3.5 h-3.5" /> Back
                      </button>
                    ) : (
                      <a href="/login" className="text-xs font-semibold text-blue-700 hover:underline">
                        Already approved? Sign in
                      </a>
                    )}
                  </div>

                  {step < 4 ? (
                    <button type="button" onClick={handleNext} className="px-5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                      <span>Continue</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      data-testid="submit-trial-btn"
                      disabled={submitting || !isEmailCurrentlyVerified || !termsAccepted || !privacyAccepted}
                      className="px-6 py-2.5 rounded-full bg-gradient-to-r from-blue-700 via-blue-600 to-sky-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Submitting...
                        </>
                      ) : (
                        <>
                          <span>Submit Registration</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  )}
                </div>
              </form>
            </>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}
