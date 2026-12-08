'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { config } = require('./config');

const RESERVE_SCRIPT = `
local used = tonumber(redis.call('GET', KEYS[1]) or '0')
local limit = tonumber(ARGV[1])
local size = tonumber(ARGV[2])
if used + size > limit then
  return 0
end
redis.call('INCRBY', KEYS[1], size)
return 1
`.trim();

class RedisRestStore {
  constructor(url, token) {
    this.mode = 'upstash';
    this.url = url;
    this.token = token;
  }

  async cmd(args) {
    const response = await fetch(this.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(10000)
    });
    let payload;
    try {
      payload = await response.json();
    } catch (err) {
      throw new Error(`Upstash returned ${response.status}`);
    }
    if (!response.ok || (payload && payload.error)) {
      throw new Error(payload && payload.error ? payload.error : `Upstash returned ${response.status}`);
    }
    return payload ? payload.result : null;
  }

  async get(key) {
    return this.cmd(['GET', key]);
  }

  async set(key, value, ttlSeconds) {
    const args = ['SET', key, value];
    if (ttlSeconds) args.push('EX', String(ttlSeconds));
    return this.cmd(args);
  }

  async setNX(key, value, ttlSeconds) {
    const args = ['SET', key, value, 'NX'];
    if (ttlSeconds) args.push('EX', String(ttlSeconds));
    return this.cmd(args);
  }

  async del(key) {
    return this.cmd(['DEL', key]);
  }

  async expire(key, ttlSeconds) {
    return this.cmd(['EXPIRE', key, String(ttlSeconds)]);
  }

  async hset(key, fields) {
    const entries = Object.entries(fields);
    if (!entries.length) return 0;
    const args = ['HSET', key];
    for (const [field, value] of entries) args.push(field, String(value));
    return this.cmd(args);
  }

  async hget(key, field) {
    return this.cmd(['HGET', key, field]);
  }

  async hgetall(key) {
    return this.cmd(['HGETALL', key]);
  }

  async hdel(key, field) {
    return this.cmd(['HDEL', key, field]);
  }

  async hincrby(key, field, amount) {
    return this.cmd(['HINCRBY', key, field, String(amount)]);
  }

  async incrby(key, amount) {
    return this.cmd(['INCRBY', key, String(amount)]);
  }

  async reserveQuota(key, limit, size) {
    return this.cmd(['EVAL', RESERVE_SCRIPT, '1', key, String(limit), String(size)]);
  }

  async flush() {}
  async close() {}
}

class LocalStore {
  constructor(file) {
    this.mode = 'local';
    this.file = file;
    this.data = { strings: {}, hashes: {} };
    this.timer = null;
    this.load();
  }

  load() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      if (fs.existsSync(this.file)) {
        const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          this.data.strings = parsed.strings && typeof parsed.strings === 'object' ? parsed.strings : {};
          this.data.hashes = parsed.hashes && typeof parsed.hashes === 'object' ? parsed.hashes : {};
        }
      }
    } catch (err) {
      console.warn('Could not load local database, starting fresh:', err.message);
    }
  }

  scheduleSave() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, 15);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  flush() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data));
    } catch (err) {
      console.warn('Could not save local database:', err.message);
    }
  }

  readString(key) {
    const entry = this.data.strings[key];
    if (!entry) return null;
    if (entry.e && entry.e <= Date.now()) {
      delete this.data.strings[key];
      this.scheduleSave();
      return null;
    }
    return entry.v;
  }

  writeString(key, value, ttlSeconds) {
    this.data.strings[key] = {
      v: String(value),
      e: ttlSeconds ? Date.now() + ttlSeconds * 1000 : 0
    };
    this.scheduleSave();
  }

  async get(key) {
    return this.readString(key);
  }

  async set(key, value, ttlSeconds) {
    this.writeString(key, value, ttlSeconds);
    return 'OK';
  }

  async setNX(key, value, ttlSeconds) {
    if (this.readString(key) !== null) return null;
    this.writeString(key, value, ttlSeconds);
    return 'OK';
  }

  async del(key) {
    const existed = Object.prototype.hasOwnProperty.call(this.data.strings, key);
    delete this.data.strings[key];
    this.scheduleSave();
    return existed ? 1 : 0;
  }

  async expire(key, ttlSeconds) {
    const entry = this.data.strings[key];
    if (!entry) return 0;
    entry.e = ttlSeconds ? Date.now() + ttlSeconds * 1000 : 0;
    this.scheduleSave();
    return 1;
  }

  hash(key) {
    if (!this.data.hashes[key]) this.data.hashes[key] = {};
    return this.data.hashes[key];
  }

  async hset(key, fields) {
    const hash = this.hash(key);
    let added = 0;
    for (const [field, value] of Object.entries(fields)) {
      if (!Object.prototype.hasOwnProperty.call(hash, field)) added += 1;
      hash[field] = String(value);
    }
    this.scheduleSave();
    return added;
  }

  async hget(key, field) {
    const hash = this.data.hashes[key];
    return hash && Object.prototype.hasOwnProperty.call(hash, field) ? hash[field] : null;
  }

  async hgetall(key) {
    const hash = this.data.hashes[key];
    return hash ? { ...hash } : {};
  }

  async hdel(key, field) {
    const hash = this.data.hashes[key];
    if (!hash || !Object.prototype.hasOwnProperty.call(hash, field)) return 0;
    delete hash[field];
    if (!Object.keys(hash).length) delete this.data.hashes[key];
    this.scheduleSave();
    return 1;
  }

  async hincrby(key, field, amount) {
    const hash = this.hash(key);
    const current = Number(hash[field] || 0);
    hash[field] = String(current + Number(amount || 0));
    this.scheduleSave();
    return Number(hash[field]);
  }

  async incrby(key, amount) {
    const current = Number(this.readString(key) || 0);
    const next = current + Number(amount || 0);
    this.writeString(key, next, 0);
    return next;
  }

  async reserveQuota(key, limit, size) {
    const used = Number(this.readString(key) || 0);
    if (used + Number(size) > Number(limit)) return 0;
    this.writeString(key, used + Number(size), 0);
    return 1;
  }

  async close() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.flush();
  }
}

function createStore() {
  if (config.upstash.configured) {
    return new RedisRestStore(config.upstash.url, config.upstash.token);
  }
  console.warn('UPSTASH_REDIS_REST_URL/TOKEN not set — using local JSON database (development fallback).');
  return new LocalStore(config.dbFile);
}

const db = createStore();

module.exports = { db, LocalStore, RedisRestStore };
