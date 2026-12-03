const modelOptions = {
  small: {name:'Small Device', price:'₹8,000', capacity:'10,000–15,000 litres', size:'9 inches', weight:'700 g'},
  large: {name:'Large Device', price:'₹12,000', capacity:'15,000–20,000 litres', size:'12 inches', weight:'850 g'}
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
document.querySelectorAll('[data-model]').forEach(button => {
  button.addEventListener('click', () => {
    const key = button.dataset.model;
    const model = modelOptions[key];
    for (const [field, value] of Object.entries(model)) {
      document.querySelector('#model-' + field).textContent = value;
    }
    document.querySelector('#model-image').src = 'media/offer-' + key + '.webp';
    document.querySelector('#model-image').alt = 'Illustrative preview of the Izumi ' + model.name;
    document.querySelector('[data-buy]').dataset.buy = key;
    document.querySelector('[data-add]').dataset.add = key;
    document.querySelectorAll('[data-model]').forEach(option => option.setAttribute('aria-pressed', String(option === button)));
    show(0);
  });
});
show(0);
