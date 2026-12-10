// V180: Seeding Love Hormom -> Zernio (Telegram) autopost.
// V181: Posting YGROW juga -> group Telegram YGROW (projek dikesan dari docType posting).
// Server-only: the Zernio API key never reaches the browser.
//   POST /api/zernio?action=schedule  {postingId}  (Firebase login)  -> jadual 10:00 MYT pada tarikh posting
//   POST /api/zernio?action=cancel    {postingId}  (Firebase login)  -> batal post Zernio yang belum keluar
//   POST /api/zernio?action=sync                   (Firebase login)  -> semak status & tanda Done Post
//   GET  /api/zernio?action=sync                   (Vercel cron, CRON_SECRET)
//   POST /api/zernio?action=webhook                (Zernio webhook, X-Zernio-Signature)
const crypto = require('node:crypto');
const { admin, getDb } = require('./wabot/firebase');

const API = 'https://zernio.com/api/v1';
const PLATFORM = 'Telegram';
const DEFAULT_CTA = 'Nak tahu lebih lanjut? Tekan link yang disediakan di bawah.';
const PROJECTS = {
  loveHormomSeeding: { name: 'Love Hormom', mediaType: 'loveHormomSeedingMedia', ctaDoc: 'love_hormom_seeding_cta_v170', account: () => process.env.ZERNIO_TELEGRAM_ACCOUNT_ID || '6b1537796740f1d427fe32fc' },
  ygrowPosting: { name: 'YGROW', mediaType: 'ygrowPostingMedia', ctaDoc: 'ygrow_posting_shared_cta_v119', account: () => process.env.ZERNIO_YGROW_TELEGRAM_ACCOUNT_ID || '6b17c2cb3b198c64dcd3d9e1' },
};
const POST_HOUR_UTC = 2; // 10:00 pagi Asia/Kuala_Lumpur (UTC+8)
// V182: Telegram dipecah 2 — poster dulu (10:00), caption penuh sebagai mesej teks 5 minit kemudian (10:05)
// supaya caption panjang tak terpotong (had caption gambar 1,024 aksara) dan gambar sentiasa keluar dulu.
const CAPTION_DELAY_MS = 5 * 60e3;

function rawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let bytes = 0;
    req.on('data', c => { bytes += c.length; if (bytes > 262144) { reject(new Error('Payload too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function zernio(path, opts = {}) {
  const key = process.env.ZERNIO_API_KEY;
  if (!key) throw new Error('ZERNIO_API_KEY belum diset dalam Vercel');
  const r = await fetch(API + path, {
    ...opts,
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch (_) {}
  if (!r.ok) {
    const msg = (json && (json.error || json.message)) || text || ('HTTP ' + r.status);
    const err = new Error(String(typeof msg === 'string' ? msg : JSON.stringify(msg)).slice(0, 300));
    err.status = r.status; throw err;
  }
  return json || {};
}

// "2026-12-08" -> Date for 10:00 MYT that day
function slotFor(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], POST_HOUR_UTC, 0, 0));
}
function todayMYT() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
}

async function requireUser(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) { const e = new Error('Firebase login required'); e.status = 401; throw e; }
  getDb();
  const id = await admin.auth().verifyIdToken(m[1]);
  if (!id.uid) { const e = new Error('Invalid user'); e.status = 403; throw e; }
  return id.uid;
}

async function uploadPoster(dataUrl, name) {
  const m = /^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/s.exec(String(dataUrl || ''));
  if (!m) return null;
  const contentType = m[1] === 'image/jpg' ? 'image/jpeg' : m[1];
  const ext = contentType.split('/')[1].replace('jpeg', 'jpg');
  const safe = String(name || 'lovehormom').replace(/\.[a-z0-9]+$/i, '').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 60) || 'lovehormom';
  const presign = await zernio('/media/presign', { method: 'POST', body: JSON.stringify({ filename: `${safe}.${ext}`, contentType }) });
  const put = await fetch(presign.uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType }, body: Buffer.from(m[2], 'base64') });
  if (!put.ok) throw new Error('Upload poster ke Zernio gagal (HTTP ' + put.status + ')');
  return presign.publicUrl;
}

async function deleteRemote(postId) {
  if (!postId) return;
  try { await zernio('/posts/' + encodeURIComponent(postId), { method: 'DELETE' }); }
  catch (e) { if (e.status !== 404) throw e; }
}

