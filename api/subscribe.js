import crypto from 'crypto';
import {
  sendEmail,
  generateNewsletterConfirmationEmail,
  renderMasterEmailTemplate,
  renderCtaButton,
  getEmailBaseUrl
} from './utils/emailService.js';
import { upsertNewsletterSubscriber } from './utils/crmStore.js';
import { escapeHtml } from './utils/security.js';
import { runFormSecurityPipeline } from './utils/formSecurityGuard.js';
import { consumeVerificationToken } from './utils/emailOtpService.js';
import { recordSecurityEvent } from './utils/securityMonitor.js';

function getConfirmSecret() {
  return process.env.OTP_HMAC_SECRET || process.env.NEWSLETTER_CONFIRM_SECRET || 'w2b-newsletter-optin-secret';
}

/**
 * Generates an HMAC-signed confirmed opt-in token (24h expiry) so newsletter
 * subscriptions verify email ownership before activating and sending welcome emails.
 */
export function createNewsletterOptInToken({ email, name = '', source = 'website_footer', userCategory = '' }) {
  const normalized = String(email || '').trim().toLowerCase();
  const exp = Date.now() + 24 * 60 * 60 * 1000;
  const payload = JSON.stringify({ e: normalized, n: String(name || '').slice(0, 80), s: source, c: userCategory, exp });
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getConfirmSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyNewsletterOptInToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return { valid: false, message: 'Invalid confirmation link.' };
  }
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return { valid: false, message: 'Invalid confirmation link.' };
  const expectedSig = crypto.createHmac('sha256', getConfirmSecret()).update(encoded).digest('base64url');
  const aBuf = Buffer.from(sig, 'utf8');
  const bBuf = Buffer.from(expectedSig, 'utf8');
  if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
    return { valid: false, message: 'Invalid or tampered confirmation link.' };
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed?.e || !parsed?.exp || Date.now() > Number(parsed.exp)) {
      return { valid: false, message: 'This confirmation link has expired. Please subscribe again.' };
    }
    return { valid: true, email: parsed.e, name: parsed.n || '', source: parsed.s || 'website_footer', userCategory: parsed.c || '' };
  } catch {
    return { valid: false, message: 'Invalid confirmation link.' };
  }
}

