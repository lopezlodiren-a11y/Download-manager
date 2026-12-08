'use strict';

(() => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  const els = {
    form: $('#authForm'),
    email: $('#emailInput'),
    password: $('#passwordInput'),
    confirm: $('#confirmInput'),
    confirmField: $('#confirmField'),
    togglePassword: $('#togglePassword'),
    toggleConfirm: $('#toggleConfirm'),
    submit: $('#authSubmit'),
    error: $('#authError'),
    success: $('#authSuccess'),
    title: $('#authTitle'),
    subtitle: $('#authSubtitle'),
    switch: $('#authSwitch'),
    tabs: $$('.auth-tab'),
    modeLinks: $$('[data-mode]'),
    providerChips: $('#providerChips'),
    year: $('#authYear')
  };

  let mode = 'login';

  function setMode(next) {
    mode = next === 'register' ? 'register' : 'login';
    const registering = mode === 'register';

    els.tabs.forEach((tab) => {
      const active = tab.dataset.mode === mode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    els.title.textContent = registering ? 'Create your account' : 'Welcome back';
    els.subtitle.textContent = registering
      ? 'One account, 15 GB of cloud space.'
      : 'Sign in to open your cloud vault.';
    els.submit.querySelector('.btn-label').textContent = registering ? 'Create account' : 'Sign in';
    els.confirmField.hidden = !registering;
    els.password.autocomplete = registering ? 'new-password' : 'current-password';
    els.switch.innerHTML = registering
      ? 'Already have an account? <button type="button" data-mode="login">Sign in</button>'
      : 'New here? <button type="button" data-mode="register">Create an account</button>';
    bindModeLinks();
    clearMessages();
    els.email.focus({ preventScroll: true });
  }

  function bindModeLinks() {
    $$('[data-mode]').forEach((element) => {
      if (element.dataset.bound === '1') return;
      element.dataset.bound = '1';
      element.addEventListener('click', () => setMode(element.dataset.mode));
    });
  }

  function clearMessages() {
    els.error.hidden = true;
    els.error.textContent = '';
    els.success.hidden = true;
    els.success.textContent = '';
  }

  function showError(message) {
    els.success.hidden = true;
    els.error.textContent = message;
    els.error.hidden = false;
  }

  function showSuccess(message) {
    els.error.hidden = true;
    els.success.textContent = message;
    els.success.hidden = false;
  }

  function setLoading(loading) {
    els.submit.disabled = loading;
    els.submit.classList.toggle('is-loading', loading);
  }

  function toggleVisibility(input, button) {
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    button.textContent = showing ? 'Show' : 'Hide';
    button.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
  }

  async function request(path, options) {
    const response = await fetch(path, {
      credentials: 'same-origin',
      ...options
    });
    let data = null;
    try {
      data = await response.json();
    } catch (err) {
      data = null;
    }
    return { response, data };
  }

  async function checkExistingSession() {
    try {
      const { response } = await request('/api/auth/me');
      if (response.ok) {
        window.location.replace('/');
      }
    } catch (err) {
      /* static preview or server offline — stay on the form */
    }
  }

  async function renderStatus() {
    try {
      const { response, data } = await request('/api/status');
      if (!response.ok || !data) return;
      const chips = [];
      chips.push({
        label: data.database === 'upstash' ? 'Upstash connected' : 'Local dev database',
        off: data.database !== 'upstash'
      });
      const configured = (data.storage.providers || []).filter((provider) => provider.mode === 's3' && provider.configured);
      if (configured.length) {
        configured.forEach((provider) => chips.push({ label: `${provider.label} ready`, off: false }));
      } else {
        chips.push({ label: 'Local dev storage', off: true });
      }
      chips.push({ label: 'Encrypted in transit', off: false });
      els.providerChips.innerHTML = chips.map((chip) =>
        `<span class="provider-chip${chip.off ? ' is-off' : ''}"><i class="dot"></i> ${chip.label}</span>`
      ).join('');
    } catch (err) {
      /* keep the static chips */
    }
  }

  async function onSubmit(event) {
    event.preventDefault();
    clearMessages();

    const email = els.email.value.trim();
    const password = els.password.value;
    const confirm = els.confirm.value;

    if (!email) {
      showError('Enter your email address.');
      els.email.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      showError('That email address does not look right.');
      els.email.focus();
      return;
    }
    if (password.length < 8) {
      showError('Password must be at least 8 characters.');
      els.password.focus();
      return;
    }
    if (mode === 'register' && password !== confirm) {
      showError('The passwords do not match.');
      els.confirm.focus();
      return;
    }

    setLoading(true);
    try {
      const path = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const { response, data } = await request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      if (!response.ok) {
        showError((data && data.error) || 'Could not sign in. Try again.');
        setLoading(false);
        return;
      }

      showSuccess(mode === 'register' ? 'Account created. Opening your vault…' : 'Signed in. Opening your vault…');
      setTimeout(() => window.location.replace('/'), 260);
    } catch (err) {
      showError('Cannot reach the server. Make sure it is running, then try again.');
      setLoading(false);
    }
  }

  function init() {
    if (els.year) els.year.textContent = String(new Date().getFullYear());
    bindModeLinks();
    els.form.addEventListener('submit', onSubmit);
    els.togglePassword.addEventListener('click', () => toggleVisibility(els.password, els.togglePassword));
    els.toggleConfirm.addEventListener('click', () => toggleVisibility(els.confirm, els.toggleConfirm));
    els.form.addEventListener('input', clearMessages);
    els.email.focus({ preventScroll: true });

    window.addEventListener('pointermove', (event) => {
      document.documentElement.style.setProperty('--mx', `${event.clientX}px`);
      document.documentElement.style.setProperty('--my', `${event.clientY}px`);
    }, { passive: true });

    checkExistingSession();
    renderStatus();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
