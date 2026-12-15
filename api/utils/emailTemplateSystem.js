import { escapeHtml, sanitizeText } from './security.js';

/**
 * Verified Way2Better global brand & contact configuration.
 * All URLs, contact emails, phone numbers, physical address, and social links
 * are sourced exclusively from verified platform configurations.
 */
export const WAY2BETTER_BRAND = Object.freeze({
  legalName: 'Way2Better Technologies Private Limited',
  shortName: 'Way2Better',
  websiteUrl: 'https://www.way2better.com',
  appUrl: 'https://app.way2better.com',
  logoPath: '/assets/images/W2B.png',
  logoAlt: 'Way2Better',
  logoWidth: 220,
  logoHeight: 73, // Preserves exact 1024x341 (3:1) aspect ratio
  address: 'Suite No. 1, 6th Floor, Kasi Arcade, 116, Thyagarayanagar, Chennai - 600017, Tamil Nadu, India',
  emails: {
    info: 'info@way2better.com',
    support: 'support@way2better.com',
    noreply: 'noreply@way2better.com'
  },
  phoneDisplay: '+91-78698 68867',
  phoneHref: '+917869868867',
  social: {
    linkedin: 'https://www.linkedin.com/company/way2better-technologies/',
    instagram: 'https://www.instagram.com/way2better_technologies?igsh=OXlpeGx4M2Q4NGVj'
  },
  colors: {
    backdrop: '#f1f5f9',
    surface: '#ffffff',
    surfaceMuted: '#f8fafc',
    surfaceTint: '#eff6ff',
    border: '#e2e8f0',
    borderSubtle: '#f1f5f9',
    textPrimary: '#0f172a',
    textBody: '#334155',
    textMuted: '#64748b',
    textLight: '#94a3b8',
    primary: '#1d4ed8',
    primaryHover: '#1e40af',
    accent: '#0284c7',
    accentSoft: '#e0f2fe',
    success: '#047857',
    successBg: '#ecfdf5',
    successBorder: '#a7f3d0',
    warning: '#b45309',
    warningBg: '#fffbeb',
    warningBorder: '#fde68a',
    danger: '#be123c',
    dangerBg: '#fff1f2',
    dangerBorder: '#fecdd3'
  }
});

/**
 * Category-driven configuration controlling marketing awareness block
 * and unsubscribe / communication preferences visibility.
 *
 * Security/sensitive transactional categories strictly disable promotional content.
 */
export const EMAIL_CATEGORY_CONFIG = Object.freeze({
  welcome: { showMarketingSection: true, showUnsubscribe: false },
  registration: { showMarketingSection: true, showUnsubscribe: false },
  contact_confirmation: { showMarketingSection: true, showUnsubscribe: false },
  contact_response: { showMarketingSection: true, showUnsubscribe: false },
  newsletter_confirmation: { showMarketingSection: true, showUnsubscribe: true },
  marketing_newsletter: { showMarketingSection: true, showUnsubscribe: true },
  platform_announcement: { showMarketingSection: true, showUnsubscribe: true },
  student_report: { showMarketingSection: true, showUnsubscribe: false },
  executive_report: { showMarketingSection: true, showUnsubscribe: false },
  institution_onboarding: { showMarketingSection: true, showUnsubscribe: false },
  student_onboarding: { showMarketingSection: true, showUnsubscribe: false },
  trial_expired: { showMarketingSection: true, showUnsubscribe: false },
  support_acknowledgement: { showMarketingSection: true, showUnsubscribe: false },

  // Sensitive transactional, security, billing, invitation, and internal alert emails
  otp_verification: { showMarketingSection: false, showUnsubscribe: false },
  password_reset: { showMarketingSection: false, showUnsubscribe: false },
  security_alert: { showMarketingSection: false, showUnsubscribe: false },
  subscription_payment: { showMarketingSection: false, showUnsubscribe: false },
  trial_approval: { showMarketingSection: false, showUnsubscribe: false },
  trial_reminder: { showMarketingSection: false, showUnsubscribe: false },
  admin_invitation: { showMarketingSection: false, showUnsubscribe: false },
  faculty_invitation: { showMarketingSection: false, showUnsubscribe: false },
  internal_alert: { showMarketingSection: false, showUnsubscribe: false }
});

/**
 * Returns normalized public HTTPS base URL for email assets and links.
 */
export function getEmailBaseUrl() {
  const raw = process.env.VITE_MARKETING_URL || process.env.MARKETING_URL || WAY2BETTER_BRAND.websiteUrl;
  return String(raw).replace(/\/+$/, '');
}

/**
 * Returns the publicly accessible HTTPS URL for the newly approved full-name logo.
 */
export function getOfficialEmailLogoUrl(baseUrl) {
  const root = (baseUrl || getEmailBaseUrl()).replace(/\/+$/, '');
  return `${root}${WAY2BETTER_BRAND.logoPath}`;
}

/**
 * Resolves marketing & unsubscribe flags for a given category with explicit overrides.
 */
export function resolveCategoryOptions(category = 'welcome', overrides = {}) {
  const preset = EMAIL_CATEGORY_CONFIG[category] || {
    showMarketingSection: false,
    showUnsubscribe: false
  };
  return {
    showMarketingSection:
      typeof overrides.showMarketingSection === 'boolean'
        ? overrides.showMarketingSection
        : preset.showMarketingSection,
    showUnsubscribe:
      typeof overrides.showUnsubscribe === 'boolean'
        ? overrides.showUnsubscribe
        : preset.showUnsubscribe
  };
}

/**
 * Bulletproof email-safe CTA button (table-based, Outlook/Gmail/Apple Mail compatible).
 */
