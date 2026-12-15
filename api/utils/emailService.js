import fs from 'fs';
import path from 'path';
import https from 'https';
import tls from 'tls';
import net from 'net';
import { escapeHtml, sanitizeText, validateEmail, writeAtomicJson } from './security.js';
import {
  WAY2BETTER_BRAND,
  EMAIL_CATEGORY_CONFIG,
  getEmailBaseUrl,
  getOfficialEmailLogoUrl,
  renderMasterEmailTemplate,
  renderCtaButton,
  renderDetailCard,
  renderCalloutBox,
  renderMarketingAwarenessSection,
  renderMarketingAwarenessText,
  renderGlobalFooter,
  renderGlobalFooterText,
  generateContactConfirmationEmail,
  generateContactTeamAlertEmail,
  generateContactEnquiryResponseEmail,
  generateNewsletterConfirmationEmail,
  generateMarketingNewsletterEmail,
  generateEmailVerificationOtpEmail,
  generatePasswordResetEmail,
  generateInstitutionOnboardingEmail,
  generateCollegeAdminInvitationEmail,
  generateFacultyInvitationEmail,
  generateStudentOnboardingEmail,
  generatePlatformAnnouncementEmail,
  generateSubscriptionPaymentEmail,
  generateSupportAcknowledgementEmail
} from './emailTemplateSystem.js';

export {
  WAY2BETTER_BRAND,
  EMAIL_CATEGORY_CONFIG,
  getEmailBaseUrl,
  getOfficialEmailLogoUrl,
  renderMasterEmailTemplate,
  renderCtaButton,
  renderDetailCard,
  renderCalloutBox,
  renderMarketingAwarenessSection,
  renderMarketingAwarenessText,
  renderGlobalFooter,
  renderGlobalFooterText,
  generateContactConfirmationEmail,
  generateContactTeamAlertEmail,
  generateContactEnquiryResponseEmail,
  generateNewsletterConfirmationEmail,
  generateMarketingNewsletterEmail,
  generateEmailVerificationOtpEmail,
  generatePasswordResetEmail,
  generateInstitutionOnboardingEmail,
  generateCollegeAdminInvitationEmail,
  generateFacultyInvitationEmail,
  generateStudentOnboardingEmail,
  generatePlatformAnnouncementEmail,
  generateSubscriptionPaymentEmail,
  generateSupportAcknowledgementEmail
};

const DATA_DIR = path.resolve(process.cwd(), 'Institutions Recruitment/data');
const SENT_EMAILS_FILE = path.join(DATA_DIR, 'sent_emails.json');

/**
 * Gets base marketing URL for images
 */
function getMarketingBaseUrl() {
  return getEmailBaseUrl();
}

/**
 * Ensures data directory exists
 */
function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

/**
 * Log sent email to persistent JSON audit file
 */
function logSentEmail(record) {
  try {
    ensureDataDir();
    let sentEmails = [];
    if (fs.existsSync(SENT_EMAILS_FILE)) {
      try {
        sentEmails = JSON.parse(fs.readFileSync(SENT_EMAILS_FILE, 'utf8'));
      } catch {
        sentEmails = [];
      }
    }
    sentEmails.unshift(record);
    // Keep last 100 emails
    if (sentEmails.length > 100) sentEmails = sentEmails.slice(0, 100);
    fs.writeFileSync(SENT_EMAILS_FILE, JSON.stringify(sentEmails, null, 2), 'utf8');
  } catch (err) {
    console.error('Error writing sent email audit log:', err);
  }
}

/**
 * Normalize and deduplicate CC recipients (string or array), excluding the primary `to` recipient.
 */
function normalizeCcList(cc, primaryTo) {
  if (!cc) return [];
  const rawList = Array.isArray(cc) ? cc : String(cc).split(',');
  const primaryLower = String(primaryTo || '').trim().toLowerCase();
  const seen = new Set();
  const normalized = [];
  for (const entry of rawList) {
    const addr = String(entry || '').trim();
    const lower = addr.toLowerCase();
    if (!addr || !validateEmail(addr) || lower === primaryLower || seen.has(lower)) {
      continue;
    }
    seen.add(lower);
    normalized.push(addr);
  }
  return normalized;
}

/**
 * Build a trusted CA certificate bundle combining Node's built-in root CAs
 * with standard OS CA bundles (macOS / Linux) while keeping strict TLS verification enabled.
 */
let cachedTrustedCa = null;
function getTrustedCaCertificates() {
  if (cachedTrustedCa) return cachedTrustedCa;
  const caList = [...(tls.rootCertificates || [])];
  const systemBundlePaths = [
    process.env.NODE_EXTRA_CA_CERTS,
    '/etc/ssl/cert.pem',
    '/opt/homebrew/etc/openssl@3/cert.pem',
    '/etc/ssl/certs/ca-certificates.crt',
    '/etc/pki/tls/certs/ca-bundle.crt'
  ].filter(Boolean);

  for (const caPath of systemBundlePaths) {
    try {
      if (fs.existsSync(caPath)) {
        caList.push(fs.readFileSync(caPath, 'utf8'));
      }
    } catch {
      // Ignore unreadable candidate path
    }
  }
  cachedTrustedCa = caList;
  return cachedTrustedCa;
}

/**
 * Loads the official Way2Better logo PNG from disk (cached) for inline CID embedding
 * so email clients (Gmail, Outlook, Apple Mail) render the logo reliably without broken images.
 */
let cachedLogoBase64 = null;
function getOfficialLogoBase64() {
  if (cachedLogoBase64 !== null) return cachedLogoBase64;
  try {
    const logoFilePath = path.resolve(process.cwd(), 'public/assets/images/W2B.png');
    if (fs.existsSync(logoFilePath)) {
      cachedLogoBase64 = fs.readFileSync(logoFilePath).toString('base64');
      return cachedLogoBase64;
    }
  } catch {
    // Fallback to HTTPS URL if local file is unavailable
  }
  cachedLogoBase64 = '';
  return cachedLogoBase64;
}

/**
 * Send email via ZeptoMail REST API
 */
async function sendViaZeptoMailApi(token, emailData) {
  return new Promise((resolve, reject) => {
    const ccList = normalizeCcList(emailData.cc, emailData.to);
    let htmlBody = emailData.html || '';
    const inlineImages = [];

    const logoSrcPattern = /https?:\/\/[^"'\s>]*\/assets\/images\/W2B\.png/gi;
    if (logoSrcPattern.test(htmlBody)) {
      const logoBase64 = getOfficialLogoBase64();
      if (logoBase64) {
        htmlBody = htmlBody.replace(logoSrcPattern, 'cid:way2better-logo');
        inlineImages.push({
          cid: 'way2better-logo',
          mime_type: 'image/png',
          name: 'W2B.png',
          content: logoBase64
        });
      }
    }

    const bodyObj = {
      from: { address: emailData.fromAddress || process.env.SMTP_FROM || 'noreply@way2better.com', name: emailData.fromName || 'WAY2BETTER' },
      to: [{ email_address: { address: emailData.to, name: emailData.toName || '' } }],
      reply_to: emailData.replyTo ? [{ address: emailData.replyTo }] : undefined,
      subject: emailData.subject,
      htmlbody: htmlBody,
      textbody: emailData.text
    };
    if (inlineImages.length > 0) {
      bodyObj.inline_images = inlineImages;
    }
    if (ccList.length > 0) {
      bodyObj.cc = ccList.map((address) => ({ email_address: { address, name: 'WAY2BETTER Support' } }));
    }
    const payload = JSON.stringify(bodyObj);

    const authToken = token.startsWith('Zoho-enczapikey ') ? token : `Zoho-enczapikey ${token}`;
    const options = {
      hostname: 'api.zeptomail.in',
      port: 443,
      path: '/v1.1/email',
      method: 'POST',
      ca: getTrustedCaCertificates(),
      rejectUnauthorized: true,
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'Authorization': authToken,
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 12000
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ success: true, provider: 'zeptomail_api', response: data });
        } else {
          reject(new Error(`ZeptoMail API returned ${res.statusCode}: ${data}`));
        }
      });
    });

    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('ZeptoMail API timeout')); });
    req.write(payload);
    req.end();
  });
}

/**
 * Send email via Resend API
 */
async function sendViaResendApi(apiKey, emailData) {
  return new Promise((resolve, reject) => {
    const ccList = normalizeCcList(emailData.cc, emailData.to);
    const bodyObj = {
      from: `${emailData.fromName || 'Way2Better'} <${emailData.fromAddress || 'noreply@way2better.com'}>`,
      to: [emailData.to],
      reply_to: emailData.replyTo,
      subject: emailData.subject,
      html: emailData.html,
      text: emailData.text
    };
    if (ccList.length > 0) {
      bodyObj.cc = ccList;
    }
    const payload = JSON.stringify(bodyObj);

    const options = {
      hostname: 'api.resend.com',
      port: 443,
      path: '/emails',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 10000
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ success: true, provider: 'resend_api', response: data });
        } else {
          reject(new Error(`Resend API returned ${res.statusCode}: ${data}`));
        }
      });
    });

    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Resend API timeout')); });
    req.write(payload);
    req.end();
  });
}

/**
 * Send email via Native Node.js SMTP Transport
 */
