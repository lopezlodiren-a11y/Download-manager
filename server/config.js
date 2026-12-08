'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function loadEnvFile(file) {
  try {
    if (!fs.existsSync(file)) return;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const equals = trimmed.indexOf('=');
      if (equals < 0) continue;
      const key = trimmed.slice(0, equals).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      if (Object.prototype.hasOwnProperty.call(process.env, key)) continue;
      let value = trimmed.slice(equals + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      } else {
        value = value.replace(/\s+#.*$/, '');
      }
      process.env[key] = value;
    }
  } catch (err) {
    console.warn('Could not read .env file:', err.message);
  }
}

loadEnvFile(path.join(ROOT, '.env'));

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

function num(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value));
}

function regionFromB2Endpoint(endpoint) {
  const match = /s3[.-]([a-z0-9-]+)\.backblazeb2\.com/i.exec(endpoint || '');
  return match ? match[1] : '';
}

const dataDir = path.resolve(process.env.DATA_DIR || path.join(ROOT, '.data'));

const b2Endpoint = String(process.env.B2_ENDPOINT || '').replace(/\/+$/, '');
const b2Region = String(process.env.B2_REGION || regionFromB2Endpoint(b2Endpoint) || '').trim();

const tigrisEndpoint = String(process.env.TIGRIS_ENDPOINT || 'https://t3.storage.dev').replace(/\/+$/, '');
const tigrisRegion = String(process.env.TIGRIS_REGION || 'auto').trim() || 'auto';

const config = {
  root: ROOT,
  publicDir: path.join(ROOT, 'public'),
  dataDir,
  localCloudDir: path.join(dataDir, 'cloud'),
  dbFile: path.join(dataDir, 'db.json'),
  isProduction: process.env.NODE_ENV === 'production',
  port: num(process.env.PORT, 3000),
  trustProxy: process.env.TRUST_PROXY !== '0',
  appOrigin: String(process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, ''),
  sessionCookie: 'king_session',
  sessionTtlSeconds: num(process.env.SESSION_TTL_SECONDS, 7 * 24 * 60 * 60),
  maxUploadBytes: num(process.env.MAX_UPLOAD_BYTES, 2 * GIB),
  localQuotaBytes: num(process.env.LOCAL_QUOTA_BYTES, 15 * GIB),
  quotas: {
    b2: num(process.env.B2_QUOTA_BYTES, 10 * GIB),
    tigris: num(process.env.TIGRIS_QUOTA_BYTES, 5 * GIB)
  },
  upstash: {
    url: String(process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, ''),
    token: String(process.env.UPSTASH_REDIS_REST_TOKEN || '')
  },
  b2: {
    keyId: String(process.env.B2_KEY_ID || '').trim(),
    appKey: String(process.env.B2_APP_KEY || '').trim(),
    bucket: String(process.env.B2_BUCKET || '').trim(),
    endpoint: b2Endpoint,
    region: b2Region
  },
  tigris: {
    accessKeyId: String(process.env.TIGRIS_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: String(process.env.TIGRIS_SECRET_ACCESS_KEY || '').trim(),
    bucket: String(process.env.TIGRIS_BUCKET || '').trim(),
    endpoint: tigrisEndpoint,
    region: tigrisRegion,
    forcePathStyle: bool(process.env.TIGRIS_FORCE_PATH_STYLE, true)
  },
  uploads: {
    partSize: Math.max(5 * MIB, num(process.env.S3_PART_SIZE, 8 * MIB)),
    queueSize: Math.max(1, num(process.env.S3_QUEUE_SIZE, 3))
  },
  rateLimit: {
    loginWindowMs: 10 * 60 * 1000,
    loginMax: num(process.env.LOGIN_MAX_ATTEMPTS, 12),
    registerWindowMs: 60 * 60 * 1000,
    registerMax: num(process.env.REGISTER_MAX_ATTEMPTS, 8)
  }
};

config.b2.configured = Boolean(
  config.b2.keyId && config.b2.appKey && config.b2.bucket && config.b2.endpoint && config.b2.region
);

config.tigris.configured = Boolean(
  config.tigris.accessKeyId && config.tigris.secretAccessKey && config.tigris.bucket && config.tigris.endpoint
);

config.upstash.configured = Boolean(config.upstash.url && config.upstash.token);

module.exports = { config, GIB, MIB };
