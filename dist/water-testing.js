
const ph = document.querySelector('#ph');
const orp = document.querySelector('#orp');
const phResult = document.querySelector('#ph-result');
const orpResult = document.querySelector('#orp-result');
function showPh() {
  const value = Number(ph.value);
  const result = value < 7 ? 'Acidic' : value > 7 ? 'Alkaline' : 'Neutral';
  phResult.value = value.toFixed(1) + ' · ' + result;
  ph.setAttribute('aria-valuetext', phResult.value);
}
function showOrp() {
  const value = Number(orp.value);
  const result = value < 0 ? 'Negative · More reducing' : value > 0 ? 'Positive · More oxidizing' : 'Zero reading';
  orpResult.value = (value > 0 ? '+' : '') + value + ' mV · ' + result;
  orp.setAttribute('aria-valuetext', orpResult.value);
}
ph.addEventListener('input', showPh);
orp.addEventListener('input', showOrp);
showPh();
showOrp();
