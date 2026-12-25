const modelOptions = {
  small: {name:'Small Device', price:'₹10,000', capacity:'10,000–15,000 litres', size:'9 inches', weight:'700 g'},
  large: {name:'Large Device', price:'₹15,000', capacity:'15,000–20,000 litres', size:'12 inches', weight:'850 g'}
};
const viewport = document.querySelector('.gallery-window');
const track = document.querySelector('.offer-track');
const slides = [...track.children];
const dots = [...document.querySelectorAll('[data-slide]')];
const video = document.querySelector('#gallery-disassembly');
const videoButton = document.querySelector('.gallery-video-toggle');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const interval = 3000;
let current = 0;
let timer;
let auto = !reduced.matches;
let gesture;

function stopAuto() {
  auto = false;
  clearTimeout(timer);
}

function plan() {
  clearTimeout(timer);
  if (auto && current !== 3) timer = setTimeout(() => show(current + 1), interval);
}

function videoUi() {
  videoButton.setAttribute('aria-label', video.paused ? 'Play disassembly video' : 'Pause disassembly video');
  videoButton.querySelector('span').textContent = video.paused ? '▶' : '❚❚';
}

function show(index) {
  current = (index + slides.length) % slides.length;
  track.style.transform = 'translateX(-' + current * 100 + '%)';
  slides.forEach((slide, i) => slide.setAttribute('aria-hidden', String(i !== current)));
  dots.forEach((dot, i) => dot.setAttribute('aria-pressed', String(i === current)));
  videoButton.tabIndex = current === 3 ? 0 : -1;
  if (current === 3 && auto) {
    video.currentTime = 0;
    video.play().catch(() => {
      if (auto && current === 3) timer = setTimeout(() => show(0), interval);
    });
  } else if (current !== 3) video.pause();
  plan();
}
dots.forEach((dot, i) => dot.addEventListener('click', () => { stopAuto(); show(i); }));
document.querySelector('.slide-dots').hidden = false;
viewport.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
  stopAuto();
  gesture = {id:event.pointerId, x:event.clientX, y:event.clientY};
  viewport.setPointerCapture(event.pointerId);
});
viewport.addEventListener('pointerup', event => {
  if (!gesture || event.pointerId !== gesture.id) return;
  const dx = event.clientX - gesture.x;
  const dy = event.clientY - gesture.y;
  gesture = undefined;
  if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy)) show(current + (dx < 0 ? 1 : -1));
});
viewport.addEventListener('pointercancel', () => { gesture = undefined; });
viewport.addEventListener('keydown', event => {
  if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  stopAuto();
  show(current + (event.key === 'ArrowRight' ? 1 : -1));
});
videoButton.addEventListener('click', () => {
  stopAuto();
  if (video.paused) video.play().catch(videoUi);
  else video.pause();
});
video.addEventListener('play', videoUi);
video.addEventListener('pause', videoUi);
video.addEventListener('ended', () => {
  videoUi();
  if (current === 3 && auto) show(0);
});
video.addEventListener('error', () => {
  if (current === 3 && auto) show(0);
});
reduced.addEventListener('change', event => {
  if (event.matches) { stopAuto(); video.pause(); }
});
/* Product options. The built-in two are a fallback; shop-cart.js sends the live list from the server
   (Supabase products table, edited in /admin) as the 'izumi:products' event. */
const rupeeText = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0});
const imageFor = (key, model) => model.image ? (/^https?:\/\//.test(model.image) ? model.image : model.image.replace(/^\//, '')) : 'media/offer-' + key + '.webp';
function selectModel(key) {
  const model = modelOptions[key];
  if (!model) return;
  for (const field of ['name','price','capacity','size','weight']) {
    const cell = document.querySelector('#model-' + field);
    if (cell) cell.textContent = model[field] || '—';
  }
  const about = document.querySelector('#model-description');
  if (about) { about.textContent = model.description || ''; about.hidden = !model.description; }
  const picture = document.querySelector('#model-image');
  picture.onerror = () => { picture.onerror = null; picture.src = 'media/hero-device.webp'; };
  picture.src = imageFor(key, model);
  document.querySelector('#model-image').alt = 'Illustrative preview of the Izumi ' + model.name;
  document.querySelector('[data-buy]').dataset.buy = key;
  document.querySelector('[data-add]').dataset.add = key;
  document.querySelectorAll('[data-model]').forEach(option => option.setAttribute('aria-pressed', String(option.dataset.model === key)));
}
function bindModelButtons() {
  document.querySelectorAll('[data-model]').forEach(button => {
    button.addEventListener('click', () => { selectModel(button.dataset.model); show(0); });
  });
}
document.addEventListener('izumi:products', event => {
  const products = event.detail || {};
  const keys = Object.keys(products);
  if (!keys.length) return;
  for (const key of Object.keys(modelOptions)) delete modelOptions[key];
  for (const key of keys) {
    const p = products[key];
    modelOptions[key] = {name: p.name, price: rupeeText.format(p.price), capacity: p.capacity, size: p.size, weight: p.weight,
      description: p.description, image: p.image};
  }
  const current = document.querySelector('[data-buy]').dataset.buy;
  const toggle = document.querySelector('.model-toggle');
  toggle.replaceChildren(...keys.map(key => {
    const button = Object.assign(document.createElement('button'), {type:'button', textContent: modelOptions[key].name});
    button.dataset.model = key;
    return button;
  }));
  toggle.hidden = keys.length < 2;
  bindModelButtons();
  selectModel(keys.includes(current) ? current : keys[0]);
});
bindModelButtons();
show(0);