async function sendViaNativeSmtp(config, emailData) {
  return new Promise((resolve, reject) => {
    const host = config.host;
    const port = parseInt(config.port || '587', 10);
    const user = config.user;
    const pass = config.pass;
    const isSecure = port === 465;

    const ccList = normalizeCcList(emailData.cc, emailData.to);
    const allRecipients = [emailData.to, ...ccList];
    let rcptIndex = 0;

    let socket;
    let step = 0;
    let responseBuffer = '';

    function sendCommand(cmd) {
      socket.write(cmd + '\r\n');
    }

    function cleanup() {
      if (socket && !socket.destroyed) {
        socket.end();
      }
    }

    const onData = (data) => {
      responseBuffer += data.toString();
      const lines = responseBuffer.split('\r\n');
      responseBuffer = lines.pop();

      for (const line of lines) {
        if (!line) continue;
        const code = parseInt(line.substring(0, 3), 10);

        if (step === 0 && code === 220) {
          step = 1;
          sendCommand(`EHLO ${host}`);
        } else if (step === 1 && code === 250 && !line.startsWith('250-')) {
          if (!isSecure && config.tls !== false) {
            step = 2;
            sendCommand('STARTTLS');
          } else if (user && pass) {
            step = 4;
            sendCommand('AUTH LOGIN');
          } else {
            step = 6;
            sendCommand(`MAIL FROM:<${emailData.fromAddress || 'noreply@way2better.com'}>`);
          }
        } else if (step === 2 && code === 220) {
          // Upgrade to TLS
          step = 3;
          const tlsSocket = tls.connect({
            socket: socket,
            host: host,
            rejectUnauthorized: false
          }, () => {
            socket = tlsSocket;
            socket.on('data', onData);
            socket.on('error', onError);
            sendCommand(`EHLO ${host}`);
          });
        } else if (step === 3 && code === 250 && !line.startsWith('250-')) {
          if (user && pass) {
            step = 4;
            sendCommand('AUTH LOGIN');
          } else {
            step = 6;
            sendCommand(`MAIL FROM:<${emailData.fromAddress || 'noreply@way2better.com'}>`);
          }
        } else if (step === 4 && code === 334) {
          step = 5;
          sendCommand(Buffer.from(user).toString('base64'));
        } else if (step === 5 && code === 334) {
          step = 6;
          sendCommand(Buffer.from(pass).toString('base64'));
        } else if (step === 6 && code === 235) {
          step = 7;
          sendCommand(`MAIL FROM:<${emailData.fromAddress || 'noreply@way2better.com'}>`);
        } else if (step === 7 && code === 250) {
          step = 8;
          rcptIndex = 0;
          sendCommand(`RCPT TO:<${allRecipients[rcptIndex]}>`);
        } else if (step === 8 && code === 250) {
          rcptIndex += 1;
          if (rcptIndex < allRecipients.length) {
            sendCommand(`RCPT TO:<${allRecipients[rcptIndex]}>`);
          } else {
            step = 9;
            sendCommand('DATA');
          }
        } else if (step === 9 && code === 354) {
          step = 10;
          const mimeMessage = [
            `From: "${emailData.fromName || 'Way2Better'}" <${emailData.fromAddress || 'noreply@way2better.com'}>`,
            `To: ${emailData.to}`,
            ccList.length > 0 ? `Cc: ${ccList.join(', ')}` : '',
            emailData.replyTo ? `Reply-To: ${emailData.replyTo}` : '',
            `Subject: ${emailData.subject}`,
            'MIME-Version: 1.0',
            'Content-Type: text/html; charset=UTF-8',
            '',
            emailData.html,
            '',
            '.'
          ].filter(Boolean).join('\r\n');
          sendCommand(mimeMessage);
        } else if (step === 10 && code === 250) {
          step = 11;
          sendCommand('QUIT');
          cleanup();
          resolve({ success: true, provider: 'smtp', host });
        } else if (code >= 400) {
          cleanup();
          reject(new Error(`SMTP Error (${code}): ${line}`));
        }
      }
    };

    const onError = (err) => {
      cleanup();
      reject(err);
    };

    if (isSecure) {
      socket = tls.connect(port, host, { rejectUnauthorized: false });
    } else {
      socket = net.connect(port, host);
    }

    socket.on('data', onData);
    socket.on('error', onError);
    socket.setTimeout(12000, () => {
      cleanup();
      reject(new Error('SMTP connection timed out'));
    });
  });
}

/**
 * Master dispatcher for sending emails
 */
export async function sendEmail(emailData) {
  const env = process.env;
  let dispatchResult = {
    success: false,
    mode: 'failed',
    deliveryStatus: 'failed',
    providerResponse: null,
    error: null
  };

  // 1. Try ZeptoMail Token API
  if (env.ZEPTOMAIL_TOKEN || env.SMTP_PASS?.startsWith('zoho_') || env.EMAIL_PROVIDER === 'zeptomail') {
    const token = env.ZEPTOMAIL_TOKEN || env.SMTP_PASS;
    if (token && !token.includes('your_')) {
      try {
        const res = await sendViaZeptoMailApi(token, emailData);
        dispatchResult = {
          success: true,
          mode: 'zeptomail_api',
          deliveryStatus: 'accepted_by_provider',
          providerResponse: res.response,
          error: null,
          details: res
        };
      } catch (e) {
        console.warn('⚠️ ZeptoMail API attempt error, falling back:', e.message);
        dispatchResult.error = e.message;
      }
    }
  }

  // 2. Try Resend API
  if (!dispatchResult.success && env.RESEND_API_KEY && !env.RESEND_API_KEY.includes('your_')) {
    try {
      const res = await sendViaResendApi(env.RESEND_API_KEY, emailData);
      dispatchResult = {
        success: true,
        mode: 'resend_api',
        deliveryStatus: 'accepted_by_provider',
        providerResponse: res.response,
        error: null,
        details: res
      };
    } catch (e) {
      console.warn('⚠️ Resend API attempt error, falling back:', e.message);
      dispatchResult.error = e.message;
    }
  }

  // 3. Try Native SMTP
  if (!dispatchResult.success && env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && !env.SMTP_PASS.includes('your_')) {
    try {
      const res = await sendViaNativeSmtp({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT || '587',
        user: env.SMTP_USER,
        pass: env.SMTP_PASS
      }, emailData);
      dispatchResult = {
        success: true,
        mode: 'smtp',
        deliveryStatus: 'accepted_by_provider',
        providerResponse: JSON.stringify(res),
        error: null,
        details: res
      };
    } catch (e) {
      console.warn('⚠️ Native SMTP attempt error, falling back:', e.message);
      dispatchResult.error = e.message;
    }
  }

  // Record in persistent audit log (strictly recording true provider acceptance vs failure)
  // Security: redact sensitive secrets (such as OTP codes) before persisting to audit logs
  const redactList = Array.isArray(emailData.redactSecrets) ? emailData.redactSecrets.filter(Boolean) : [];
  let auditHtml = emailData.html;
  let auditText = emailData.text;
  if (redactList.length > 0 || emailData.type === 'EMAIL_VERIFICATION_OTP') {
    for (const secret of redactList) {
      const escaped = String(secret).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'g');
      if (typeof auditHtml === 'string') auditHtml = auditHtml.replace(rx, '••••••');
      if (typeof auditText === 'string') auditText = auditText.replace(rx, '••••••');
    }
  }

  const ccList = normalizeCcList(emailData.cc, emailData.to);
  const auditRecord = {
    id: `EML-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp: new Date().toISOString(),
    to: emailData.to,
    cc: ccList,
    from: `${emailData.fromName || 'WAY2BETTER'} <${emailData.fromAddress || process.env.SMTP_FROM || 'noreply@way2better.com'}>`,
    subject: emailData.subject,
    type: emailData.type || 'NOTIFICATION',
    dispatchMode: dispatchResult.mode,
    deliveryStatus: dispatchResult.deliveryStatus,
    dispatched: dispatchResult.success,
    providerResponse: dispatchResult.providerResponse,
    error: dispatchResult.error,
    html: auditHtml,
    text: auditText
  };

  logSentEmail(auditRecord);

  return {
    ...dispatchResult,
    auditId: auditRecord.id,
    record: auditRecord
  };
}

/**
 * Generate Team Alert Notification Email (HTML & Text)
 */
export function generateTeamAlertEmail(inquiry) {
  const {
    id,
    collegeName,
    location,
    contactName,
    designation,
    email,
    phone,
    studentStrength,
    preferredDateTime,
    notes,
    calculatorSnapshot,
    createdAt
  } = inquiry;

  const formattedDate = createdAt ? new Date(createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : new Date().toLocaleString();
  const safeCollegeName = escapeHtml(collegeName || 'Institution');
  const safeContactName = escapeHtml(contactName || 'Institutional Leader');
  const safeEmail = escapeHtml(email || '');
  const safePhone = escapeHtml(phone || 'Not Provided');

  const calcSectionHtml = calculatorSnapshot
    ? renderDetailCard({
        title: 'Institutional ROI & Workload Audit Snapshot',
        rows: [
          { label: 'Total Student Cohort', value: calculatorSnapshot.totalStudents || studentStrength || 'N/A' },
          { label: 'Staff Hours Saved', value: `${calculatorSnapshot.hoursSaved || '1,080'} Hrs / Month`, color: '#0284c7' },
          { label: 'Faculty Capacity Released', value: `~${calculatorSnapshot.fteFreed || '6.8'} FTEs`, color: '#047857' },
          { label: 'Estimated Net Operational Value', value: `₹${calculatorSnapshot.netSavings || '12.5 L'} / Year`, color: '#065f46' },
          { label: 'Placement Conversion Goal', value: `${calculatorSnapshot.currentRate || '55'}% → ${calculatorSnapshot.targetRate || '75'}%`, color: '#b45309' }
        ]
      })
    : '';

  const leadProfileHtml = renderDetailCard({
    title: 'Lead Contact & Institution Profile',
    rows: [
      { label: 'Reference ID', value: id || 'N/A', mono: true, color: '#1d4ed8' },
      { label: 'Received', value: formattedDate, bold: false },
      { label: 'Institution / University', value: collegeName || 'Not Specified' },
      { label: 'Campus Location', value: location || 'Not Specified', bold: false },
      { label: 'Decision Maker / Contact', value: contactName || 'Institutional Leader' },
      { label: 'Designation / Role', value: designation || 'Institutional Leader', bold: false },
      {
        label: 'Official Institutional Email',
        value: safeEmail ? `<a href="mailto:${safeEmail}" style="color:#1d4ed8; font-weight:700; text-decoration:none;">${safeEmail}</a>` : 'Not Provided',
        isHtml: true
      },
      {
        label: 'Phone / WhatsApp',
        value: phone ? `<a href="tel:${safePhone}" style="color:#0f172a; font-weight:700; text-decoration:none;">${safePhone}</a>` : 'Not Provided',
        isHtml: true
      },
      { label: 'Graduating Cohort Size', value: studentStrength || 'Not Specified' },
      {
        label: 'Preferred Date & Time',
        value: preferredDateTime ? new Date(preferredDateTime).toLocaleString('en-IN') : 'Immediate / Earliest Slot',
        color: '#047857'
      }
    ]
  });

  const actionButtonsHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 4px;">
      <tr>
        <td align="center">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td class="w2b-stack-col" style="padding:0 6px;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" class="w2b-btn-table" style="border-collapse:separate;">
                  <tr>
                    <td align="center" bgcolor="#1d4ed8" style="background-color:#1d4ed8; border-radius:8px;">
                      <a href="mailto:${safeEmail}?subject=Way2Better%20Institutional%20Consultation%20Briefing%20for%20${encodeURIComponent(collegeName || '')}" class="w2b-btn-link" style="display:inline-block; padding:12px 22px; font-size:13px; font-weight:700; color:#ffffff; text-decoration:none; border-radius:8px;">
                        Reply to ${safeContactName}
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
              ${
                phone
                  ? `<td class="w2b-stack-col" style="padding:0 6px;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" class="w2b-btn-table" style="border-collapse:separate;">
                  <tr>
                    <td align="center" bgcolor="#0f172a" style="background-color:#0f172a; border-radius:8px;">
                      <a href="tel:${safePhone}" class="w2b-btn-link" style="display:inline-block; padding:12px 22px; font-size:13px; font-weight:700; color:#ffffff; text-decoration:none; border-radius:8px;">
                        Call Decision Maker
                      </a>
                    </td>
                  </tr>
                </table>
              </td>`
                  : ''
              }
            </tr>
          </table>
        </td>
      </tr>
    </table>
  `;

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      A new institutional consultation and demonstration lead has been received for <strong>${safeCollegeName}</strong>.
    </p>
    ${leadProfileHtml}
    ${renderCalloutBox({
      title: 'Key Objectives / Departmental Notes',
      body: notes || 'No custom notes provided by institution.',
      tone: 'neutral'
    })}
    ${calcSectionHtml}
    ${actionButtonsHtml}
  `;

  const html = renderMasterEmailTemplate({
    title: 'New Institutional Consultation Lead',
    preheader: `VIP Consultation Lead from ${collegeName || 'Institution'} (${contactName || 'Leader'})`,
    category: 'internal_alert',
    badge: 'VIP Consultation Lead',
    badgeTone: 'success',
    heading: collegeName || 'New Institutional Consultation Lead',
    bodyHtml,
    footerNote: 'Way2Better University Solutions Directorate • Automated Campus Lead Dispatcher'
  });

  const text = `
[NEW INSTITUTIONAL DEMO & CONSULTATION LEAD]
Reference ID: ${id}
Received: ${formattedDate}

Institution: ${collegeName}
Location: ${location || 'Not Specified'}
Contact Person: ${contactName}
Designation: ${designation || 'Institutional Leader'}
Email: ${email}
Phone: ${phone}
Cohort Size: ${studentStrength || 'Not Specified'}
Preferred Time: ${preferredDateTime || 'Immediate'}

Objectives/Notes:
${notes || 'None'}

Way2Better University Solutions Team
${renderGlobalFooterText()}
  `.trim();

  return { html, text };
}

/**
 * Generate Client Acknowledgement Email (HTML & Text)
 */
export function generateClientAcknowledgementEmail(inquiry) {
  const {
    id,
    collegeName,
    contactName,
    preferredDateTime,
    studentStrength,
    location
  } = inquiry;

  const safeCollegeName = escapeHtml(collegeName || 'your institution');
  const safeContactName = sanitizeText(contactName || 'Institutional Leader', 100);

  const summaryHtml = renderDetailCard({
    title: 'Request Details Summary',
    rows: [
      { label: 'Reference ID', value: id || 'N/A', mono: true, color: '#1d4ed8' },
      { label: 'Institution', value: collegeName || 'Not Specified' },
      location ? { label: 'Campus Location', value: location, bold: false } : null,
      studentStrength ? { label: 'Graduating Cohort', value: studentStrength, bold: false } : null,
      {
        label: 'Requested Timing',
        value: preferredDateTime ? new Date(preferredDateTime).toLocaleString('en-IN') : 'Scheduled within 24–48 Business Hours',
        color: '#047857'
      }
    ].filter(Boolean)
  });

  const nextSteps = [
    {
      title: '1. Request Confirmation',
      desc: 'You will receive an acknowledgement email confirming that we have received your request successfully.',
      accent: '#047857'
    },
    {
      title: '2. Requirement Discussion',
      desc: 'A member of our team will contact you to understand your institution’s requirements, goals, and areas where the platform can provide support.',
      accent: '#0284c7'
    },
    {
      title: '3. Personalized Demonstration',
      desc: 'Based on your requirements, we will schedule a convenient online session to demonstrate the relevant features and explain how the platform can be used by your team.',
      accent: '#1d4ed8'
    },
    {
      title: '4. Trial or Next Steps',
      desc: 'If required, we can provide access to a trial environment so your team can explore the platform and understand its workflows. We will then discuss the appropriate next steps based on your requirements.',
      accent: '#0f172a'
    }
  ];

  const stepsHtml = nextSteps
    .map(
      (step) => `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:12px; background-color:#f8fafc; border-left:3px solid ${step.accent}; border-radius:0 8px 8px 0;">
        <tr>
          <td style="padding:12px 16px;">
            <div style="font-size:13px; font-weight:700; color:#0f172a; margin-bottom:4px;">${step.title}</div>
            <div style="font-size:12px; color:#475569; line-height:1.6;">${step.desc}</div>
          </td>
        </tr>
      </table>`
    )
    .join('');

  const bodyHtml = `
    <p style="margin:0 0 18px; color:#334155;">
      Thank you for reaching out to Way2Better. We have received your consultation and demonstration request for <strong>${safeCollegeName}</strong>.
    </p>
    ${summaryHtml}
    <div style="margin:24px 0 18px;">
      <h2 style="margin:0 0 8px; font-size:16px; font-weight:800; color:#0f172a;">What Happens Next,</h2>
      <p style="margin:0 0 16px; font-size:13px; color:#475569; line-height:1.6;">
        Once you submit your consultation or demo request, our team will review the information you have provided and get in touch with you.
      </p>
      ${stepsHtml}
    </div>
    <p style="margin:20px 0 0; padding-top:16px; border-top:1px solid #e2e8f0; font-size:13px; color:#475569; line-height:1.6;">
      If you have any questions, please feel free to reach out to us at
      <a href="mailto:${WAY2BETTER_BRAND.emails.info}" style="color:#1d4ed8; font-weight:700; text-decoration:none;">${WAY2BETTER_BRAND.emails.info}</a>
      or call <a href="tel:${WAY2BETTER_BRAND.phoneHref}" style="color:#1d4ed8; font-weight:700; text-decoration:none;">${WAY2BETTER_BRAND.phoneDisplay}</a>.
    </p>
    <p style="margin:22px 0 0; font-size:13px; color:#0f172a;">
      Warm regards,<br>
      <strong>Way2Better Technologies</strong><br>
      <span style="color:#64748b; font-size:12px;">University Solutions Directorate</span>
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Consultation Confirmed - Way2Better',
    preheader: `Your consultation request for ${collegeName || 'your institution'} has been received.`,
    category: 'contact_confirmation',
    badge: 'Request Received',
    badgeTone: 'success',
    heading: 'Consultation Request Confirmed',
    greeting: `Dear ${safeContactName},`,
    bodyHtml
  });

  const text = `
Dear ${contactName},

Thank you for reaching out to Way2Better. We have received your consultation and demonstration request for ${collegeName}.

Request Details:
- Reference ID: ${id}
- Institution: ${collegeName}
- Location: ${location || 'Not Specified'}
- Graduating Cohort: ${studentStrength || 'Not Specified'}
- Requested Timing: ${preferredDateTime || 'Within 24–48 Business Hours'}

What Happens Next,

Once you submit your consultation or demo request, our team will review the information you have provided and get in touch with you.

1. Request Confirmation
You will receive an acknowledgement email confirming that we have received your request successfully.

2. Requirement Discussion
A member of our team will contact you to understand your institution’s requirements, goals, and areas where the platform can provide support.

3. Personalized Demonstration
Based on your requirements, we will schedule a convenient online session to demonstrate the relevant features and explain how the platform can be used by your team.

4. Trial or Next Steps
If required, we can provide access to a trial environment so your team can explore the platform and understand its workflows. We will then discuss the appropriate next steps based on your requirements.

If you have any questions, contact us at info@way2better.com or +91-78698 68867.

Warm regards,
Way2Better Technologies

${renderMarketingAwarenessText()}

${renderGlobalFooterText()}
  `.trim();

  return { html, text };
}