export default async function handler(req, res) {
  // GET /api/subscribe?action=confirm&token=... — Confirmed Opt-In activation
  if (req.method === 'GET' && String(req.query?.action || '').toLowerCase() === 'confirm') {
    const token = String(req.query?.token || '').trim();
    const check = verifyNewsletterOptInToken(token);
    if (!check.valid) {
      return res.status(400).json({ success: false, message: check.message });
    }
    try {
      const { subscriber, duplicate, resubscribed } = await upsertNewsletterSubscriber({
        email: check.email,
        name: check.name,
        source: check.source,
        userCategory: check.userCategory,
        marketingConsent: true,
        confirmedOptIn: true
      });
      if (!duplicate) {
        try {
          const mailSender = typeof req._mailSender === 'function' ? req._mailSender : sendEmail;
          const mail = generateNewsletterConfirmationEmail({
            email: subscriber.email,
            name: subscriber.name
          });
          await mailSender({
            to: subscriber.email,
            toName: subscriber.name || '',
            subject: 'Welcome to the Way2Better Newsletter',
            type: 'NEWSLETTER_CONFIRMATION',
            html: mail.html,
            text: mail.text
          });
        } catch (mailErr) {
          console.warn('⚠️ Newsletter welcome email failed:', mailErr?.message);
        }
      }
      return res.status(200).json({
        success: true,
        confirmed: true,
        duplicate,
        resubscribed,
        subscriberId: subscriber.id,
        message: 'Your email has been confirmed! You are now subscribed to the Way2Better newsletter.'
      });
    } catch (err) {
      console.error('Error confirming newsletter opt-in:', err?.message || err);
      return res.status(500).json({ success: false, message: 'Unable to confirm subscription right now.' });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    // Centralized security pipeline: Turnstile + Disposable/MX + Honeypot + Rate Limit + Spam
    const guard = await runFormSecurityPipeline(req, {
      formType: 'newsletter',
      rateLimitAction: 'newsletter',
      requireOtp: false,
      requireTurnstile: true,
      requireName: false,
      requireMessage: false,
      turnstileAction: ['newsletter', 'newsletter_subscribe']
    });

    if (!guard.ok) {
      return res.status(guard.status).json(guard.response);
    }

    if (guard.quarantined) {
      return res.status(guard.status).json(guard.response);
    }

    const { cleanBody, email, fullName, sessionId } = guard;
    const verificationToken = String(req.body?.verificationToken || '').trim();
    const mailSender = typeof req._mailSender === 'function' ? req._mailSender : sendEmail;

    // Path A: User already verified email via OTP -> subscribe immediately
    if (verificationToken) {
      const consumed = await consumeVerificationToken({
        email,
        verificationToken,
        sessionId,
        formType: 'newsletter'
      });
      if (!consumed.ok) {
        await recordSecurityEvent({
          eventType: 'failed_otp',
          formSource: 'newsletter',
          riskScore: 60,
          disposition: 'blocked',
          reasons: [consumed.code || 'invalid_otp_token'],
          email,
          ip: guard.clientIp,
          sessionId
        });
        return res.status(403).json({ success: false, code: consumed.code, message: consumed.message });
      }

      const { subscriber, duplicate, resubscribed } = await upsertNewsletterSubscriber({
        email,
        name: fullName || '',
        source: cleanBody.source || 'website_footer',
        userCategory: cleanBody.userCategory || '',
        interestAreas: cleanBody.interestAreas || [],
        marketingConsent: cleanBody.marketingConsent !== false
      });

      await guard.finalizeSuccess(subscriber.id);

      if (!duplicate) {
        const idempLock = await guard.acquireEmailDispatchLock(`newsletter_welcome_${subscriber.id}`);
        if (idempLock.acquired) {
          try {
            const mail = generateNewsletterConfirmationEmail({
              email: subscriber.email,
              name: subscriber.name
            });
            await mailSender({
              to: subscriber.email,
              toName: subscriber.name || '',
              subject: 'Welcome to the Way2Better Newsletter',
              type: 'NEWSLETTER_CONFIRMATION',
              html: mail.html,
              text: mail.text
            });
          } catch (mailErr) {
            console.warn('⚠️ Newsletter confirmation email failed:', mailErr?.message);
          }
        }
      }

      return res.status(200).json({
        success: true,
        confirmed: true,
        duplicate,
        resubscribed,
        subscriberId: subscriber.id,
        message: duplicate
          ? 'You are already subscribed to the Way2Better newsletter.'
          : 'Successfully subscribed to the Way2Better newsletter!'
      });
    }

    // Path B: Confirmed Opt-In (Double Opt-In) — send verification link before activating subscription
    const confirmToken = createNewsletterOptInToken({
      email,
      name: fullName || '',
      source: cleanBody.source || 'website_footer',
      userCategory: cleanBody.userCategory || ''
    });
    const baseUrl = getEmailBaseUrl();
    const confirmUrl = `${baseUrl}/api/subscribe?action=confirm&token=${encodeURIComponent(confirmToken)}`;

    await guard.finalizeSuccess(`optin:${email}`);

    const idempLock = await guard.acquireEmailDispatchLock(`newsletter_optin_${email}`);
    if (idempLock.acquired) {
      try {
        const safeName = escapeHtml(fullName || 'there');
        const bodyHtml = `
          <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#1e293b;">Hi ${safeName},</p>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#1e293b;">
            Thank you for requesting to join the Way2Better Newsletter. To verify your email ownership and complete your subscription, please click the button below:
          </p>
          ${renderCtaButton({ label: 'Confirm My Subscription', href: confirmUrl })}
          <p style="margin:16px 0 0;font-size:13px;color:#64748b;">
            This confirmation link expires in 24 hours. If you did not request this subscription, you can safely ignore this email.
          </p>
        `;
        const html = renderMasterEmailTemplate({
          category: 'transactional',
          title: 'Confirm Your Way2Better Newsletter Subscription',
          preheader: 'Please confirm your email address to activate your Way2Better newsletter subscription.',
          bodyHtml
        });
        await mailSender({
          to: email,
          toName: fullName || '',
          subject: 'Confirm your Way2Better Newsletter subscription',
          type: 'NEWSLETTER_OPTIN_CONFIRMATION',
          html,
          text: `Please confirm your Way2Better newsletter subscription by visiting: ${confirmUrl}`
        });
      } catch (mailErr) {
        console.warn('⚠️ Newsletter opt-in confirmation email failed:', mailErr?.message);
      }
    }

    return res.status(200).json({
      success: true,
      pendingConfirmation: true,
      message: 'Please check your inbox and click the confirmation link to complete your newsletter subscription.'
    });
  } catch (err) {
    console.error('Error processing newsletter subscription:', err?.message || err);
    return res.status(500).json({
      success: false,
      message: 'Unable to complete subscription right now. Please try again.'
    });
  }
}
