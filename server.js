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

const DEMO_FILES = {
  'sample.apk': { type: 'application/vnd.android.package-archive', name: 'king-sample.apk', size: 720 * 1024, magic: 'apk' },
  'sample.zip': { type: 'application/zip', name: 'king-sample.zip', size: Math.round(1.1 * 1024 * 1024), magic: 'zip' },
  'sample.docx': { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', name: 'king-sample.docx', size: 420 * 1024, magic: 'zip' },
  'sample.xlsx': { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name: 'king-sample.xlsx', size: 380 * 1024, magic: 'zip' },
  'sample.pptx': { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', name: 'king-sample.pptx', size: 460 * 1024, magic: 'zip' },
  'sample.pdf': { type: 'application/pdf', name: 'king-sample.pdf', size: 280 * 1024, magic: 'pdf' },
  'sample.mp4': { type: 'video/mp4', name: 'king-sample.mp4', size: 900 * 1024, magic: 'mp4' },
  'sample.mp3': { type: 'audio/mpeg', name: 'king-sample.mp3', size: 360 * 1024, magic: 'mp3' },
  'sample.jpg': { type: 'image/jpeg', name: 'king-sample.jpg', size: 240 * 1024, magic: 'jpg' },
  'sample.7z': { type: 'application/x-7z-compressed', name: 'king-sample.7z', size: 520 * 1024, magic: '7z' },
  'sample.rar': { type: 'application/vnd.rar', name: 'king-sample.rar', size: 540 * 1024, magic: 'rar' },
  'sample.exe': { type: 'application/x-msdownload', name: 'king-sample.exe', size: 610 * 1024, magic: 'exe' }
};

function demoBytes(size, magic) {
  const data = crypto.randomBytes(size);
  if (magic === 'zip' || magic === 'apk') data.write('PK\x03\x04', 0, 'latin1');
  else if (magic === 'pdf') data.write('%PDF-1.4\n', 0, 'ascii');
  else if (magic === 'mp4') { data.writeUInt32BE(24, 0); data.write('ftypisom', 4, 'ascii'); }
  else if (magic === 'mp3') data.write('ID3', 0, 'ascii');
  else if (magic === 'jpg') Buffer.from([0xff, 0xd8, 0xff, 0xe0]).copy(data, 0);
  else if (magic === '7z') Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]).copy(data, 0);
  else if (magic === 'rar') data.write('Rar!\x1a\x07\x00', 0, 'latin1');
  else if (magic === 'exe') data.write('MZ', 0, 'ascii');
  return data;
}

const demoFiles = new Map(Object.entries(DEMO_FILES).map(([key, meta]) => [
  key,
  { ...meta, data: demoBytes(meta.size, meta.magic) }
]));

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

for (const [file, meta] of demoFiles) {
  app.get('/demo/' + file, (req, res) => {
    res.setHeader('Content-Type', meta.type);
    res.setHeader('Content-Length', String(meta.data.length));
    res.setHeader('Content-Disposition', `inline; filename="${meta.name}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.end(meta.data);
  });
}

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
