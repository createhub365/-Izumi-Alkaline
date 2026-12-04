/* Izumi Alkaline Worker: serves the static site from dist/ and runs the shop API under /api/.
   /api/status        GET   is online payment open? products + prices (from Supabase, else the built-in list)
   /api/pay           POST  delivery address + cart -> checks it, fixes the amount on the server, sends the buyer to PayU
   /api/payu-return   POST  PayU sends the buyer back; trusted only if the hash AND PayU's own record agree
   /api/contact       POST  contact form -> Supabase contact_messages (+ email to the owner if mail is set up)
   /api/track         POST  anonymous page views and shop steps (no IP, no cookies) -> Supabase events
   /api/admin-config  GET   public Supabase URL + anon key for the admin panel at /admin/ (data is protected by RLS) */
import {
  CATALOG, DELIVERY_CHARGE, PAYU_URL, VERIFY_URL, STATES, clean, esc, htmlPage, inr, isOpen, itemsLabel, itemsText,
  mailOwner, mode, orderText, parseItems, requestHash, responseHash, sendMail, sha512
} from './shop.js';
import { dbInsert, dbUpdate, getOrder, hasDb, loadCatalog } from './db.js';

const closed = () => htmlPage('Checkout not open',
  '<h1>Online payment is not open yet</h1><p>No order was placed and nothing was charged.</p><p>Please send your order by email from the <a href="/shop">shop page</a>, or write to <a href="mailto:info@izumialkaline.com">info@izumialkaline.com</a>.</p>', 503);
const bad = why => htmlPage('Please check the form',
  `<h1>Please check the form</h1><p>${esc(why)}</p><p><a class="pill" href="/shop">Back to the shop</a></p>`, 400);

export const getCatalog = async env => (await loadCatalog(env)) || CATALOG;

export function handleStatus(env, catalog = CATALOG, delivery = DELIVERY_CHARGE) {
  const products = Object.fromEntries(Object.entries(catalog).map(([k, p]) => [k, {
    name: p.name, price: p.price, capacity: p.capacity || null, size: p.size || null, weight: p.weight || null,
    description: p.description || null, image: p.image || null }]));
  const contact = hasDb(env) || Boolean(env.RESEND_API_KEY && env.ORDER_EMAIL);   /* can the contact form be saved? */
  return Response.json({ open: isOpen(env, catalog, delivery), mode: mode(env), delivery, products, contact },
    { headers: { 'cache-control': 'no-store' } });
}

/* Save a new order. Supabase first, else the KV list, else an email to the owner. false = could not record it. */
async function recordOrder(env, order) {
  if (hasDb(env)) {
    try {
      await dbInsert(env, 'orders', {
        txnid: order.txnid, status: 'started', items: order.items, label: order.label, subtotal: order.subtotal,
        delivery: order.delivery, amount: Number(order.amount), name: order.name, phone: order.phone, email: order.email,
        address1: order.address1, address2: order.address2, landmark: order.landmark || null, city: order.city,
        state: order.state, pincode: order.pincode, note: order.note || null });
      return true;
    } catch (err) { console.error(err); }
  }
  if (env.ORDERS) { await env.ORDERS.put(order.txnid, JSON.stringify(order), { expirationTtl: 60 * 60 * 24 * 400 }); return true; }
  return mailOwner(env, `Checkout started ${order.txnid} (NOT paid yet)`, orderText(order), order.email);
}

async function findOrder(env, txnid) {
  if (hasDb(env)) { try { const o = await getOrder(env, txnid); if (o) return o; } catch (err) { console.error(err); } }
  return env.ORDERS ? JSON.parse((await env.ORDERS.get(txnid)) || 'null') : null;
}

async function setOrderStatus(env, txnid, patch, stored) {
  if (hasDb(env)) { try { await dbUpdate(env, 'orders', `txnid=eq.${encodeURIComponent(txnid)}`, patch); } catch (err) { console.error(err); } }
  if (env.ORDERS && stored) await env.ORDERS.put(txnid, JSON.stringify({ ...stored, ...patch }));
}