export function renderCtaButton({
  label,
  url,
  variant = 'primary',
  align = 'center',
  subtext = ''
}) {
  if (!label || !url) return '';
  const safeLabel = escapeHtml(label);
  const safeUrl = escapeHtml(url);
  const safeSubtext = subtext ? escapeHtml(subtext) : '';

  const palette =
    variant === 'secondary'
      ? { bg: '#0f172a', color: '#ffffff', border: '#0f172a' }
      : variant === 'success'
        ? { bg: '#047857', color: '#ffffff', border: '#047857' }
        : variant === 'outline'
          ? { bg: '#ffffff', color: '#1d4ed8', border: '#1d4ed8' }
          : { bg: '#1d4ed8', color: '#ffffff', border: '#1d4ed8' };

  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px;">
  <tr>
    <td align="${align}">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" class="w2b-btn-table" style="border-collapse:separate;">
        <tr>
          <td align="center" bgcolor="${palette.bg}" style="background-color:${palette.bg}; border:1px solid ${palette.border}; border-radius:8px;">
            <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="w2b-btn-link" style="display:inline-block; padding:13px 28px; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size:14px; font-weight:700; line-height:1.2; color:${palette.color}; text-decoration:none; border-radius:8px;">
              ${safeLabel}
            </a>
          </td>
        </tr>
      </table>
      ${
        safeSubtext
          ? `<div style="margin-top:10px; font-size:12px; color:#64748b; line-height:1.5; word-break:break-all;">${safeSubtext}</div>`
          : ''
      }
    </td>
  </tr>
</table>`.trim();
}

/**
 * Renders a structured key-value summary card using email-safe tables.
 */
export function renderDetailCard({ title, rows = [], footerNote = '' }) {
  const validRows = rows.filter((r) => r && r.label && r.value !== undefined && r.value !== null && r.value !== '');
  if (validRows.length === 0) return '';

  const rowsHtml = validRows
    .map((row, idx) => {
      const borderTop = idx === 0 ? 'border-top:none;' : 'border-top:1px solid #e2e8f0;';
      const valueColor = row.color || '#0f172a';
      const valueWeight = row.bold === false ? '500' : '700';
      const valueFont = row.mono ? "font-family:SFMono-Regular, Consolas, 'Liberation Mono', Menlo, monospace;" : '';
      const rawValue = row.isHtml ? String(row.value) : escapeHtml(String(row.value));
      return `
        <tr>
          <td valign="top" style="padding:9px 12px 9px 0; ${borderTop} font-size:13px; color:#64748b; width:42%; line-height:1.5;">
            ${escapeHtml(row.label)}
          </td>
          <td valign="top" align="right" style="padding:9px 0 9px 12px; ${borderTop} font-size:13px; font-weight:${valueWeight}; color:${valueColor}; ${valueFont} line-height:1.5; word-break:break-word;">
            ${rawValue}
          </td>
        </tr>`;
    })
    .join('');

  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0; background-color:#f8fafc; border:1px solid #e2e8f0; border-radius:10px;">
  <tr>
    <td style="padding:18px 20px;">
      ${
        title
          ? `<div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.9px; color:#475569; margin:0 0 10px;">${escapeHtml(title)}</div>`
          : ''
      }
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
        ${rowsHtml}
      </table>
      ${
        footerNote
          ? `<div style="margin-top:10px; padding-top:10px; border-top:1px solid #e2e8f0; font-size:12px; color:#64748b; line-height:1.5;">${escapeHtml(footerNote)}</div>`
          : ''
      }
    </td>
  </tr>
</table>`.trim();
}

/**
 * Renders a subtle callout / notice box.
 */
export function renderCalloutBox({ title, body, tone = 'info', isHtml = false }) {
  const tones = {
    info: { bg: '#eff6ff', border: '#bfdbfe', titleColor: '#1e3a8a', bodyColor: '#334155' },
    success: { bg: '#ecfdf5', border: '#a7f3d0', titleColor: '#065f46', bodyColor: '#334155' },
    warning: { bg: '#fffbeb', border: '#fde68a', titleColor: '#92400e', bodyColor: '#334155' },
    neutral: { bg: '#f8fafc', border: '#e2e8f0', titleColor: '#0f172a', bodyColor: '#334155' }
  };
  const t = tones[tone] || tones.info;
  const content = isHtml ? String(body) : escapeHtml(String(body || ''));

  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0; background-color:${t.bg}; border:1px solid ${t.border}; border-radius:10px;">
  <tr>
    <td style="padding:14px 18px;">
      ${
        title
          ? `<div style="font-size:12px; font-weight:700; color:${t.titleColor}; margin:0 0 5px; letter-spacing:0.2px;">${escapeHtml(title)}</div>`
          : ''
      }
      <div style="font-size:13px; color:${t.bodyColor}; line-height:1.6;">${content}</div>
    </td>
  </tr>
</table>`.trim();
}

/**
 * Renders the reusable Way2Better Marketing & Platform Awareness section.
 */
export function renderMarketingAwarenessSection() {
  const capabilities = [
    {
      title: 'AI-Powered Learning',
      desc: 'Personalized academic assistance and intelligent tutoring.'
    },
    {
      title: 'Career Discovery',
      desc: 'Explore career opportunities and identify suitable target roles.'
    },
    {
      title: 'Personalized Career Roadmaps',
      desc: 'Structured, skill-focused learning journeys.'
    },
    {
      title: 'Skill Gap Intelligence',
      desc: 'Identify and develop industry-relevant skills.'
    },
    {
      title: 'AI Mock Interviews',
      desc: 'Improve interview confidence and career readiness.'
    },
    {
      title: 'Institutional Intelligence',
      desc: 'Empower colleges with student performance, career readiness and placement insights.'
    }
  ];

  const capabilityRows = capabilities
    .map(
      (item, idx) => `
      <tr>
        <td valign="top" width="22" style="padding:${idx === 0 ? '0' : '9px'} 10px 0 0; font-size:13px; font-weight:800; color:#0284c7; line-height:1.5;">
          &#9679;
        </td>
        <td valign="top" style="padding:${idx === 0 ? '0' : '9px'} 0 0 0; font-size:13px; color:#334155; line-height:1.55;">
          <strong style="color:#0f172a;">${escapeHtml(item.title)}:</strong> ${escapeHtml(item.desc)}
        </td>
      </tr>`
    )
    .join('');

  return `
<tr>
  <td class="w2b-pad" style="padding:28px 36px; background-color:#f8fafc; border-top:1px solid #e2e8f0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff; border:1px solid #dbeafe; border-radius:12px;">
      <tr>
        <td style="padding:24px 24px 22px;">
          <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:1.1px; color:#0284c7; margin:0 0 8px;">
            Discover the Platform
          </div>
          <h2 style="margin:0 0 10px; font-size:19px; font-weight:800; color:#0f172a; line-height:1.3;">
            Empowering Learning. Enabling Careers.
          </h2>
          <p style="margin:0 0 18px; font-size:13px; color:#475569; line-height:1.65;">
            Way2Better is an AI-powered education and career development platform designed to bridge the gap between academic learning and industry expectations.
          </p>

          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
            ${capabilityRows}
          </table>

          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td align="center">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" class="w2b-btn-table" style="border-collapse:separate;">
                  <tr>
                    <td align="center" bgcolor="#1d4ed8" style="background-color:#1d4ed8; border-radius:8px;">
                      <a href="${WAY2BETTER_BRAND.websiteUrl}" target="_blank" rel="noopener noreferrer" class="w2b-btn-link" style="display:inline-block; padding:12px 26px; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size:13px; font-weight:700; color:#ffffff; text-decoration:none; border-radius:8px;">
                        Explore Way2Better
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </td>
</tr>`.trim();
}

/**
 * Plaintext version of the Marketing & Platform Awareness section.
 */
export function renderMarketingAwarenessText() {
  return [
    '------------------------------------------------------------',
    'Empowering Learning. Enabling Careers.',
    '',
    'Way2Better is an AI-powered education and career development platform designed to bridge the gap between academic learning and industry expectations.',
    '',
    '- AI-Powered Learning: Personalized academic assistance and intelligent tutoring.',
    '- Career Discovery: Explore career opportunities and identify suitable target roles.',
    '- Personalized Career Roadmaps: Structured, skill-focused learning journeys.',
    '- Skill Gap Intelligence: Identify and develop industry-relevant skills.',
    '- AI Mock Interviews: Improve interview confidence and career readiness.',
    '- Institutional Intelligence: Empower colleges with student performance, career readiness and placement insights.',
    '',
    `Explore Way2Better: ${WAY2BETTER_BRAND.websiteUrl}`
  ].join('\n');
}

