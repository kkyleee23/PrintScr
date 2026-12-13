require('dotenv').config();
const express = require('express');
const multer = require('multer');
const cors = require('cors');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { parseFile } = require('./utils/fileParser');
const { generateReview } = require('./utils/geminiClient');
const store = require('./utils/store');

const app = express();
const PORT = process.env.PORT || 3000;

const IS_SERVERLESS = !!process.env.VERCEL;
const UPLOAD_DIR = IS_SERVERLESS ? os.tmpdir() : path.join(__dirname, 'uploads');
const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_BYTES) || (IS_SERVERLESS ? 4 * 1024 * 1024 : 25 * 1024 * 1024);
const MAX_SHARE_BYTES = 512 * 1024;

const TTL_OPTIONS = { '1d': 86400, '7d': 604800, '30d': 2592000, never: 0 };

const TRUST_PROXY_HEADERS = IS_SERVERLESS || process.env.TRUST_PROXY_HEADERS === '1';

app.set('trust proxy', TRUST_PROXY_HEADERS ? 1 : false);
app.disable('x-powered-by');

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

app.use(cors({ origin: ALLOWED_ORIGINS.length > 0 ? ALLOWED_ORIGINS : false }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '));
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

function clientIp(req) {
  if (IS_SERVERLESS) {
    const chain = req.headers['x-vercel-forwarded-for'];
    if (typeof chain === 'string' && chain.length > 0) return chain.split(',')[0].trim();
  }

  if (TRUST_PROXY_HEADERS) {
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.length > 0) return realIp.trim();

    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) {
      const hops = forwarded.split(',').map(v => v.trim()).filter(Boolean);
      return hops[hops.length - 1];
    }
  }

  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function rateLimit({ name, max, windowSeconds, message }) {
  return async (req, res, next) => {
    try {
      const count = await store.hit(name + ':' + clientIp(req), windowSeconds);
      res.setHeader('RateLimit-Limit', String(max));
      res.setHeader('RateLimit-Remaining', String(Math.max(0, max - count)));
      if (count > max) {
        res.setHeader('Retry-After', String(windowSeconds));
        return res.status(429).json({ error: message });
      }
    } catch (err) {
      console.error('Rate limit check failed:', err.message);
    }
    next();
  };
}

async function overLimit(req, name, max, windowSeconds, scope) {
  try {
    const bucket = scope || clientIp(req);
    const count = await store.hit(name + ':' + bucket, windowSeconds);
    return count > max;
  } catch (err) {
    console.error('Rate limit check failed:', err.message);
    return false;
  }
}

const burstLimiter = rateLimit({
  name: 'burst',
  max: Number(process.env.RATE_BURST_MAX) || 4,
  windowSeconds: 60,
  message: 'Slow down a moment, then try again.',
});

const writeLimiter = rateLimit({
  name: 'write',
  max: Number(process.env.RATE_WRITE_MAX) || 30,
  windowSeconds: 3600,
  message: 'Too many share links created. Try again later.',
});

const readLimiter = rateLimit({
  name: 'read',
  max: Number(process.env.RATE_READ_MAX) || 300,
  windowSeconds: 900,
  message: 'Too many requests. Try again shortly.',
});

const SHARED_KEY_MAX = Number(process.env.RATE_ANALYZE_MAX) || 12;
const SHARED_KEY_GLOBAL_MAX = Number(process.env.RATE_SHARED_GLOBAL_MAX) || 90;
const SHARED_KEY_DISABLED = process.env.DISABLE_SHARED_KEY === '1';

const SHARED_KEYS = [...new Set(
  [process.env.GROQ_API_KEYS, process.env.GROQ_API_KEY]
    .filter(Boolean)
    .join(',')
    .split(/[\s,]+/)
    .filter(Boolean)
)];

const ALLOWED_MIMETYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-powerpoint',
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
];

const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.xlsx', '.xls', '.pptx', '.ppt', '.jpg', '.jpeg', '.png', '.gif', '.webp'];

const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (_req, file, cb) => {
    cb(null, crypto.randomBytes(12).toString('hex') + path.extname(file.originalname).toLowerCase());
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 2 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_MIMETYPES.includes(file.mimetype) || ALLOWED_EXTENSIONS.includes(ext)) {
      cb(null, true);
    } else {
      const err = new Error('File type not supported. Allowed: PDF, DOCX, XLSX, PPTX, and images.');
      err.code = 'UNSUPPORTED_FILE_TYPE';
      cb(err);
    }
  },
});

