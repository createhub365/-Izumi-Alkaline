/* Contact form: sends to /api/contact without leaving the page (works as a normal form post without JS). */
(() => {
  const form = document.getElementById('contact-form');
  if (!form) return;
  /* show the form only when the website can save messages (database or email set up); else the email button stays */
  fetch('/api/status', {cache: 'no-store'}).then(r => r.ok ? r.json() : null)
    .then(d => { if (d && d.contact) document.getElementById('enquiry').hidden = false; }).catch(() => {});
  const status = document.getElementById('contact-status');
  const button = form.querySelector('button[type=submit]');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.elements.email.value.trim() && !form.elements.phone.value.trim()) {
      status.className = 'contact-status error';
      status.textContent = 'Please give an email address or a phone number.';
      form.elements.email.focus();
      return;
    }
    button.disabled = true;
    status.className = 'contact-status';
    status.textContent = 'Sending…';
    try {
      const res = await fetch('/api/contact', {method: 'POST', body: new FormData(form), headers: {accept: 'application/json'}});
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || 'Could not send. Please email info@izumialkaline.com.');
      status.textContent = data.message;
      form.reset();
      try { window.izumiTrack && window.izumiTrack('contact_sent'); } catch {}
    } catch (err) {
      status.className = 'contact-status error';
      status.textContent = err.message || 'Could not send. Please email info@izumialkaline.com.';
    } finally { button.disabled = false; }
  });
})();