/**
 * Renders the global Way2Better email footer using verified platform details only.
 */
export function renderGlobalFooter({
  baseUrl,
  showUnsubscribe = false,
  unsubscribeUrl,
  preferencesUrl,
  footerNote = ''
} = {}) {
  const root = (baseUrl || getEmailBaseUrl()).replace(/\/+$/, '');
  const currentYear = new Date().getFullYear();
  const safePrivacyUrl = escapeHtml(`${root}/privacy`);
  const safeTermsUrl = escapeHtml(`${root}/terms`);
  const safePrefsUrl = escapeHtml(preferencesUrl || `${root}/communication-policy`);
  const safeUnsubUrl = escapeHtml(
    unsubscribeUrl ||
      `mailto:${WAY2BETTER_BRAND.emails.support}?subject=Unsubscribe%20from%20Way2Better%20Communications`
  );

  const unsubscribeHtml = showUnsubscribe
    ? `
    <div style="margin-top:12px; padding-top:12px; border-top:1px solid #e2e8f0; font-size:11px; color:#64748b; line-height:1.6;">
      You are receiving this communication because you subscribed to Way2Better updates.<br>
      <a href="${safePrefsUrl}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8; text-decoration:underline;">Communication Preferences</a>
      &nbsp;&bull;&nbsp;
      <a href="${safeUnsubUrl}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8; text-decoration:underline;">Unsubscribe</a>
    </div>`
    : '';

  const noteHtml = footerNote
    ? `<div style="margin-top:6px; font-size:11px; color:#94a3b8;">${escapeHtml(footerNote)}</div>`
    : '';

  return `
<tr>
  <td class="w2b-footer" style="padding:26px 36px 28px; background-color:#f8fafc; border-top:1px solid #e2e8f0; text-align:center; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size:12px; line-height:1.7; color:#64748b;">
    <div style="font-size:13px; font-weight:700; color:#0f172a; margin-bottom:4px;">
      ${escapeHtml(WAY2BETTER_BRAND.legalName)}
    </div>
    <div style="font-size:11px; color:#64748b; margin-bottom:8px;">
      ${escapeHtml(WAY2BETTER_BRAND.address)}
    </div>
    <div style="font-size:12px; color:#475569; margin-bottom:10px;">
      <a href="${WAY2BETTER_BRAND.websiteUrl}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8; text-decoration:none; font-weight:600; white-space:nowrap;">www.way2better.com</a>
      &nbsp;&bull;&nbsp;
      <a href="mailto:${WAY2BETTER_BRAND.emails.info}" style="color:#1d4ed8; text-decoration:none; font-weight:600; white-space:nowrap;">${WAY2BETTER_BRAND.emails.info}</a>
      &nbsp;&bull;&nbsp;
      <a href="mailto:${WAY2BETTER_BRAND.emails.support}" style="color:#1d4ed8; text-decoration:none; font-weight:600; white-space:nowrap;">${WAY2BETTER_BRAND.emails.support}</a>
      &nbsp;&bull;&nbsp;
      <a href="tel:${WAY2BETTER_BRAND.phoneHref}" style="color:#475569; text-decoration:none; font-weight:600; white-space:nowrap;">${WAY2BETTER_BRAND.phoneDisplay}</a>
    </div>
    <div style="font-size:12px; margin-bottom:10px;">
      <a href="${WAY2BETTER_BRAND.social.linkedin}" target="_blank" rel="noopener noreferrer" style="color:#0284c7; text-decoration:none; font-weight:600; margin:0 8px;">LinkedIn</a>
      <span style="color:#cbd5e1;">|</span>
      <a href="${WAY2BETTER_BRAND.social.instagram}" target="_blank" rel="noopener noreferrer" style="color:#0284c7; text-decoration:none; font-weight:600; margin:0 8px;">Instagram</a>
    </div>
    <div style="font-size:11px; color:#64748b;">
      <a href="${safePrivacyUrl}" target="_blank" rel="noopener noreferrer" style="color:#475569; text-decoration:none; margin:0 6px;">Privacy Policy</a>
      &bull;
      <a href="${safeTermsUrl}" target="_blank" rel="noopener noreferrer" style="color:#475569; text-decoration:none; margin:0 6px;">Terms of Service</a>
      &bull;
      <a href="${safePrefsUrl}" target="_blank" rel="noopener noreferrer" style="color:#475569; text-decoration:none; margin:0 6px;">Communication Policy</a>
    </div>
    <div style="margin-top:10px; font-size:11px; color:#94a3b8;">
      &copy; ${currentYear} ${escapeHtml(WAY2BETTER_BRAND.legalName)}. All rights reserved.
    </div>
    ${noteHtml}
    ${unsubscribeHtml}
  </td>
</tr>`.trim();
}

/**
 * Plaintext global footer.
 */
export function renderGlobalFooterText({ showUnsubscribe = false } = {}) {
  const currentYear = new Date().getFullYear();
  const root = getEmailBaseUrl();
  const lines = [
    '------------------------------------------------------------',
    WAY2BETTER_BRAND.legalName,
    WAY2BETTER_BRAND.address,
    `Website: ${WAY2BETTER_BRAND.websiteUrl}`,
    `Email: ${WAY2BETTER_BRAND.emails.info} | Support: ${WAY2BETTER_BRAND.emails.support} | Phone: ${WAY2BETTER_BRAND.phoneDisplay}`,
    `LinkedIn: ${WAY2BETTER_BRAND.social.linkedin}`,
    `Instagram: ${WAY2BETTER_BRAND.social.instagram}`,
    `Privacy Policy: ${root}/privacy`,
    `© ${currentYear} ${WAY2BETTER_BRAND.legalName}. All rights reserved.`
  ];
  if (showUnsubscribe) {
    lines.push(`Communication Preferences: ${root}/communication-policy`);
    lines.push(`To unsubscribe, email ${WAY2BETTER_BRAND.emails.support} with subject "Unsubscribe".`);
  }
  return lines.join('\n');
}

/**
 * Centralized Master Email Template Renderer.
 *
 * Enforces the unified Way2Better design system across all emails:
 * 1. Horizontally centered Way2Better full-name logo (zero extra brand text around logo)
 * 2. Optional badge/eyebrow & dynamic heading
 * 3. Optional personalized greeting
 * 4. Primary email content
 * 5. Optional context-specific call-to-action button
 * 6. Configurable Way2Better Marketing & Platform Awareness section
 * 7. Consistent global footer with dynamic copyright year and verified links
 */