app.post('/api/analyze', burstLimiter, upload.array('file', 2), async (req, res) => {
  const files = req.files || [];
  const tempPaths = files.map(f => f.path);
  const supplied = req.headers['x-api-key'];
  const ownKey = typeof supplied === 'string' && supplied.startsWith('gsk_') ? supplied : null;

  try {
    if (files.length === 0) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    if (!ownKey && SHARED_KEY_DISABLED) {
      return res.status(503).json({
        error: 'The shared key is turned off right now. Add your own free Groq API key in settings to keep going.',
      });
    }

    const apiKey = ownKey ? [ownKey] : SHARED_KEYS;
    if (apiKey.length === 0) {
      return res.status(401).json({ error: 'No API key provided. Please enter your Groq API key in settings.' });
    }

    if (!ownKey) {
      const perIp = await overLimit(req, "analyze", SHARED_KEY_MAX, 3600);
      const global = await overLimit(req, "analyze-global", SHARED_KEY_GLOBAL_MAX, 3600, "all");
      if (perIp || global) {
        console.warn(`Shared key limited: ip=${perIp} global=${global} from ${clientIp(req)}`);
        return res.status(429).json({
          error: 'The shared key has hit its limit for this hour. Add your own free Groq API key in settings to keep going.',
        });
      }
    }

    const parseResults = await Promise.all(
      files.map(f => parseFile(f.path, f.mimetype, f.originalname))
    );
    const reviewData = await generateReview(parseResults, apiKey);

    res.json({ success: true, data: reviewData, truncated: parseResults.some(r => r.truncated) });
  } catch (err) {
    console.error('Analysis error:', err.message);

    let message = err.message;
    if (err.code === 'invalid_api_key') {
      message = ownKey
        ? 'Groq did not accept your API key. Check it, or paste a new one under API key.'
        : 'The shared key is not working right now. Add your own free Groq key under API key and try again.';
    } else if (message.includes('rate_limit')) {
      message = 'Too many uploads at once. Wait about a minute, then try again.';
    }

    const status = message.includes('not supported') || message.includes('Unsupported') ? 400 : 500;
    res.status(status).json({ error: message });
  } finally {
    for (const p of tempPaths) {
      if (p && fs.existsSync(p)) {
        try { fs.unlinkSync(p); } catch { }
      }
    }
  }
});

function validStudyData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (typeof data.title !== 'string' || data.title.length === 0 || data.title.length > 300) return false;
  if (typeof data.summary !== 'string') return false;
  for (const key of ['keyTerms', 'flashcards', 'practiceQuestions']) {
    if (!Array.isArray(data[key]) || data[key].length > 200) return false;
  }
  return true;
}

const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');

app.post('/api/share', writeLimiter, async (req, res, next) => {
  try {
    const { data, isPublic, expiry } = req.body || {};

    if (!validStudyData(data)) {
      return res.status(400).json({ error: 'That does not look like a valid study set.' });
    }
    if (Buffer.byteLength(JSON.stringify(data)) > MAX_SHARE_BYTES) {
      return res.status(413).json({ error: 'That study set is too large to share.' });
    }

    const ttlKey = Object.prototype.hasOwnProperty.call(TTL_OPTIONS, expiry) ? expiry : '7d';
    const ttlSeconds = TTL_OPTIONS[ttlKey];

    const id = crypto.randomBytes(9).toString('base64url');
    const ownerToken = crypto.randomBytes(24).toString('base64url');

    await store.putShare(id, {
      data,
      isPublic: !!isPublic,
      createdAt: new Date().toISOString(),
      expiry: ttlKey,
      expiresAt: ttlSeconds ? new Date(Date.now() + ttlSeconds * 1000).toISOString() : null,
      ownerHash: hashToken(ownerToken),
    }, ttlSeconds);

    res.json({ id, ownerToken, expiry: ttlKey });
  } catch (err) {
    next(err);
  }
});

app.get('/api/study/:id', readLimiter, async (req, res, next) => {
  try {
    const entry = await store.getShare(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Study set not found or has expired.' });
    res.json({ success: true, data: entry.data, expiresAt: entry.expiresAt || null });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/study/:id', writeLimiter, async (req, res, next) => {
  try {
    const token = req.headers['x-owner-token'];
    if (typeof token !== 'string' || token.length === 0) {
      return res.status(401).json({ error: 'Only the person who created this set can remove it.' });
    }

    const entry = await store.getShare(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Study set not found or has already expired.' });

    const supplied = Buffer.from(hashToken(token));
    const stored = Buffer.from(String(entry.ownerHash || ''));
    if (supplied.length !== stored.length || !crypto.timingSafeEqual(supplied, stored)) {
      return res.status(403).json({ error: 'Only the person who created this set can remove it.' });
    }

    await store.deleteShare(req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/library', readLimiter, async (_req, res, next) => {
  try {
    const sets = await store.listPublic();
    res.json(sets.map(({ id, record }) => ({
      id,
      title: record.data && record.data.title,
      createdAt: record.createdAt,
      expiry: record.expiry,
      expiresAt: record.expiresAt || null,
    })));
  } catch (err) {
    next(err);
  }
});

app.get('/api/config', async (_req, res) => {
  const sharing = await store.isUp();
  res.json({
    hasServerKey: !SHARED_KEY_DISABLED && SHARED_KEYS.length > 0,
    maxUploadBytes: MAX_UPLOAD_BYTES,
    sharing,
    durableShares: sharing && store.isRemote(),
    expiryOptions: Object.keys(TTL_OPTIONS),
  });
});

app.get('/health', (_req, res) => res.send('ok'));

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Unknown API endpoint.' });
});

app.get('*', (req, res) => {
  const shell = path.join(__dirname, 'public', 'index.html');
  if (fs.existsSync(shell)) return res.sendFile(shell);
  if (req.path === '/') return res.status(404).json({ error: 'Not found.' });
  res.redirect('/');
});

app.use((err, _req, res, _next) => {
  console.error('Request failed:', err.message);
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'File too large. Maximum size is ' + Math.round(MAX_UPLOAD_BYTES / (1024 * 1024)) + 'MB.' });
  }
  if (err.code === 'UNSUPPORTED_FILE_TYPE') {
    return res.status(400).json({ error: err.message });
  }
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Too many files. Upload at most 2.' });
  }
  if (err.code === 'STORAGE_DOWN') {
    return res.status(503).json({ error: 'Share links and the library are down right now. Your reviewer still works, and you can download it.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'That request was too large.' });
  }
  res.status(500).json({ error: 'Something went wrong on our end. Please try again.' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log('PrintScr running at http://localhost:' + PORT);
  });
}

module.exports = app;