/**
 * Handle complete consultation inquiry email processing
 */
export async function processInquiryEmails(inquiry) {
  const notificationRecipient = process.env.NOTIFICATION_EMAIL || process.env.ADMIN_EMAIL || 'info@way2better.com';

  // 1. Dispatch Team Alert Email
  const alertTemplate = generateTeamAlertEmail(inquiry);
  const alertPromise = sendEmail({
    to: notificationRecipient,
    replyTo: inquiry.email,
    subject: `🏛️ [VIP Lead] New Institutional Consultation: ${inquiry.collegeName} (${inquiry.contactName || 'Leader'})`,
    html: alertTemplate.html,
    text: alertTemplate.text,
    type: 'TEAM_ALERT',
    fromName: 'Way2Better Lead Alert',
    fromAddress: process.env.SMTP_FROM || 'noreply@way2better.com'
  });

  // 2. Dispatch Client Acknowledgement Email
  const ackTemplate = generateClientAcknowledgementEmail(inquiry);
  const ackPromise = sendEmail({
    to: inquiry.email,
    toName: inquiry.contactName,
    replyTo: 'info@way2better.com',
    subject: `Consultation Request Confirmed: Way2Better Institutional Platform (${inquiry.collegeName})`,
    html: ackTemplate.html,
    text: ackTemplate.text,
    type: 'CLIENT_ACKNOWLEDGEMENT',
    fromName: 'Way2Better University Solutions',
    fromAddress: process.env.SMTP_FROM || 'noreply@way2better.com'
  });

  const [alertResult, ackResult] = await Promise.allSettled([alertPromise, ackPromise]);

  console.log(`🔔 [TEAM_ALERT_EMAIL] To: ${notificationRecipient} | Status: ${alertResult.status === 'fulfilled' ? 'OK' : 'ERR'}`);
  console.log(`✉️ [CLIENT_ACKNOWLEDGEMENT_EMAIL] To: ${inquiry.email} | Status: ${ackResult.status === 'fulfilled' ? 'OK' : 'ERR'}`);

  return {
    alert: alertResult.status === 'fulfilled' ? alertResult.value : { error: alertResult.reason?.message },
    acknowledgement: ackResult.status === 'fulfilled' ? ackResult.value : { error: ackResult.reason?.message }
  };
}

const LEADS_FILE = path.join(DATA_DIR, 'leads.json');

/**
 * Server-side recalculation of institutional metrics
 * Guarantees zero reliance on fabricated numbers from client requests
 */
