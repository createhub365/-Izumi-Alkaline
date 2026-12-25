/* Izumi shop: cart, Buy Now, delivery address and checkout.
   Prices here are a fallback for display only. /api/status sends the live list (Supabase, edited in /admin) and the
   server fixes the amount charged. */
const models = {small: {name:'Small Device', price:10000}, large: {name:'Large Device', price:15000}};
const trackStep = (type, product) => { try { window.izumiTrack && window.izumiTrack(type, product); } catch {} };
const MAX_QTY = 10;
const storageKey = 'izumi-cart-v1';
const addressKey = 'izumi-address-v1';
const $ = selector => document.querySelector(selector);
const rupees = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0});

let cart = {};
let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(storageKey)) || {};
  for (const key of Object.keys(models)) {
    if (Number.isInteger(saved[key]) && saved[key] > 0) cart[key] = Math.min(MAX_QTY, saved[key]);
  }
} catch {}

let buyNow;            /* {key, qty} while the visitor uses Buy Now; the saved cart is left alone */
let checkout = {open:false, delivery:null};
let feedbackTimer;

const dialog = $('#shop-dialog');
const cartStep = $('#cart-step');
const form = $('#address-form');
const notice = $('#cart-feedback');

fetch('/api/status', {cache:'no-store'})
  .then(response => response.ok ? response.json() : null)
  .then(data => {
    if (!data) return;
    checkout = {open: data.open === true, delivery: data.delivery};
    const live = data.products && typeof data.products === 'object' ? data.products : null;
    if (live && Object.keys(live).length) {
      for (const key of Object.keys(models)) if (!live[key]) { delete models[key]; delete cart[key]; }
      for (const [key, p] of Object.entries(live)) {
        models[key] = {name: p.name, price: Number(p.price)};
        if (!cart[key] && Number.isInteger(saved[key]) && saved[key] > 0) cart[key] = Math.min(MAX_QTY, saved[key]);
      }
      if (buyNow && !models[buyNow.key]) buyNow = undefined;
      save();
      document.dispatchEvent(new CustomEvent('izumi:products', {detail: live}));
    }
  })
  .catch(() => {})
  .finally(() => { if (dialog.open) render(); });

function order() { return buyNow ? {[buyNow.key]: buyNow.qty} : cart; }
function subtotal(items) { return Object.entries(items).reduce((sum, [key, qty]) => sum + models[key].price * qty, 0); }
function save() {
  $('#cart-count').textContent = Object.values(cart).reduce((sum, number) => sum + number, 0);
  try { localStorage.setItem(storageKey, JSON.stringify(cart)); } catch {}
}
function setQty(key, qty) {
  qty = Math.max(1, Math.min(MAX_QTY, Math.floor(Number(qty)) || 1));
  if (buyNow) buyNow.qty = qty; else { cart[key] = qty; save(); }
  render();
}

function qtyControl(key, qty) {
  const box = document.createElement('div');
  box.className = 'qty';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Quantity for ' + models[key].name);
  const minus = Object.assign(document.createElement('button'), {type:'button', textContent:'−', disabled: qty <= 1});
  minus.setAttribute('aria-label', 'One less');
  const input = Object.assign(document.createElement('input'), {type:'number', min:1, max:MAX_QTY, step:1, value:qty, inputMode:'numeric'});
  input.setAttribute('aria-label', 'Quantity');
  const plus = Object.assign(document.createElement('button'), {type:'button', textContent:'+', disabled: qty >= MAX_QTY});
  plus.setAttribute('aria-label', 'One more');
  minus.addEventListener('click', () => setQty(key, qty - 1));
  plus.addEventListener('click', () => setQty(key, qty + 1));
  input.addEventListener('change', () => setQty(key, input.value));
  box.append(minus, input, plus);
  return box;
}