export function renderMasterEmailTemplate({
  title = 'Way2Better',
  preheader = '',
  category = 'welcome',
  badge = '',
  badgeTone = 'info',
  heading = '',
  greeting = '',
  bodyHtml = '',
  cta = null,
  showMarketingSection,
  showUnsubscribe,
  unsubscribeUrl = '',
  preferencesUrl = '',
  footerNote = '',
  baseUrl
} = {}) {
  const resolvedBaseUrl = (baseUrl || getEmailBaseUrl()).replace(/\/+$/, '');
  const logoUrl = getOfficialEmailLogoUrl(resolvedBaseUrl);
  const safeTitle = escapeHtml(title || 'Way2Better');
  const safePreheader = escapeHtml(preheader || title || '');

  const flags = resolveCategoryOptions(category, {
    showMarketingSection,
    showUnsubscribe
  });

  const badgeColors = {
    info: { bg: '#eff6ff', border: '#bfdbfe', color: '#1d4ed8' },
    success: { bg: '#ecfdf5', border: '#a7f3d0', color: '#047857' },
    warning: { bg: '#fffbeb', border: '#fde68a', color: '#b45309' },
    neutral: { bg: '#f1f5f9', border: '#cbd5e1', color: '#334155' }
  };
  const bStyle = badgeColors[badgeTone] || badgeColors.info;

  const badgeHtml = badge
    ? `<div style="margin:0 0 14px;">
         <span style="display:inline-block; padding:4px 12px; background-color:${bStyle.bg}; border:1px solid ${bStyle.border}; border-radius:999px; font-size:11px; font-weight:700; letter-spacing:0.6px; text-transform:uppercase; color:${bStyle.color};">
           ${escapeHtml(badge)}
         </span>
       </div>`
    : '';

  const headingHtml = heading
    ? `<h1 class="w2b-heading" style="margin:0 0 16px; font-size:23px; font-weight:800; color:#0f172a; line-height:1.28; letter-spacing:-0.3px;">
         ${escapeHtml(heading)}
       </h1>`
    : '';

  const greetingHtml = greeting
    ? `<p style="margin:0 0 16px; font-size:15px; font-weight:600; color:#0f172a; line-height:1.5;">
         ${escapeHtml(greeting)}
       </p>`
    : '';

  const ctaHtml = cta ? renderCtaButton(cta) : '';
  const marketingHtml = flags.showMarketingSection ? renderMarketingAwarenessSection() : '';
  const footerHtml = renderGlobalFooter({
    baseUrl: resolvedBaseUrl,
    showUnsubscribe: flags.showUnsubscribe,
    unsubscribeUrl,
    preferencesUrl,
    footerNote
  });

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no">
  <title>${safeTitle}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:AllowPNG/>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    body { margin: 0 !important; padding: 0 !important; width: 100% !important; background-color: #f1f5f9; }
    @media only screen and (max-width: 620px) {
      .w2b-outer { padding: 14px 10px !important; }
      .w2b-container { width: 100% !important; max-width: 100% !important; border-radius: 12px !important; }
      .w2b-header { padding: 24px 20px 20px !important; }
      .w2b-logo { width: 184px !important; max-width: 184px !important; height: auto !important; }
      .w2b-pad { padding: 22px 20px !important; }
      .w2b-footer { padding: 22px 18px !important; }
      .w2b-heading { font-size: 20px !important; }
      .w2b-btn-table { width: 100% !important; }
      .w2b-btn-link { display: block !important; width: 100% !important; box-sizing: border-box !important; text-align: center !important; }
      .w2b-stack-col { display: block !important; width: 100% !important; padding: 0 0 12px 0 !important; }
      .w2b-kpi-cell { display: inline-block !important; width: 48% !important; box-sizing: border-box !important; margin-bottom: 8px !important; }
    }
  </style>
</head>
<body style="margin:0; padding:0; background-color:#f1f5f9; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color:#334155;">
  <!-- Hidden Preheader Text -->
  <div style="display:none; font-size:1px; color:#f1f5f9; line-height:1px; max-height:0px; max-width:0px; opacity:0; overflow:hidden; mso-hide:all;">
    ${safePreheader}
  </div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1f5f9" style="background-color:#f1f5f9;">
    <tr>
      <td align="center" class="w2b-outer" style="padding:28px 14px;">
        <!--[if mso]>
        <table role="presentation" width="620" cellpadding="0" cellspacing="0" border="0" align="center">
        <tr><td>
        <![endif]-->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="w2b-container" style="max-width:620px; width:100%; margin:0 auto; background-color:#ffffff; border:1px solid #e2e8f0; border-radius:14px; overflow:hidden; border-collapse:separate;">
          <!-- Centered Brand Logo Header (Logo Only - No Additional Company Name Text) -->
          <tr>
            <td align="center" class="w2b-header" style="padding:30px 36px 24px; background-color:#ffffff; border-bottom:1px solid #e2e8f0; text-align:center;">
              <a href="${WAY2BETTER_BRAND.websiteUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block; text-decoration:none;">
                <img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(WAY2BETTER_BRAND.logoAlt)}" width="${WAY2BETTER_BRAND.logoWidth}" class="w2b-logo" style="display:block; width:${WAY2BETTER_BRAND.logoWidth}px; max-width:100%; height:auto; margin:0 auto; border:0; outline:none; text-decoration:none; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size:24px; font-weight:800; color:#0f172a; text-align:center;" />
              </a>
            </td>
          </tr>

          <!-- Primary Email Content -->
          <tr>
            <td class="w2b-pad" style="padding:32px 36px; background-color:#ffffff; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size:14px; line-height:1.7; color:#334155;">
              ${badgeHtml}
              ${headingHtml}
              ${greetingHtml}
              ${bodyHtml}
              ${ctaHtml}
            </td>
          </tr>

          <!-- Optional Way2Better Marketing & Platform Awareness Section -->
          ${marketingHtml}

          <!-- Consistent Global Email Footer -->
          ${footerHtml}
        </table>
        <!--[if mso]>
        </td></tr>
        </table>
        <![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`.trim();
}

/* ============================================================================
 * STANDARDIZED PLATFORM EMAIL TEMPLATE GENERATORS
 * Every generator below inherits the centralized Master Email Template System.
 * ============================================================================ */

/**
 * Contact Form Confirmation Email (User-facing)
 */
export function generateContactConfirmationEmail({
  name = 'there',
  email = '',
  intent = 'General Enquiry',
  message = ''
} = {}) {
  const safeName = sanitizeText(name, 100) || 'there';
  const safeIntent = sanitizeText(intent, 80) || 'General Enquiry';
  const safeMessage = sanitizeText(message, 1500);

  const summaryRows = [
    { label: 'Enquiry Category', value: safeIntent },
    email ? { label: 'Submitted Email', value: email } : null
  ].filter(Boolean);

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      Thank you for contacting Way2Better. We have received your enquiry and our team is currently reviewing your message.
    </p>
    ${renderDetailCard({ title: 'Enquiry Summary', rows: summaryRows })}
    ${
      safeMessage
        ? renderCalloutBox({
            title: 'Your Submitted Message',
            body: safeMessage,
            tone: 'neutral'
          })
        : ''
    }
    <p style="margin:16px 0 0; color:#334155;">
      A member of our team will respond within 1 business day. If your matter is urgent, you can reach us at
      <a href="mailto:${WAY2BETTER_BRAND.emails.info}" style="color:#1d4ed8; font-weight:600; text-decoration:none;">${WAY2BETTER_BRAND.emails.info}</a>
      or call <a href="tel:${WAY2BETTER_BRAND.phoneHref}" style="color:#1d4ed8; font-weight:600; text-decoration:none;">${WAY2BETTER_BRAND.phoneDisplay}</a>.
    </p>
    <p style="margin:22px 0 0; color:#0f172a;">
      Warm regards,<br>
      <strong>Team Way2Better</strong>
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Thank You for Contacting Way2Better',
    preheader: 'We have received your enquiry and our team will respond shortly.',
    category: 'contact_confirmation',
    badge: 'Enquiry Received',
    badgeTone: 'success',
    heading: 'Thank You for Reaching Out',
    greeting: `Dear ${safeName},`,
    bodyHtml,
    cta: {
      label: 'Visit Way2Better',
      url: WAY2BETTER_BRAND.websiteUrl
    }
  });

  const text = [
    `Dear ${safeName},`,
    '',
    'Thank you for contacting Way2Better. We have received your enquiry and our team will respond within 1 business day.',
    '',
    `Enquiry Category: ${safeIntent}`,
    safeMessage ? `\nYour Message:\n${safeMessage}` : '',
    '',
    'Warm regards,',
    'Team Way2Better',
    '',
    renderMarketingAwarenessText(),
    '',
    renderGlobalFooterText()
  ]
    .filter((l) => l !== null)
    .join('\n')
    .trim();

  return { html, text };
}

/**
 * Contact Form Internal Alert Email (Team-facing)
 */
export function generateContactTeamAlertEmail({
  name = 'Visitor',
  email = '',
  phone = '',
  intent = 'general',
  message = ''
} = {}) {
  const safeName = sanitizeText(name, 100) || 'Visitor';
  const safeEmail = sanitizeText(email, 140);
  const safePhone = sanitizeText(phone, 40) || 'Not Provided';
  const safeIntent = sanitizeText(intent, 80) || 'general';
  const safeMessage = sanitizeText(message, 2000) || 'No message provided.';

  const bodyHtml = `
    <p style="margin:0 0 14px; color:#334155;">
      A new contact form submission has been received via the Way2Better website.
    </p>
    ${renderDetailCard({
      title: 'Contact Submission Details',
      rows: [
        { label: 'Name', value: safeName },
        {
          label: 'Email',
          value: safeEmail
            ? `<a href="mailto:${escapeHtml(safeEmail)}" style="color:#1d4ed8; text-decoration:none; font-weight:700;">${escapeHtml(safeEmail)}</a>`
            : 'N/A',
          isHtml: true
        },
        { label: 'Phone', value: safePhone },
        { label: 'Intent / Category', value: safeIntent }
      ]
    })}
    ${renderCalloutBox({
      title: 'Submitted Message',
      body: safeMessage,
      tone: 'neutral'
    })}
  `;

  const html = renderMasterEmailTemplate({
    title: `New Contact Submission: ${safeName}`,
    preheader: `New ${safeIntent} enquiry from ${safeName}.`,
    category: 'internal_alert',
    badge: 'Internal Contact Alert',
    badgeTone: 'info',
    heading: `New Contact Inquiry from ${safeName}`,
    bodyHtml,
    cta: safeEmail
      ? {
          label: `Reply to ${safeName}`,
          url: `mailto:${safeEmail}?subject=${encodeURIComponent('Re: Your Way2Better Enquiry')}`
        }
      : null,
    footerNote: 'Internal automated notification.'
  });

  const text = [
    'NEW CONTACT SUBMISSION',
    `Name: ${safeName}`,
    `Email: ${safeEmail || 'N/A'}`,
    `Phone: ${safePhone}`,
    `Intent: ${safeIntent}`,
    '',
    'Message:',
    safeMessage,
    '',
    renderGlobalFooterText()
  ].join('\n');

  return { html, text };
}

/**
 * Contact Enquiry Response Email
 */
export function generateContactEnquiryResponseEmail({
  name = 'there',
  referenceId = '',
  responseMessage = '',
  responderName = 'Team Way2Better',
  ctaLabel = '',
  ctaUrl = ''
} = {}) {
  const safeName = sanitizeText(name, 100) || 'there';
  const safeResponse = sanitizeText(responseMessage, 3000);

  const bodyHtml = `
    ${referenceId ? renderDetailCard({ rows: [{ label: 'Enquiry Reference', value: referenceId, mono: true, color: '#1d4ed8' }] }) : ''}
    <p style="margin:0 0 16px; color:#334155; white-space:pre-line;">${escapeHtml(safeResponse)}</p>
    <p style="margin:22px 0 0; color:#0f172a;">
      Warm regards,<br>
      <strong>${escapeHtml(responderName)}</strong>
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Response to Your Way2Better Enquiry',
    preheader: 'Our team has responded to your recent enquiry.',
    category: 'contact_response',
    badge: 'Enquiry Response',
    badgeTone: 'info',
    heading: 'Update on Your Way2Better Enquiry',
    greeting: `Dear ${safeName},`,
    bodyHtml,
    cta: ctaLabel && ctaUrl ? { label: ctaLabel, url: ctaUrl } : null
  });

  const text = [
    `Dear ${safeName},`,
    '',
    referenceId ? `Enquiry Reference: ${referenceId}\n` : '',
    safeResponse,
    '',
    `Warm regards,\n${responderName}`,
    '',
    renderMarketingAwarenessText(),
    '',
    renderGlobalFooterText()
  ].join('\n').trim();

  return { html, text };
}

