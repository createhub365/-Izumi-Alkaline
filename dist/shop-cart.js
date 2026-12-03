const models = {small: {name:'Small Device', price:8000}, large: {name:'Large Device', price:12000}};
const storageKey = 'izumi-cart-v1';
let cart = {};
try {
  const saved = JSON.parse(localStorage.getItem(storageKey)) || {};
  for (const name of Object.keys(models)) {
    if (Number.isInteger(saved[name]) && saved[name] > 0) cart[name] = Math.min(99, saved[name]);
  }
} catch {}
const dialog = document.querySelector('#shop-dialog');
const title = document.querySelector('#cart-title');
const lines = document.querySelector('#cart-lines');
const subtotal = document.querySelector('#cart-subtotal');
const email = document.querySelector('#order-email');
const note = document.querySelector('#order-note');
const notice = document.querySelector('#cart-feedback');
const count = document.querySelector('#cart-count');
const rupees = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0});
let buyNow;
let feedbackTimer;

function save() {
  count.textContent = Object.values(cart).reduce((sum, number) => sum + number, 0);
  try { localStorage.setItem(storageKey, JSON.stringify(cart)); } catch {}
}
function render() {
  const order = buyNow ? {[buyNow]: 1} : cart;
  title.textContent = buyNow ? 'Review your order' : 'Your cart';
  lines.replaceChildren();
  const entries = Object.entries(order);
  let amount = 0;
  for (const [key, qty] of entries) {
    const model = models[key];
    amount += model.price * qty;
    const row = document.createElement('div');
    row.className = 'cart-row';
    const name = document.createElement('strong');
    name.textContent = model.name + ' · ' + rupees.format(model.price);
    row.append(name);
    if (!buyNow) {
      const label = document.createElement('label');
      label.textContent = 'Qty';
      const input = document.createElement('input');
      Object.assign(input,{type:'number',min:1,max:99,step:1,value:qty});
      input.setAttribute('aria-label','Quantity for ' + model.name);
      input.addEventListener('change', () => {
        cart[key] = Math.max(1,Math.min(99,Math.floor(Number(input.value)) || 1));
        save();
        render();
      });
      label.append(input);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'cart-outline';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label','Remove ' + model.name);
      remove.addEventListener('click', () => { delete cart[key]; save(); render(); });
      row.append(label,remove);
    }
    lines.append(row);
  }
  subtotal.textContent = entries.length ? 'Subtotal: ' + rupees.format(amount) : 'Your cart is empty.';
  email.hidden = note.hidden = !entries.length;
  const products = entries.map(([key, qty]) => qty + ' × ' + models[key].name).join('\n');
  const body = 'Hello Izumi,\n\nI would like to order:\n' + products + '\nSubtotal: ' + rupees.format(amount) + '\n\nPlease confirm availability, delivery charges and payment instructions.\n\nName:\nDelivery postal code:\nCountry:\n';
  email.href = 'mailto:info@izumialkaline.com?subject=' + encodeURIComponent('Izumi order') + '&body=' + encodeURIComponent(body);
}
document.querySelectorAll('[data-add]').forEach(button => button.addEventListener('click',() => {
  const key = button.dataset.add;
  cart[key] = Math.min(99, (cart[key] || 0) + 1);
  save();
  notice.hidden = false;
  notice.textContent = models[key].name + ' added to cart.';
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { notice.hidden = true; }, 2400);
}));
document.querySelectorAll('[data-buy]').forEach(button => button.addEventListener('click', () => {
  buyNow = button.dataset.buy;
  render();
  dialog.showModal();
}));
document.querySelector('#open-cart').addEventListener('click', () => {
  buyNow = undefined;
  render();
  dialog.showModal();
});
save();
