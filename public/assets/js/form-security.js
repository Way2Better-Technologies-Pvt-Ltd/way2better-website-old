/**
 * Way2Better Centralized Client-Side Form Security Module
 *
 * Provides reusable protection for all static HTML public forms:
 * - Server-signed formSessionToken & sessionId (from /api/email-otp/config)
 * - Hidden honeypot field injection
 * - Cloudflare Turnstile widget rendering (when enabled on server)
 * - Inline Email OTP verification UI (Send Code, 6-digit Verify, 60s resend cooldown, invalidation on email change)
 *
 * Security note: All checks are enforced authoritatively on the backend; this module
 * supplies the user-facing verification flow and required tokens.
 */
(function (global) {
  'use strict';

  var turnstileScriptPromise = null;

  function loadTurnstileScript() {
    if (global.turnstile) return Promise.resolve(global.turnstile);
    if (turnstileScriptPromise) return turnstileScriptPromise;
    turnstileScriptPromise = new Promise(function (resolve) {
      var script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = function () { resolve(global.turnstile || null); };
      script.onerror = function () { resolve(null); };
      document.head.appendChild(script);
    });
    return turnstileScriptPromise;
  }

  function getOrCreateSessionId() {
    try {
      var existing = sessionStorage.getItem('w2b_form_session_id');
      if (existing) return existing;
      var generated = 'w2b_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
      sessionStorage.setItem('w2b_form_session_id', generated);
      return generated;
    } catch (e) {
      return 'w2b_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
    }
  }

  function attach(formEl, options) {
    if (!formEl) return null;
    var opts = options || {};
    var formType = opts.formType || 'contact';
    var requireOtp = opts.requireOtp !== false;
    var emailInput = opts.emailInput || formEl.querySelector('input[type="email"]');
    var nameInput = opts.nameInput || formEl.querySelector('#first_name, #contact-first-name, [name="name"], [name="fullName"], [name="contactName"]');

    var state = {
      sessionId: getOrCreateSessionId(),
      formSessionToken: '',
      formLoadedAt: Date.now(),
      turnstileEnabled: false,
      turnstileSiteKey: null,
      turnstileToken: '',
      turnstileWidgetId: null,
      challengeId: '',
      verificationToken: '',
      verifiedEmail: '',
      cooldownSeconds: 0,
      cooldownTimer: null
    };

    // 1. Inject hidden honeypot field (invisible to humans, traps automated bots)
    var hpWrap = document.createElement('div');
    hpWrap.setAttribute('aria-hidden', 'true');
    hpWrap.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;';
    var hpInput = document.createElement('input');
    hpInput.type = 'text';
    hpInput.name = 'website_hp';
    hpInput.tabIndex = -1;
    hpInput.autocomplete = 'off';
    hpWrap.appendChild(hpInput);
    formEl.appendChild(hpWrap);

    // 2. Inject Cloudflare Turnstile container (rendered only when configured on backend)
    var turnstileBox = document.createElement('div');
    turnstileBox.className = 'w2b-turnstile-container my-3';
    turnstileBox.style.display = 'none';
    var submitBtn = formEl.querySelector('button[type="submit"]');
    if (submitBtn && submitBtn.parentNode) {
      submitBtn.parentNode.insertBefore(turnstileBox, submitBtn);
    } else {
      formEl.appendChild(turnstileBox);
    }

    // 3. Inject Email OTP Verification Panel right after email input wrapper (when requireOtp)
    var otpUi = null;
    if (requireOtp && emailInput) {
      var panel = document.createElement('div');
      panel.className = 'w2b-otp-panel mt-3 p-3.5 rounded-xl border border-white/10 bg-white/[0.03] space-y-2.5';
      panel.innerHTML =
        '<div class="flex flex-wrap items-center justify-between gap-2">' +
          '<span class="text-xs font-semibold text-slate-300 w2b-otp-label">Email Verification Required</span>' +
          '<button type="button" class="w2b-otp-send-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white transition cursor-pointer">Send Verification Code</button>' +
        '</div>' +
        '<div class="w2b-otp-verify-row hidden flex items-center gap-2">' +
          '<input type="text" inputmode="numeric" maxlength="6" placeholder="Enter 6-digit code" class="w2b-otp-input flex-1 bg-white/5 border border-white/15 rounded-lg px-3 py-2 text-xs text-white tracking-widest focus:outline-none focus:border-cyan-400" />' +
          '<button type="button" class="w2b-otp-verify-btn px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer">Verify</button>' +
        '</div>' +
        '<p class="w2b-otp-status text-xs text-slate-400 m-0"></p>';

      var emailContainer = emailInput.parentNode;
      if (emailContainer && emailContainer.parentNode) {
        emailContainer.parentNode.insertBefore(panel, emailContainer.nextSibling);
      } else {
        formEl.insertBefore(panel, turnstileBox);
      }

      otpUi = {
        panel: panel,
        label: panel.querySelector('.w2b-otp-label'),
        sendBtn: panel.querySelector('.w2b-otp-send-btn'),
        verifyRow: panel.querySelector('.w2b-otp-verify-row'),
        otpInput: panel.querySelector('.w2b-otp-input'),
        verifyBtn: panel.querySelector('.w2b-otp-verify-btn'),
        status: panel.querySelector('.w2b-otp-status')
      };

      function setStatus(msg, tone) {
        otpUi.status.textContent = msg || '';
        otpUi.status.className = 'w2b-otp-status text-xs m-0 ' + (
          tone === 'error' ? 'text-red-400' :
          tone === 'success' ? 'text-emerald-400 font-semibold' :
          'text-slate-400'
        );
      }

      function startCooldown(seconds) {
        if (state.cooldownTimer) clearInterval(state.cooldownTimer);
        state.cooldownSeconds = seconds;
        otpUi.sendBtn.disabled = true;
        otpUi.sendBtn.textContent = 'Resend in ' + state.cooldownSeconds + 's';
        state.cooldownTimer = setInterval(function () {
          state.cooldownSeconds -= 1;
          if (state.cooldownSeconds <= 0) {
            clearInterval(state.cooldownTimer);
            state.cooldownTimer = null;
            otpUi.sendBtn.disabled = false;
            otpUi.sendBtn.textContent = 'Resend Code';
          } else {
            otpUi.sendBtn.textContent = 'Resend in ' + state.cooldownSeconds + 's';
          }
        }, 1000);
      }

      // Invalidate verification if user changes their email address
      emailInput.addEventListener('input', function () {
        var current = (emailInput.value || '').trim().toLowerCase();
        if (state.verifiedEmail && current !== state.verifiedEmail) {
          state.verificationToken = '';
          state.verifiedEmail = '';
          state.challengeId = '';
          otpUi.label.textContent = 'Email Changed — Verification Required';
          otpUi.verifyRow.classList.add('hidden');
          otpUi.sendBtn.classList.remove('hidden');
          setStatus('Email address changed. Please verify your new email address.', 'error');
        }
      });

      otpUi.sendBtn.addEventListener('click', function () {
        var emailVal = (emailInput.value || '').trim().toLowerCase();
        if (!emailVal || emailVal.indexOf('@') === -1) {
          setStatus('Please enter a valid email address first.', 'error');
          emailInput.focus();
          return;
        }
        if (state.turnstileEnabled && !state.turnstileToken) {
          setStatus('Please complete the security check below first.', 'error');
          return;
        }
        otpUi.sendBtn.disabled = true;
        otpUi.sendBtn.textContent = 'Sending...';
        setStatus('Sending verification code to ' + emailVal + '...', 'info');

        var endpoint = state.challengeId ? '/api/email-otp/resend' : '/api/email-otp/send';
        fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-W2B-Session': state.sessionId
          },
          body: JSON.stringify({
            email: emailVal,
            fullName: nameInput ? (nameInput.value || '').trim() : '',
            sessionId: state.sessionId,
            formType: formType,
            turnstileToken: state.turnstileToken,
            website_hp: hpInput.value || ''
          })
        })
          .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, data: d }; }); })
          .then(function (res) {
            // Reset Turnstile widget after token consumption so a fresh token is ready for final submission
            resetTurnstile();
            if (res.ok && res.data.success) {
              state.challengeId = res.data.challengeId || '';
              otpUi.verifyRow.classList.remove('hidden');
              otpUi.otpInput.focus();
              setStatus(res.data.message || 'Verification code sent. Please check your inbox.', 'info');
              startCooldown(res.data.resendCooldownSeconds || 60);
            } else {
              otpUi.sendBtn.disabled = false;
              otpUi.sendBtn.textContent = 'Send Verification Code';
              setStatus(res.data.message || 'Unable to send verification code.', 'error');
            }
          })
          .catch(function () {
            otpUi.sendBtn.disabled = false;
            otpUi.sendBtn.textContent = 'Send Verification Code';
            setStatus('Network error while sending code. Please try again.', 'error');
          });
      });

      otpUi.verifyBtn.addEventListener('click', function () {
        var emailVal = (emailInput.value || '').trim().toLowerCase();
        var otpVal = (otpUi.otpInput.value || '').replace(/\s+/g, '');
        if (!/^\d{6}$/.test(otpVal)) {
          setStatus('Please enter the 6-digit verification code.', 'error');
          return;
        }
        otpUi.verifyBtn.disabled = true;
        otpUi.verifyBtn.textContent = 'Verifying...';

        fetch('/api/email-otp/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-W2B-Session': state.sessionId
          },
          body: JSON.stringify({
            email: emailVal,
            otp: otpVal,
            challengeId: state.challengeId,
            sessionId: state.sessionId,
            formType: formType
          })
        })
          .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, data: d }; }); })
          .then(function (res) {
            otpUi.verifyBtn.disabled = false;
            otpUi.verifyBtn.textContent = 'Verify';
            if (res.ok && res.data.success && res.data.verificationToken) {
              state.verificationToken = res.data.verificationToken;
              state.verifiedEmail = emailVal;
              otpUi.label.textContent = '✓ Email Verified (' + emailVal + ')';
              otpUi.verifyRow.classList.add('hidden');
              otpUi.sendBtn.classList.add('hidden');
              setStatus('Email ownership verified. You can now submit your enquiry.', 'success');
            } else {
              setStatus(res.data.message || 'Incorrect verification code.', 'error');
            }
          })
          .catch(function () {
            otpUi.verifyBtn.disabled = false;
            otpUi.verifyBtn.textContent = 'Verify';
            setStatus('Network error while verifying code.', 'error');
          });
      });
    }

    function resetTurnstile() {
      state.turnstileToken = '';
      if (global.turnstile && state.turnstileWidgetId !== null) {
        try { global.turnstile.reset(state.turnstileWidgetId); } catch (e) {}
      }
    }

    function initConfig() {
      fetch('/api/email-otp/config?formType=' + encodeURIComponent(formType) + '&sessionId=' + encodeURIComponent(state.sessionId))
        .then(function (r) { return r.json(); })
        .then(function (cfg) {
          if (!cfg || !cfg.success) return;
          if (cfg.sessionId) state.sessionId = cfg.sessionId;
          if (cfg.formSessionToken) state.formSessionToken = cfg.formSessionToken;
          if (cfg.turnstile && cfg.turnstile.enabled && cfg.turnstile.siteKey) {
            state.turnstileEnabled = true;
            state.turnstileSiteKey = cfg.turnstile.siteKey;
            turnstileBox.style.display = 'block';
            loadTurnstileScript().then(function (ts) {
              if (!ts || state.turnstileWidgetId !== null) return;
              state.turnstileWidgetId = ts.render(turnstileBox, {
                sitekey: state.turnstileSiteKey,
                theme: 'dark',
                action: formType,
                callback: function (token) { state.turnstileToken = token; },
                'expired-callback': function () { state.turnstileToken = ''; },
                'error-callback': function () { state.turnstileToken = ''; }
              });
            });
          }
        })
        .catch(function () {});
    }

    initConfig();

    return {
      isReadyForSubmit: function () {
        if (requireOtp) {
          var currentEmail = emailInput ? (emailInput.value || '').trim().toLowerCase() : '';
          if (!state.verificationToken || state.verifiedEmail !== currentEmail) {
            if (otpUi) {
              otpUi.status.textContent = 'Please verify your email address with the 6-digit OTP before submitting.';
              otpUi.status.className = 'w2b-otp-status text-xs m-0 text-red-400';
            }
            return { ok: false, message: 'Please verify your email address before submitting.' };
          }
        }
        if (state.turnstileEnabled && !state.turnstileToken) {
          return { ok: false, message: 'Please complete the security verification check before submitting.' };
        }
        return { ok: true };
      },
      getSecurityPayload: function () {
        return {
          sessionId: state.sessionId,
          formSessionToken: state.formSessionToken,
          formLoadedAt: state.formLoadedAt,
          verificationToken: state.verificationToken,
          turnstileToken: state.turnstileToken,
          website_hp: hpInput.value || ''
        };
      },
      resetAfterSubmit: function () {
        state.verificationToken = '';
        state.verifiedEmail = '';
        state.challengeId = '';
        state.formLoadedAt = Date.now();
        resetTurnstile();
        if (otpUi) {
          otpUi.label.textContent = 'Email Verification Required';
          otpUi.otpInput.value = '';
          otpUi.verifyRow.classList.add('hidden');
          otpUi.sendBtn.classList.remove('hidden');
          otpUi.sendBtn.disabled = false;
          otpUi.sendBtn.textContent = 'Send Verification Code';
          otpUi.status.textContent = '';
        }
        initConfig();
      }
    };
  }

  global.W2BFormSecurity = { attach: attach };
})(window);