export async function handlePay(request, env, catalog = CATALOG, delivery = DELIVERY_CHARGE) {
  if (!isOpen(env, catalog, delivery)) return closed();
  const origin = new URL(request.url).origin;
  const form = await request.formData();
  if (form.get('company')) return closed();   /* hidden bot trap field */

  const items = parseItems(form.get('items'), catalog);
  if (!items) return bad('Your cart is empty or has a wrong quantity (1 to 10 of each device).');

  const buyer = {
    name: clean(form.get('name'), 60), phone: clean(form.get('phone'), 16).replace(/[\s-]/g, ''), email: clean(form.get('email'), 100).toLowerCase(),
    address1: clean(form.get('address1'), 120), address2: clean(form.get('address2'), 120), landmark: clean(form.get('landmark'), 80),
    city: clean(form.get('city'), 60), state: clean(form.get('state'), 60), pincode: clean(form.get('pincode'), 6),
    note: clean(form.get('note'), 200)
  };
  for (const field of ['name', 'phone', 'email', 'address1', 'address2', 'city', 'state', 'pincode'])
    if (!buyer[field]) return bad('Please fill in every required field.');
  if (!/^(\+?91)?[6-9][0-9]{9}$/.test(buyer.phone)) return bad('Please enter a 10-digit Indian mobile number.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyer.email)) return bad('Please enter a valid email address.');
  if (!/^[1-9][0-9]{5}$/.test(buyer.pincode)) return bad('Please enter a 6-digit PIN code.');
  if (!STATES.includes(buyer.state)) return bad('Please choose your state.');
  if (!form.get('consent')) return bad('Please accept the terms, shipping and refund policies.');

  const subtotal = Object.entries(items).reduce((sum, [k, q]) => sum + catalog[k].price * q, 0);
  const amount = (subtotal + delivery).toFixed(2);
  const label = itemsLabel(items, catalog);
  const txnid = 'IZ' + Date.now().toString(36).toUpperCase() + crypto.randomUUID().slice(0, 6).toUpperCase();
  const fields = {
    key: env.PAYU_KEY, txnid, amount, productinfo: clean(label, 100), firstname: buyer.name, email: buyer.email, phone: buyer.phone.slice(-10),
    udf1: itemsText(items),
    address1: buyer.address1, address2: buyer.address2, city: buyer.city, state: buyer.state, country: 'India', zipcode: buyer.pincode,
    surl: `${origin}/api/payu-return`, furl: `${origin}/api/payu-return`
  };
  fields.hash = await requestHash(fields, env.PAYU_SALT);

  const order = { txnid, status: 'started', created: new Date().toISOString(), items, label, subtotal, delivery, amount, ...buyer };
  if (!(await recordOrder(env, order))) return closed();   /* never take money if the delivery address cannot be recorded */

  const inputs = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
  return htmlPage('Opening secure payment',
    `<h1>Opening secure payment…</h1><div class="box">${esc(label)}<br>Total: <b>${esc(inr(amount))}</b></div>
<form id="p" method="post" action="${PAYU_URL[mode(env)]}">${inputs}<button type="submit">Continue to PayU</button></form>
<script>document.getElementById('p').submit()</script>`);
}

async function confirmedByPayU(env, txnid, amount) {
  const command = 'verify_payment';
  const hash = await sha512([env.PAYU_KEY, command, txnid, env.PAYU_SALT].join('|'));
  try {
    const r = await fetch(VERIFY_URL[mode(env)], { method: 'POST', body: new URLSearchParams({ key: env.PAYU_KEY, command, var1: txnid, hash }) });
    const t = (await r.json())?.transaction_details?.[txnid];
    return t?.status === 'success' && Number(t.amt ?? t.transaction_amount) === Number(amount);
  } catch { return false; }
}

export async function handleReturn(request, env) {
  const f = Object.fromEntries(await request.formData());
  const genuine = env.PAYU_SALT && f.key === env.PAYU_KEY && f.hash && (await responseHash(f, env.PAYU_SALT)) === String(f.hash).toLowerCase();
  if (!genuine) return htmlPage('Payment not confirmed', '<h1>We could not confirm this payment</h1><p>If money left your account, write to <a href="mailto:info@izumialkaline.com">info@izumialkaline.com</a> with the time of payment.</p>', 400);

  const stored = await findOrder(env, f.txnid);
  const amountOk = !stored || Number(stored.amount) === Number(f.amount);
  const paid = f.status === 'success' && amountOk && await confirmedByPayU(env, f.txnid, f.amount);

  if (paid) {
    if (!stored || stored.status !== 'paid') {   /* a refresh must not send the mails twice */
      const paidAt = new Date().toISOString();
      const order = { ...(stored || { label: f.productinfo, name: f.firstname, email: f.email, phone: f.phone,
        address1: f.address1, address2: f.address2, city: f.city, state: f.state, pincode: f.zipcode }),
        txnid: f.txnid, status: 'paid', amount: f.amount, payuId: f.mihpayid, paidAt };
      await setOrderStatus(env, f.txnid, { status: 'paid', payu_id: f.mihpayid || null, payu_status: f.status, paid_at: paidAt }, stored);
      await mailOwner(env, `PAID order ${f.txnid}: ${order.label}`, orderText(order), order.email);
      await sendMail(env, { to: order.email, replyTo: env.ORDER_EMAIL, subject: `Izumi order ${f.txnid}: payment received`,
        text: `Hello ${order.name},\n\nThank you. We received your payment for order ${f.txnid}.\n\n${order.label}\nAmount paid: ${inr(order.amount)}\n\nDelivery address:\n${order.address1}\n${order.address2}\n${order.city}, ${order.state} ${order.pincode}\n\nIzumi will contact you before dispatch. Questions: reply to this email.\n\nIzumi Alkaline` });
    }
    return htmlPage('Payment received',
      `<h1>Thank you. Payment received.</h1><div class="box">Order number: <b>${esc(f.txnid)}</b><br>Amount: ${esc(inr(f.amount))}</div><p>Keep this number. A confirmation is sent to your email, and Izumi will contact you before dispatch.</p><p><a class="pill" href="/">Back to the website</a></p>
<script>try{localStorage.removeItem('izumi-cart-v1')}catch(e){}</script>`);
  }
  if (f.status === 'success') {
    if (stored && stored.status !== 'paid') await setOrderStatus(env, f.txnid, { status: 'checking', payu_id: f.mihpayid || null, payu_status: 'success (not verified)' }, stored);
    await mailOwner(env, `CHECK payment ${f.txnid}`, `PayU returned success but it could not be verified (amount ${f.amount}). Check the PayU dashboard before dispatch.`, f.email);
    return htmlPage('Payment being checked', `<h1>We are checking your payment</h1><div class="box">Order number: <b>${esc(f.txnid)}</b></div><p>We will confirm by email. Please do not pay again.</p>`, 202);
  }
  if (stored && stored.status !== 'paid') await setOrderStatus(env, f.txnid, { status: 'failed', payu_id: f.mihpayid || null, payu_status: clean(f.status || 'failed', 40) }, stored);
  return htmlPage('Payment not completed', `<h1>Payment not completed</h1><p>This order is not confirmed. Reference: ${esc(f.txnid)}</p><p>If money left your account, your bank usually returns it in a few working days; you can also write to <a href="mailto:info@izumialkaline.com">info@izumialkaline.com</a>.</p><p><a class="pill" href="/shop#cart">Try again</a></p>`);
}

/* ---------- contact form ---------- */
export async function handleContact(request, env) {
  const wantsJson = (request.headers.get('accept') || '').includes('application/json');
  const reply = (ok, message, status = ok ? 200 : 400) => wantsJson
    ? Response.json({ ok, message }, { status, headers: { 'cache-control': 'no-store' } })
    : htmlPage(ok ? 'Message sent' : 'Please check the form',
        `<h1>${ok ? 'Thank you.' : 'Please check the form'}</h1><p>${esc(message)}</p><p><a class="pill" href="/contact">Back</a></p>`, status);
  const form = await request.formData();
  if (form.get('company')) return reply(true, 'Your message was sent.');   /* bot trap: pretend it worked */
  const msg = {
    name: clean(form.get('name'), 80), email: clean(form.get('email'), 120).toLowerCase(), phone: clean(form.get('phone'), 20),
    topic: clean(form.get('topic'), 60), message: String(form.get('message') ?? '').replace(/\r/g, '').trim().slice(0, 2000)
  };
  if (!msg.name || !msg.message) return reply(false, 'Please write your name and your message.');
  if (!msg.email && !msg.phone) return reply(false, 'Please give an email address or a phone number so Izumi can reply.');
  if (msg.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(msg.email)) return reply(false, 'Please enter a valid email address.');

  let saved = false;
  if (hasDb(env)) {
    try { await dbInsert(env, 'contact_messages', { ...msg, email: msg.email || null, phone: msg.phone || null, topic: msg.topic || null }); saved = true; }
    catch (err) { console.error(err); }
  }
  const mailed = await mailOwner(env, `Website query from ${msg.name}${msg.topic ? ': ' + msg.topic : ''}`,
    `Name: ${msg.name}\nEmail: ${msg.email || '-'}\nPhone: ${msg.phone || '-'}\nTopic: ${msg.topic || '-'}\n\n${msg.message}`, msg.email || undefined);
  if (!saved && !mailed) return reply(false, 'Sorry, the message could not be sent right now. Please email info@izumialkaline.com or call +91 91151 37766.', 503);
  return reply(true, 'Your message was sent. Izumi will reply soon.');
}

/* ---------- anonymous traffic ---------- */
const EVENT_TYPES = ['page_view', 'add_to_cart', 'buy_now', 'checkout_open', 'address_step', 'pay_click', 'email_order', 'contact_sent'];
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|curl|wget|python|monitor/i;

export async function handleTrack(request, env) {
  const ok = new Response(null, { status: 204 });
  if (!hasDb(env) || BOT.test(request.headers.get('user-agent') || '')) return ok;
  const text = await request.text();
  if (text.length > 1500) return ok;
  let e; try { e = JSON.parse(text); } catch { return ok; }
  if (!e || !EVENT_TYPES.includes(e.t) || !/^[a-z0-9]{8,40}$/i.test(String(e.s || ''))) return ok;
  const site = new URL(request.url).hostname.replace(/^www\./, '');
  let ref = '';
  try { const host = new URL(String(e.r || '')).hostname.replace(/^www\./, ''); if (host && host !== site) ref = host.slice(0, 80); } catch {}
  const path = ('/' + String(e.p || '').replace(/^\/+/, '')).replace(/\.html$/, '').replace(/\/index$/, '/').slice(0, 80) || '/';
  try {
    await dbInsert(env, 'events', {
      session: e.s, type: e.t, path, product: e.pr ? clean(e.pr, 30) : null, ref: ref || null,
      device: ['mobile', 'tablet', 'desktop'].includes(e.d) ? e.d : null, country: request.cf?.country || null });
  } catch (err) { console.error(err); }
  return ok;
}

export function handleAdminConfig(env) {
  return Response.json({ url: env.SUPABASE_URL || null, anonKey: env.SUPABASE_ANON_KEY || null },
    { headers: { 'cache-control': 'no-store' } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname.replace(/\/$/, '')}`;
    try {
      if (route === 'GET /api/status') return handleStatus(env, await getCatalog(env));
      if (route === 'POST /api/pay') return await handlePay(request, env, await getCatalog(env));
      if (route === 'POST /api/payu-return') return await handleReturn(request, env);
      if (route === 'POST /api/contact') return await handleContact(request, env);
      if (route === 'POST /api/track') return await handleTrack(request, env);
      if (route === 'GET /api/admin-config') return handleAdminConfig(env);
      if (route === 'GET /api/payu-return' || route === 'GET /api/pay') return Response.redirect(url.origin + '/shop', 303);
      if (url.pathname.startsWith('/api/')) return Response.json({ error: 'not found' }, { status: 404 });
    } catch (err) {
      console.error(err);
      return htmlPage('Something went wrong', '<h1>Something went wrong</h1><p>No order was confirmed. Please try again, or write to <a href="mailto:info@izumialkaline.com">info@izumialkaline.com</a>.</p>', 500);
    }
    return env.ASSETS.fetch(request);
  }
};
