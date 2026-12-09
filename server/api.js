'use strict';

const crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const express = require('express');
const { config } = require('./config');
const { db } = require('./db');
const auth = require('./auth');
const storage = require('./storage');

const router = express.Router();

const wrap = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

function filesKey(userId) {
  return 'files:' + userId;
}

function statsKey(userId) {
  return 'stats:' + userId;
}

function parseFile(raw) {
  if (!raw) return null;
  let file = raw;
  if (typeof raw === 'string') {
    try {
      file = JSON.parse(raw);
    } catch (err) {
      return null;
    }
  }
  if (!file || !file.id || !file.name || !file.key || !file.provider) return null;
  return file;
}

function publicFile(file) {
  return {
    id: file.id,
    name: storage.normalizeFileName(file.name, file.type),
    size: file.size,
    type: file.type,
    provider: file.provider,
    createdAt: file.createdAt
  };
}

async function listFiles(userId) {
  const all = await db.hgetall(filesKey(userId));
  return Object.values(all || {})
    .map(parseFile)
    .filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt);
}

async function getFile(userId, id) {
  const raw = await db.hget(filesKey(userId), id);
  return parseFile(raw);
}

function validDay(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

async function getStats(userId) {
  const hash = await db.hgetall(statsKey(userId)) || {};
  const history = {};
  Object.entries(hash).forEach(([key, value]) => {
    if (key.startsWith('d:')) {
      const day = key.slice(2);
      if (validDay(day)) history[day] = Number(value) || 0;
    }
  });
  return { total: Number(hash.total || 0) || 0, history };
}

async function incrementStats(userId, day) {
  const key = statsKey(userId);
  const target = validDay(day) ? day : new Date().toISOString().slice(0, 10);
  await db.hincrby(key, 'total', 1);
  await db.hincrby(key, 'd:' + target, 1);
  return getStats(userId);
}

/* ---------------- public status ---------------- */

router.get('/status', async (req, res) => {
  const providers = await storage.listProviders();
  res.json({
    ok: true,
    database: db.mode,
    storage: {
      mode: providers.mode,
      maxUploadBytes: providers.maxUploadBytes,
      providers: providers.providers.map((provider) => ({
        id: provider.id,
        label: provider.label,
        short: provider.short,
        mode: provider.mode,
        configured: provider.configured,
        active: provider.active,
        limit: provider.limit
      }))
    }
  });
});

/* ---------------- auth ---------------- */

router.post('/auth/register', wrap(async (req, res) => {
  const limit = auth.registerRateLimit(req);
  if (!limit.ok) {
    res.status(429).json({ error: `Too many sign-up attempts. Try again in ${Math.ceil(limit.retryAfter / 60)} minutes.` });
    return;
  }
  const { email, password } = req.body || {};
  const user = await auth.createUser(email, password);
  await auth.createSession(user, res);
  res.status(201).json({ user: auth.publicUser(user) });
}));

router.post('/auth/login', wrap(async (req, res) => {
  const limit = auth.loginRateLimit(req);
  if (!limit.ok) {
    res.status(429).json({ error: `Too many sign-in attempts. Try again in ${Math.ceil(limit.retryAfter / 60)} minutes.` });
    return;
  }
  const email = auth.normalizeEmail((req.body || {}).email);
  const password = (req.body || {}).password;
  if (!email || typeof password !== 'string' || !password || password.length > 200) {
    res.status(400).json({ error: 'Enter your email and password.' });
    return;
  }
  const user = await auth.checkCredentials(email, password);
  if (!user) {
    res.status(401).json({ error: 'Wrong email or password.' });
    return;
  }
  await auth.createSession(user, res);
  res.json({ user: auth.publicUser(user) });
}));

router.post('/auth/logout', wrap(async (req, res) => {
  await auth.destroySession(req, res);
  res.json({ ok: true });
}));

router.get('/auth/me', auth.requireAuth, wrap(async (req, res) => {
  res.json({ user: req.user, database: db.mode });
}));

/* ---------------- stats ---------------- */

router.get('/stats', auth.requireAuth, wrap(async (req, res) => {
  res.json(await getStats(req.user.id));
}));

router.post('/stats/increment', auth.requireAuth, wrap(async (req, res) => {
  const stats = await incrementStats(req.user.id, (req.body || {}).day);
  res.json(stats);
}));

/* ---------------- cloud storage ---------------- */

router.get('/cloud/storage', auth.requireAuth, wrap(async (req, res) => {
  res.json(await storage.listProviders());
}));

router.get('/cloud/files', auth.requireAuth, wrap(async (req, res) => {
  const files = await listFiles(req.user.id);
  res.json({ files: files.map(publicFile) });
}));

router.post('/cloud/upload', auth.requireAuth, wrap(async (req, res) => {
  const rawLength = Number(req.headers['content-length']);
  if (!Number.isFinite(rawLength) || rawLength <= 0) {
    res.status(411).json({ error: 'Upload size is required.' });
    return;
  }
  if (rawLength > config.maxUploadBytes) {
    res.status(413).json({ error: `File is too large. Maximum is ${Math.round(config.maxUploadBytes / 1024 / 1024)} MB.` });
    return;
  }

  let name = 'download.bin';
  try {
    name = decodeURIComponent(String(req.headers['x-file-name'] || 'download.bin')).slice(0, 180);
  } catch (err) {
    name = String(req.headers['x-file-name'] || 'download.bin').slice(0, 180);
  }
  const type = storage.safeContentType(req.headers['x-file-type']);
  name = storage.normalizeFileName(name, type);
  const requested = String(req.headers['x-cloud-provider'] || 'auto').toLowerCase();

  const provider = await storage.reserveProvider(requested, rawLength);
  if (!provider) {
    const current = await storage.listProviders();
    res.status(507).json({
      error: requested === 'auto'
        ? 'Cloud storage is full. Delete a file or add more space.'
        : `${requested.toUpperCase()} is not configured or full.`,
      storage: current
    });
    return;
  }

  const id = crypto.randomBytes(12).toString('hex');
  const key = storage.createObjectKey(req.user.id, id, name);
  const meta = {
    id,
    name,
    size: rawLength,
    type,
    provider: provider.id,
    key,
    createdAt: Date.now()
  };

  try {
    await storage.uploadObject(provider, key, req, type, rawLength);

    if (provider.mode === 'local') {
      const stat = await fsp.stat(storage.localPathFor(key));
      if (stat.size !== rawLength) throw new Error('Upload was incomplete.');
      meta.size = stat.size;
    }

    await db.hset(filesKey(req.user.id), { [id]: JSON.stringify(meta) });
  } catch (err) {
    await storage.deleteObject(provider, key).catch(() => {});
    await storage.releaseUsage(provider.id, rawLength);
    console.warn('Upload failed:', err.message);
    if (!res.headersSent) {
      res.status(502).json({ error: 'Upload failed. Please try again.' });
    }
    return;
  }

  res.status(201).json({
    file: publicFile(meta),
    storage: await storage.listProviders()
  });
}));

router.get('/cloud/files/:id/download', auth.requireAuth, wrap(async (req, res) => {
  const file = await getFile(req.user.id, req.params.id);
  if (!file) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  const provider = storage.providerById(file.provider);
  if (!provider) {
    res.status(503).json({ error: 'The storage provider for this file is not configured.' });
    return;
  }

  try {
    const signed = await storage.signedDownloadUrl(provider, file.key, file.name, file.type);
    if (signed) {
      res.redirect(302, signed);
      return;
    }
  } catch (err) {
    console.warn('Could not presign download, streaming instead:', err.message);
  }

  try {
    const body = await storage.objectStream(provider, file.key);
    res.setHeader('Content-Type', file.type || 'application/octet-stream');
    res.setHeader('Content-Length', String(file.size));
    res.setHeader('Content-Disposition', storage.contentDisposition(file.name, file.type));
    res.setHeader('Cache-Control', 'private, no-store');
    body.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    });
    body.pipe(res);
  } catch (err) {
    res.status(502).json({ error: 'Could not read the stored file.' });
  }
}));

router.delete('/cloud/files/:id', auth.requireAuth, wrap(async (req, res) => {
  const file = await getFile(req.user.id, req.params.id);
  if (!file) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  const provider = storage.providerById(file.provider);
  if (provider) {
    try {
      await storage.deleteObject(provider, file.key);
    } catch (err) {
      console.warn('Could not delete object:', err.message);
    }
  }
  await db.hdel(filesKey(req.user.id), file.id);
  await storage.releaseUsage(file.provider, file.size);
  res.json({ ok: true, storage: await storage.listProviders() });
}));

module.exports = { router, listFiles, getFile, getStats, incrementStats };
