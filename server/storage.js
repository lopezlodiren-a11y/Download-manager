'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { S3Client, DeleteObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { config } = require('./config');
const { db } = require('./db');

function createClient(options) {
  return new S3Client({
    region: options.region,
    endpoint: options.endpoint,
    forcePathStyle: options.forcePathStyle,
    credentials: {
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED'
  });
}

const b2Client = config.b2.configured
  ? createClient({
      region: config.b2.region,
      endpoint: config.b2.endpoint,
      forcePathStyle: true,
      accessKeyId: config.b2.keyId,
      secretAccessKey: config.b2.appKey
    })
  : null;

const tigrisClient = config.tigris.configured
  ? createClient({
      region: config.tigris.region,
      endpoint: config.tigris.endpoint,
      forcePathStyle: config.tigris.forcePathStyle,
      accessKeyId: config.tigris.accessKeyId,
      secretAccessKey: config.tigris.secretAccessKey
    })
  : null;

function s3Provider(id, label, short, providerConfig, client) {
  return {
    id,
    label,
    short,
    mode: 's3',
    configured: true,
    active: true,
    bucket: providerConfig.bucket,
    client,
    limit: config.quotas[id]
  };
}

function localProvider() {
  return {
    id: 'local',
    label: 'Local dev storage',
    short: 'Local',
    mode: 'local',
    configured: true,
    active: false,
    bucket: null,
    client: null,
    limit: config.localQuotaBytes
  };
}

function allProviders() {
  const b2 = config.b2.configured
    ? s3Provider('b2', 'Backblaze B2', 'B2', config.b2, b2Client)
    : { id: 'b2', label: 'Backblaze B2', short: 'B2', mode: 's3', configured: false, active: false, bucket: config.b2.bucket, client: null, limit: config.quotas.b2 };
  const tigris = config.tigris.configured
    ? s3Provider('tigris', 'Tigris', 'Tigris', config.tigris, tigrisClient)
    : { id: 'tigris', label: 'Tigris', short: 'Tigris', mode: 's3', configured: false, active: false, bucket: config.tigris.bucket, client: null, limit: config.quotas.tigris };
  const local = localProvider();
  const hasReal = b2.configured || tigris.configured;
  local.active = !hasReal;
  return [b2, tigris, local];
}

function activeProviders() {
  return allProviders().filter((provider) => provider.active);
}

function providerById(id) {
  return allProviders().find((provider) => provider.id === id && (provider.mode === 'local' || provider.configured)) || null;
}

async function usageFor(id) {
  const value = Number(await db.get('usage:' + id) || 0);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

async function listProviders() {
  const providers = allProviders();
  const withUsage = await Promise.all(providers.map(async (provider) => ({
    id: provider.id,
    label: provider.label,
    short: provider.short,
    mode: provider.mode,
    configured: provider.configured,
    active: provider.active,
    limit: provider.limit,
    used: await usageFor(provider.id)
  })));
  const active = withUsage.filter((provider) => provider.active);
  return {
    providers: withUsage,
    active: active.map((provider) => provider.id),
    totalLimit: active.reduce((sum, provider) => sum + provider.limit, 0),
    totalUsed: active.reduce((sum, provider) => sum + provider.used, 0),
    realConfigured: withUsage.filter((provider) => provider.mode === 's3' && provider.configured).length,
    mode: active.every((provider) => provider.mode === 'local') ? 'local' : 's3',
    maxUploadBytes: config.maxUploadBytes
  };
}

async function reserveProvider(requested, bytes) {
  const active = activeProviders();
  const wanted = String(requested || 'auto').toLowerCase();
  const candidates = wanted === 'auto'
    ? active
    : active.filter((provider) => provider.id === wanted);

  for (const provider of candidates) {
    const reserved = await db.reserveQuota('usage:' + provider.id, provider.limit, bytes);
    if (reserved) return provider;
  }
  return null;
}

async function releaseUsage(providerId, bytes) {
  const key = 'usage:' + providerId;
  const next = await db.incrby(key, -Math.max(0, Number(bytes) || 0));
  if (Number(next) < 0) await db.set(key, 0);
}

function localPathFor(key) {
  const root = path.resolve(config.localCloudDir);
  const target = path.resolve(root, key);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error('Invalid object key');
  }
  return target;
}

async function uploadObject(provider, key, stream, contentType, contentLength) {
  if (provider.mode === 'local') {
    const target = localPathFor(key);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    try {
      await pipeline(stream, fs.createWriteStream(target));
    } catch (err) {
      await fsp.rm(target, { force: true }).catch(() => {});
      throw err;
    }
    return;
  }

  const uploader = new Upload({
    client: provider.client,
    params: {
      Bucket: provider.bucket,
      Key: key,
      Body: stream,
      ContentType: contentType,
      ContentLength: contentLength
    },
    queueSize: config.uploads.queueSize,
    partSize: config.uploads.partSize,
    leavePartsOnError: false
  });
  await uploader.done();
}

async function deleteObject(provider, key) {
  if (provider.mode === 'local') {
    await fsp.rm(localPathFor(key), { force: true });
    return;
  }
  await provider.client.send(new DeleteObjectCommand({
    Bucket: provider.bucket,
    Key: key
  }));
}

function contentDisposition(name) {
  const fallback = String(name || 'download.bin')
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/["\\]/g, '_')
    .slice(0, 150) || 'download.bin';
  const encoded = encodeURIComponent(String(name || 'download.bin')).replace(/['()]/g, escape);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

async function signedDownloadUrl(provider, key, name) {
  if (provider.mode === 'local') return null;
  return getSignedUrl(provider.client, new GetObjectCommand({
    Bucket: provider.bucket,
    Key: key,
    ResponseContentDisposition: contentDisposition(name)
  }), { expiresIn: 300 });
}

async function objectStream(provider, key) {
  if (provider.mode === 'local') {
    return fs.createReadStream(localPathFor(key));
  }
  const result = await provider.client.send(new GetObjectCommand({
    Bucket: provider.bucket,
    Key: key
  }));
  return result.Body;
}

function sanitizeKeyName(name) {
  return String(name || 'file.bin')
    .replace(/[^\w.\- ()]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120) || 'file.bin';
}

function createObjectKey(userId, fileId, name) {
  return `users/${userId}/${fileId}-${sanitizeKeyName(name)}`;
}

function safeContentType(value) {
  const type = String(value || '').split(';')[0].trim();
  return /^[\w.+-]+\/[\w.+-]+$/.test(type) ? type.slice(0, 120) : 'application/octet-stream';
}

module.exports = {
  allProviders,
  activeProviders,
  providerById,
  listProviders,
  reserveProvider,
  releaseUsage,
  uploadObject,
  deleteObject,
  signedDownloadUrl,
  objectStream,
  contentDisposition,
  createObjectKey,
  sanitizeKeyName,
  safeContentType,
  localPathFor
};