function renderCart() {
  const items = order();
  const entries = Object.entries(items);
  $('#cart-title').textContent = buyNow ? 'Review your order' : 'Your cart';
  const lines = $('#cart-lines');
  lines.replaceChildren();
  for (const [key, qty] of entries) {
    const row = document.createElement('div');
    row.className = 'cart-row';
    const name = document.createElement('strong');
    name.textContent = models[key].name;
    const price = document.createElement('span');
    price.className = 'cart-price';
    price.textContent = rupees.format(models[key].price * qty);
    row.append(name, qtyControl(key, qty), price);
    if (!buyNow) {
      const remove = Object.assign(document.createElement('button'), {type:'button', className:'cart-remove', textContent:'Remove'});
      remove.setAttribute('aria-label', 'Remove ' + models[key].name);
      remove.addEventListener('click', () => { delete cart[key]; save(); render(); });
      row.append(remove);
    }
    lines.append(row);
  }
  $('#cart-subtotal').textContent = entries.length ? 'Subtotal: ' + rupees.format(subtotal(items)) : 'Your cart is empty.';
  $('#to-address').hidden = !entries.length;
  $('#cart-empty-link').hidden = entries.length > 0;
}

function deliveryKnown() { return Number.isFinite(checkout.delivery) && checkout.delivery >= 0; }

function renderSummary() {
  const items = order();
  const sub = subtotal(items);
  const summary = $('#checkout-summary');
  summary.replaceChildren();
  const add = (label, value, strong) => {
    const row = document.createElement('div');
    const dt = document.createElement('dt'); dt.textContent = label;
    const dd = document.createElement('dd'); dd.textContent = value;
    if (strong) row.className = 'total';
    row.append(dt, dd); summary.append(row);
  };
  for (const [key, qty] of Object.entries(items)) add(models[key].name + ' × ' + qty, rupees.format(models[key].price * qty));
  if (deliveryKnown()) {
    add('Delivery', checkout.delivery ? rupees.format(checkout.delivery) : 'Free');
    add('Total', rupees.format(sub + checkout.delivery), true);
  } else {
    add('Delivery', 'Confirmed by Izumi');
    add('Subtotal', rupees.format(sub), true);
  }
  form.elements.items.value = Object.entries(items).map(([key, qty]) => key + ':' + qty).join(',');
  const button = $('#pay-button');
  if (checkout.open) {
    form.action = '/api/pay';
    button.textContent = 'Pay ' + rupees.format(sub + (checkout.delivery || 0)) + ' securely';
    $('#pay-note').textContent = 'You will be taken to PayU to pay by UPI, card, net banking or wallet. Izumi never sees your card details.';
  } else {
    form.removeAttribute('action');
    button.textContent = 'Send order by email';
    $('#pay-note').textContent = 'Online payment opens soon. This opens your email app with your order and address filled in; Izumi will reply with how to pay.';
  }
}

function render() {
  renderCart();
  if (!form.hidden) renderSummary();
}

function showStep(step) {
  const toForm = step === 'address';
  cartStep.hidden = toForm;
  form.hidden = !toForm;
  if (toForm) {
    renderSummary();
    form.elements.name.focus();
  } else {
    $('#to-address').focus();
  }
  dialog.scrollTop = 0;
}

function openDialog() {
  form.hidden = true;
  cartStep.hidden = false;
  render();
  if (!dialog.open) dialog.showModal();
}

/* Keep what the buyer typed for this visit only (survives a failed payment and the way back). */
function restoreAddress() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(addressKey)) || {};
    for (const [name, value] of Object.entries(saved)) {
      const field = form.elements[name];
      if (field && field.type !== 'checkbox' && field.type !== 'hidden' && typeof value === 'string') field.value = value;
    }
  } catch {}
}
function storeAddress() {
  const data = {};
  for (const field of form.elements) {
    if (field.name && !['items', 'company', 'consent'].includes(field.name)) data[field.name] = field.value;
  }
  try { sessionStorage.setItem(addressKey, JSON.stringify(data)); } catch {}
}

