import { useState } from 'react';
import { Mail, MapPin, Phone, ArrowRight } from 'lucide-react';

export function Footer() {
  const currentYear = new Date().getFullYear();
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');

  const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' 
    ? 'http://localhost:5500/api' 
    : '/api';

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;

    setStatus('loading');
    setErrorMessage('');

    try {
      const response = await fetch(`${API_BASE}/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email }),
      });

      const data = await response.json();

      if (response.ok && data.success) {
        setStatus('success');
        setEmail('');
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
      { label: 'Pricing', href: '/pricing.html' },
      { label: 'Security & Privacy', href: '/security-privacy.html' },
      { label: 'How It Works', href: '/how-it-works.html' },
    ],
    company: [
      { label: 'About Us', href: '/about.html' },
      { label: 'Contact Us', href: '/contact.html' },
    ],
    legal: [
      { label: 'Privacy Policy', href: '/privacy.html' },
      { label: 'Terms of Service', href: '/terms.html' },
      { label: 'Refund Policy', href: '/refund-policy.html' },
      { label: 'Communication Policy', href: '/communication-policy.html' },
    ],
  };

  return (
    <footer className="border-t border-white/10 bg-[#020402] pt-20 pb-10 relative overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_bottom_left,_var(--tw-gradient-stops))] from-primary-900/10 via-transparent to-transparent pointer-events-none" />

      <div className="w-full mx-auto px-6 sm:px-10 lg:px-16 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-12 lg:gap-8 mb-16">

          {/* Company Info */}
          <div className="lg:col-span-3">
            <a href="/" className="flex items-center group mb-6 cursor-pointer transition-opacity">
              <img
                src="/logo.png"
                className="w-10 h-10 object-contain transform group-hover:scale-105 transition duration-300"
                alt="W Logo"
              />
              <span className="text-2xl pt-1 -ml-1 text-gradient-premium font-black tracking-tight">ay2Better</span>
            </a>
            <p className="text-sm text-slate-400 leading-relaxed mb-8 pr-4">
              AI-powered Career Intelligence Platform helping students, colleges, and institutions build career readiness, bridge skill gaps, and improve employability.
            </p>
          </div>

          {/* Links Columns */}
          <div className="lg:col-span-2">
            <h4 className="font-semibold text-white mb-6">Product</h4>
            <ul className="space-y-3">
              {links.product.map((link) => (
                <li key={link.label}>
                  <a href={link.href} className="text-sm text-slate-400 hover:text-primary-300 transition-colors duration-200">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h4 className="font-semibold text-white mb-6">Company</h4>
            <ul className="space-y-3">
              {links.company.map((link) => (
                <li key={link.label}>
                  <a href={link.href} className="text-sm text-slate-400 hover:text-primary-300 transition-colors duration-200">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h4 className="font-semibold text-white mb-6">Legal</h4>
            <ul className="space-y-3">
              {links.legal.map((link) => (
                <li key={link.label}>
                  <a href={link.href} className="text-sm text-slate-400 hover:text-primary-300 transition-colors duration-200">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Newsletter Column */}
          <div className="lg:col-span-3">
            <h4 className="font-semibold text-white mb-6">Subscribe to our newsletter</h4>
            
            <form onSubmit={handleSubscribe} className="flex gap-2 max-w-sm mb-4">
              <input
                type="email"
                required
                placeholder="Enter your email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-5 py-3 bg-[#0a100a] text-white border border-white/10 rounded-[20px] placeholder-slate-500 focus:outline-none focus:border-primary-400/50 text-sm transition"
              />
              <button
                type="submit"
                disabled={status === 'loading'}
                className="p-4 bg-[#70ad12] hover:bg-[#5d900f] text-white rounded-[20px] flex items-center justify-center transition disabled:opacity-50 flex-shrink-0 cursor-pointer"
                aria-label="Subscribe"
              >
                <ArrowRight className="w-5 h-5" />
              </button>
            </form>
            
            <p className="text-xs text-slate-400 leading-normal">
              Get the latest career insights and platform updates.
            </p>

            {status === 'success' && (
              <p className="text-xs text-green-400 mt-2 font-medium">Successfully subscribed to our newsletter!</p>
            )}
            {status === 'error' && (
              <p className="text-xs text-red-400 mt-2 font-medium">{errorMessage}</p>
            )}
          </div>
        </div>

        {/* Contact Info Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 py-8 border-t border-white/10 mb-8">
          <div className="flex items-center gap-3 text-sm text-slate-400">
            <MapPin className="w-5 h-5 text-primary-400/70" />
            <span>116, 4th Floor, Kasi Aracade, Thiyagaraya Nagar<br />Chennai, Tamilnadu, India-600017</span>
          </div>
          <div className="flex items-center gap-3 text-sm text-slate-400">
            <Mail className="w-5 h-5 text-primary-400/70" />
            <a href="mailto:info@way2better.com" className="hover:text-primary-300 transition-colors">info@way2better.com</a>
          </div>
          <div className="flex items-center gap-3 text-sm text-slate-400">
            <Phone className="w-5 h-5 text-primary-400/70" />
            <a href="tel:+917869868867" className="hover:text-primary-300 transition-colors">Ph:+91-78698 68867</a>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="border-t border-white/10 pt-8 flex flex-col md:flex-row justify-between items-center gap-4">
          <p className="text-sm text-slate-500">
            &copy; {currentYear} Way2Better Technologies, Inc. All rights reserved.
          </p>

          <div className="flex gap-6">
            <a href="#twitter" className="text-slate-500 hover:text-primary-300 transition-colors duration-200" aria-label="Twitter">
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8.29 20.251c7.547 0 11.675-6.253 11.675-11.675 0-.178 0-.355-.012-.53A8.348 8.348 0 0022 5.92a8.19 8.19 0 01-2.357.646 4.118 4.118 0 001.804-2.27 8.224 8.224 0 01-2.605.996 4.107 4.107 0 00-6.993 3.743 11.65 11.65 0 01-8.457-4.287 4.106 4.106 0 001.27 5.477A4.072 4.072 0 012.8 9.713v.052a4.105 4.105 0 003.292 4.022 4.095 4.095 0 01-1.853.07 4.108 4.108 0 003.834 2.85A8.233 8.233 0 012 18.407a11.616 11.616 0 006.29 1.84" />
              </svg>
            </a>
            <a href="#linkedin" className="text-slate-500 hover:text-primary-300 transition-colors duration-200" aria-label="LinkedIn">
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path fillRule="evenodd" d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" clipRule="evenodd" />
              </svg>
            </a>
            <a href="#github" className="text-slate-500 hover:text-primary-300 transition-colors duration-200" aria-label="GitHub">
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path fillRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" clipRule="evenodd" />
              </svg>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
