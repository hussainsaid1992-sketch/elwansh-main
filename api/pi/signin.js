// elwansh shop - POST /api/pi/signin
// Body: { accessToken } from Pi.authenticate. The token is checked against Pi's
// own /v2/me endpoint, so only a real Pi account can be recorded.
// Each distinct Pi uid is stored once as pioneers/<uid>.json in Vercel Blob.
const { put, head } = require('@vercel/blob');

function safeParse(s) { try { return JSON.parse(s); } catch (e) { return {}; } }

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  const body = typeof req.body === 'string' ? safeParse(req.body) : (req.body || {});
  const token = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
  if (!token || token.length > 4096) return res.status(400).json({ error: 'Missing accessToken' });

  let me;
  try {
    const r = await fetch('https://api.minepi.com/v2/me', { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) return res.status(401).json({ error: 'pi_token_rejected' });
    me = await r.json();
  } catch (e) {
    return res.status(502).json({ error: 'pi_unreachable' });
  }
  const uid = me && typeof me.uid === 'string' ? me.uid : '';
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(uid)) return res.status(401).json({ error: 'pi_uid_missing' });

  const pathname = 'pioneers/' + uid + '.json';
  const now = new Date().toISOString();
  try {
    let exists = true;
    try { await head(pathname); } catch (e) { exists = false; }
    if (!exists) {
      const record = { uid: uid, username: me.username || null, firstSeen: now };
      await put(pathname, JSON.stringify(record), {
        access: 'private', allowOverwrite: false, addRandomSuffix: false, contentType: 'application/json'
      });
    }
    return res.status(200).json({ recorded: true, username: me.username || null, isNew: !exists });
  } catch (e) {
    return res.status(500).json({ error: 'store_failed', detail: String(e && e.message || e).slice(0, 200) });
  }
};
