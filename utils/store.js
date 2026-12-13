const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const REMOTE = !!(REST_URL && REST_TOKEN);

const LIBRARY_KEY = 'printscr:library';
const shareKey = id => 'printscr:share:' + id;

const memory = new Map();
const REQUEST_TIMEOUT_MS = 2500;
const RETRY_AFTER_MS = 60 * 1000;
let downUntil = 0;

function unavailable(cause) {
  const err = new Error('Storage is unavailable: ' + cause);
  err.code = 'STORAGE_DOWN';
  return err;
}

async function command(args) {
  if (Date.now() < downUntil) throw unavailable('waiting before the next try');
  let res;
  try {
    res = await fetch(REST_URL, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + REST_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    downUntil = Date.now() + RETRY_AFTER_MS;
    throw unavailable((err.cause && err.cause.code) || err.message);
  }
  if (!res.ok) throw new Error('Storage request failed with status ' + res.status);
  const body = await res.json();
  if (body.error) throw new Error('Storage error: ' + body.error);
  return body.result;
}

function memRead(key) {
  const entry = memory.get(key);
  if (!entry) return null;
  if (entry.expiresAt && entry.expiresAt <= Date.now()) {
    memory.delete(key);
    return null;
  }
  return entry.value;
}

async function putShare(id, record, ttlSeconds) {
  const payload = JSON.stringify(record);
  if (!REMOTE) {
    memory.set(shareKey(id), {
      value: record,
      expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null,
    });
    return;
  }
  const args = ['SET', shareKey(id), payload];
  if (ttlSeconds) args.push('EX', String(ttlSeconds));
  await command(args);
  if (record.isPublic) {
    await command(['ZADD', LIBRARY_KEY, String(Date.parse(record.createdAt)), id]);
  } else {
    await command(['ZREM', LIBRARY_KEY, id]);
  }
}

async function getShare(id) {
  if (!REMOTE) return memRead(shareKey(id));
  const raw = await command(['GET', shareKey(id)]);
  if (!raw) return null;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
}

async function deleteShare(id) {
  if (!REMOTE) {
    memory.delete(shareKey(id));
    return;
  }
  await command(['DEL', shareKey(id)]);
  await command(['ZREM', LIBRARY_KEY, id]);
}

async function listPublic(limit = 60) {
  if (!REMOTE) {
    const out = [];
    for (const key of [...memory.keys()]) {
      if (!key.startsWith('printscr:share:')) continue;
      const rec = memRead(key);
      if (rec && rec.isPublic) out.push({ id: key.slice('printscr:share:'.length), record: rec });
    }
    return out
      .sort((a, b) => Date.parse(b.record.createdAt) - Date.parse(a.record.createdAt))
      .slice(0, limit);
  }

  const ids = await command(['ZREVRANGE', LIBRARY_KEY, '0', String(limit - 1)]);
  if (!ids || ids.length === 0) return [];

  const out = [];
  const stale = [];
  for (const id of ids) {
    const rec = await getShare(id);
    if (rec && rec.isPublic) out.push({ id, record: rec });
    else stale.push(id);
  }
  if (stale.length > 0) await command(['ZREM', LIBRARY_KEY, ...stale]);
  return out;
}

function memoryHit(key, windowSeconds) {
  const now = Date.now();
  const entry = memory.get(key);
  if (!entry || !entry.expiresAt || entry.expiresAt <= now) {
    memory.set(key, { value: 1, expiresAt: now + windowSeconds * 1000 });
    return 1;
  }
  entry.value += 1;
  return entry.value;
}

async function hit(bucket, windowSeconds) {
  const key = 'printscr:rl:' + bucket;
  if (!REMOTE) return memoryHit(key, windowSeconds);
  try {
    const count = Number(await command(['INCR', key]));
    if (count === 1) await command(['EXPIRE', key, String(windowSeconds)]);
    return count;
  } catch (err) {
    if (err.code !== 'STORAGE_DOWN') console.error('Counting in memory instead:', err.message);
    return memoryHit(key, windowSeconds);
  }
}

async function isUp() {
  if (!REMOTE) return true;
  try {
    return (await command(['PING'])) === 'PONG';
  } catch (err) {
    console.error('Storage check failed:', err.message);
    return false;
  }
}

module.exports = { putShare, getShare, deleteShare, listPublic, hit, isUp, isRemote: () => REMOTE };