/**
 * Newsletter Subscription Confirmation Email
 */
export function generateNewsletterConfirmationEmail({
  email = '',
  name = '',
  unsubscribeUrl = '',
  preferencesUrl = ''
} = {}) {
  const greeting = name ? `Hello ${sanitizeText(name, 80)},` : 'Hello,';

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      Thank you for subscribing to the Way2Better newsletter! You are now on our list to receive curated career intelligence insights, AI learning strategies, skill-readiness guides, and platform announcements.
    </p>
    ${
      email
        ? renderDetailCard({
            title: 'Subscription Confirmation',
            rows: [
              { label: 'Subscribed Email', value: email },
              { label: 'Status', value: 'Active', color: '#047857' }
            ]
          })
        : ''
    }
    <p style="margin:16px 0 0; color:#334155;">
      We respect your inbox and only send high-value, relevant updates. You can update your communication preferences or unsubscribe at any time from the links below.
    </p>
    <p style="margin:22px 0 0; color:#0f172a;">
      Warm regards,<br>
      <strong>Team Way2Better</strong>
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Welcome to the Way2Better Newsletter',
    preheader: 'You are now subscribed to Way2Better career intelligence insights and updates.',
    category: 'newsletter_confirmation',
    badge: 'Subscription Confirmed',
    badgeTone: 'success',
    heading: 'Welcome to the Way2Better Newsletter',
    greeting,
    bodyHtml,
    unsubscribeUrl,
    preferencesUrl
  });

  const text = [
    greeting,
    '',
    'Thank you for subscribing to the Way2Better newsletter! You will receive curated career intelligence insights, AI learning strategies, and platform updates.',
    email ? `Subscribed Email: ${email}` : '',
    '',
    'Warm regards,\nTeam Way2Better',
    '',
    renderMarketingAwarenessText(),
    '',
    renderGlobalFooterText({ showUnsubscribe: true })
  ]
    .filter(Boolean)
    .join('\n');

  return { html, text };
}

