export function applyCors(req, res) {
  const origin = req.headers?.origin;
  if (!origin) return true;

  // Always allow genuine same-origin requests (e.g. any local dev port or deployment host)
  const reqHost = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  let isSameOrigin = false;
  if (reqHost) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (originHost === reqHost) {
        isSameOrigin = true;
      }
    } catch {
      // Malformed origin header — fall through to allowlist check
    }
  }

  const allowed = (
    process.env.CORS_ORIGINS ||
    'https://way2better.com,https://www.way2better.com,https://app.way2better.com,http://localhost:5173,http://127.0.0.1:5173,http://127.0.0.1:5185'
  )
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  if (!isSameOrigin && !allowed.includes(origin)) {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: false, message: 'Request origin is not allowed.' }));
    return false;
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-W2B-Session, X-Turnstile-Token');
  return true;
}
