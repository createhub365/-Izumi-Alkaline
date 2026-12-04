/* Izumi visit counter for the shop's own admin panel. No cookies, no IP address, no third party:
   a random id lives only for this browser tab session (sessionStorage) and is sent with the page path,
   the site the visitor came from, and the device type. Honours "Do Not Track" / Global Privacy Control. */
(() => {
  if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true) { window.izumiTrack = () => {}; return; }
  let session;
  try {
    session = sessionStorage.getItem('izumi-visit');
    if (!session) { session = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); sessionStorage.setItem('izumi-visit', session); }
  } catch { session = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); }
  const width = Math.min(screen.width || innerWidth, innerWidth || screen.width);
  const device = width < 768 ? 'mobile' : (width < 1100 && matchMedia('(pointer: coarse)').matches ? 'tablet' : 'desktop');
  const send = (type, product) => {
    const body = JSON.stringify({s: session, t: type, p: location.pathname, pr: product || undefined,
      r: type === 'page_view' ? document.referrer : undefined, d: device});
    try {
      if (navigator.sendBeacon && navigator.sendBeacon('/api/track', new Blob([body], {type: 'application/json'}))) return;
    } catch {}
    fetch('/api/track', {method: 'POST', body, keepalive: true, headers: {'content-type': 'application/json'}}).catch(() => {});
  };
  window.izumiTrack = send;
  send('page_view');
})();