/**
 * Marketing Newsletter / Campaign Email
 */
export function generateMarketingNewsletterEmail({
  subject = 'Way2Better Insights & Updates',
  heading = 'Latest Insights from Way2Better',
  preheader = '',
  recipientName = '',
  introText = '',
  bodyHtml = '',
  ctaLabel = 'Explore Way2Better',
  ctaUrl = WAY2BETTER_BRAND.websiteUrl,
  unsubscribeUrl = '',
  preferencesUrl = ''
} = {}) {
  const greeting = recipientName ? `Hello ${sanitizeText(recipientName, 80)},` : '';
  const contentHtml = `
    ${introText ? `<p style="margin:0 0 16px; color:#334155;">${escapeHtml(introText)}</p>` : ''}
    ${bodyHtml}
  `;

  const html = renderMasterEmailTemplate({
    title: subject,
    preheader: preheader || heading,
    category: 'marketing_newsletter',
    badge: 'Way2Better Newsletter',
    badgeTone: 'info',
    heading,
    greeting,
    bodyHtml: contentHtml,
    cta: ctaLabel && ctaUrl ? { label: ctaLabel, url: ctaUrl } : null,
    unsubscribeUrl,
    preferencesUrl
  });

  const text = [
    heading,
    greeting,
    introText,
    ctaUrl ? `${ctaLabel}: ${ctaUrl}` : '',
    '',
    renderMarketingAwarenessText(),
    '',
    renderGlobalFooterText({ showUnsubscribe: true })
  ]
    .filter(Boolean)
    .join('\n\n');

  return { html, text };
}

/**
 * Email Verification & OTP Email (Strict Transactional — No Marketing Section)
 */
export function generateEmailVerificationOtpEmail({
  name = 'User',
  otpCode = '',
  verificationUrl = '',
  expiresInMinutes = 5
} = {}) {
  const safeName = sanitizeText(name, 80) || 'User';
  const safeOtp = escapeHtml(String(otpCode || ''));
  const validMinutes = Number(expiresInMinutes) || 5;

  const otpBlock = safeOtp
    ? `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0; background-color:#f8fafc; border:1px solid #cbd5e1; border-radius:12px;">
      <tr>
        <td align="center" style="padding:24px 16px;">
          <div style="font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:1.2px; color:#475569; margin-bottom:10px;">
            Your verification code:
          </div>
          <div style="font-family:SFMono-Regular, Consolas, 'Liberation Mono', Menlo, monospace; font-size:34px; font-weight:800; letter-spacing:10px; color:#0f172a; line-height:1.2; padding:6px 12px; background-color:#ffffff; border:1px dashed #94a3b8; border-radius:8px; display:inline-block;">
            ${safeOtp}
          </div>
          <div style="font-size:13px; color:#475569; margin-top:12px;">
            This verification code is valid for <strong>${validMinutes} minutes</strong>.
          </div>
        </td>
      </tr>
    </table>`
    : '';

  const bodyHtml = `
    <p style="margin:0 0 12px; color:#334155;">
      Thank you for your interest in Way2Better.
    </p>
    <p style="margin:0 0 14px; color:#334155;">
      To continue with your Free Trial request, please verify your email address using the following One-Time Password (OTP).
    </p>
    ${otpBlock}
    ${renderCalloutBox({
      title: 'Security Instructions',
      body: 'Please do not share this code with anyone. If you did not initiate this request, you may safely ignore this email.',
      tone: 'warning'
    })}
    <p style="margin:18px 0 0; color:#334155; font-size:14px; line-height:1.6;">
      Best regards,<br />
      <strong>Team Way2Better</strong><br />
      Way2Better Technologies Private Limited<br />
      <a href="https://www.way2better.com" style="color:#1d4ed8; text-decoration:none;">www.way2better.com</a>
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Verify Your Email Address | Way2Better',
    preheader: `Verify your Way2Better email address. Your verification code is valid for ${validMinutes} minutes.`,
    category: 'otp_verification',
    badge: 'Email Verification',
    badgeTone: 'info',
    heading: 'Verify Your Email Address',
    greeting: `Dear ${safeName},`,
    bodyHtml,
    cta: verificationUrl
      ? {
          label: 'Verify Email Address',
          url: verificationUrl,
          subtext: `Or copy and paste this link into your browser: ${verificationUrl}`
        }
      : null,
    footerNote: 'This is an automated security email from Way2Better Technologies Private Limited. Please do not reply directly.'
  });

  const text = [
    `Dear ${safeName},`,
    '',
    'Thank you for your interest in Way2Better.',
    '',
    'To continue with your Free Trial request, please verify your email address using the following One-Time Password (OTP).',
    otpCode ? `\nYour verification code:\n${otpCode}\n\nThis verification code is valid for ${validMinutes} minutes.` : '',
    verificationUrl ? `\nVerification Link: ${verificationUrl}` : '',
    '',
    'Please do not share this code with anyone. If you did not initiate this request, you may safely ignore this email.',
    '',
    'Best regards,',
    'Team Way2Better',
    'Way2Better Technologies Private Limited',
    'www.way2better.com',
    '',
    renderGlobalFooterText()
  ]
    .filter(Boolean)
    .join('\n');

  return { html, text, subject: 'Verify Your Email Address | Way2Better' };
}

/**
 * Password Reset Email (Strict Transactional — No Marketing Section)
 */
export function generatePasswordResetEmail({
  name = 'User',
  resetUrl = '',
  expiresInMinutes = 30
} = {}) {
  const safeName = sanitizeText(name, 80) || 'User';

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      We received a request to reset the password for your Way2Better account. Click the button below to create a new password.
    </p>
    ${renderCalloutBox({
      title: 'Link Expiration & Security',
      body: `This password reset link is valid for ${Number(expiresInMinutes) || 30} minutes and can only be used once. If you did not request a password reset, no action is required and your password will remain unchanged.`,
      tone: 'warning'
    })}
  `;

  const html = renderMasterEmailTemplate({
    title: 'Reset Your Way2Better Password',
    preheader: 'Use the secure link inside to reset your Way2Better account password.',
    category: 'password_reset',
    badge: 'Account Security',
    badgeTone: 'warning',
    heading: 'Reset Your Password',
    greeting: `Dear ${safeName},`,
    bodyHtml,
    cta: resetUrl
      ? {
          label: 'Reset Password',
          url: resetUrl,
          subtext: `If the button does not work, copy this link: ${resetUrl}`
        }
      : null,
    footerNote: 'This is an automated security email. Please do not reply directly.'
  });

  const text = [
    `Dear ${safeName},`,
    '',
    'We received a request to reset your Way2Better account password.',
    resetUrl ? `Reset Link: ${resetUrl}` : '',
    `This link expires in ${Number(expiresInMinutes) || 30} minutes.`,
    '',
    'If you did not request a password reset, you can safely ignore this email.',
    '',
    renderGlobalFooterText()
  ]
    .filter(Boolean)
    .join('\n');

  return { html, text };
}

