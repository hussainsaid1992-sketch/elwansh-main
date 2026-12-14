// elwansh shop - POST /api/pi/approve
// Env: PI_SECRET_KEY (the elwansh Pi app server key)
function safeParse(s) { try { return JSON.parse(s); } catch (e) { return {}; } }

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const body = typeof req.body === 'string' ? safeParse(req.body) : (req.body || {});
  const paymentId = body.paymentId;
  if (!paymentId) {
    return res.status(400).json({ error: 'Missing paymentId' });
  }

  // Strip non-ASCII characters so a key that picked up an invisible
  // character during copy-paste still works in the Authorization header.
  const key = (process.env.PI_SECRET_KEY || '').replace(/[^\x20-\x7E]/g, '').trim();
  if (!key) {
    return res.status(500).json({ error: 'PI_SECRET_KEY is not configured' });
  }

  try {
    const r = await fetch('https://api.minepi.com/v2/payments/' + encodeURIComponent(paymentId) + '/approve', {
      method: 'POST',
      headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json' }
    });
    if (r.ok) {
      return res.status(200).json({ approved: true });
    }
    const err = await r.json().catch(function () { return { message: 'Pi API error' }; });
    return res.status(r.status).json({ error: err });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
