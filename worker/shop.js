/* Server-only helpers for the Izumi checkout (Cloudflare Worker). Nothing in this folder is sent to visitors.
   Secrets come from Worker variables set by the owner in Cloudflare: PAYU_KEY, PAYU_SALT, RESEND_API_KEY.
   Never write them into any file. */

/* PRICES live here, on the server, so a visitor cannot change them. Rupees, as shown on shop.html (2026-12-04).
   CONFIRM with the client that these include GST. If a price changes, change it here AND in dist/shop-cart.js. */
export const CATALOG = {
  small: { name: 'Izumi Small Device', price: 10000 },
  large: { name: 'Izumi Large Device', price: 15000 }
};

/* Delivery charge in rupees for one order inside India. null = not confirmed yet, so online payment stays closed
   (buyers can still send the order by email). Set 0 for free delivery. */
export const DELIVERY_CHARGE = 0;   /* free delivery inside India: owner 2026-12-04 */

export const MAX_QTY = 10;

export const PAYU_URL = { test: 'https://test.payu.in/_payment', live: 'https://secure.payu.in/_payment' };
/* verify_payment endpoint: confirm the exact address in PayU's docs during the test-mode run. */
export const VERIFY_URL = { test: 'https://test.payu.in/merchant/postservice?form=2', live: 'https://info.payu.in/merchant/postservice?form=2' };

export const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh',
  'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh',
  'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];

export const mode = env => (env.PAYU_MODE === 'live' ? 'live' : 'test');

/* Online payment opens only when keys are set, an order can be recorded (KV list or email), prices and delivery are set. */
export const isOpen = (env, catalog = CATALOG, delivery = DELIVERY_CHARGE) =>
  Boolean(env.PAYU_KEY && env.PAYU_SALT &&
    ((env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) || env.ORDERS || (env.RESEND_API_KEY && env.ORDER_EMAIL))) &&
  Number.isFinite(delivery) && delivery >= 0 &&
  Object.values(catalog).every(p => p.price > 0);

export async function sha512(text) {
  const buf = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* docs.payu.in/docs/generate-hash-payu-hosted
   sha512(key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||SALT) */
export function requestHash(f, salt) {
  return sha512([f.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email,
    f.udf1 || '', f.udf2 || '', f.udf3 || '', f.udf4 || '', f.udf5 || '', '', '', '', '', '', salt].join('|'));
}
/* reverse: sha512([additionalCharges|]SALT|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key) */
export function responseHash(f, salt) {
  const parts = [salt, f.status, '', '', '', '', '', f.udf5 || '', f.udf4 || '', f.udf3 || '', f.udf2 || '', f.udf1 || '',
    f.email, f.firstname, f.productinfo, f.amount, f.txnid, f.key];
  const extra = f.additionalCharges || f.additional_charges;
  if (extra) parts.unshift(extra);
  return sha512(parts.join('|'));
}

/* one line, no pipes (the pipe separates the hash fields) */
export const clean = (v, max = 100) => String(v ?? '').replace(/[|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const inr = n => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/* Cart from the browser: "small:1,large:2". Unknown models and bad numbers are refused; prices are NOT taken from it. */
export function parseItems(text, catalog = CATALOG) {
  const items = {};
  for (const part of String(text || '').split(',').filter(Boolean).slice(0, 10)) {
    const [key, n] = part.split(':');
    const qty = Number(n);
    if (!Object.hasOwn(catalog, key) || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return null;
    items[key] = Math.min(MAX_QTY, (items[key] || 0) + qty);
  }
  return Object.keys(items).length ? items : null;
}
export const itemsText = items => Object.entries(items).map(([k, q]) => `${k}:${q}`).join(',');
export const itemsLabel = (items, catalog = CATALOG) =>
  Object.entries(items).map(([k, q]) => `${catalog[k].name} x${q}`).join(', ');

export function htmlPage(title, body, status = 200) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} | Izumi Alkaline</title>
<style>body{margin:0;font:1rem/1.65 system-ui,sans-serif;background:#f6f2e8;color:#203930}main{max-width:560px;margin:0 auto;padding:56px 22px}img{display:block;width:122px;height:auto;margin:0 0 34px}h1{font:400 clamp(32px,7vw,48px)/1.05 Georgia,serif;letter-spacing:-.04em;margin:0 0 18px}.box{border:1px solid #b5c5b6;border-radius:12px;background:#fffbf2;padding:16px 20px;margin:20px 0}a{color:#214d40;font-weight:650}button,.pill{display:inline-block;font:inherit;padding:11px 22px;border-radius:40px;border:0;background:#214d40;color:#fff;text-decoration:none;cursor:pointer}</style></head>
<body><main><a href="/"><img src="/media/izumi-logo.png" width="122" height="47" alt="Izumi Alkaline home"></a>${body}</main></body></html>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

export async function sendMail(env, { to, subject, text, replyTo }) {
  if (!env.RESEND_API_KEY || !to) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM || 'Izumi website <orders@izumialkaline.com>', to: [to], subject, text, ...(replyTo ? { reply_to: replyTo } : {}) })
    });
    return r.ok;
  } catch { return false; }
}
export const mailOwner = (env, subject, text, replyTo) => sendMail(env, { to: env.ORDER_EMAIL, subject, text, replyTo });

export function orderText(o) {
  return [
    `Order: ${o.txnid}`, `Status: ${o.status}`, `Items: ${o.label}`, `Amount: ${inr(o.amount)}`,
    o.payuId ? `PayU ID: ${o.payuId}` : '', '',
    'Deliver to:', o.name, o.phone, o.email, o.address1, o.address2, `${o.city}, ${o.state} ${o.pincode}`, 'India',
    o.landmark ? `Landmark: ${o.landmark}` : '', o.note ? `Note: ${o.note}` : ''
  ].filter(l => l !== undefined).join('\n').replace(/\n{3,}/g, '\n\n');
}
