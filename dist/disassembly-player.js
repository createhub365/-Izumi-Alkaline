const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const compactScreen = matchMedia('(max-width: 760px)');
document.querySelectorAll('#izumi-disassembly, [data-inline-demo]').forEach(video => {
  const toggle = video.parentElement.querySelector('.disassembly-toggle');
  const icon = toggle.querySelector('span');
  const name = video.dataset.inlineDemo || 'disassembly video';
  let wantsPlayback = !reducedMotion.matches;
  let inView = false;

  function reflectPlayback() {
    icon.textContent = video.paused ? '▶' : '❚❚';
    toggle.setAttribute('aria-label', (video.paused ? 'Play ' : 'Pause ') + name);
  }
  function syncPlayback() {
    if (wantsPlayback && (!compactScreen.matches || inView)) {
      video.play().catch(reflectPlayback);
    } else {
      video.pause();
    }
  }
  const observer = new IntersectionObserver(entries => {
    inView = entries[0].isIntersecting;
    if (compactScreen.matches) syncPlayback();
  }, {threshold:.12});
  observer.observe(video);
  video.muted = true;
  video.controls = false;
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    wantsPlayback = video.paused;
    if (wantsPlayback) video.play().catch(reflectPlayback);
    else video.pause();
  });
  for (const event of ['play', 'pause', 'ended', 'error']) {
    video.addEventListener(event, reflectPlayback);
  }
  reducedMotion.addEventListener('change', event => {
    wantsPlayback = !event.matches;
    syncPlayback();
  });
  compactScreen.addEventListener('change', syncPlayback);
  reflectPlayback();
  syncPlayback();
});
