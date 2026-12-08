'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { config } = require('./server/config');
const { db } = require('./server/db');
const auth = require('./server/auth');
const { router: apiRouter } = require('./server/api');
const storage = require('./server/storage');

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', 1);

const sampleApk = crypto.randomBytes(720 * 1024);
const sampleZip = crypto.randomBytes(Math.round(1.1 * 1024 * 1024));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self' https: http:",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'"
  ].join('; '));
  if (config.isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use(express.json({ limit: '200kb' }));

app.get('/healthz', (req, res) => {
  res.json({
    ok: true,
    database: db.mode,
    storage: {
      b2: config.b2.configured,
      tigris: config.tigris.configured
    }
  });
});

app.use('/api', auth.authMiddleware, auth.sameOrigin, apiRouter);

app.get('/demo/sample.apk', (req, res) => {
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Length', String(sampleApk.length));
  res.setHeader('Content-Disposition', 'inline; filename="king-sample.apk"');
  res.setHeader('Cache-Control', 'no-store');
  res.end(sampleApk);
});

app.get('/demo/sample.zip', (req, res) => {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Length', String(sampleZip.length));
  res.setHeader('Content-Disposition', 'inline; filename="king-sample.zip"');
  res.setHeader('Cache-Control', 'no-store');
  res.end(sampleZip);
});

app.get('/login.html', auth.authMiddleware, (req, res) => {
  if (req.user) {
    res.redirect(302, '/');
    return;
  }
  res.sendFile(path.join(config.publicDir, 'login.html'));
});

app.get('/', auth.authMiddleware, (req, res) => {
  if (!req.user) {
    res.redirect(302, '/login.html');
    return;
  }
  res.sendFile(path.join(config.publicDir, 'index.html'));
});

app.get('/index.html', auth.authMiddleware, (req, res) => {
  if (!req.user) {
    res.redirect(302, '/login.html');
    return;
  }
  res.sendFile(path.join(config.publicDir, 'index.html'));
});

app.use(express.static(config.publicDir, {
  index: false,
  maxAge: 0,
  etag: true
}));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    res.status(404).json({ error: 'Not found.' });
    return;
  }
  res.status(404).send('Not found');
});

app.use((err, req, res, next) => {
  console.error('Request failed:', err && err.stack ? err.stack : err);
  if (res.headersSent) {
    next(err);
    return;
  }
  if (req.path.startsWith('/api/')) {
    res.status(err.status || 500).json({ error: err.status && err.message ? err.message : 'Something went wrong.' });
    return;
  }
  res.status(500).send('Something went wrong.');
});

function start() {
  const server = app.listen(config.port, () => {
    console.log(`King Download Manager listening on port ${config.port}`);
    console.log(`Database: ${db.mode === 'upstash' ? 'Upstash Redis' : 'local JSON fallback (.data/db.json)'}`);
    const providers = storage.allProviders().filter((provider) => provider.active).map((provider) => provider.label);
    console.log(`Cloud storage: ${providers.join(', ') || 'none'}`);
  });
  server.requestTimeout = 30 * 60 * 1000;
  server.headersTimeout = 60 * 1000;

  const shutdown = async () => {
    server.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return server;
}

if (require.main === module) {
  start();
}

module.exports = { app, start };