/**
 * Institution Onboarding Email
 */
export function generateInstitutionOnboardingEmail({
  contactName = 'Institutional Leader',
  institutionName = 'Your Institution',
  portalUrl = WAY2BETTER_BRAND.appUrl,
  onboardingManager = 'Way2Better University Solutions Team'
} = {}) {
  const safeContact = sanitizeText(contactName, 80) || 'Institutional Leader';
  const safeInst = sanitizeText(institutionName, 120) || 'Your Institution';

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      Welcome to Way2Better! We are pleased to begin onboarding <strong>${escapeHtml(safeInst)}</strong> onto the Way2Better Institutional Intelligence platform.
    </p>
    ${renderDetailCard({
      title: 'Onboarding Overview',
      rows: [
        { label: 'Institution', value: safeInst },
        { label: 'Primary Contact', value: safeContact },
        { label: 'Dedicated Support', value: onboardingManager }
      ]
    })}
    <p style="margin:14px 0 0; color:#334155;">
      Your institutional workspace gives your placement cell, HODs, and faculty real-time visibility into student career readiness, skill gaps, and placement conversion outcomes.
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: `Welcome to Way2Better – ${safeInst} Onboarding`,
    preheader: `Your institutional workspace for ${safeInst} is ready for onboarding.`,
    category: 'institution_onboarding',
    badge: 'Institution Onboarding',
    badgeTone: 'success',
    heading: `Welcome, ${safeInst}`,
    greeting: `Dear ${safeContact},`,
    bodyHtml,
    cta: {
      label: 'Access Institutional Portal',
      url: portalUrl
    }
  });

  const text = [
    `Dear ${safeContact},`,
    '',
    `Welcome to Way2Better! We are pleased to begin onboarding ${safeInst}.`,
    `Portal: ${portalUrl}`,
    '',
    renderMarketingAwarenessText(),
    '',
    renderGlobalFooterText()
  ].join('\n');

  return { html, text };
}

/**
 * College Administration Invitation Email
 */
export function generateCollegeAdminInvitationEmail({
  recipientName = 'Administrator',
  institutionName = 'Your Institution',
  invitedBy = 'Way2Better Administration',
  inviteUrl = '',
  expiresText = '7 days'
} = {}) {
  const safeName = sanitizeText(recipientName, 80) || 'Administrator';
  const safeInst = sanitizeText(institutionName, 120) || 'Your Institution';

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      You have been invited by <strong>${escapeHtml(invitedBy)}</strong> to join <strong>${escapeHtml(safeInst)}</strong> on Way2Better as a <strong>College Administrator</strong>.
    </p>
    ${renderDetailCard({
      title: 'Invitation Details',
      rows: [
        { label: 'Institution', value: safeInst },
        { label: 'Assigned Role', value: 'College Administrator', color: '#1d4ed8' },
        { label: 'Invitation Validity', value: expiresText }
      ]
    })}
    <p style="margin:14px 0 0; color:#334155;">
      Accept your invitation below to activate your administrative account and configure departments, faculty, and student cohorts.
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: `College Administrator Invitation – ${safeInst}`,
    preheader: `You have been invited to manage ${safeInst} on Way2Better.`,
    category: 'admin_invitation',
    badge: 'Administrator Invitation',
    badgeTone: 'info',
    heading: 'You Are Invited as College Administrator',
    greeting: `Dear ${safeName},`,
    bodyHtml,
    cta: inviteUrl
      ? {
          label: 'Accept Invitation',
          url: inviteUrl,
          subtext: `Direct invitation link: ${inviteUrl}`
        }
      : null,
    footerNote: 'If you were not expecting this invitation, please contact support@way2better.com.'
  });

  const text = [
    `Dear ${safeName},`,
    '',
    `You have been invited by ${invitedBy} to join ${safeInst} on Way2Better as a College Administrator.`,
    inviteUrl ? `Accept Invitation: ${inviteUrl}` : '',
    `Validity: ${expiresText}`,
    '',
    renderGlobalFooterText()
  ]
    .filter(Boolean)
    .join('\n');

  return { html, text };
}

/**
 * HOD & Faculty Invitation Email
 */
export function generateFacultyInvitationEmail({
  recipientName = 'Faculty Member',
  institutionName = 'Your Institution',
  departmentName = '',
  roleTitle = 'HOD / Faculty',
  invitedBy = 'College Administration',
  inviteUrl = '',
  expiresText = '7 days'
} = {}) {
  const safeName = sanitizeText(recipientName, 80) || 'Faculty Member';
  const safeInst = sanitizeText(institutionName, 120) || 'Your Institution';

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      You have been invited by <strong>${escapeHtml(invitedBy)}</strong> to join <strong>${escapeHtml(safeInst)}</strong> on Way2Better as <strong>${escapeHtml(roleTitle)}</strong>.
    </p>
    ${renderDetailCard({
      title: 'Faculty Invitation Details',
      rows: [
        { label: 'Institution', value: safeInst },
        departmentName ? { label: 'Department', value: departmentName } : null,
        { label: 'Role', value: roleTitle, color: '#1d4ed8' },
        { label: 'Invitation Validity', value: expiresText }
      ].filter(Boolean)
    })}
    <p style="margin:14px 0 0; color:#334155;">
      Activate your faculty workspace to monitor student career readiness, review skill-gap analytics, and guide cohort outcomes.
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: `${roleTitle} Invitation – ${safeInst}`,
    preheader: `Join ${safeInst} on Way2Better as ${roleTitle}.`,
    category: 'faculty_invitation',
    badge: 'Faculty Invitation',
    badgeTone: 'info',
    heading: `Invitation to Join ${safeInst}`,
    greeting: `Dear ${safeName},`,
    bodyHtml,
    cta: inviteUrl
      ? {
          label: 'Activate Faculty Account',
          url: inviteUrl,
          subtext: `Direct invitation link: ${inviteUrl}`
        }
      : null,
    footerNote: 'If you were not expecting this invitation, please contact support@way2better.com.'
  });

  const text = [
    `Dear ${safeName},`,
    '',
    `You have been invited by ${invitedBy} to join ${safeInst} on Way2Better as ${roleTitle}.`,
    departmentName ? `Department: ${departmentName}` : '',
    inviteUrl ? `Activate Account: ${inviteUrl}` : '',
    '',
    renderGlobalFooterText()
  ]
    .filter(Boolean)
    .join('\n');

  return { html, text };
}

/**
 * Student Onboarding Email
 */
