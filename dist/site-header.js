const siteHeader = document.querySelector('.site-header');
const menuButton = siteHeader.querySelector('.site-menu-toggle');
const siteMenu = siteHeader.querySelector('.site-menu');
const mobileMenu = matchMedia('(max-width: 880px)');

function setMenu(open) {
  siteHeader.toggleAttribute('data-menu-open', open);
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
}
siteHeader.setAttribute('data-menu-ready', '');
menuButton.addEventListener('click', () => setMenu(!siteHeader.hasAttribute('data-menu-open')));
siteMenu.addEventListener('click', event => {
  if (event.target.closest('a')) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && siteHeader.hasAttribute('data-menu-open')) {
    setMenu(false);
    menuButton.focus();
  }
});
document.addEventListener('click', event => {
  if (!siteHeader.contains(event.target)) setMenu(false);
});
mobileMenu.addEventListener('change', () => setMenu(false));