export function recalculateInstitutionalMetrics(rawInputs = {}) {
  const totalStudents = Math.min(1000000, Math.max(50, parseInt(rawInputs.totalStudents) || 1000));
  const supportStudentsPct = Math.min(100, Math.max(1, parseFloat(rawInputs.supportStudentsPct) || 80));
  const staffCount = Math.min(5000, Math.max(1, parseInt(rawInputs.staffCount) || 25));
  const staffHoursPerStudent = Math.min(20, Math.max(0.1, parseFloat(rawInputs.staffHoursPerStudent || rawInputs.staffHoursPerStudentMonth) || 1.5));
  const monthlyStaffCost = Math.min(1000000, Math.max(5000, parseFloat(rawInputs.monthlyStaffCost) || 35000));
  const mentorshipPct = Math.min(100, Math.max(0, parseFloat(rawInputs.mentorshipPct || rawInputs.mentorshipStudentsPct) || 60));
  const mentorshipSessions = Math.min(20, Math.max(0.5, parseFloat(rawInputs.mentorshipSessions || rawInputs.mentorshipSessionsPerMonth) || 2.0));
  const skillGapPct = Math.min(100, Math.max(0, parseFloat(rawInputs.skillGapPct || rawInputs.skillGapStudentsPct) || 75));
  const trainingPct = Math.min(100, Math.max(0, parseFloat(rawInputs.trainingPct || rawInputs.trainingStudentsPct) || 65));
  const languagesCount = Math.min(50, Math.max(1, parseInt(rawInputs.languagesCount) || 4));
  const platformsCount = Math.min(100, Math.max(1, parseInt(rawInputs.platformsCount || rawInputs.platformsEvaluatedPerMonth) || 5));
  const monitoredStudents = Math.min(totalStudents, Math.max(0, parseInt(rawInputs.monitoredStudents || rawInputs.studentsMonitoredManually) || Math.round(totalStudents * 0.70)));
  const coordHours = Math.min(2000, Math.max(10, parseFloat(rawInputs.coordHours || rawInputs.monthlyCoordinationHours) || 120));
  const currentRate = Math.min(99, Math.max(1, parseFloat(rawInputs.currentRate || rawInputs.currentPerformancePct) || 55));
  const targetRate = Math.min(100, Math.max(currentRate, parseFloat(rawInputs.targetRate || rawInputs.targetPerformancePct) || 75));

  const workingHours = Math.min(300, Math.max(80, parseInt(rawInputs.workingHours || rawInputs.workingHoursPerMonth) || 160));
  const mentorshipDurationMins = Math.min(180, Math.max(10, parseInt(rawInputs.mentorshipDurationMins || rawInputs.mentorshipSessionDurationMins) || 30));
  const assessmentMins = Math.min(180, Math.max(10, parseInt(rawInputs.assessmentMins || rawInputs.skillGapAssessmentMinsPerStudent) || 45));
  const oppResearchHrs = Math.min(80, Math.max(1, parseInt(rawInputs.oppResearchHrs || rawInputs.opportunityResearchHrsPerPlatform) || 8));

  const support = Math.round(totalStudents * (supportStudentsPct / 100));
  const mentorship = Math.round(totalStudents * (mentorshipPct / 100));
  const skillGap = Math.round(totalStudents * (skillGapPct / 100));
  const training = Math.round(totalStudents * (trainingPct / 100));

  const directSupport = support * staffHoursPerStudent;
  const mentorshipH = mentorship * mentorshipSessions * (mentorshipDurationMins / 60);
  const skillAssH = (skillGap * (assessmentMins / 60)) / 3;
  const trainCoordH = (training * 0.8) / 3;
  const oppResH = platformsCount * oppResearchHrs;
  const multiCoordH = (directSupport + mentorshipH) * (Math.max(0, languagesCount - 1) * 0.12);
  const reportH = coordHours * 0.20;
  const adminH = (directSupport + mentorshipH + skillAssH) * 0.15;

  const totalTradMonthly = Math.round(
    directSupport + mentorshipH + skillAssH + trainCoordH + oppResH + multiCoordH + reportH + adminH
  );

  const tradFTE = (totalTradMonthly / workingHours).toFixed(1);
  const hourlyCost = monthlyStaffCost / workingHours;
  const tradAnnual = Math.round(totalTradMonthly * hourlyCost * 12);
  const tradAnnualLakhs = (tradAnnual / 100000).toFixed(1);

  // Way2Better Model
  const w2bDirect = directSupport * 0.15;
  const w2bMent = mentorshipH * 0.50;
  const w2bSkill = skillAssH * 0.20;
  const w2bTrain = trainCoordH * 0.10;
  const w2bOpp = oppResH * 0.20;
  const w2bMulti = multiCoordH * 0.25;
  const w2bReport = reportH * 0.15;
  const w2bAdmin = adminH * 0.30;

  const totalW2BMonthly = Math.round(
    w2bDirect + w2bMent + w2bSkill + w2bTrain + w2bOpp + w2bMulti + w2bReport + w2bAdmin
  );

  const w2bFTE = (totalW2BMonthly / workingHours).toFixed(1);
  const capacityRelHours = Math.max(0, totalTradMonthly - totalW2BMonthly);
  const capacityRelFTE = (capacityRelHours / workingHours).toFixed(1);

  let pricePerStudent = 3000;
  if (totalStudents < 250) pricePerStudent = 4000;
  else if (totalStudents < 500) pricePerStudent = 3600;
  else if (totalStudents < 1000) pricePerStudent = 3300;
  else if (totalStudents < 2500) pricePerStudent = 3000;
  else if (totalStudents < 5000) pricePerStudent = 2500;
  else pricePerStudent = 2000;

  const w2bAnnualSub = Math.round(totalStudents * pricePerStudent);
  const w2bAnnualLakhs = (w2bAnnualSub / 100000).toFixed(1);
  const w2bMonthlySub = Math.round(w2bAnnualSub / 12);
  const w2bMonthlyLakhs = (w2bMonthlySub / 100000).toFixed(2);

  const netSavings = Math.max(0, tradAnnual - w2bAnnualSub);
  const netSavingsLakhs = (netSavings / 100000).toFixed(1);
  const savingsPct = Math.round((netSavings / Math.max(1, tradAnnual)) * 100);

  const w2bHoursPerStudent = (totalW2BMonthly / Math.max(1, support)) || 0.4;
  const addCoverage = Math.round(capacityRelHours / Math.max(0.2, w2bHoursPerStudent));
  const gap = (targetRate - currentRate).toFixed(1);

  return {
    inputs: {
      totalStudents,
      supportStudentsPct,
      staffCount,
      staffHoursPerStudent,
      monthlyStaffCost,
      mentorshipPct,
      mentorshipSessions,
      skillGapPct,
      trainingPct,
      languagesCount,
      platformsCount,
      monitoredStudents,
      coordHours,
      currentRate,
      targetRate
    },
    metrics: {
      supportStudents: support,
      totalTraditionalMonthlyHours: totalTradMonthly,
      traditionalFTE: tradFTE,
      traditionalAnnualCost: tradAnnual,
      traditionalAnnualCostLakhs: tradAnnualLakhs,
      totalWay2BetterMonthlyHours: totalW2BMonthly,
      way2BetterFTE: w2bFTE,
      capacityReleasedHours: capacityRelHours,
      capacityReleasedFTE: capacityRelFTE,
      pricePerStudentYear: pricePerStudent,
      way2betterAnnualSubscription: w2bAnnualSub,
      way2betterAnnualLakhs: w2bAnnualLakhs,
      way2betterMonthlyLakhs: w2bMonthlyLakhs,
      netSavingsAnnual: netSavings,
      netSavingsLakhs: netSavingsLakhs,
      savingsPercentage: savingsPct,
      additionalCoverage: addCoverage,
      gapPts: gap
    }
  };
}

/**
 * Persists lead information to storage using concurrency-safe atomic file writes
 */
