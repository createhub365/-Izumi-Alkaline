/* Izumi Alkaline admin panel. Talks to Supabase directly with the public anon key; every read and write is checked
   by Row Level Security (only logins listed in public.admins get data). No secret is in this file. */
(async () => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const num = new Intl.NumberFormat('en-IN');
  const when = d => d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  const day = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  /* h('tag.class', {attrs}, ...children): builds elements; text always goes in as text, never as HTML */
  function h(spec, attrs = {}, ...kids) {
    const [tag, ...classes] = spec.split('.');
    const el = document.createElement(tag || 'div');
    if (classes.length) el.className = classes.join(' ');
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'text') el.textContent = v;
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  }
  let toastTimer;
  function toast(text) {
    const t = $('#toast'); t.textContent = text; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }
  const fail = (err, where) => { console.error(err); toast((where ? where + ': ' : '') + (err?.message || 'Something went wrong')); };

  const views = ['login', 'blocked', 'dashboard', 'orders', 'products', 'queries'];
  function showView(name) {
    $('#boot').hidden = true;
    for (const v of views) $('#view-' + v).hidden = v !== name;
    $$('#tabs [data-view]').forEach(b => { if (b.dataset.view === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  }
  function blocked(title, text) { $('#blocked-title').textContent = title; $('#blocked-text').textContent = text; showView('blocked'); }

  /* ---------- connect ---------- */
  let config;
  try { config = await (await fetch('/api/admin-config', { cache: 'no-store' })).json(); } catch { config = {}; }
  if (!config.url || !config.anonKey || !window.supabase) {
    blocked('Admin not connected yet', 'The database connection is not set up on this website yet (SUPABASE_URL / SUPABASE_ANON_KEY). Ask Create Hub 365 to finish the setup.');
    return;
  }
  const db = window.supabase.createClient(config.url, config.anonKey, { auth: { persistSession: true, detectSessionInUrl: true } });

  /* ---------- login ---------- */
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, msg = $('#login-msg'), btn = f.querySelector('button[type=submit]');
    btn.disabled = true; msg.className = 'msg'; msg.textContent = 'Logging in…';
    const { error } = await db.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    btn.disabled = false;
    if (error) { msg.className = 'msg error'; msg.textContent = 'Wrong email or password.'; return; }
    msg.textContent = ''; f.password.value = '';
    start();
  });
  $('#forgot').addEventListener('click', async () => {
    const email = $('#login-form').email.value.trim(), msg = $('#login-msg');
    if (!email) { msg.className = 'msg error'; msg.textContent = 'Type your email above first.'; return; }
    const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/admin/' });
    msg.className = error ? 'msg error' : 'msg';
    msg.textContent = error ? error.message : 'If this email has an admin login, a reset link has been sent to it.';
  });
  function askNewPassword(first) {
    showView('login');
    $('#login-title').textContent = first ? 'Welcome' : 'Change password';
    $('#login-intro').textContent = first
      ? 'You logged in with a temporary password. Please choose your own password now. Only you will know it.'
      : 'Choose a new password for this login.';
    $('#login-form').hidden = true; $('#newpass-form').hidden = false;
    $('#newpass-cancel').hidden = first;
    $('#newpass-form').password.focus();
  }
  $('#newpass-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, msg = $('#newpass-msg'), btn = f.querySelector('button[type=submit]');
    if (f.password.value !== f.confirm.value) { msg.className = 'msg error'; msg.textContent = 'The two passwords are not the same.'; return; }
    btn.disabled = true; msg.className = 'msg'; msg.textContent = 'Saving…';
    const { error } = await db.auth.updateUser({ password: f.password.value });
    btn.disabled = false;
    if (error) { msg.className = 'msg error'; msg.textContent = /different|same/i.test(error.message) ? 'Choose a password different from the old one.' : error.message; return; }
    await db.rpc('admin_password_changed');
    msg.textContent = ''; f.reset(); f.hidden = true; $('#login-form').hidden = false;
    toast('Password saved'); start();
  });
  $('#newpass-cancel').addEventListener('click', () => { $('#newpass-form').reset(); $('#newpass-form').hidden = true; $('#login-form').hidden = false; start(); });
  $('#change-pass').addEventListener('click', () => askNewPassword(false));
  db.auth.onAuthStateChange(event => {
    if (event === 'PASSWORD_RECOVERY') askNewPassword(false);
  });
  $('#logout').addEventListener('click', async () => { await db.auth.signOut(); location.reload(); });

  /* ---------- after login ---------- */
  let current = 'dashboard';
  async function start() {
    const { data: { session } } = await db.auth.getSession();
    if (!session) { showView('login'); return; }
    if (!$('#newpass-form').hidden) return;
    const { data: me, error } = await db.from('admins').select('user_id, must_change_password').eq('user_id', session.user.id).maybeSingle();
    $('#who').hidden = false; $('#who-email').textContent = session.user.email;
    if (!error && me && me.must_change_password) { $('#tabs').hidden = true; askNewPassword(true); return; }
    if (error || !me) { blocked('No admin access', 'You are logged in as ' + session.user.email + ', but this login is not an Izumi admin. Ask Create Hub 365 to add it.'); return; }
    $('#tabs').hidden = false;
    $('#login-title').textContent = 'Log in';
    $('#login-intro').textContent = 'Izumi Alkaline shop admin. Use the email and password given to you.';
    const wanted = location.hash.slice(1);
    open(['dashboard', 'orders', 'products', 'queries'].includes(wanted) ? wanted : 'dashboard');
    badges();
  }
  function open(name) {
    current = name;
    history.replaceState(null, '', '#' + name);
    showView(name);
    ({ dashboard: loadDashboard, orders: loadOrders, products: loadProducts, queries: loadQueries })[name]();
  }
  $$('#tabs [data-view]').forEach(b => b.addEventListener('click', () => open(b.dataset.view)));

  async function badges() {
    const [o, q] = await Promise.all([
      db.from('orders').select('txnid', { count: 'exact', head: true }).eq('status', 'paid').in('fulfilment', ['new', 'packed']),
      db.from('contact_messages').select('id', { count: 'exact', head: true }).eq('status', 'new')
    ]);
    const set = (id, n) => { const b = $(id); b.textContent = n || ''; b.hidden = !n; };
    set('#badge-orders', o.count); set('#badge-queries', q.count);
  }

  /* ---------- dashboard ---------- */
  let days = 7;
  $$('[data-days]').forEach(b => b.addEventListener('click', () => {
    days = Number(b.dataset.days);
    $$('[data-days]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    loadDashboard();
  }));
  $('#refresh-dash').addEventListener('click', () => { loadDashboard(); badges(); });

  async function loadDashboard() {
    const { data: s, error } = await db.rpc('admin_stats', { days });
    if (error) return fail(error, 'Dashboard');
    const orders = s.orders || {};
    const kpi = (label, value, note, alert) => h('div.kpi' + (alert ? '.alert' : ''), {}, h('span', { text: label }), h('strong', { text: value }), note ? h('small', { text: note }) : null);
    const pending = (orders.started || 0) + (orders.checking || 0);
    $('#kpis').replaceChildren(
      kpi('Visitors', num.format(s.visitors), num.format(s.page_views) + ' page views'),
      kpi('Buy Now / Cart', num.format(s.funnel.buy_or_cart), 'visitors clicked'),
      kpi('Paid orders', num.format(orders.paid || 0), rupees.format(s.revenue) + ' received'),
      kpi('To ship now', num.format(s.to_ship), 'paid, not shipped yet', s.to_ship > 0),
      kpi('Payment not finished', num.format(pending), (orders.failed || 0) + ' failed'),
      kpi('New queries', num.format(s.new_queries), 'contact form', s.new_queries > 0)
    );
    drawDaily(s.daily || []);
    const f = s.funnel, top = Math.max(f.visited, 1);
    const steps = [['Visited the website', f.visited], ['Opened the shop', f.shop], ['Clicked Buy Now / Add to Cart', f.buy_or_cart],
      ['Went to the address form', f.address], ['Clicked Pay / Send order', f.pay_click], ['Paid orders', f.paid]];
    $('#funnel').replaceChildren(...steps.map(([label, n], i) => h('div.funnel-row', {},
      h('span', {}, label, i ? h('small', { text: steps[i - 1][1] ? Math.round(100 * n / steps[i - 1][1]) + '% of the step before' : '' }) : null),
      h('div.funnel-track', {}, h('div.funnel-fill', { style: `width:${Math.max(0, 100 * n / top)}%` })),
      h('b', { text: num.format(n) }))));
    const table = (id, head, rows) => $(id).replaceChildren(
      h('thead', {}, h('tr', {}, head.map((t, i) => h('th' + (i ? '.num' : ''), { text: t })))),
      h('tbody', {}, rows.length ? rows.map(r => h('tr', {}, r.map((c, i) => h('td' + (i ? '.num' : ''), { text: c })))) : h('tr', {}, h('td.empty', { colSpan: head.length, text: 'No data yet' }))));
    const pageName = p => ({ '/': 'Home', '/shop': 'Shop', '/product': 'Product', '/materials': 'Materials', '/water-testing': 'Water testing', '/contact': 'Contact', '/faq': 'FAQ' })[p] || p;
    table('#top-pages', ['Page', 'Visitors', 'Views'], (s.top_pages || []).map(p => [pageName(p.path), num.format(p.visitors), num.format(p.views)]));
    table('#sources', ['Came from', 'Visitors'], (s.sources || []).map(r => [r.ref, num.format(r.visitors)]));
    table('#product-clicks', ['Product', 'Buy Now', 'Add to Cart'], (s.products || []).map(p => [p.product, num.format(p.buy_now), num.format(p.add_to_cart)]));
    table('#devices', ['Device', 'Visitors'], Object.entries(s.devices || {}).sort((a, b) => b[1] - a[1]).map(([d, n]) => [d, num.format(n)]));
    const country = new Intl.DisplayNames(['en'], { type: 'region' });
    table('#countries', ['Country', 'Visitors'], (s.countries || []).map(c => { let name = c.country; try { name = country.of(c.country) || c.country; } catch {} return [name, num.format(c.visitors)]; }));
  }

  function drawDaily(rows) {
    const box = $('#chart-daily');
    const byDay = Object.fromEntries(rows.map(r => [r.day, r]));
    const span = Math.max(days, 1), list = [];
    for (let i = span - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 864e5);
      const key = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      list.push({ key, visitors: byDay[key]?.visitors || 0, views: byDay[key]?.views || 0 });
    }
    const W = 640, H = 210, L = 34, B = 22, T = 8, max = Math.max(4, ...list.map(r => r.visitors));
    const step = Math.ceil(max / 4), top = step * 4, slot = (W - L) / list.length, bw = Math.max(2, Math.min(28, slot - 2));
    const y = v => T + (H - T - B) * (1 - v / top);
    const ns = 'http://www.w3.org/2000/svg', s = (tag, a) => { const e = document.createElementNS(ns, tag); for (const k in a) e.setAttribute(k, a[k]); return e; };
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Visitors per day' });
    for (let g = 0; g <= 4; g++) {
      const v = step * g;
      svg.append(s('line', { class: 'grid', x1: L, x2: W, y1: y(v), y2: y(v) }));
      const t = s('text', { class: 'axis', x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }); t.textContent = v; svg.append(t);
    }
    const tip = h('div.tip', { hidden: true });
    const every = Math.ceil(list.length / 8);
    list.forEach((r, i) => {
      const x = L + i * slot + (slot - bw) / 2, hgt = Math.max(0, H - B - y(r.visitors));
      const hit = s('rect', { class: 'hit', x: L + i * slot, y: T, width: slot, height: H - T - B, fill: 'transparent', tabindex: 0 });
      const label = `${day(r.key)}: ${r.visitors} visitors, ${r.views} views`;
      hit.append(Object.assign(s('title', {}), { textContent: label }));
      const showTip = () => { tip.textContent = label; tip.hidden = false; tip.style.left = ((x + bw / 2) / W * 100) + '%'; tip.style.top = (y(r.visitors) / H * 100) + '%'; };
      hit.addEventListener('mouseenter', showTip); hit.addEventListener('focus', showTip);
      hit.addEventListener('mouseleave', () => { tip.hidden = true; }); hit.addEventListener('blur', () => { tip.hidden = true; });
      const r4 = Math.min(4, bw / 2, hgt);
      const path = hgt ? `M${x},${H - B} V${y(r.visitors) + r4} Q${x},${y(r.visitors)} ${x + r4},${y(r.visitors)} H${x + bw - r4} Q${x + bw},${y(r.visitors)} ${x + bw},${y(r.visitors) + r4} V${H - B} Z` : '';
      svg.append(hit, s('path', { class: 'bar-mark', d: path }));
      if (i % every === 0 || i === list.length - 1) {
        const t = s('text', { class: 'axis', x: x + bw / 2, y: H - 6, 'text-anchor': 'middle' }); t.textContent = day(r.key); svg.append(t);
      }
    });
    box.replaceChildren(svg, tip);
  }

  /* ---------- orders ---------- */
  const STATUS = { started: 'Payment not finished', checking: 'Checking payment', paid: 'Paid', failed: 'Failed', cancelled: 'Cancelled' };
  const FULFIL = { new: 'New', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', returned: 'Returned' };
  const HELP = {
    to_ship: 'Paid orders that still have to be packed or shipped. Click an order for the address and to mark it shipped.',
    paid: 'Every paid order.', shipped: 'Paid orders that are shipped or delivered.',
    pending: 'The buyer filled the address but did not finish paying (or PayU is still checking). Do not ship. You may call them to help.',
    failed: 'PayU said the payment failed. Do not ship.', cancelled: 'Orders you cancelled.', all: 'Every order and attempt.'
  };
  let orderFilter = 'to_ship', orders = [];
  $$('#order-filters [data-filter]').forEach(b => b.addEventListener('click', () => {
    orderFilter = b.dataset.filter;
    $$('#order-filters [data-filter]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    loadOrders();
  }));
  $('#order-search').addEventListener('input', renderOrders);
  $('#refresh-orders').addEventListener('click', () => { loadOrders(); badges(); });
  $('#export-orders').addEventListener('click', exportOrders);

  async function loadOrders() {
    $('#order-help').textContent = HELP[orderFilter];
    let q = db.from('orders').select('*').order('created_at', { ascending: false }).limit(1000);
    if (orderFilter === 'to_ship') q = q.eq('status', 'paid').in('fulfilment', ['new', 'packed']);
    if (orderFilter === 'paid') q = q.eq('status', 'paid');
    if (orderFilter === 'shipped') q = q.eq('status', 'paid').in('fulfilment', ['shipped', 'delivered']);
    if (orderFilter === 'pending') q = q.in('status', ['started', 'checking']);
    if (orderFilter === 'failed') q = q.eq('status', 'failed');
    if (orderFilter === 'cancelled') q = q.eq('status', 'cancelled');
    const { data, error } = await q;
    if (error) return fail(error, 'Orders');
    orders = data; renderOrders();
  }
  function visibleOrders() {
    const term = $('#order-search').value.trim().toLowerCase();
    if (!term) return orders;
    return orders.filter(o => [o.txnid, o.name, o.phone, o.email, o.city, o.state, o.pincode, o.label, o.tracking].some(v => String(v || '').toLowerCase().includes(term)));
  }
  function renderOrders() {
    const list = visibleOrders();
    $('#orders-table').replaceChildren(
      h('thead', {}, h('tr', {}, ['Date', 'Order no.', 'Buyer', 'Deliver to', 'Items', 'Amount', 'Payment', 'Shipping'].map((t, i) => h('th' + (i === 5 ? '.num' : ''), { text: t })))),
      h('tbody', {}, list.length ? list.map(o => h('tr', { tabIndex: 0, onclick: () => openOrder(o), onkeydown: e => { if (e.key === 'Enter') openOrder(o); } },
        h('td', { text: when(o.created_at) }), h('td', { text: o.txnid }),
        h('td', {}, o.name || '', h('br'), h('small.muted', { text: o.phone || '' })),
        h('td', { text: [o.city, o.state, o.pincode].filter(Boolean).join(', ') }),
        h('td', { text: o.label || '' }), h('td.num', { text: rupees.format(o.amount) }),
        h('td', {}, h('span.pill-s.s-' + o.status, { text: STATUS[o.status] || o.status })),
        h('td', {}, o.status === 'paid' ? h('span.pill-s.s-' + o.fulfilment, { text: FULFIL[o.fulfilment] }) : '—')))
        : h('tr', {}, h('td.empty', { colSpan: 8, text: 'No orders here.' }))));
  }
  const addressText = o => [o.name, o.address1, o.address2, o.landmark ? 'Landmark: ' + o.landmark : '', `${o.city}, ${o.state} ${o.pincode}`, 'India', 'Phone: ' + o.phone].filter(Boolean).join('\n');

  function openOrder(o) {
    const form = h('form.stack', {},
      h('div.row2', {},
        h('label', {}, 'Shipping status', h('select', { name: 'fulfilment', disabled: o.status !== 'paid' }, Object.entries(FULFIL).map(([k, v]) => h('option', { value: k, text: v, selected: o.fulfilment === k })))),
        h('label', {}, 'Courier', h('input', { name: 'courier', value: o.courier || '', maxLength: 60, placeholder: 'e.g. India Post, Delhivery' }))),
      h('label', {}, 'Tracking number', h('input', { name: 'tracking', value: o.tracking || '', maxLength: 80 })),
      h('label', {}, 'Private note (only admins see it)', h('textarea', { name: 'admin_note', rows: 2, maxLength: 1000, value: o.admin_note || '' })),
      h('div.btn-row', {}, h('button.btn', { type: 'submit', text: 'Save' }),
        ['started', 'checking', 'failed'].includes(o.status) ? h('button.btn.danger', { type: 'button', text: 'Cancel this order', onclick: () => cancelOrder(o) }) : null));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const f = form.elements;
      const patch = { courier: f.courier.value.trim() || null, tracking: f.tracking.value.trim() || null, admin_note: f.admin_note.value.trim() || null };
      if (o.status === 'paid') patch.fulfilment = f.fulfilment.value;
      const { error } = await db.from('orders').update(patch).eq('txnid', o.txnid);
      if (error) return fail(error, 'Save');
      toast('Order saved'); $('#order-dialog').close(); loadOrders(); badges();
    });
    const warn = o.status !== 'paid' ? h('p.msg.error', { text: o.status === 'checking' ? 'PayU said success but it could not be verified. Check the PayU dashboard before shipping.' : 'Not paid. Do not ship this order.' }) : null;
    $('#order-detail').replaceChildren(...[
      h('h2', { text: 'Order ' + o.txnid }),
      h('p', {}, h('span.pill-s.s-' + o.status, { text: STATUS[o.status] }), ' ', o.status === 'paid' ? h('span.pill-s.s-' + o.fulfilment, { text: FULFIL[o.fulfilment] }) : ''),
      warn,
      h('div.detail-grid', {},
        h('div', {}, h('h2', { text: 'Deliver to' }), h('div.addr', { text: addressText(o) }),
          h('div.btn-row', {},
            h('button.btn.ghost.small', { type: 'button', text: 'Copy address', onclick: () => navigator.clipboard.writeText(addressText(o)).then(() => toast('Address copied')) }),
            h('button.btn.ghost.small', { type: 'button', text: 'Print label', onclick: () => printLabel(o) }),
            o.phone ? h('a.btn.ghost.small', { href: 'tel:' + o.phone, text: 'Call' }) : null,
            o.phone ? h('a.btn.ghost.small', { href: 'https://wa.me/91' + String(o.phone).replace(/\D/g, '').slice(-10), target: '_blank', rel: 'noopener', text: 'WhatsApp' }) : null)),
        h('div', {}, h('h2', { text: 'Order' }), h('dl.facts', {},
          ...[['Items', o.label], ['Subtotal', rupees.format(o.subtotal ?? o.amount)], ['Delivery', Number(o.delivery) ? rupees.format(o.delivery) : 'Free'],
            ['Total', rupees.format(o.amount)], ['Email', o.email], ['Placed', when(o.created_at)], ['Paid', when(o.paid_at)],
            ['Shipped', when(o.shipped_at)], ['PayU ID', o.payu_id], ['Buyer note', o.note]]
            .filter(([, v]) => v).flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])))),
      form].filter(Boolean));
    $('#order-dialog').showModal();
  }
  async function cancelOrder(o) {
    if (!confirm('Cancel order ' + o.txnid + '? It is not paid, so nothing is refunded.')) return;
    const { error } = await db.from('orders').update({ status: 'cancelled' }).eq('txnid', o.txnid);
    if (error) return fail(error, 'Cancel');
    toast('Order cancelled'); $('#order-dialog').close(); loadOrders();
  }
  function printLabel(o) {
    $('#print-area').replaceChildren(h('div.label', {},
      h('h3', { text: 'Deliver to' }), h('div.to', { text: addressText(o) }),
      h('div.from', { text: `Order ${o.txnid} · ${o.label}\nFrom: Izumi Alkaline (YASEEN'S GADGETS GALLERY), College Road, Near Fine Furniture, Malerkotla, Punjab 148023 · +91 91151 37766` })));
    window.print();
  }
  function exportOrders() {
    const cols = ['txnid', 'created_at', 'status', 'fulfilment', 'label', 'amount', 'name', 'phone', 'email', 'address1', 'address2', 'landmark', 'city', 'state', 'pincode', 'note', 'courier', 'tracking', 'paid_at', 'shipped_at', 'payu_id'];
    const cell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? '"' + (/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"' : s; };
    const csv = [cols.join(','), ...visibleOrders().map(o => cols.map(c => cell(o[c])).join(','))].join('\r\n');
    const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })), download: `izumi-orders-${orderFilter}-${new Date().toISOString().slice(0, 10)}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ---------- products ---------- */
  let products = [], editing = null;
  const imgSrc = p => !p.image_url ? `/media/offer-${p.id}.webp` : /^https?:/.test(p.image_url) ? p.image_url : '/' + p.image_url.replace(/^\//, '');
  async function loadProducts() {
    const { data, error } = await db.from('products').select('*').order('sort').order('name');
    if (error) return fail(error, 'Products');
    products = data;
    $('#products').replaceChildren(...products.map(p => h('div.card.product' + (p.active ? '' : '.off'), {},
      h('img', { src: imgSrc(p), alt: '', loading: 'lazy', onerror: e => { e.target.style.visibility = 'hidden'; } }),
      h('strong', { text: p.name }), h('span.price', { text: rupees.format(p.price) }),
      h('small.muted', { text: [p.capacity, p.size, p.weight].filter(Boolean).join(' · ') }),
      h('small', { text: p.active ? 'Showing on shop' : 'Hidden from shop' }),
      h('button.btn.ghost.small', { type: 'button', text: 'Edit', onclick: () => editProduct(p) }))));
    if (!products.length) $('#products').append(h('p.muted', { text: 'No products yet. Click "Add product".' }));
  }
  $('#add-product').addEventListener('click', () => editProduct(null));
  function editProduct(p) {
    editing = p;
    const f = $('#product-form');
    f.reset();
    $('#product-msg').textContent = '';
    $('#product-title').textContent = p ? 'Edit ' + p.name : 'Add a product';
    f.id.value = p?.id || ''; f.id.readOnly = Boolean(p);
    f.name.value = p?.name || ''; f.price.value = p ? Number(p.price) : '';
    f.capacity.value = p?.capacity || ''; f.size.value = p?.size || ''; f.weight.value = p?.weight || '';
    f.description.value = p?.description || ''; f.sort.value = p?.sort ?? 100; f.active.checked = p ? p.active : true;
    const prev = $('#product-image-preview');
    prev.hidden = !p; if (p) prev.src = imgSrc(p);
    $('#product-dialog').showModal();
  }
  $('#product-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, msg = $('#product-msg'), btn = f.querySelector('button[type=submit]');
    const price = Math.round(Number(f.price.value));
    if (editing && price !== Number(editing.price) &&
        !confirm(`Change the price of ${editing.name} from ${rupees.format(editing.price)} to ${rupees.format(price)}? New buyers will pay the new price.`)) return;
    btn.disabled = true; msg.className = 'msg'; msg.textContent = 'Saving…';
    try {
      const row = { name: f.name.value.trim(), price, capacity: f.capacity.value.trim() || null, size: f.size.value.trim() || null,
        weight: f.weight.value.trim() || null, description: f.description.value.trim() || null, sort: Number(f.sort.value) || 100, active: f.active.checked };
      const id = editing ? editing.id : f.id.value.trim();
      const file = f.image.files[0];
      if (file) {
        if (file.size > 3 * 1024 * 1024) throw new Error('Photo is bigger than 3 MB');
        const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[file.type];
        if (!ext) throw new Error('Use a JPG, PNG or WebP photo');
        const path = `${id}-${Date.now()}.${ext}`;
        const up = await db.storage.from('product-images').upload(path, file, { contentType: file.type, upsert: false });
        if (up.error) throw up.error;
        row.image_url = db.storage.from('product-images').getPublicUrl(path).data.publicUrl;
      }
      const { error } = editing ? await db.from('products').update(row).eq('id', id) : await db.from('products').insert({ id, ...row });
      if (error) throw error.code === '23505' ? new Error('A product with this code already exists') : error;
      $('#product-dialog').close(); toast('Product saved. The shop shows it now.'); loadProducts();
    } catch (err) { msg.className = 'msg error'; msg.textContent = err.message || 'Could not save'; }
    finally { btn.disabled = false; }
  });

  /* ---------- contact queries ---------- */
  let queryFilter = 'new';
  $$('#query-filters [data-status]').forEach(b => b.addEventListener('click', () => {
    queryFilter = b.dataset.status;
    $$('#query-filters [data-status]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    loadQueries();
  }));
  $('#refresh-queries').addEventListener('click', () => { loadQueries(); badges(); });
  async function loadQueries() {
    let q = db.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(500);
    if (queryFilter !== 'all') q = q.eq('status', queryFilter);
    const { data, error } = await q;
    if (error) return fail(error, 'Queries');
    $('#queries').replaceChildren(...(data.length ? data.map(queryCard) : [h('p.muted', { text: 'No queries here.' })]));
  }
  function queryCard(m) {
    const phone = String(m.phone || '').replace(/\D/g, '').slice(-10);
    const status = h('select', { name: 'status' }, ['new', 'replied', 'closed'].map(s => h('option', { value: s, text: s[0].toUpperCase() + s.slice(1), selected: m.status === s })));
    const note = h('input', { name: 'note', value: m.admin_note || '', maxLength: 500, placeholder: 'Private note' });
    return h('article.card.query', {},
      h('header', {}, h('strong', { text: m.name }), h('span.pill-s', { text: m.topic || 'General' }), h('small.muted', { text: when(m.created_at) })),
      h('div.small', {}, m.email ? h('a', { href: `mailto:${m.email}?subject=${encodeURIComponent('Re: your message to Izumi Alkaline')}`, text: m.email }) : null,
        m.email && m.phone ? ' · ' : '', m.phone ? h('a', { href: 'tel:' + m.phone, text: m.phone }) : null,
        phone.length === 10 ? [' · ', h('a', { href: 'https://wa.me/91' + phone, target: '_blank', rel: 'noopener', text: 'WhatsApp' })] : null),
      h('div.text', { text: m.message }),
      h('div.actions', {}, h('label', {}, 'Status', status), h('label', {}, 'Note', note),
        h('button.btn.small', { type: 'button', text: 'Save', onclick: async () => {
          const { error } = await db.from('contact_messages').update({ status: status.value, admin_note: note.value.trim() || null }).eq('id', m.id);
          if (error) return fail(error, 'Save');
          toast('Saved'); loadQueries(); badges();
        } })));
  }

  /* tap on the dimmed area outside a sheet closes it (like a phone app) */
  $$('dialog.sheet').forEach(d => d.addEventListener('click', e => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  }));

  start();
})();
