'use strict';

const crypto = require('node:crypto');
const { config } = require('./config');
const { db } = require('./db');

const USER_PREFIX = 'user:';
const SESSION_PREFIX = 'sess:';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const loginBuckets = new Map();
const registerBuckets = new Map();

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function validEmail(email) {
  return email.length >= 5 && email.length <= 254 && EMAIL_RE.test(email);
}

function validPassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 200;
}

function publicUser(user) {
  return { id: user.id, email: user.email, createdAt: user.createdAt };
}

function hashPassword(password, salt) {
  const useSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, useSalt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return { salt: useSalt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  try {
    const actual = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(expectedHash, 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(actual, expected);
  } catch (err) {
    return false;
  }
}

function parseStoredObject(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    return null;
  }
}

async function findUser(email) {
  const user = parseStoredObject(await db.get(USER_PREFIX + normalizeEmail(email)));
  return user && user.id && user.email ? user : null;
}

async function createUser(email, password) {
  const clean = normalizeEmail(email);
  if (!validEmail(clean)) {
    const error = new Error('Please enter a valid email address.');
    error.status = 400;
    throw error;
  }
  if (!validPassword(password)) {
    const error = new Error('Password must be at least 8 characters.');
    error.status = 400;
    throw error;
  }

  const { salt, hash } = hashPassword(password);
  const user = {
    id: crypto.randomBytes(12).toString('hex'),
    email: clean,
    salt,
    hash,
    createdAt: Date.now()
  };

  const stored = await db.setNX(USER_PREFIX + clean, JSON.stringify(user));
  if (!stored) {
    const error = new Error('That email is already registered. Try signing in.');
    error.status = 409;
    throw error;
  }
  return user;
}

async function checkCredentials(email, password) {
  const user = await findUser(email);
  if (!user) return null;
  if (!verifyPassword(password, user.salt, user.hash)) return null;
  return user;
}

function sessionKey(token) {
  return SESSION_PREFIX + crypto.createHash('sha256').update(String(token)).digest('hex');
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach((part) => {
    const index = part.indexOf('=');
    if (index < 0) return;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(value);
      } catch (err) {
        out[key] = value;
      }
    }
  });
  return out;
}

function cookieFlags() {
  return `Path=/; HttpOnly; SameSite=Lax${config.isProduction ? '; Secure' : ''}`;
}

async function createSession(user, res) {
  const token = crypto.randomBytes(32).toString('base64url');
  const payload = JSON.stringify({
    userId: user.id,
    email: user.email,
    createdAt: Date.now()
  });
  await db.set(sessionKey(token), payload, config.sessionTtlSeconds);
  res.setHeader('Set-Cookie', `${config.sessionCookie}=${encodeURIComponent(token)}; Max-Age=${config.sessionTtlSeconds}; ${cookieFlags()}`);
  return token;
}

async function destroySession(req, res) {
  const cookies = parseCookies(req);
  const token = cookies[config.sessionCookie];
  if (token) await db.del(sessionKey(token));
  res.setHeader('Set-Cookie', `${config.sessionCookie}=; Max-Age=0; ${cookieFlags()}`);
}

async function readSession(req) {
  const cookies = parseCookies(req);
  const token = cookies[config.sessionCookie];
  if (!token) return null;
  const data = parseStoredObject(await db.get(sessionKey(token)));
  if (!data || !data.userId || !data.email) return null;
  return { token, user: { id: data.userId, email: data.email } };
}

async function authMiddleware(req, res, next) {
  try {
    const session = await readSession(req);
    req.session = session;
    req.user = session ? session.user : null;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAuth(req, res, next) {
  if (!req.user) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  next();
}

function clientIp(req) {
  return String(req.ip || req.socket.remoteAddress || 'unknown');
}

function hit(bucket, key, windowMs, max) {
  const now = Date.now();
  const entry = bucket.get(key);
  if (!entry || entry.reset <= now) {
    bucket.set(key, { count: 1, reset: now + windowMs });
    return { ok: true, remaining: max - 1, retryAfter: 0 };
  }
  entry.count += 1;
  if (entry.count > max) {
    return { ok: false, remaining: 0, retryAfter: Math.ceil((entry.reset - now) / 1000) };
  }
  return { ok: true, remaining: max - entry.count, retryAfter: 0 };
}

function loginRateLimit(req) {
  return hit(loginBuckets, clientIp(req), config.rateLimit.loginWindowMs, config.rateLimit.loginMax);
}

function registerRateLimit(req) {
  return hit(registerBuckets, clientIp(req), config.rateLimit.registerWindowMs, config.rateLimit.registerMax);
}

function sameOrigin(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    next();
    return;
  }
  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }
  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch (err) {
    originHost = '';
  }
  let appHost = '';
  try {
    appHost = config.appOrigin ? new URL(config.appOrigin).host : '';
  } catch (err) {
    appHost = '';
  }
  const allowed = new Set([req.headers.host, appHost]);
  if (!originHost || !allowed.has(originHost)) {
    res.status(403).json({ error: 'Request blocked: unexpected origin.' });
    return;
  }
  next();
}

module.exports = {
  normalizeEmail,
  validEmail,
  validPassword,
  publicUser,
  hashPassword,
  verifyPassword,
  findUser,
  createUser,
  checkCredentials,
  createSession,
  destroySession,
  readSession,
  authMiddleware,
  requireAuth,
  parseCookies,
  loginRateLimit,
  registerRateLimit,
  sameOrigin
};