export async function saveLeadRecord(leadData) {
  try {
    ensureDataDir();
    let leads = [];
    if (fs.existsSync(LEADS_FILE)) {
      try {
        leads = JSON.parse(fs.readFileSync(LEADS_FILE, 'utf8'));
      } catch {
        leads = [];
      }
    }

    const leadRecord = {
      id: leadData.id || `LEAD-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      calculator_type: sanitizeText(leadData.calculator_type || 'career_readiness', 40),
      user_type: sanitizeText(leadData.user_type || 'student', 20),
      email: sanitizeText(leadData.email, 120),
      name: sanitizeText(leadData.name || '', 100),
      institution_name: sanitizeText(leadData.institution_name || leadData.college || '', 120),
      calculation_inputs: leadData.calculation_inputs || {},
      calculation_result: leadData.calculation_result || {},
      overall_score: Number(leadData.overall_score || leadData.overallScore || 0),
      report_type: sanitizeText(leadData.report_type || 'detailed_report', 40),
      report_generated: true,
      email_sent: Boolean(leadData.email_sent),
      created_at: new Date().toISOString()
    };

    leads.unshift(leadRecord);
    await writeAtomicJson(LEADS_FILE, leads);
    return leadRecord;
  } catch (err) {
    console.error('Error saving lead record safely:', err);
    return null;
  }
}

/**
 * Generate Student Career Readiness Diagnostic Report Email
 */
export function generateStudentReportEmail(data) {
  const student = data.student || {};
  const rawStudentName = sanitizeText(student.name || data.name || 'Student', 80);
  const studentName = escapeHtml(rawStudentName);
  const collegeName = escapeHtml(sanitizeText(student.college || data.college || 'Your College', 100));
  const score = Math.min(100, Math.max(0, Number(data.overallScore ?? 75)));
  const readinessLevel = escapeHtml(sanitizeText(data.readinessLevel || 'Career Accelerator', 80));
  const readinessBadge = escapeHtml(sanitizeText(data.readinessBadge || 'TIER 3 • COMPETITIVE CANDIDATE', 80));
  const readinessSummary = escapeHtml(sanitizeText(data.readinessSummary || 'Your assessment indicates solid career foundation with targeted growth opportunities.', 300));
  const categoryScores = Array.isArray(data.categoryScores) ? data.categoryScores : [];
  const strengths = Array.isArray(data.strengths) ? data.strengths : [];
  const improvementAreas = Array.isArray(data.improvementAreas) ? data.improvementAreas : [];
  const recommendedSteps = Array.isArray(data.recommendedSteps) ? data.recommendedSteps : [];
  const certRef = escapeHtml(sanitizeText(data.certificateRef || `W2B-CR-${Date.now()}`, 50));

  const categoryRowsHtml = categoryScores.map(cat => `
    <tr>
      <td style="padding:9px 10px; border-bottom:1px solid #e2e8f0; font-weight:600; color:#0f172a;">${escapeHtml(cat.categoryName || '')}</td>
      <td style="padding:9px 10px; border-bottom:1px solid #e2e8f0; text-align:center; font-family:SFMono-Regular, Consolas, monospace; font-weight:700; color:#1d4ed8;">${Number(cat.score || 0)}/100</td>
      <td style="padding:9px 10px; border-bottom:1px solid #e2e8f0; text-align:right; font-size:11px; text-transform:capitalize; color:#475569;">${escapeHtml(String(cat.status || 'moderate').replace('_', ' '))}</td>
    </tr>
  `).join('');

  const strengthsHtml = strengths.map(s => `<li style="margin-bottom:6px; color:#334155;">${escapeHtml(String(s))}</li>`).join('');
  const gapsHtml = improvementAreas.map(g => `<li style="margin-bottom:6px; color:#334155;">${escapeHtml(String(g))}</li>`).join('');
  const stepsHtml = recommendedSteps.map((st, idx) => `
    <tr>
      <td valign="top" width="28" style="padding:0 10px 10px 0;">
        <div style="width:22px; height:22px; line-height:22px; background-color:#eff6ff; border:1px solid #bfdbfe; border-radius:999px; text-align:center; font-size:11px; font-weight:700; color:#1d4ed8;">${idx + 1}</div>
      </td>
      <td valign="top" style="padding:2px 0 10px 0; font-size:13px; color:#334155; line-height:1.55;">
        ${escapeHtml(String(st))}
      </td>
    </tr>
  `).join('');

  const bodyHtml = `
    <p style="margin:0 0 22px; color:#475569;">
      Here is your official <strong>Career Readiness Diagnostic Report</strong> evaluated across 25 career and employability dimensions on the Way2Better Career Intelligence Platform.
    </p>

    <!-- Score Hero Box -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px; background-color:#0f172a; border-radius:12px; border:1px solid #1e293b;">
      <tr>
        <td align="center" style="padding:26px 22px; text-align:center; color:#ffffff;">
          <div style="font-size:11px; font-family:SFMono-Regular, Consolas, monospace; text-transform:uppercase; letter-spacing:1.4px; color:#38bdf8; margin-bottom:8px;">
            ${readinessBadge}
          </div>
          <div style="font-size:44px; font-weight:900; font-family:SFMono-Regular, Consolas, monospace; color:#ffffff; line-height:1.05; margin:6px 0;">
            ${score}<span style="font-size:18px; color:#94a3b8; font-weight:400;"> / 100</span>
          </div>
          <div style="font-size:16px; font-weight:700; color:#e0f2fe; margin-bottom:8px;">
            ${readinessLevel}
          </div>
          <div style="font-size:12px; color:#cbd5e1; line-height:1.6; max-width:460px; margin:0 auto;">
            ${readinessSummary}
          </div>
          <div style="margin-top:16px; padding-top:12px; border-top:1px solid #1e293b; font-size:11px; color:#94a3b8; font-family:SFMono-Regular, Consolas, monospace; line-height:1.6;">
            Candidate: <strong style="color:#ffffff;">${studentName}</strong> &bull; Institution: <strong style="color:#ffffff;">${collegeName}</strong><br>
            Credential Ref: <strong style="color:#38bdf8;">${certRef}</strong>
          </div>
        </td>
      </tr>
    </table>

    <!-- 8-Pillar Competency Breakdown -->
    ${categoryScores.length > 0 ? `
    <div style="margin-bottom:24px;">
      <div style="font-size:12px; font-weight:800; color:#0f172a; text-transform:uppercase; letter-spacing:0.6px; margin-bottom:10px; border-bottom:1px solid #e2e8f0; padding-bottom:6px;">
        8-Pillar Competency Breakdown
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse; font-size:12px;">
        <thead>
          <tr style="background-color:#f8fafc; font-size:11px; color:#475569; text-transform:uppercase;">
            <th style="padding:8px 10px; text-align:left; border-bottom:1px solid #e2e8f0;">Competency Dimension</th>
            <th style="padding:8px 10px; text-align:center; border-bottom:1px solid #e2e8f0;">Score</th>
            <th style="padding:8px 10px; text-align:right; border-bottom:1px solid #e2e8f0;">Status</th>
          </tr>
        </thead>
        <tbody>
          ${categoryRowsHtml}
        </tbody>
      </table>
    </div>
    ` : ''}

    <!-- Strengths & Improvement Areas -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:22px;">
      <tr>
        <td class="w2b-stack-col" width="50%" valign="top" style="padding-right:8px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ecfdf5; border:1px solid #a7f3d0; border-radius:10px;">
            <tr>
              <td style="padding:14px 16px;">
                <div style="font-size:12px; font-weight:800; color:#047857; margin-bottom:8px;">Core Strengths</div>
                <ul style="margin:0; padding-left:16px; font-size:12px; line-height:1.55;">
                  ${strengthsHtml || '<li>Strong foundational career orientation</li>'}
                </ul>
              </td>
            </tr>
          </table>
        </td>
        <td class="w2b-stack-col" width="50%" valign="top" style="padding-left:8px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#fffbeb; border:1px solid #fde68a; border-radius:10px;">
            <tr>
              <td style="padding:14px 16px;">
                <div style="font-size:12px; font-weight:800; color:#b45309; margin-bottom:8px;">Priority Growth Areas</div>
                <ul style="margin:0; padding-left:16px; font-size:12px; line-height:1.55;">
                  ${gapsHtml || '<li>Mock interview practice &amp; STAR structuring</li>'}
                </ul>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- Action Steps -->
    ${recommendedSteps.length > 0 ? `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:22px; background-color:#f8fafc; border:1px solid #e2e8f0; border-radius:10px;">
      <tr>
        <td style="padding:18px 20px 10px;">
          <div style="font-size:13px; font-weight:800; color:#0f172a; margin-bottom:12px;">Recommended Action Plan</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            ${stepsHtml}
          </table>
        </td>
      </tr>
    </table>
    ` : ''}

    <p style="margin:8px 0 0; font-size:13px; color:#475569; text-align:center;">
      Unlock your personalized learning roadmap, 24/7 AI tutoring, and verified portfolio builder on Way2Better:
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Your Career Readiness Diagnostic Report',
    preheader: `Your Way2Better Career Readiness Score is ${score}/100 (${data.readinessLevel || 'Career Accelerator'}).`,
    category: 'student_report',
    badge: 'Diagnostic Report Delivery',
    badgeTone: 'info',
    heading: 'Your Career Readiness Diagnostic Report',
    greeting: `Hello ${rawStudentName},`,
    bodyHtml,
    cta: {
      label: 'Continue on Way2Better',
      url: 'https://app.way2better.com/signup?ref=report_email'
    }
  });

  const text = `
YOUR CAREER READINESS DIAGNOSTIC REPORT
Candidate: ${rawStudentName} | College: ${sanitizeText(student.college || data.college || 'Your College', 100)}
Score: ${score}/100 (${sanitizeText(data.readinessLevel || 'Career Accelerator', 80)})
Credential Ref: ${sanitizeText(data.certificateRef || '', 50)}

${sanitizeText(data.readinessSummary || '', 300)}

Core Strengths:
${strengths.map(s => `- ${s}`).join('\n')}

Priority Growth Areas:
${improvementAreas.map(g => `- ${g}`).join('\n')}

Recommended Action Plan:
${recommendedSteps.map((st, i) => `${i + 1}. ${st}`).join('\n')}

Continue your career acceleration at https://app.way2better.com/signup?ref=report_email

${renderMarketingAwarenessText()}

${renderGlobalFooterText()}
  `.trim();

  return { html, text };
}

/**
 * Generate Institutional Executive Impact Report Email
 */