async function schedule(db, postingId, uid) {
  const ref = db.collection('posters').doc(String(postingId || ''));
  const snap = await ref.get();
  const proj = snap.exists && PROJECTS[snap.data().docType];
  if (!proj) { const e = new Error('Posting tidak dijumpai'); e.status = 404; throw e; }
  const row = snap.data();
  const prev = row.zernio?.telegram || {};
  const status = row.statuses?.[PLATFORM] || 'Belum Post';

  if (status === 'Done Post') return { ok: true, skipped: 'Telegram sudah Done Post' };
  if (prev.status === 'published') return { ok: true, skipped: 'Sudah dipost oleh Zernio' };

  const slot = slotFor(row.date);
  if (!slot) { const e = new Error('Tarikh posting tidak sah'); e.status = 400; throw e; }
  const isToday = row.date === todayMYT();
  const pastSlot = slot.getTime() <= Date.now() + 60e3;
  if (pastSlot && !isToday) {
    await ref.update({ 'zernio.telegram': { status: 'skipped', error: 'Tarikh sudah lepas — tidak dijadualkan', updatedAt: admin.firestore.FieldValue.serverTimestamp() } });
    return { ok: true, skipped: 'Tarikh sudah lepas' };
  }

  try {
    // Ambil poster pertama + CTA Telegram yang dikongsi (sama seperti butang "Copy Ayat + CTA").
    const mediaSnap = await db.collection('posters').where('postingId', '==', ref.id).get();
    const media = mediaSnap.docs.map(d => d.data()).filter(m => m.docType === proj.mediaType)
      .sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
    const ctaSnap = await db.collection('posters').doc(proj.ctaDoc).get();
    const cta = (ctaSnap.exists && ctaSnap.data().platforms?.[PLATFORM]) || DEFAULT_CTA;
    const content = [String(row.copy || '').trim(), String(cta || '').trim()].filter(Boolean).join('\n\n');
    if (!content) throw new Error('Copywriting kosong');

    // Jadual semula: buang post lama yang belum keluar supaya tak berganda.
    if (prev.postId && prev.status === 'scheduled') await deleteRemote(prev.postId);
    if (prev.captionPostId && prev.status === 'scheduled') await deleteRemote(prev.captionPostId);

    const mediaUrl = media[0] ? await uploadPoster(media[0].dataUrl, media[0].name || proj.name) : null;
    const target = [{ platform: 'telegram', accountId: proj.account() }];
    const when = (b, at) => { if (pastSlot && !at) b.publishNow = true; else b.scheduledFor = (at || slot).toISOString(); return b; };

    // Post utama: poster sahaja (jika ada gambar), atau teks penuh (jika tiada gambar).
    const body = when({ content: mediaUrl ? '' : content, platforms: target }, null);
    if (mediaUrl) body.mediaItems = [{ type: 'image', url: mediaUrl }];
    const out = await zernio('/posts', { method: 'POST', body: JSON.stringify(body) });
    const post = out.post || out;
    const postId = post._id || post.id;

    // Caption penuh: mesej teks berasingan, 5 minit selepas poster.
    let captionPostId = null, captionAt = null;
    if (mediaUrl) {
      captionAt = new Date((pastSlot ? Date.now() : slot.getTime()) + CAPTION_DELAY_MS);
      try {
        const c = await zernio('/posts', { method: 'POST', body: JSON.stringify(when({ content, platforms: target }, captionAt)) });
        const cp = c.post || c; captionPostId = cp._id || cp.id || null;
      } catch (e) { await deleteRemote(postId).catch(() => {}); throw new Error('Caption gagal dijadualkan: ' + e.message); }
    }

    const published = pastSlot && post.status === 'published';
    const update = {
      'zernio.telegram': {
        postId: postId || null, captionPostId, captionAt: captionAt ? captionAt.toISOString() : null,
        status: published ? 'published' : 'scheduled',
        scheduledFor: pastSlot ? new Date().toISOString() : slot.toISOString(),
        hasImage: !!mediaUrl, error: null, by: uid || 'system',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
    };
    if (published) update[`statuses.${PLATFORM}`] = 'Done Post';
    await ref.update(update);
    return { ok: true, postId, status: update['zernio.telegram'].status, scheduledFor: update['zernio.telegram'].scheduledFor, hasImage: !!mediaUrl };
  } catch (e) {
    await ref.update({ 'zernio.telegram': { ...prev, status: 'error', error: String(e.message || e).slice(0, 300), updatedAt: admin.firestore.FieldValue.serverTimestamp() } });
    throw e;
  }
}

async function cancel(db, postingId) {
  const ref = db.collection('posters').doc(String(postingId || ''));
  const snap = await ref.get();
  if (!snap.exists) return { ok: true, skipped: 'Tiada posting' };
  const z = snap.data().zernio?.telegram;
  if (!z?.postId || z.status !== 'scheduled') return { ok: true, skipped: 'Tiada jadual aktif' };
  await deleteRemote(z.postId);
  if (z.captionPostId) await deleteRemote(z.captionPostId);
  await ref.update({ 'zernio.telegram': { status: 'cancelled', postId: null, captionPostId: null, error: null, updatedAt: admin.firestore.FieldValue.serverTimestamp() } });
  return { ok: true, cancelled: z.postId };
}

async function markFromRemote(ref, z, remoteStatus, err) {
  if (remoteStatus === 'published') {
    await ref.update({ [`statuses.${PLATFORM}`]: 'Done Post', 'zernio.telegram.status': 'published', 'zernio.telegram.error': null, 'zernio.telegram.updatedAt': admin.firestore.FieldValue.serverTimestamp() });
    return 'published';
  }
  if (remoteStatus === 'failed' || remoteStatus === 'partial' || remoteStatus === 'cancelled') {
    await ref.update({ 'zernio.telegram.status': 'error', 'zernio.telegram.error': String(err || ('Zernio: ' + remoteStatus)).slice(0, 300), 'zernio.telegram.updatedAt': admin.firestore.FieldValue.serverTimestamp() });
    return 'error';
  }
  return remoteStatus || 'unknown';
}

async function sync(db) {
  const snaps = await Promise.all(Object.keys(PROJECTS).map(t => db.collection('posters').where('docType', '==', t).get()));
  const due = snaps.flatMap(s => s.docs).filter(d => { const z = d.data().zernio?.telegram; return z?.postId && z.status === 'scheduled' && Date.parse(z.scheduledFor || 0) <= Date.now(); });
  const result = { checked: due.length, published: 0, error: 0 };
  for (const d of due) {
    try {
      const out = await zernio('/posts/' + encodeURIComponent(d.data().zernio.telegram.postId));
      const post = out.post || out;
      const tgt = (post.platforms || []).find(p => p.platform === 'telegram') || {};
      const s = await markFromRemote(d.ref, d.data().zernio.telegram, post.status, tgt.errorMessage || tgt.error);
      if (s === 'published') result.published++; else if (s === 'error') result.error++;
    } catch (e) { result.error++; console.error('Zernio sync', d.id, e.message); }
  }
  return { ok: true, ...result };
}

async function webhook(db, raw, req) {
  const secret = process.env.ZERNIO_WEBHOOK_SECRET;
  const sig = String(req.headers['x-zernio-signature'] || req.headers['x-late-signature'] || '');
  if (!secret) { const e = new Error('Webhook secret not set'); e.status = 503; throw e; }
  const expected = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) { const e = new Error('Invalid signature'); e.status = 401; throw e; }
  const evt = JSON.parse(raw.toString('utf8') || '{}');
  const name = evt.event || evt.type || '';
  const post = evt.post || evt.data?.post || {};
  const postId = post._id || post.id || evt.postId;
  if (!postId) return { ok: true, ignored: 'no post id' };
  const q = await db.collection('posters').where('zernio.telegram.postId', '==', String(postId)).limit(1).get();
  if (q.empty) return { ok: true, ignored: 'not a seeding post' };
  const d = q.docs[0];
  const map = { 'post.published': 'published', 'post.platform.published': 'published', 'post.failed': 'failed', 'post.partial': 'partial', 'post.platform.failed': 'failed', 'post.cancelled': 'cancelled' };
  if (!map[name]) return { ok: true, ignored: name };
  const tgt = (post.platforms || []).find(p => p.platform === 'telegram') || {};
  await markFromRemote(d.ref, d.data().zernio?.telegram, map[name], tgt.errorMessage || tgt.error || evt.error?.message);
  return { ok: true, event: name };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const action = String(req.query?.action || '');
  try {
    const db = getDb();
    if (action === 'sync' && req.method === 'GET') {
      if (!process.env.CRON_SECRET || req.headers.authorization !== 'Bearer ' + process.env.CRON_SECRET) return res.status(401).json({ ok: false, error: 'Unauthorized' });
      return res.json(await sync(db));
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
    const raw = await rawBody(req);
    if (action === 'webhook') return res.json(await webhook(db, raw, req));
    const uid = await requireUser(req);
    const body = raw.length ? JSON.parse(raw.toString('utf8')) : {};
    if (action === 'schedule') return res.json(await schedule(db, body.postingId, uid));
    if (action === 'cancel') return res.json(await cancel(db, body.postingId));
    if (action === 'sync') return res.json(await sync(db));
    return res.status(400).json({ ok: false, error: 'Unknown action' });
  } catch (e) {
    console.error('Zernio API:', action, e.message);
    return res.status(e.status && e.status < 600 ? e.status : 500).json({ ok: false, error: e.message || 'Ralat Zernio' });
  }
};

// Raw body needed for webhook HMAC; set after module.exports so it is not overwritten.
module.exports.config = { api: { bodyParser: false } };
