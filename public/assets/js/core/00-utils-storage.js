/* Version de l'application côté navigateur : source unique client (= package.json ; contrôlé par foodnote-static-check).
 * Définie ici car ce script est chargé avant tout le reste (badges de version, diagnostics). */
window.FOODNOTE_VERSION = '0.24.0-beta.1';

/* Erreurs volontairement ignorées (stockage indisponible, DOM absent, API optionnelle…).
 * Rien n'est affiché par défaut. Pour diagnostiquer : localStorage.foodnote_debug='1' puis recharger,
 * ou lire window.__fnSwallowed (les 50 dernières : [étiquette fichier:ligne, message]). */
window.__fnSwallowed = window.__fnSwallowed || [];
function fnSwallow(tag, err) {
  try {
    const msg = err && err.message ? err.message : String(err);
    const buf = window.__fnSwallowed;
    buf.push([tag, msg]);
    if (buf.length > 50) buf.shift();
    if (window.FOODNOTE_DEBUG || (window.localStorage && window.localStorage.getItem('foodnote_debug') === '1')) console.warn('[FoodNote] ignoré', tag, msg);
  } catch (_) { /* le diagnostic ne doit jamais casser l'app */ }
}

function safeLocalGet(key, fallback = '') {
  try {
    const v = window.localStorage ? window.localStorage.getItem(key) : null;
    return v === null || v === undefined ? fallback : v;
  } catch (e) {
    return fallback;
  }
}
function safeLocalSet(key, value) {
  try {
    if (window.localStorage) window.localStorage.setItem(key, value);
  } catch (e) { fnSwallow('00-utils-storage:12', e); }
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function round1(value) {
  const n = Number(value) || 0;
  return Math.round(n * 10) / 10;
}