export function generateExecutiveReportEmail(data) {
  const rawCollegeName = sanitizeText(data.institutionName || data.collegeName || data.college || 'Your Institution', 120);
  const rawRecipientName = sanitizeText(data.contactName || data.name || 'Institutional Leader', 80);
  const collegeName = escapeHtml(rawCollegeName);
  const totalStudents = Number(data.totalStudents) || 1000;
  const supportStudents = Number(data.supportStudents) || Math.round(totalStudents * 0.8);
  const netSavingsLakhs = escapeHtml(String(data.netSavingsLakhs || '24.6'));
  const savingsPercentage = Number(data.savingsPercentage) || 58;
  const capacityReleasedHours = Number(data.capacityReleasedHours) || 1080;
  const capacityReleasedFTE = escapeHtml(String(data.capacityReleasedFTE || '6.8'));
  const currentRate = Number(data.currentRate) || 55;
  const targetRate = Number(data.targetRate) || 75;
  const gapPts = escapeHtml(String(data.gapPts || '20.0'));
  const traditionalAnnualCostLakhs = escapeHtml(String(data.traditionalAnnualCostLakhs || '42.5'));
  const way2betterAnnualLakhs = escapeHtml(String(data.way2betterAnnualLakhs || '17.9'));
  const formattedDate = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  const bodyHtml = `
    <p style="margin:0 0 20px; color:#475569;">
      Enclosed is your official <strong>Executive Institutional Impact &amp; Workload Analysis</strong> for <strong>${collegeName}</strong>. This assessment models your campus placement workload, faculty bandwidth redirection, and net financial operational savings.
    </p>

    <!-- Key Findings Card -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px; background-color:#eff6ff; border:1px solid #bfdbfe; border-radius:12px;">
      <tr>
        <td style="padding:18px 18px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:12px;">
            <tr>
              <td align="left" style="font-size:11px; font-weight:800; color:#1e3a8a; text-transform:uppercase; letter-spacing:0.9px;">
                Executive Findings Summary
              </td>
              <td align="right">
                <span style="display:inline-block; font-size:10px; font-family:SFMono-Regular, Consolas, monospace; font-weight:700; color:#1d4ed8; background-color:#dbeafe; padding:2px 8px; border-radius:4px;">
                  CONFIDENTIAL DOSSIER
                </span>
              </td>
            </tr>
          </table>

          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="text-align:center;">
            <tr>
              <td class="w2b-kpi-cell" width="25%" style="padding:4px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff; border:1px solid #dbeafe; border-radius:8px;">
                  <tr>
                    <td align="center" style="padding:10px 4px;">
                      <div style="font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase;">Cohort</div>
                      <div style="font-size:16px; font-weight:800; color:#0f172a; margin:3px 0;">${totalStudents.toLocaleString()}</div>
                      <div style="font-size:9px; color:#64748b;">${supportStudents.toLocaleString()} Supported</div>
                    </td>
                  </tr>
                </table>
              </td>
              <td class="w2b-kpi-cell" width="25%" style="padding:4px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff; border:1px solid #dbeafe; border-radius:8px;">
                  <tr>
                    <td align="center" style="padding:10px 4px;">
                      <div style="font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase;">Hours Saved</div>
                      <div style="font-size:16px; font-weight:800; color:#047857; margin:3px 0;">${capacityReleasedHours.toLocaleString()}h</div>
                      <div style="font-size:9px; color:#047857; font-weight:600;">~${capacityReleasedFTE} FTE Freed</div>
                    </td>
                  </tr>
                </table>
              </td>
              <td class="w2b-kpi-cell" width="25%" style="padding:4px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff; border:1px solid #dbeafe; border-radius:8px;">
                  <tr>
                    <td align="center" style="padding:10px 4px;">
                      <div style="font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase;">Net Savings</div>
                      <div style="font-size:16px; font-weight:800; color:#047857; margin:3px 0;">₹${netSavingsLakhs}L</div>
                      <div style="font-size:9px; color:#047857; font-weight:600;">${savingsPercentage}% Value Gain</div>
                    </td>
                  </tr>
                </table>
              </td>
              <td class="w2b-kpi-cell" width="25%" style="padding:4px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff; border:1px solid #dbeafe; border-radius:8px;">
                  <tr>
                    <td align="center" style="padding:10px 4px;">
                      <div style="font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase;">Target Jump</div>
                      <div style="font-size:16px; font-weight:800; color:#1d4ed8; margin:3px 0;">+${gapPts} pts</div>
                      <div style="font-size:9px; color:#1d4ed8; font-weight:600;">${currentRate}% &rarr; ${targetRate}%</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>

    <!-- Financial Savings Table -->
    <div style="margin-bottom:24px;">
      <div style="font-size:12px; font-weight:800; color:#0f172a; text-transform:uppercase; letter-spacing:0.6px; margin-bottom:10px; border-bottom:1px solid #e2e8f0; padding-bottom:6px;">
        Financial Savings &amp; Value Analysis
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse; font-size:13px; border:1px solid #e2e8f0; border-radius:8px;">
        <tr style="background-color:#f8fafc;">
          <td style="padding:10px 14px; color:#475569; width:56%; border-bottom:1px solid #e2e8f0;">Traditional Faculty / TPO Effort Cost:</td>
          <td style="padding:10px 14px; font-weight:700; color:#be123c; text-align:right; border-bottom:1px solid #e2e8f0;">₹${traditionalAnnualCostLakhs} Lakhs / Year</td>
        </tr>
        <tr>
          <td style="padding:10px 14px; color:#475569; border-bottom:1px solid #e2e8f0;">Way2Better Platform Annual Investment:</td>
          <td style="padding:10px 14px; font-weight:700; color:#1d4ed8; text-align:right; border-bottom:1px solid #e2e8f0;">₹${way2betterAnnualLakhs} Lakhs / Year</td>
        </tr>
        <tr style="background-color:#ecfdf5;">
          <td style="padding:11px 14px; font-weight:800; color:#065f46;">Net Annual Operational Savings:</td>
          <td style="padding:11px 14px; font-weight:900; color:#047857; text-align:right; font-size:14px;">₹${netSavingsLakhs} Lakhs / Year</td>
        </tr>
      </table>
      <p style="font-size:11px; color:#64748b; margin:6px 0 0; font-style:italic;">
        *Net Savings = Traditional Operational Cost (₹${traditionalAnnualCostLakhs} L) - Way2Better Annual Investment (₹${way2betterAnnualLakhs} L).
      </p>
    </div>

    <!-- Three Pillars of Impact -->
    <div style="margin-bottom:22px;">
      <div style="font-size:12px; font-weight:800; color:#0f172a; text-transform:uppercase; letter-spacing:0.6px; margin-bottom:10px; border-bottom:1px solid #e2e8f0; padding-bottom:6px;">
        Key Institutional Transformation Pillars
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:8px; background-color:#f8fafc; border:1px solid #e2e8f0; border-radius:8px;">
        <tr>
          <td style="padding:12px 14px;">
            <div style="font-size:12px; font-weight:700; color:#0f172a; margin-bottom:3px;">1. Accreditation &amp; NIRF/NAAC Alignment</div>
            <div style="font-size:12px; color:#475569; line-height:1.55;">Automated telemetry for NIRF Parameter 3 and NAAC Criterion 5 replacing weeks of manual audit assembly.</div>
          </td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:8px; background-color:#f8fafc; border:1px solid #e2e8f0; border-radius:8px;">
        <tr>
          <td style="padding:12px 14px;">
            <div style="font-size:12px; font-weight:700; color:#0f172a; margin-bottom:3px;">2. Staff Bandwidth Redirection (~${capacityReleasedFTE} FTE)</div>
            <div style="font-size:12px; color:#475569; line-height:1.55;">Reclaims ${capacityReleasedHours.toLocaleString()} hours monthly from spreadsheet logging to strategic Tier-1 recruiter outreach and high-risk counseling.</div>
          </td>
        </tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc; border:1px solid #e2e8f0; border-radius:8px;">
        <tr>
          <td style="padding:12px 14px;">
            <div style="font-size:12px; font-weight:700; color:#0f172a; margin-bottom:3px;">3. Placement Outcome Acceleration</div>
            <div style="font-size:12px; color:#475569; line-height:1.55;">Continuous AI STAR interview practice, dynamic skill roadmaps, and 1-click recruiter vector matching raising placement conversion toward ${targetRate}%.</div>
          </td>
        </tr>
      </table>
    </div>

    <p style="margin:8px 0 0; font-size:13px; color:#475569; text-align:center;">
      Schedule an executive consultation with our University Solutions Directorate to model department-by-department targets:
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Executive Institutional Impact Analysis',
    preheader: `Executive Impact Report for ${rawCollegeName}: ₹${netSavingsLakhs}L estimated annual operational savings.`,
    category: 'executive_report',
    badge: 'Executive Impact Report',
    badgeTone: 'info',
    heading: `Institutional Impact Analysis — ${rawCollegeName}`,
    greeting: `Dear ${rawRecipientName},`,
    bodyHtml,
    cta: {
      label: 'Connect with Solutions Director',
      url: `mailto:${WAY2BETTER_BRAND.emails.info}?subject=Executive%20Consultation%20for%20${encodeURIComponent(rawCollegeName)}`
    },
    footerNote: `Reference Date: ${formattedDate} • Way2Better University Solutions Directorate`
  });

  const text = `
EXECUTIVE INSTITUTIONAL IMPACT REPORT
Institution: ${rawCollegeName}
Target Student Cohort: ${totalStudents.toLocaleString()} (${supportStudents.toLocaleString()} Supported)

Key Findings:
- Estimated Annual Net Savings: ₹${netSavingsLakhs} Lakhs / Year (${savingsPercentage}% Value Gain)
- Monthly Human Effort Redirected: ${capacityReleasedHours.toLocaleString()} Hours (~${capacityReleasedFTE} FTE Freed)
- Placement Performance Target: ${currentRate}% -> ${targetRate}% (+${gapPts} pts)

Financial Analysis:
- Traditional Effort Cost: ₹${traditionalAnnualCostLakhs} L / Year
- Way2Better Annual Investment: ₹${way2betterAnnualLakhs} L / Year
- Net Operational Savings: ₹${netSavingsLakhs} L / Year

${renderMarketingAwarenessText()}

${renderGlobalFooterText()}
  `.trim();

  return { html, text };
}

/**
 * Dispatches student diagnostic report email and saves lead with input validation
 */
export async function processStudentReportEmail(payload) {
  const rawEmail = payload.email || payload.student?.email;
  if (!validateEmail(rawEmail)) {
    throw new Error('Valid email address is required to dispatch report.');
  }

  const email = sanitizeText(rawEmail, 120);
  const studentName = sanitizeText(payload.student?.name || payload.name || 'Candidate', 80);
  const collegeName = sanitizeText(payload.student?.college || payload.college || 'Institution', 100);

  // Validate and clamp score
  const overallScore = Math.min(100, Math.max(0, Number(payload.overallScore ?? 75)));
  const sanitizedPayload = {
    ...payload,
    email,
    name: studentName,
    college: collegeName,
    overallScore,
    student: {
      ...(payload.student || {}),
      email,
      name: studentName,
      college: collegeName
    }
  };

  const template = generateStudentReportEmail(sanitizedPayload);
  const emailResult = await sendEmail({
    to: email,
    toName: studentName,
    replyTo: 'support@way2better.com',
    subject: `Your Career Readiness Diagnostic Report: ${overallScore}/100 (${sanitizedPayload.readinessLevel || 'Career Accelerator'})`,
    html: template.html,
    text: template.text,
    type: 'STUDENT_REPORT',
    fromName: 'Way2Better Career Intelligence',
    fromAddress: process.env.SMTP_FROM || 'noreply@way2better.com'
  });

  const leadRecord = await saveLeadRecord({
    calculator_type: 'career_readiness',
    user_type: 'student',
    email,
    name: studentName,
    institution_name: collegeName,
    calculation_inputs: sanitizedPayload.student || {},
    calculation_result: {
      overallScore,
      readinessLevel: sanitizedPayload.readinessLevel,
      categoryScores: sanitizedPayload.categoryScores,
      certificateRef: sanitizedPayload.certificateRef
    },
    overall_score: overallScore,
    report_type: 'detailed_diagnostic_report',
    email_sent: Boolean(emailResult.success || emailResult.auditId)
  });

  return {
    success: true,
    emailResult,
    leadRecord
  };
}

/**
 * Dispatches institutional executive impact report email with server recalculation and atomic persistence
 */
export async function processExecutiveReportEmail(payload) {
  const rawEmail = payload.email;
  const rawInstitutionName = payload.institutionName || payload.collegeName;

  if (!validateEmail(rawEmail)) {
    throw new Error('Valid official work email is required to generate executive report.');
  }

  if (!rawInstitutionName || !rawInstitutionName.trim()) {
    throw new Error('Institution name is required to generate executive report.');
  }

  const email = sanitizeText(rawEmail, 120);
  const institutionName = sanitizeText(rawInstitutionName, 120);
  const contactName = sanitizeText(payload.contactName || payload.name || 'Institutional Leader', 80);
  const designation = sanitizeText(payload.designation || 'Institutional Leadership', 80);
  const phone = sanitizeText(payload.phone || '', 30);

  // SERVER-SIDE RECALCULATION: Guarantees zero fabricated/tampered calculation values
  const recalculated = recalculateInstitutionalMetrics(payload.calculation || payload);

  const verifiedPayload = {
    email,
    institutionName,
    collegeName: institutionName,
    contactName,
    name: contactName,
    designation,
    phone,
    totalStudents: recalculated.inputs.totalStudents,
    supportStudents: recalculated.metrics.supportStudents,
    staffCount: recalculated.inputs.staffCount,
    traditionalAnnualCostLakhs: recalculated.metrics.traditionalAnnualCostLakhs,
    way2betterAnnualLakhs: recalculated.metrics.way2betterAnnualLakhs,
    netSavingsLakhs: recalculated.metrics.netSavingsLakhs,
    savingsPercentage: recalculated.metrics.savingsPercentage,
    capacityReleasedHours: recalculated.metrics.capacityReleasedHours,
    capacityReleasedFTE: recalculated.metrics.capacityReleasedFTE,
    additionalCoverage: recalculated.metrics.additionalCoverage,
    gapPts: recalculated.metrics.gapPts,
    currentRate: recalculated.inputs.currentRate,
    targetRate: recalculated.inputs.targetRate
  };

  const template = generateExecutiveReportEmail(verifiedPayload);
  const emailResult = await sendEmail({
    to: email,
    toName: contactName,
    replyTo: 'info@way2better.com',
    subject: `🏛️ Executive Institutional Impact Report: ${institutionName} (₹${recalculated.metrics.netSavingsLakhs}L Annual Savings)`,
    html: template.html,
    text: template.text,
    type: 'INSTITUTIONAL_EXECUTIVE_REPORT',
    fromName: 'Way2Better University Solutions',
    fromAddress: process.env.SMTP_FROM || 'noreply@way2better.com'
  });

  const leadRecord = await saveLeadRecord({
    calculator_type: 'institutional_impact',
    user_type: 'institution',
    email,
    name: contactName,
    institution_name: institutionName,
    calculation_inputs: recalculated.inputs,
    calculation_result: recalculated.metrics,
    overall_score: parseFloat(recalculated.metrics.netSavingsLakhs) || 0,
    report_type: 'executive_impact_report',
    email_sent: Boolean(emailResult.success || emailResult.auditId)
  });

  return {
    success: true,
    emailResult,
    leadRecord
  };
}

/**
 * Format submission date consistently for email templates
 */
function formatSubmissionDate(isoDate) {
  const dateObj = isoDate ? new Date(isoDate) : new Date();
  return dateObj.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }) + " IST";
}

/**
 * Shared Way2Better branded HTML email shell (mobile-responsive, light theme).
 * Delegates directly to the centralized Master Email Template System so every
 * existing and future email automatically inherits the official logo, layout,
 * configurable marketing section, and global footer.
 */
export function renderWay2BetterEmailShell({
  title,
  tagline,
  bodyHtml,
  category = 'welcome',
  badge = '',
  badgeTone = 'info',
  heading = '',
  greeting = '',
  cta = null,
  showMarketingSection,
  showUnsubscribe,
  unsubscribeUrl = '',
  preferencesUrl = '',
  footerNote = 'This is an automated email. Please do not reply directly.'
} = {}) {
  return renderMasterEmailTemplate({
    title: title || 'Way2Better',
    preheader: tagline || title || 'Way2Better',
    category,
    badge,
    badgeTone,
    heading,
    greeting,
    bodyHtml,
    cta,
    showMarketingSection,
    showUnsubscribe,
    unsubscribeUrl,
    preferencesUrl,
    footerNote
  });
}

/**
 * 1. Registration Welcome Email
 * Subject: Welcome to WAY2BETTER – Registration Received
 * To: Customer Email | CC: support@way2better.com
 */
export function generateWelcomeEmail(request) {
  const rawName = request.fullName || 'User';
  const safeName = escapeHtml(rawName);
  const safeEmail = escapeHtml(request.email || '');
  const safeId = escapeHtml(request.id || 'REQ-PENDING');
  const durationDays = request.trialDurationDays || 3;

  const summaryHtml = renderDetailCard({
    title: 'Your Registration Summary',
    rows: [
      { label: 'Registered Email', value: safeEmail, isHtml: true, bold: false },
      { label: 'Reference ID', value: safeId, mono: true, color: '#1d4ed8', isHtml: true },
      {
        label: 'Account Status',
        value: '<span style="display:inline-block; padding:2px 10px; border-radius:999px; background-color:#fef3c7; color:#92400e; font-size:11px; font-weight:700;">Pending Approval</span>',
        isHtml: true
      },
      { label: 'Access Type', value: 'Complimentary Trial', bold: false },
      { label: 'Trial Duration', value: `${durationDays} days` }
    ]
  });

  const bodyHtml = `
    <p style="margin:0 0 18px; color:#334155;">
      We’re delighted that you’ve taken the first step towards connecting with our platform. Thank you for your interest and for choosing <strong>Way2Better</strong>.
    </p>

    <p style="margin:0 0 6px; font-size:15px; font-weight:700; color:#0f172a;">
      Your registration is successfully received!
    </p>
    <p style="margin:0 0 16px; font-size:13px; color:#475569; line-height:1.6;">
      Your registration details have been recorded in our system. Our administration team will review your request and approve your account shortly.
    </p>

    ${summaryHtml}

    <h2 style="margin:20px 0 10px; font-size:15px; font-weight:800; color:#0f172a;">
      What happens next?
    </h2>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px; font-size:13px; color:#334155;">
      <tr>
        <td valign="top" style="padding:5px 10px 5px 0; font-weight:800; color:#1d4ed8; width:20px;">1.</td>
        <td style="padding:5px 0;"><strong>Registration review:</strong> Our administration team will review your registration.</td>
      </tr>
      <tr>
        <td valign="top" style="padding:5px 10px 5px 0; font-weight:800; color:#1d4ed8;">2.</td>
        <td style="padding:5px 0;"><strong>Account approval:</strong> You will receive an email once your account is approved.</td>
      </tr>
      <tr>
        <td valign="top" style="padding:5px 10px 5px 0; font-weight:800; color:#1d4ed8;">3.</td>
        <td style="padding:5px 0;"><strong>Platform activation:</strong> Your account activation instructions will be shared with you.</td>
      </tr>
      <tr>
        <td valign="top" style="padding:5px 10px 5px 0; font-weight:800; color:#1d4ed8;">4.</td>
        <td style="padding:5px 0;"><strong>Explore Way2Better:</strong> Once activated, enjoy your complimentary ${durationDays}-day trial.</td>
      </tr>
    </table>

    ${renderCalloutBox({
      title: 'Our commitment to you',
      body: 'We aim to make your experience simple, transparent and valuable. Our team will keep you informed throughout the registration and approval process.',
      tone: 'info'
    })}

    <p style="margin:18px 0 14px; color:#334155;">
      Thank you once again for connecting with us. We look forward to welcoming you to the <strong>Way2Better</strong> community!
    </p>
    <p style="margin:0; color:#0f172a;">
      Warm regards,<br>
      <strong>Team Way2Better</strong>
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Welcome to Way2Better – Registration Received',
    preheader: `Welcome ${rawName}! Your registration (${request.id || 'REQ-PENDING'}) has been received.`,
    category: 'welcome',
    badge: 'Registration Received',
    badgeTone: 'success',
    heading: `Welcome to Way2Better, ${rawName}!`,
    bodyHtml,
    footerNote: 'This is an automated email. Please do not reply directly.'
  });

  const text = `
Welcome to Way2Better, ${rawName}!

We're delighted that you've taken the first step towards connecting with our platform. Thank you for your interest and for choosing Way2Better.

Your registration is successfully received!
Your registration details have been recorded in our system. Our administration team will review your request and approve your account shortly.

Your registration summary:
- Registered email: ${request.email || ''}
- Reference ID: ${request.id || 'REQ-PENDING'}
- Account status: Pending Approval
- Access type: Complimentary Trial
- Trial duration: ${durationDays} days

What happens next?
1. Registration review: Our administration team will review your registration.
2. Account approval: You will receive an email once your account is approved.
3. Platform activation: Your account activation instructions will be shared with you.
4. Explore Way2Better: Once activated, enjoy your complimentary ${durationDays}-day trial.

Our commitment to you:
We aim to make your experience simple, transparent and valuable. Our team will keep you informed throughout the registration and approval process.

Thank you once again for connecting with us. We look forward to welcoming you to the Way2Better community!

Warm regards,
Team Way2Better

${renderMarketingAwarenessText()}

${renderGlobalFooterText()}
  `.trim();

  return { html, text };
}

