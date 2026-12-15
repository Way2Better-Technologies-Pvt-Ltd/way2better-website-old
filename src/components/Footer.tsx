import { useState, useEffect, useRef } from 'react';
import { Mail, MapPin, Phone, ArrowRight } from 'lucide-react';
import { fetchFormSecurityConfig, loadTurnstileScript } from '../utils/formSecurity';

export function Footer() {
  const currentYear = new Date().getFullYear();
  const [email, setEmail] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [formSessionToken, setFormSessionToken] = useState('');
  const [turnstileEnabled, setTurnstileEnabled] = useState(false);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const formLoadedAtRef = useRef<number>(Date.now());
  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchFormSecurityConfig('newsletter').then((cfg) => {
      if (!active) return;
      setSessionId(cfg.sessionId);
      setFormSessionToken(cfg.formSessionToken);
      if (cfg.turnstileEnabled && cfg.turnstileSiteKey) {
        setTurnstileSiteKey(cfg.turnstileSiteKey);
        setTurnstileEnabled(true);
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!turnstileEnabled || !turnstileSiteKey) return;
    let active = true;
    loadTurnstileScript().then((ok) => {
      if (!active || !ok || !window.turnstile || !turnstileRef.current || turnstileWidgetIdRef.current) return;
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: turnstileSiteKey,
        theme: 'dark',
        action: 'newsletter_subscribe',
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

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    if (turnstileEnabled && !turnstileToken) {
      setStatus('error');
      setErrorMessage('Please complete the security check before subscribing.');
      return;
    }

    setStatus('loading');
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const response = await fetch('/api/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionId ? { 'X-W2B-Session': sessionId } : {})
        },
        body: JSON.stringify({
          email,
          sessionId,
          formSessionToken,
          formLoadedAt: formLoadedAtRef.current,
          turnstileToken,
          website_hp: honeypot
        }),
      });

      const data = await response.json();

      if (response.ok && data.success) {
        setStatus('success');
        setSuccessMessage(data.message || 'Please check your inbox to confirm your subscription!');
        setEmail('');
        setTurnstileToken('');
        if (window.turnstile && turnstileWidgetIdRef.current) {
          try { window.turnstile.reset(turnstileWidgetIdRef.current); } catch {}
        }
      } else {
        setStatus('error');
        setErrorMessage(data.message || 'Subscription failed. Please try again.');
      }
    } catch (err: any) {
      console.error('Subscription error:', err);
      setStatus('error');
      setErrorMessage('Network error. Please try again.');
    }
  };

  const links = {
    product: [
      { label: 'Pricing', href: '/pricing' },
      { label: 'Security & Privacy', href: '/security-privacy' },
      { label: 'How It Works', href: '/how-it-works' },
    ],
    company: [
      { label: 'About Us', href: '/about' },
      { label: 'Contact Us', href: '/contact' },
    ],
    legal: [
      { label: 'Privacy Policy', href: '/privacy' },
      { label: 'Terms of Service', href: '/terms' },
      { label: 'Refund Policy', href: '/refund-policy' },
      { label: 'Communication Policy', href: '/communication-policy' },
      { label: 'Copyright Policy', href: '/copyright' },
    ],
  };

  return (
    <footer 
      className="bg-gradient-to-br from-[#07152e] via-[#091d3b] to-[#06152d] pt-12 sm:pt-20 pb-8 sm:pb-10 relative overflow-hidden text-slate-200"
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_bottom_left,_var(--tw-gradient-stops))] from-cyan-400/10 via-transparent to-transparent pointer-events-none" />

      <div className="w-full mx-auto px-4 sm:px-10 lg:px-16 relative z-10">
        <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-12 gap-8 lg:gap-8 mb-10 sm:mb-16">

          {/* Company Info */}
          <div className="col-span-2 md:col-span-2 lg:col-span-3">
            <a href="/" className="flex items-center group mb-4 sm:mb-6 cursor-pointer transition-opacity">
              <img
                src="/logo.png"
                width={40}
                height={40}
                loading="lazy"
                decoding="async"
                className="w-8 h-8 sm:w-10 sm:h-10 object-contain transform group-hover:scale-105 transition duration-300"
                alt="Way2Better stylized emerald and cyan letter W emblem with upward career growth arrow"
              />
              <span className="text-xl sm:text-2xl pt-1 -ml-1 text-gradient-premium font-black tracking-tight">ay2Better</span>
            </a>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed mb-4 sm:mb-8 pr-2 sm:pr-4">
              AI-powered Career Intelligence Platform helping students, colleges, and institutions build career readiness, bridge skill gaps, and improve employability.
            </p>
          </div>

          {/* Links Columns */}
          <div className="col-span-1 md:col-span-1 lg:col-span-2">
            <h4 className="font-semibold text-white mb-4 sm:mb-6 text-sm sm:text-base">Product</h4>
            <ul className="space-y-2.5 sm:space-y-3">
              {links.product.map((link) => (
                <li key={link.label}>
                  <a href={link.href} className="text-xs sm:text-sm text-slate-300 hover:text-cyan-300 transition-colors duration-200">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="col-span-1 md:col-span-1 lg:col-span-2">
            <h4 className="font-semibold text-white mb-4 sm:mb-6 text-sm sm:text-base">Company</h4>
            <ul className="space-y-2.5 sm:space-y-3">
              {links.company.map((link) => (
                <li key={link.label}>
                  <a href={link.href} className="text-xs sm:text-sm text-slate-300 hover:text-cyan-300 transition-colors duration-200">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="col-span-2 md:col-span-1 lg:col-span-2">
            <h4 className="font-semibold text-white mb-4 sm:mb-6 text-sm sm:text-base">Legal</h4>
            <ul className="grid grid-cols-2 sm:grid-cols-1 gap-2 sm:gap-0 sm:space-y-3">
              {links.legal.map((link) => (
                <li key={link.label}>
                  <a href={link.href} className="text-xs sm:text-sm text-slate-300 hover:text-cyan-300 transition-colors duration-200">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Newsletter Column */}
          <div className="col-span-2 md:col-span-2 lg:col-span-3">
            <h4 className="font-semibold text-white mb-4 sm:mb-6 text-sm sm:text-base">Subscribe to our newsletter</h4>
            
            <form onSubmit={handleSubscribe} className="space-y-2 max-w-sm mb-4">
              <div className="flex gap-2">
                <input
                  type="text"
                  name="website_hp"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  className="hidden"
                />
                <input
                  type="email"
                  required
                  placeholder="Enter your email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 sm:px-5 py-2.5 sm:py-3 bg-white text-slate-900 border border-slate-300 rounded-xl sm:rounded-2xl placeholder-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/15 text-xs sm:text-sm transition"
                />
                <button
                  type="submit"
                  disabled={status === 'loading'}
                  className="p-3 sm:p-3.5 bg-gradient-to-r from-blue-700 via-blue-600 to-sky-600 hover:from-blue-800 hover:via-blue-700 hover:to-sky-700 text-white rounded-full flex items-center justify-center transition disabled:opacity-50 flex-shrink-0 cursor-pointer shadow-md border border-white/20 hover:scale-105 active:scale-95"
                  aria-label="Subscribe"
                >
                  <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.5]" />
                </button>
              </div>
              {turnstileEnabled && <div ref={turnstileRef} className="pt-1" />}
            </form>
            
            <p className="text-[11px] sm:text-xs text-slate-300 leading-normal">
              Get the latest career insights and platform updates.
            </p>

            {status === 'success' && (
              <p className="text-xs text-blue-400 mt-2 font-medium">{successMessage || 'Please check your inbox to confirm your subscription!'}</p>
            )}
            {status === 'error' && (
              <p className="text-xs text-red-400 mt-2 font-medium">{errorMessage}</p>
            )}
          </div>
        </div>

        {/* Contact Info Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 py-8 mb-8 border-t border-white/10">
          <div className="flex items-center gap-3 text-sm text-slate-300">
              <MapPin className="w-5 h-5 text-cyan-300" />
            <span>Suite No. 1, 6th Floor, Kasi Arcade, 116, Thyagarayanagar,<br />Chennai - 600017, Tamil Nadu</span>
          </div>
          <div className="flex items-center gap-3 text-sm text-slate-300">
            <Mail className="w-5 h-5 text-cyan-300" />
            <a href="mailto:info@way2better.com" className="hover:text-cyan-300 transition-colors">info@way2better.com</a>
          </div>
          <div className="flex items-center gap-3 text-sm text-slate-300">
            <Phone className="w-5 h-5 text-cyan-300" />
            <a href="tel:+917869868867" className="hover:text-cyan-300 transition-colors">Ph:+91-78698 68867</a>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-8 flex flex-col md:flex-row justify-between items-center gap-4 border-t border-white/10">
          <p className="text-sm text-slate-400">
            &copy; {currentYear} Way2Better Technologies, Inc. All rights reserved.
          </p>

          <div className="flex gap-6">
            <a
              href="https://www.linkedin.com/company/way2better-technologies/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-slate-400 hover:text-cyan-300 transition-colors duration-200"
              aria-label="LinkedIn"
            >
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path fillRule="evenodd" d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" clipRule="evenodd" />
              </svg>
            </a>
            <a
              href="https://www.instagram.com/way2better_technologies?igsh=OXlpeGx4M2Q4NGVj"
              target="_blank"
              rel="noopener noreferrer"
              className="text-slate-400 hover:text-cyan-300 transition-colors duration-200"
              aria-label="Instagram"
            >
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path fillRule="evenodd" d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" clipRule="evenodd" />
              </svg>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
