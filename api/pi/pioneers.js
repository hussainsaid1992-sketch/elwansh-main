// elwansh shop - GET /api/pi/pioneers
// Public, anonymous summary: how many distinct Pi accounts signed in.
const { list } = require('@vercel/blob');
const crypto = require('crypto');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    let cursor, items = [];
    do {
      const r = await list({ prefix: 'pioneers/', cursor: cursor, limit: 1000 });
      items = items.concat(r.blobs);
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
    const accounts = items.map(function (b) {
      const uid = b.pathname.replace(/^pioneers\//, '').replace(/\.json$/, '');
      return { id: crypto.createHash('sha256').update(uid).digest('hex').slice(0, 8), lastSignIn: b.uploadedAt };
    });
    return res.status(200).json({ distinctPioneers: accounts.length, accounts: accounts });
  } catch (e) {
    return res.status(500).json({ error: 'store_failed', detail: String(e && e.message || e).slice(0, 200) });
  }
};