export const generateAccessRequestUserEmail = generateWelcomeEmail;

/**
 * 2. Super Admin / Internal Notification Email
 * Subject: New WAY2BETTER Registration – {{Request ID}}
 */
export function generateAccessRequestTeamEmail(request) {
  const safeId = request.id || 'REQ-PENDING';
  const safeName = request.fullName || 'Applicant';
  const safeEmail = request.email || '';
  const safePhone = request.phone || 'Not Provided';
  const requestType = `${request.roleLabel || request.role || 'Student'} Complimentary Trial`;
  const safeInstitution = request.institution || 'Not Specified';
  const submissionDate = formatSubmissionDate(request.createdAt);
  const descriptionText = request.purpose || 'Requesting complimentary 3-day trial access to Way2Better.';
  const marketingUrl = getMarketingBaseUrl();

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      Dear Way2Better Administration Team,<br>
      A new user registration has been submitted and is awaiting Super Admin approval.
    </p>
    ${renderDetailCard({
      title: 'Applicant Details',
      rows: [
        { label: 'Reference ID', value: safeId, mono: true, color: '#1d4ed8' },
        { label: 'Applicant Name', value: safeName },
        { label: 'Email', value: safeEmail, bold: false },
        { label: 'Phone', value: safePhone, bold: false },
        { label: 'Institution', value: safeInstitution, bold: false },
        { label: 'Request Type', value: requestType, bold: false },
        { label: 'Submitted', value: submissionDate, bold: false },
        { label: 'Notes', value: descriptionText, bold: false }
      ]
    })}
    <p style="margin:18px 0 0; color:#0f172a;">
      Regards,<br>
      <strong>Way2Better – Automated Notification</strong>
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: `New Way2Better Registration – ${safeId}`,
    preheader: `New registration from ${safeName} (${safeInstitution}) awaiting approval.`,
    category: 'internal_alert',
    badge: 'Super Admin Notification',
    badgeTone: 'info',
    heading: 'New Registration Received',
    bodyHtml,
    cta: {
      label: 'Review in Super Admin',
      url: `${marketingUrl}/super-admin/access-requests`
    },
    footerNote: 'Internal automated notification.'
  });

  const text = `
Way2Better – New Registration Received
Reference ID: ${safeId}
Applicant: ${safeName} (${safeEmail})
Phone: ${safePhone}
Institution: ${safeInstitution}
Request Type: ${requestType}
Submitted: ${submissionDate}
Notes: ${descriptionText}

Review in Super Admin: ${marketingUrl}/super-admin/access-requests

${renderGlobalFooterText()}
  `.trim();

  return { html, text };
}

/**
 * 3. Approval Confirmation Email
 * Subject: Your WAY2BETTER Account Has Been Approved!
 * To: Customer Email | CC: support@way2better.com
 */
