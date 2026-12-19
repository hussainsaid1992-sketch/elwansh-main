// elwansh shop - POST /api/pi/complete
// Confirms the payment with Pi, then stores the order so the seller can see it.
// Env:
//   PI_SECRET_KEY (the elwansh Mainnet Pi app server key)
//   BLOB_READ_WRITE_TOKEN (added automatically by Vercel Blob)
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (optional extra copy of each order)
const { put } = require('@vercel/blob');

function safeParse(s) {
  try {
    return JSON.parse(s);
  } catch (e) {
    return {};
  }
}

function clean(value, max) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function cleanItems(items) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 60).map(function (i) {
    return {
      sku: clean(i && i.sku, 40),
      name: clean(i && i.name, 80),
      qty: Math.max(1, Math.min(99, parseInt(i && i.qty, 10) || 1)),
      price: Number(i && i.price) || 0,
    };
  });
}

// Orders are written as orders/<orderId>.json in the project's Blob store.
// The store is private: only the seller, signed in to Vercel, can read them.
async function saveOrderBlob(order) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return { saved: false, reason: 'blob_not_configured' };
  }
  try {
    const blob = await put('orders/' + order.orderId + '.json', JSON.stringify(order, null, 2), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: 'application/json',
    });
    return { saved: true, pathname: blob.pathname };
  } catch (e) {
    return { saved: false, error: String((e && e.message) || e).slice(0, 200) };
  }
}

async function saveOrderSupabase(order) {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').replace(/[^\x20-\x7E]/g, '').trim();
  if (!url || !key) return { saved: false, skipped: true };
  try {
    const resp = await fetch(url + '/rest/v1/orders', {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        payment_id: order.paymentId,
        txid: order.txid,
        username: order.piUsername,
        amount: order.amount,
        status: 'completed',
        metadata: order,
      }),
    });
    if (!resp.ok) {
      const detail = await resp.text().catch(function () { return ''; });
      return { saved: false, status: resp.status, detail: detail.slice(0, 200) };
    }
    return { saved: true };
  } catch (e) {
    return { saved: false, error: String((e && e.message) || e).slice(0, 200) };
  }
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

    if (!r.ok) {
      const err = await r.json().catch(function () { return { message: 'Pi API error' }; });
      return res.status(r.status).json({ error: err });
    }

    const done = await r.json().catch(function () { return {}; });
    const paymentObj = done && done.amount !== undefined ? done : (done.payment || done);
    const meta = body.metadata || (paymentObj && paymentObj.metadata) || {};

    const rawId = clean(meta.orderId, 40).toUpperCase();
    const orderId = /^[A-Z0-9-]{6,40}$/.test(rawId)
      ? rawId
      : 'ELW-' + Date.now().toString(36).toUpperCase();

    const customer = body.customer || {};
    const order = {
      orderId: orderId,
      paymentId: paymentId,
      txid: txid,
      status: 'paid',
      amount: body.amount != null ? Number(body.amount) : (paymentObj && paymentObj.amount) || null,
      deliveryFee: body.deliveryFee != null ? Number(body.deliveryFee) : null,
      items: cleanItems(body.items),
      customer: {
        name: clean(customer.name, 80),
        phone: clean(customer.phone, 20),
        address: clean(customer.address, 300),
        notes: clean(customer.notes, 300),
      },
      piUsername: clean(body.username, 60) || (meta.username || null),
      createdAt: new Date().toISOString(),
    };

    let blob = { saved: false };
    try {
      blob = await saveOrderBlob(order);
    } catch (e) {
      blob = { saved: false, error: String((e && e.message) || e).slice(0, 200) };
    }

    let supa = { saved: false, skipped: true };
    try {
      supa = await saveOrderSupabase(order);
    } catch (e) {
      supa = { saved: false, error: String((e && e.message) || e).slice(0, 200) };
    }

    console.log('elwansh order', JSON.stringify(order));
    console.log('elwansh order storage', JSON.stringify({ blob: blob, supabase: supa }));

    return res.status(200).json({
      completed: true,
      orderId: orderId,
      order: { saved: !!(blob.saved || supa.saved), blob: blob, supabase: supa },
      payment: done,
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
};
