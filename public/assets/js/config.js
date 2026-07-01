const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.port !== '';
window.CONFIG = {
  MARKETING_URL: isLocal ? '/' : 'https://way2better.com',
  APP_URL: '#',
  LOGIN_URL: '#',
  REGISTER_URL: '#'
};

document.addEventListener('DOMContentLoaded', () => {
  // Automatically disable and rewrite login links in HTML templates
  document.querySelectorAll('a[href*="login.html"]').forEach(el => {
    el.innerHTML = 'Platform Under Testing';
    el.setAttribute('href', 'javascript:void(0)');
    el.style.opacity = '0.7';
    el.style.cursor = 'default';
    el.style.pointerEvents = 'none';
  });

  // Automatically disable and rewrite signup links in HTML templates
  document.querySelectorAll('a[href*="signup.html"]').forEach(el => {
    el.innerHTML = 'Launching Soon';
    el.setAttribute('href', 'javascript:void(0)');
    el.style.opacity = '0.7';
    el.style.cursor = 'default';
    el.style.pointerEvents = 'none';
  });
});