export function generateTrialApprovalEmail(request) {
  const rawName = request.fullName || 'User';
  const safeEmail = request.email || '';
  const approvalDate = formatSubmissionDate(request.approvalDate || request.trialStartAt || new Date().toISOString());
  const expiryDate = formatSubmissionDate(request.trialExpiresAt);
  const platformLoginUrl = request.platformAccessUrl || process.env.PLATFORM_LOGIN_URL || 'https://app.way2better.com/login';
  const durationDays = request.trialDurationDays || 3;

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      <strong style="color:#047857;">Good news!</strong> Your registration with <strong>Way2Better</strong> has been approved. We are pleased to provide you with access to our platform through a complimentary <strong>${durationDays}-day trial</strong>.
    </p>

    ${renderDetailCard({
      title: 'Your Trial Details',
      rows: [
        { label: 'Account', value: safeEmail },
        {
          label: 'Account Status',
          value: '<span style="display:inline-block; padding:2px 10px; border-radius:999px; background-color:#d1fae5; color:#065f46; font-size:11px; font-weight:700;">Approved</span>',
          isHtml: true
        },
        { label: 'Trial Duration', value: `${durationDays} Days` },
        { label: 'Trial Start', value: approvalDate, bold: false },
        { label: 'Trial Expiry', value: expiryDate, color: '#1d4ed8' }
      ]
    })}

    <p style="margin:14px 0 0; color:#334155;">
      You can now access the <strong>Way2Better</strong> platform using the button below. We hope you enjoy exploring the platform!
    </p>
    <p style="margin:20px 0 0; color:#0f172a;">
      Warm regards,<br>
      <strong>Team Way2Better</strong>
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Your Way2Better Account Has Been Approved!',
    preheader: `Your complimentary ${durationDays}-day Way2Better trial is now active.`,
    category: 'trial_approval',
    badge: `Account Approved • ${durationDays}-Day Trial Active`,
    badgeTone: 'success',
    heading: 'Your Account Has Been Approved!',
    greeting: `Dear ${rawName},`,
    bodyHtml,
    cta: {
      label: 'Access Way2Better Platform',
      url: platformLoginUrl,
      subtext: `Direct access link: ${platformLoginUrl}`
    },
    footerNote: 'This is an automated email. Please do not reply directly.'
  });

  const text = `
Dear ${rawName},

Good news! Your registration with Way2Better has been approved.
We are pleased to provide you with access to our platform through a complimentary ${durationDays}-day trial.

Your trial details:
- Account: ${safeEmail}
- Account Status: Approved
- Trial Duration: ${durationDays} Days
- Trial Start: ${approvalDate}
- Trial Expiry: ${expiryDate}

Access Way2Better Platform:
${platformLoginUrl}

We hope you enjoy exploring our platform. Welcome to Way2Better!

Warm regards,
Team Way2Better

${renderGlobalFooterText()}
  `.trim();

  return { html, text };
}

/**
 * 4. Trial Expiry Reminder Email
 * Subject: Your WAY2BETTER Trial Ends Soon
 */
export function generateTrialExpiryReminderEmail(request) {
  const rawName = request.fullName || 'User';
  const safeEmail = request.email || '';
  const expiryDate = formatSubmissionDate(request.trialExpiresAt);
  const remainingText = request.daysRemaining > 1
    ? `${request.daysRemaining} days`
    : `${request.hoursRemaining || 24} hours`;
  const marketingUrl = getMarketingBaseUrl();

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      This is a friendly reminder that your complimentary <strong>Way2Better</strong> trial has <strong>${escapeHtml(remainingText)}</strong> remaining.
    </p>
    ${renderDetailCard({
      title: 'Trial Status',
      rows: [
        { label: 'Account', value: safeEmail },
        { label: 'Time Remaining', value: remainingText, color: '#b45309' },
        { label: 'Trial Expiry', value: expiryDate, color: '#1d4ed8' }
      ]
    })}
    <p style="margin:16px 0 0; color:#334155;">
      To continue uninterrupted access after your trial ends, reach out to our team at
      <a href="mailto:${WAY2BETTER_BRAND.emails.support}" style="color:#1d4ed8; font-weight:600; text-decoration:none;">${WAY2BETTER_BRAND.emails.support}</a>
      or review our plans on <a href="${marketingUrl}/pricing" style="color:#1d4ed8; font-weight:600; text-decoration:none;">way2better.com/pricing</a>.
    </p>
    <p style="margin:20px 0 0; color:#0f172a;">
      Warm regards,<br>
      <strong>Team Way2Better</strong>
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Your Way2Better Trial Ends Soon',
    preheader: `Your complimentary Way2Better trial has ${remainingText} remaining.`,
    category: 'trial_reminder',
    badge: 'Trial Reminder',
    badgeTone: 'warning',
    heading: 'Your Trial Ends Soon',
    greeting: `Dear ${rawName},`,
    bodyHtml,
    cta: {
      label: 'View Plans & Upgrade',
      url: `${marketingUrl}/pricing`
    },
    footerNote: 'This is an automated account reminder.'
  });

  const text = `
Way2Better – Trial Reminder

Dear ${rawName},

Your complimentary Way2Better trial has ${remainingText} remaining and expires on ${expiryDate}.

To continue uninterrupted access, contact support@way2better.com or visit ${marketingUrl}/pricing.

Warm regards,
Team Way2Better

${renderGlobalFooterText()}
  `.trim();

  return { html, text };
}

/**
 * 5. Trial Expired Email
 * Subject: Your WAY2BETTER 3-Day Trial Has Ended
 */
export function generateTrialExpiredEmail(request) {
  const rawName = request.fullName || 'User';
  const safeEmail = escapeHtml(request.email || '');
  const expiryDate = formatSubmissionDate(request.trialExpiresAt);
  const safeExpiryDate = escapeHtml(expiryDate);
  const marketingUrl = getMarketingBaseUrl();

  const bodyHtml = `
    <p style="margin:0 0 16px; color:#334155;">
      Thank you for exploring <strong>Way2Better</strong>. Your complimentary 3-day trial access for <strong>${safeEmail}</strong> expired on <strong>${safeExpiryDate}</strong>.
    </p>
    ${renderCalloutBox({
      title: 'Continue your journey with Way2Better',
      body: 'If you would like to upgrade to full access or onboard your institution, our team is ready to assist you.',
      tone: 'info'
    })}
    <p style="margin:20px 0 0; color:#0f172a;">
      Warm regards,<br>
      <strong>Team Way2Better</strong>
    </p>
  `;

  const html = renderMasterEmailTemplate({
    title: 'Your Way2Better 3-Day Trial Has Ended',
    preheader: 'Your complimentary Way2Better trial has ended. Upgrade or contact our team to continue.',
    category: 'trial_expired',
    badge: 'Trial Access Expired',
    badgeTone: 'neutral',
    heading: 'Your 3-Day Trial Has Ended',
    greeting: `Dear ${rawName},`,
    bodyHtml,
    cta: {
      label: 'Contact Way2Better Team',
      url: `${marketingUrl}/contact`
    }
  });

  const text = `
Way2Better – Trial Access Expired

Dear ${rawName},

Thank you for exploring Way2Better. Your complimentary 3-day trial for ${request.email || ''} expired on ${expiryDate}.

To continue with full access or institutional onboarding, contact support@way2better.com or visit ${marketingUrl}/contact.

Warm regards,
Team Way2Better

${renderMarketingAwarenessText()}

${renderGlobalFooterText()}
  `.trim();

  return { html, text };
}

/**
 * End-to-end registration email dispatch (reusing Contact Us ZeptoMail configuration):
 * Sends the branded WAY2BETTER Registration Welcome email to the customer with CC to support@way2better.com
 */
export async function processAccessRequestEmails(request) {
  const supportCc = process.env.SUPPORT_CC_EMAIL || process.env.SUPPORT_EMAIL || "support@way2better.com";
  const fromAddress = process.env.SMTP_FROM || "noreply@way2better.com";

  const welcomeTemplate = generateWelcomeEmail(request);

  const customerResult = await sendEmail({
    to: request.email,
    toName: request.fullName || "User",
    cc: supportCc,
    subject: "Welcome to WAY2BETTER – Registration Received",
    html: welcomeTemplate.html,
    text: welcomeTemplate.text,
    type: "REGISTRATION_WELCOME",
    fromName: "WAY2BETTER",
    fromAddress
  });

  console.log(
    `✉️ [REGISTRATION_WELCOME_EMAIL] To: ${request.email} | CC: ${supportCc} | Delivered: ${customerResult.success} | Mode: ${customerResult.mode}`
  );

  return {
    user: customerResult,
    welcome: customerResult,
    team: customerResult,
    supportCc: normalizeCcList(supportCc, request.email)
  };
}

/**
 * Dispatch Approval Confirmation Email when Super Admin approves a 3-day trial user
 * Uses the same ZeptoMail configuration with CC to support@way2better.com
 */
export async function processTrialApprovalEmail(request) {
  const supportCc = process.env.SUPPORT_CC_EMAIL || process.env.SUPPORT_EMAIL || "support@way2better.com";
  const fromAddress = process.env.SMTP_FROM || "noreply@way2better.com";
  const template = generateTrialApprovalEmail(request);

  const result = await sendEmail({
    to: request.email,
    toName: request.fullName || "User",
    cc: supportCc,
    subject: "Your WAY2BETTER Account Has Been Approved!",
    html: template.html,
    text: template.text,
    type: "TRIAL_APPROVAL_CONFIRMATION",
    fromName: "WAY2BETTER",
    fromAddress
  });

  console.log(
    `✅ [TRIAL_APPROVAL_EMAIL] To: ${request.email} | CC: ${supportCc} | Delivered: ${result.success} | Mode: ${result.mode}`
  );
  return result;
}

export async function processTrialExpiryReminderEmail(request) {
  const supportCc = process.env.SUPPORT_CC_EMAIL || process.env.SUPPORT_EMAIL || "support@way2better.com";
  const fromAddress = process.env.SMTP_FROM || "noreply@way2better.com";
  const template = generateTrialExpiryReminderEmail(request);

  return sendEmail({
    to: request.email,
    toName: request.fullName || "User",
    cc: supportCc,
    subject: "Your WAY2BETTER Trial Ends Soon",
    html: template.html,
    text: template.text,
    type: "TRIAL_EXPIRY_REMINDER",
    fromName: "WAY2BETTER",
    fromAddress
  });
}

export async function processTrialExpiredEmail(request) {
  const supportCc = process.env.SUPPORT_CC_EMAIL || process.env.SUPPORT_EMAIL || "support@way2better.com";
  const fromAddress = process.env.SMTP_FROM || "noreply@way2better.com";
  const template = generateTrialExpiredEmail(request);

  return sendEmail({
    to: request.email,
    toName: request.fullName || "User",
    cc: supportCc,
    subject: "Your WAY2BETTER 3-Day Trial Has Ended",
    html: template.html,
    text: template.text,
    type: "TRIAL_EXPIRED",
    fromName: "WAY2BETTER",
    fromAddress
  });
}

/**
 * Dispatch Email Verification OTP for the Free Trial / Access Request form.
 * Strictly transactional (no CC, no marketing block, OTP redacted in audit logs & console).
 */
export async function processEmailVerificationOtpEmail({
  email,
  otpCode,
  name = "User",
  expiresInMinutes = 5
} = {}) {
  const fromAddress = process.env.SMTP_FROM || "noreply@way2better.com";
  const template = generateEmailVerificationOtpEmail({
    name: name || "User",
    otpCode,
    expiresInMinutes
  });

  const result = await sendEmail({
    to: email,
    toName: name || "User",
    subject: "Verify Your Email Address | Way2Better",
    html: template.html,
    text: template.text,
    type: "EMAIL_VERIFICATION_OTP",
    fromName: "Way2Better",
    fromAddress,
    redactSecrets: [otpCode]
  });

  // Never log the OTP value in application logs
  console.log(
    `🔐 [EMAIL_OTP] To: ${email} | Delivered: ${result.success} | Mode: ${result.mode}`
  );
  return result;
}
