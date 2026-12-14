// elwansh shop - POST /api/pi/complete
// Env:
//   PI_SECRET_KEY (the elwansh Pi app server key)
//   SUPABASE_URL (optional if order DB is enabled)
//   SUPABASE_SERVICE_ROLE_KEY (server-only key for writing orders)
function safeParse(s) {
  try {
    return JSON.parse(s);
  } catch (e) {
    return {};
  }
}

async function saveOrder({ paymentId, txid, username, amount, metadata }) {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').replace(/[^\x20-\x7E]/g, '').trim();
  if (!url || !key) {
    return { saved: false, skipped: true, reason: 'Order DB env vars not set' };
  }

  const row = {
    payment_id: paymentId,
    txid: txid,
    username: username || null,
    amount: amount ?? null,
    status: 'completed',
    metadata: metadata || null,
  };

  const resp = await fetch(`${url}/rest/v1/orders`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(row),
  });

  if (!resp.ok) {
    const detail = await resp.text().catch(() => '');
    return { saved: false, status: resp.status, detail: detail.slice(0, 300) };
  }

  return { saved: true };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const body = typeof req.body === 'string' ? safeParse(req.body) : (req.body || {});
  const paymentId = body.paymentId;
  const txid = body.txid;
  if (!paymentId || !txid) {
    return res.status(400).json({ error: 'Missing paymentId or txid' });
  }

  const key = (process.env.PI_SECRET_KEY || '').replace(/[^\x20-\x7E]/g, '').trim();
  if (!key) {
    return res.status(500).json({ error: 'PI_SECRET_KEY is not configured' });
  }

  try {
    const r = await fetch('https://api.minepi.com/v2/payments/' + encodeURIComponent(paymentId) + '/complete', {
      method: 'POST',
      headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ txid: txid }),
    });

    if (r.ok) {
      const done = await r.json().catch(function () { return {}; });
      const paymentObj = done && done.amount !== undefined ? done : (done.payment || done);
      const amount = paymentObj.amount ?? body.amount ?? null;
      const username = body.username || (paymentObj.metadata && paymentObj.metadata.username) || null;
      const metadata = body.metadata || paymentObj.metadata || null;

      console.log('elwansh order completed', JSON.stringify({ paymentId, txid, metadata }));

      let orderRecord = { saved: false, skipped: true };
      try {
        orderRecord = await saveOrder({ paymentId, txid, username, amount, metadata });
      } catch (dbErr) {
        orderRecord = { saved: false, error: dbErr.message };
      }

      return res.status(200).json({ completed: true, payment: done, order: orderRecord });
    }

    const err = await r.json().catch(function () { return { message: 'Pi API error' }; });
    return res.status(r.status).json({ error: err });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