export function generateStudentOnboardingEmail({
  studentName = 'Student',
  institutionName = '',
  activationUrl = WAY2BETTER_BRAND.appUrl
} = {}) {
  const safeName = sanitizeText(studentName, 80) || 'Student';
  const safeInst = sanitizeText(institutionName, 120);

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      Welcome to Way2Better! ${safeInst ? `Your account through <strong>${escapeHtml(safeInst)}</strong> is ready to get started.` : 'Your student account is ready to get started.'}
    </p>
    <p style="margin:0 0 16px; color:#334155;">
      Sign in to build your personalized career roadmap, identify industry skill gaps, practice AI mock interviews, and accelerate your placement readiness.
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Welcome to Way2Better – Start Your Career Journey',
    preheader: 'Activate your Way2Better student workspace and begin your personalized career roadmap.',
    category: 'student_onboarding',
    badge: 'Student Onboarding',
    badgeTone: 'success',
    heading: 'Start Your Career Journey',
    greeting: `Hello ${safeName},`,
    bodyHtml,
    cta: {
      label: 'Get Started on Way2Better',
      url: activationUrl
    }
  });

  const text = [
    `Hello ${safeName},`,
    '',
    `Welcome to Way2Better! ${safeInst ? `Your account through ${safeInst} is ready.` : 'Your student account is ready.'}`,
    `Get Started: ${activationUrl}`,
    '',
    renderMarketingAwarenessText(),
    '',
    renderGlobalFooterText()
  ].join('\n');

  return { html, text };
}

/**
 * Platform Announcement Email
 */
export function generatePlatformAnnouncementEmail({
  recipientName = '',
  heading = 'Important Platform Announcement',
  summary = '',
  detailsHtml = '',
  ctaLabel = 'Learn More',
  ctaUrl = WAY2BETTER_BRAND.websiteUrl,
  unsubscribeUrl = '',
  preferencesUrl = ''
} = {}) {
  const greeting = recipientName ? `Dear ${sanitizeText(recipientName, 80)},` : 'Hello,';
  const bodyHtml = `
    ${summary ? `<p style="margin:0 0 16px; color:#334155;">${escapeHtml(summary)}</p>` : ''}
    ${detailsHtml}
  `;

  const html = renderMasterEmailTemplate({
    title: heading,
    preheader: summary || heading,
    category: 'platform_announcement',
    badge: 'Platform Announcement',
    badgeTone: 'info',
    heading,
    greeting,
    bodyHtml,
    cta: ctaLabel && ctaUrl ? { label: ctaLabel, url: ctaUrl } : null,
    unsubscribeUrl,
    preferencesUrl
  });

  const text = [
    heading,
    greeting,
    summary,
    ctaUrl ? `${ctaLabel}: ${ctaUrl}` : '',
    '',
    renderMarketingAwarenessText(),
    '',
    renderGlobalFooterText({ showUnsubscribe: true })
  ]
    .filter(Boolean)
    .join('\n\n');

  return { html, text };
}

/**
 * Subscription & Payment Notification Email (Strict Transactional — No Marketing Section)
 */
export function generateSubscriptionPaymentEmail({
  name = 'Customer',
  planName = 'Way2Better Subscription',
  amount = '',
  transactionId = '',
  paymentDate = '',
  status = 'Confirmed',
  invoiceUrl = ''
} = {}) {
  const safeName = sanitizeText(name, 80) || 'Customer';

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      This email confirms the status of your Way2Better subscription payment. Please retain this receipt for your records.
    </p>
    ${renderDetailCard({
      title: 'Payment & Subscription Summary',
      rows: [
        { label: 'Plan', value: planName },
        amount ? { label: 'Amount', value: amount, color: '#0f172a' } : null,
        transactionId ? { label: 'Transaction ID', value: transactionId, mono: true, color: '#1d4ed8' } : null,
        paymentDate ? { label: 'Date', value: paymentDate } : null,
        { label: 'Status', value: status, color: '#047857' }
      ].filter(Boolean)
    })}
    <p style="margin:14px 0 0; color:#334155;">
      For billing questions, please contact <a href="mailto:${WAY2BETTER_BRAND.emails.support}" style="color:#1d4ed8; font-weight:600; text-decoration:none;">${WAY2BETTER_BRAND.emails.support}</a>.
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: `Payment ${status} – ${planName}`,
    preheader: `Your payment receipt for ${planName}.`,
    category: 'subscription_payment',
    badge: 'Billing & Payment',
    badgeTone: 'success',
    heading: `Payment ${status}`,
    greeting: `Dear ${safeName},`,
    bodyHtml,
    cta: invoiceUrl ? { label: 'View Receipt / Invoice', url: invoiceUrl } : null,
    footerNote: 'This is a transactional billing notification.'
  });

  const text = [
    `Dear ${safeName},`,
    '',
    `Payment Status: ${status}`,
    `Plan: ${planName}`,
    amount ? `Amount: ${amount}` : '',
    transactionId ? `Transaction ID: ${transactionId}` : '',
    paymentDate ? `Date: ${paymentDate}` : '',
    invoiceUrl ? `Receipt: ${invoiceUrl}` : '',
    '',
    renderGlobalFooterText()
  ]
    .filter(Boolean)
    .join('\n');

  return { html, text };
}

/**
 * Support & Acknowledgement Email
 */
export function generateSupportAcknowledgementEmail({
  name = 'User',
  ticketId = '',
  subject = 'Support Request',
  messageSummary = ''
} = {}) {
  const safeName = sanitizeText(name, 80) || 'User';

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      We have received your support request and our team is reviewing it. We will get back to you as soon as possible.
    </p>
    ${renderDetailCard({
      title: 'Support Ticket Summary',
      rows: [
        ticketId ? { label: 'Ticket ID', value: ticketId, mono: true, color: '#1d4ed8' } : null,
        { label: 'Subject', value: subject },
        { label: 'Status', value: 'Received & Under Review', color: '#047857' }
      ].filter(Boolean)
    })}
    ${
      messageSummary
        ? renderCalloutBox({ title: 'Request Details', body: messageSummary, tone: 'neutral' })
        : ''
    }
    <p style="margin:16px 0 0; color:#334155;">
      You can reply directly to <a href="mailto:${WAY2BETTER_BRAND.emails.support}" style="color:#1d4ed8; font-weight:600; text-decoration:none;">${WAY2BETTER_BRAND.emails.support}</a> with any additional details.
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: `Support Request Received${ticketId ? ` – ${ticketId}` : ''}`,
    preheader: 'Our support team has received your request.',
    category: 'support_acknowledgement',
    badge: 'Support Acknowledgement',
    badgeTone: 'info',
    heading: 'We Have Received Your Support Request',
    greeting: `Dear ${safeName},`,
    bodyHtml
  });

  const text = [
    `Dear ${safeName},`,
    '',
    'We have received your support request and our team will respond shortly.',
    ticketId ? `Ticket ID: ${ticketId}` : '',
    `Subject: ${subject}`,
    messageSummary ? `\nDetails:\n${messageSummary}` : '',
    '',
    renderMarketingAwarenessText(),
    '',
    renderGlobalFooterText()
  ]
    .filter(Boolean)
    .join('\n');

  return { html, text };
}