function emailOrder() {
  const f = form.elements;
  const items = order();
  const lines = Object.entries(items).map(([key, qty]) => qty + ' × ' + models[key].name + ' (' + rupees.format(models[key].price * qty) + ')').join('\n');
  const body = 'Hello Izumi,\n\nI would like to order:\n' + lines + '\nSubtotal: ' + rupees.format(subtotal(items)) +
    '\n\nDeliver to:\n' + f.name.value + '\n' + f.phone.value + '\n' + f.address1.value + '\n' + f.address2.value +
    (f.landmark.value ? '\nLandmark: ' + f.landmark.value : '') + '\n' + f.city.value + ', ' + f.state.value + ' ' + f.pincode.value + '\nIndia' +
    (f.note.value ? '\n\nNote: ' + f.note.value : '') +
    '\n\nPlease confirm availability and how to pay.\n';
  location.href = 'mailto:info@izumialkaline.com?subject=' + encodeURIComponent('Izumi order: ' + f.name.value) + '&body=' + encodeURIComponent(body);
}

/* Friendlier messages than the browser's defaults. */
const messages = {
  phone: 'Enter a 10-digit mobile number, for example 9876543210.',
  pincode: 'Enter your 6-digit PIN code.',
  email: 'Enter an email address, for example name@gmail.com.',
  state: 'Choose your state.',
  consent: 'Please accept the terms to continue.'
};
for (const field of form.elements) {
  if (!field.name) continue;
  field.addEventListener('invalid', () => {
    field.setAttribute('aria-invalid', 'true');
    const always = field.name === 'consent' || field.name === 'state';
    if (messages[field.name] && (always || !field.validity.valueMissing)) field.setCustomValidity(messages[field.name]);
  });
  field.addEventListener('input', () => { field.setCustomValidity(''); field.removeAttribute('aria-invalid'); });
  field.addEventListener('change', () => { field.setCustomValidity(''); field.removeAttribute('aria-invalid'); });
}
form.elements.phone.addEventListener('blur', () => {
  const phone = form.elements.phone;
  phone.value = phone.value.replace(/[^0-9]/g, '').replace(/^(91|0)(?=[6-9][0-9]{9}$)/, '');
});

form.addEventListener('submit', event => {
  if (!Object.keys(order()).length) { event.preventDefault(); return; }
  storeAddress();
  if (!checkout.open) { event.preventDefault(); trackStep('email_order'); emailOrder(); return; }
  trackStep('pay_click');
  const button = $('#pay-button');
  button.disabled = true;
  button.textContent = 'Opening PayU…';
  setTimeout(() => { button.disabled = false; renderSummary(); }, 8000);
});

document.querySelectorAll('[data-add]').forEach(button => button.addEventListener('click', () => {
  const key = button.dataset.add;
  if (!models[key]) return;
  trackStep('add_to_cart', key);
  cart[key] = Math.min(MAX_QTY, (cart[key] || 0) + 1);
  save();
  $('#cart-feedback-text').textContent = models[key].name + ' added to cart (' + cart[key] + ').';
  notice.hidden = false;
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { notice.hidden = true; }, 4000);
}));
document.querySelectorAll('[data-buy]').forEach(button => button.addEventListener('click', () => {
  if (!models[button.dataset.buy]) return;
  buyNow = {key: button.dataset.buy, qty: 1};
  trackStep('buy_now', buyNow.key);
  openDialog();
}));
const openCart = () => { buyNow = undefined; notice.hidden = true; trackStep('checkout_open'); openDialog(); };
$('#open-cart').addEventListener('click', openCart);
$('#feedback-view-cart').addEventListener('click', openCart);
$('#to-address').addEventListener('click', () => { trackStep('address_step'); showStep('address'); });
$('#back-to-cart').addEventListener('click', () => showStep('cart'));
$('#cart-empty-link').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => {   /* a click on the dimmed backdrop closes the dialog */
  if (event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
});
dialog.addEventListener('close', () => { buyNow = undefined; });

restoreAddress();
save();
if (location.hash === '#cart') openCart();
