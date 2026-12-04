/* Izumi Alkaline Worker: serves the static site from dist/ and runs the checkout under /api/.
   /api/status       GET   is online payment open? public prices
   /api/pay          POST  delivery address + cart -> checks it, fixes the amount on the server, sends the buyer to PayU
   /api/payu-return  POST  PayU sends the buyer back; trusted only if the hash AND PayU's own record agree */
import {
  CATALOG, DELIVERY_CHARGE, PAYU_URL, VERIFY_URL, STATES, clean, esc, htmlPage, inr, isOpen, itemsLabel, itemsText,
  mailOwner, mode, orderText, parseItems, requestHash, responseHash, sendMail, sha512
} from './shop.js';

const closed = () => htmlPage('Checkout not open',
  '<h1>Online payment is not open yet</h1><p>No order was placed and nothing was charged.</p><p>Please send your order by email from the <a href="/shop">shop page</a>, or write to <a href="mailto:info@izumialkaline.com">info@izumialkaline.com</a>.</p>', 503);
const bad = why => htmlPage('Please check the form',
  `<h1>Please check the form</h1><p>${esc(why)}</p><p><a class="pill" href="/shop">Back to the shop</a></p>`, 400);

export function handleStatus(env, catalog = CATALOG, delivery = DELIVERY_CHARGE) {
  const products = Object.fromEntries(Object.entries(catalog).map(([k, p]) => [k, { name: p.name, price: p.price }]));
  return Response.json({ open: isOpen(env, catalog, delivery), mode: mode(env), delivery, products },
    { headers: { 'cache-control': 'no-store' } });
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
  if (env.ORDERS) await env.ORDERS.put(txnid, JSON.stringify(order), { expirationTtl: 60 * 60 * 24 * 400 });
  else if (!(await mailOwner(env, `Checkout started ${txnid} (NOT paid yet)`, orderText(order), buyer.email))) {
    return closed();   /* never take money if the delivery address cannot be recorded */
  }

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

  const stored = env.ORDERS ? JSON.parse((await env.ORDERS.get(f.txnid)) || 'null') : null;
  const amountOk = !stored || Number(stored.amount) === Number(f.amount);
  const paid = f.status === 'success' && amountOk && await confirmedByPayU(env, f.txnid, f.amount);

  if (paid) {
    if (!stored || stored.status !== 'paid') {   /* a refresh must not send the mails twice */
      const order = { ...(stored || { label: f.productinfo, name: f.firstname, email: f.email, phone: f.phone,
        address1: f.address1, address2: f.address2, city: f.city, state: f.state, pincode: f.zipcode }),
        txnid: f.txnid, status: 'paid', amount: f.amount, payuId: f.mihpayid, paidAt: new Date().toISOString() };
      if (env.ORDERS) await env.ORDERS.put(f.txnid, JSON.stringify(order));
      await mailOwner(env, `PAID order ${f.txnid}: ${order.label}`, orderText(order), order.email);
      await sendMail(env, { to: order.email, replyTo: env.ORDER_EMAIL, subject: `Izumi order ${f.txnid}: payment received`,
        text: `Hello ${order.name},\n\nThank you. We received your payment for order ${f.txnid}.\n\n${order.label}\nAmount paid: ${inr(order.amount)}\n\nDelivery address:\n${order.address1}\n${order.address2}\n${order.city}, ${order.state} ${order.pincode}\n\nIzumi will contact you before dispatch. Questions: reply to this email.\n\nIzumi Alkaline` });
    }
    return htmlPage('Payment received',
      `<h1>Thank you. Payment received.</h1><div class="box">Order number: <b>${esc(f.txnid)}</b><br>Amount: ${esc(inr(f.amount))}</div><p>Keep this number. A confirmation is sent to your email, and Izumi will contact you before dispatch.</p><p><a class="pill" href="/">Back to the website</a></p>
<script>try{localStorage.removeItem('izumi-cart-v1')}catch(e){}</script>`);
  }
  if (f.status === 'success') {
    await mailOwner(env, `CHECK payment ${f.txnid}`, `PayU returned success but it could not be verified (amount ${f.amount}). Check the PayU dashboard before dispatch.`, f.email);
    return htmlPage('Payment being checked', `<h1>We are checking your payment</h1><div class="box">Order number: <b>${esc(f.txnid)}</b></div><p>We will confirm by email. Please do not pay again.</p>`, 202);
  }
  if (stored && env.ORDERS) await env.ORDERS.put(f.txnid, JSON.stringify({ ...stored, status: f.status || 'failed' }));
  return htmlPage('Payment not completed', `<h1>Payment not completed</h1><p>This order is not confirmed. Reference: ${esc(f.txnid)}</p><p>If money left your account, your bank usually returns it in a few working days; you can also write to <a href="mailto:info@izumialkaline.com">info@izumialkaline.com</a>.</p><p><a class="pill" href="/shop#cart">Try again</a></p>`);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname.replace(/\/$/, '')}`;
    try {
      if (route === 'GET /api/status') return handleStatus(env);
      if (route === 'POST /api/pay') return await handlePay(request, env);
      if (route === 'POST /api/payu-return') return await handleReturn(request, env);
      if (route === 'GET /api/payu-return' || route === 'GET /api/pay') return Response.redirect(url.origin + '/shop', 303);
      if (url.pathname.startsWith('/api/')) return Response.json({ error: 'not found' }, { status: 404 });
    } catch (err) {
      console.error(err);
      return htmlPage('Something went wrong', '<h1>Something went wrong</h1><p>No order was confirmed. Please try again, or write to <a href="mailto:info@izumialkaline.com">info@izumialkaline.com</a>.</p>', 500);
    }
    return env.ASSETS.fetch(request);
  }
};
