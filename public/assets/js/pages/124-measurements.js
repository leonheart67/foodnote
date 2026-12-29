/*
 * 124-measurements.js — Page Mesures (poids + mensurations hebdomadaires).
 * Carousel natif (style Journal/Sport) + silhouette SVG cliquable.
 */
(function () {
  'use strict';
  if (window.__fnMeasurements) return;
  window.__fnMeasurements = true;

  var FIELDS = [
    { key: 'bras', label: 'Tour de bras' },
    { key: 'taille', label: 'Tour de taille' },
    { key: 'hanches', label: 'Tour de hanches' },
    { key: 'poitrine', label: 'Tour de poitrine' },
    { key: 'cuisse', label: 'Tour de cuisse' },
    { key: 'mollet', label: 'Tour de mollet' }
  ];

  function todayISO() {
    return (typeof foodnoteLocalISODate === 'function') ? foodnoteLocalISODate() : new Date().toISOString().slice(0, 10);
  }
  var currentDate = todayISO();
  var _cache = {}; // date -> measurement

  function $(id) { return document.getElementById(id); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function offsetISO(iso, off) { return (typeof foodnoteISODateOffset === 'function') ? foodnoteISODateOffset(iso, off) : new Date(Date.parse(iso) + off * 86400000).toISOString().slice(0, 10); }

  function apiHeaders(extra) {
    if (typeof window.apiUserHeaders === 'function') { try { return window.apiUserHeaders(extra || {}); } catch (e) { fnSwallow('124-measurements:30', e); } }
    return extra || {};
  }

  function poidsForDate(date) {
    try {
      var entries = (typeof getEntries === 'function') ? getEntries() : [];
      if (entries && typeof entries.then === 'function') return null;
      var e = (entries || []).find(function (x) { return x && x.date === date; });
      return e && e.poids != null && e.poids !== '' ? Number(e.poids) : null;
    } catch (e) { return null; }
  }

  // ── Champs ────────────────────────────────────────────────
  function renderFields(m) {
    var host = $('mesures-fields');
    if (!host) return;
    m = m || {};
    var poids = poidsForDate(currentDate);
    var html = '<div class="fn-ui-form-row fn-mesure-row fn-mesure-row--poids">' +
      '<label for="mesure-poids">⚖️ Poids <small>(kg)</small></label>' +
      '<input type="number" inputmode="decimal" step="0.1" min="0" id="mesure-poids" value="' + (poids != null ? esc(poids) : '') + '" placeholder="e.g.: 72.4"></div>';
    html += '<div class="fn-mesure-card"><span class="fn-mesure-card-label">Mensurations</span><div class="fn-mesure-grid">';
    FIELDS.forEach(function (f) {
      html += '<div class="fn-mesure-field" id="mesure-row-' + f.key + '">' +
        '<label for="mesure-' + f.key + '">' + esc(f.label) + ' <small>(cm)</small></label>' +
        '<input type="number" inputmode="decimal" step="0.1" min="0" id="mesure-' + f.key + '" value="' + (m[f.key] != null ? esc(m[f.key]) : '') + '" placeholder="—"></div>';
    });
    html += '</div></div>';
    host.innerHTML = html;
    renderMesureFigure(m);
  }

  function readFields() {
    var out = {};
    var pw = $('mesure-poids');
    out.poids = (pw && pw.value.trim() !== '') ? Number(pw.value.replace(',', '.')) : null;
    FIELDS.forEach(function (f) {
      var el = $('mesure-' + f.key);
      out[f.key] = (el && el.value.trim() !== '') ? Number(el.value.replace(',', '.')) : null;
    });
    return out;
  }

  // ── Silhouette décorative + annotations ───────────────────
  // Corps illustratif (silhouette pleine) rendu à droite, avec les 6
  // mesures affichées autour, reliées par une fine ligne repère. Les
  // valeurs se mettent à jour depuis la mesure chargée. Pas cliquable.
  var FIG_BODY = 'm524.07 408.2-11.707-14.961-33.684-82.973c-8.2891-20.422-27.887-33.621-49.93-33.621l-57.504 0.003906c-22.039 0-41.641 13.195-49.93 33.621l-33.684 82.969-11.703 14.961c-0.96875 1.2344-1.5 2.7812-1.5 4.3477v35.484c0 5.3281 4.3359 9.6641 9.6641 9.6641 4.7188 0 8.7227-3.375 9.5273-8.0234l3.043-17.664c0.058594-0.33594 0.25391-0.52734 0.41016-0.63281 0.15625-0.10547 0.41016-0.21094 0.74219-0.13672 0.4375 0.10156 0.74219 0.48047 0.74219 0.92969v3.8047c0 4.9609 4.0352 8.9922 8.9922 8.9922 4.9609 0 8.9922-4.0352 8.9922-8.9922v-23.254c0-0.55469 0.13281-1.1055 0.38281-1.6016l30.75-60.391 2.8672 52.914-26.324 181.43-23.035 9.6445c-2.6328 1.0977-4.332 3.6523-4.332 6.5078v8.5c0 3.8906 3.1641 7.0547 7.0547 7.0547h50.656c5 0 9.25-3.4102 10.332-8.293l31.082-140.32c0.41406-1.8711 2.1055-3.2305 4.0234-3.2305s3.6094 1.3594 4.0234 3.2305l31.082 140.33c1.0859 4.8789 5.332 8.2891 10.332 8.2891h50.656c3.8867 0 7.0547-3.1641 7.0547-7.0547v-8.5c0-2.8555-1.7031-5.4102-4.332-6.5039l-23.039-9.6484-26.32-181.42 2.8672-52.914 30.75 60.383c0.25 0.5 0.38672 1.0547 0.38672 1.6055v23.254c0 4.9609 4.0312 8.9922 8.9922 8.9922s8.9961-4.0352 8.9961-8.9922v-3.8047c0-0.44922 0.30469-0.82812 0.74219-0.92969 0.35547-0.074219 0.58594 0.035156 0.73828 0.13672 0.16016 0.10156 0.35547 0.29688 0.41406 0.63281l3.043 17.66c0.80078 4.6523 4.8047 8.0273 9.5273 8.0273 5.3281 0 9.6641-4.3359 9.6641-9.6641v-35.484c-0.011719-1.5742-0.53906-3.1172-1.5078-4.3477z';
  var FIG_HEAD = 'm400 267.87c23.336 0 42.32-18.984 42.32-42.32s-18.984-42.32-42.32-42.32-42.32 18.984-42.32 42.32 18.984 42.32 42.32 42.32z';
  // lx/ly = ancrage du texte ; px/py = point repère sur le corps.
  var FIG_LABELS = [
    { key: 'poitrine', label: 'Poitrine', side: 'left',  lx: 250, ly: 316, px: 392, py: 335 },
    { key: 'hanches',  label: 'Hanches',  side: 'left',  lx: 250, ly: 430, px: 352, py: 437 },
    { key: 'cuisse',   label: 'Cuisse',   side: 'left',  lx: 262, ly: 512, px: 372, py: 512 },
    { key: 'bras',     label: 'Bras',     side: 'right', lx: 552, ly: 340, px: 508, py: 392 },
    { key: 'taille',   label: 'Taille',   side: 'right', lx: 556, ly: 388, px: 432, py: 388 },
    { key: 'mollet',   label: 'Mollet',   side: 'right', lx: 552, ly: 586, px: 428, py: 585 }
  ];

  function renderMesureFigure(m) {
    var host = $('mesures-silhouette');
    if (!host) return;
    m = m || {};
    var ann = FIG_LABELS.map(function (z) {
      var isSet = m[z.key] != null;
      var val = isSet ? (m[z.key] + ' cm') : '—';
      var anchor = z.side === 'left' ? 'end' : 'start';
      var lineX1 = z.side === 'left' ? (z.lx + 8) : (z.lx - 8);
      return '<g class="fn-fig-ann fn-fig-ann--' + z.key + '">' +
        '<line class="fn-fig-leader" x1="' + lineX1 + '" y1="' + (z.ly - 4) + '" x2="' + z.px + '" y2="' + z.py + '"/>' +
        '<circle class="fn-fig-dot" cx="' + z.px + '" cy="' + z.py + '" r="4.5"/>' +
        '<text class="fn-fig-label" x="' + z.lx + '" y="' + z.ly + '" text-anchor="' + anchor + '">' + esc(z.label) + '</text>' +
        '<text class="fn-fig-value' + (isSet ? ' is-set' : '') + '" x="' + z.lx + '" y="' + (z.ly + 17) + '" text-anchor="' + anchor + '">' + esc(val) + '</text>' +
        '</g>';
    }).join('');
    host.innerHTML = '<svg viewBox="150 170 500 480" class="fn-mesure-figure" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Silhouette des mesures">' +
      '<path class="fn-fig-body" d="' + FIG_BODY + '"/>' +
      '<path class="fn-fig-body" d="' + FIG_HEAD + '"/>' +
      ann +
      '</svg>';
  }

  // ── Charge / sauve ─────────────────────────────────────────
  function loadMesures(date) {
    date = date || currentDate;
    currentDate = date;
    updateDatePill();
    renderCarousel();
    fetch('/api/measurements/' + date, { headers: apiHeaders({ 'Accept': 'application/json' }) })
      .then(function (r) { return r.ok ? r.json() : { measurement: null }; })
      .then(function (d) { var m = (d && d.measurement) || {}; _cache[date] = m; renderFields(m); })
      .catch(function () { renderFields({}); });
  }

  function saveMesures() {
    var vals = readFields();
    var body = { date: currentDate, bras: vals.bras, taille: vals.taille, hanches: vals.hanches, poitrine: vals.poitrine, cuisse: vals.cuisse, mollet: vals.mollet };
    fetch('/api/measurements', { method: 'POST', headers: apiHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (d) { _cache[currentDate] = body; renderMesureFigure(body); toast(d && d.ok ? 'Mesures enregistrées ✓' : 'Erreur'); })
      .catch(function () { toast('Erreur réseau'); });
    if (vals.poids != null) savePoids(currentDate, vals.poids);
  }

  // Poids : on tente plusieurs hooks natifs connus, sinon POST entrée minimal.
  function savePoids(date, poids) {
    try {
      if (typeof window.foodnoteSavePoidsForDate === 'function') return window.foodnoteSavePoidsForDate(date, poids);
      if (typeof saveEntryPoids === 'function') return saveEntryPoids(date, poids);
    } catch (e) { fnSwallow('124-measurements:140', e); }
    // Fallback: POST direct de l'entrée (champ poids uniquement, fusion serveur).
    try {
      fetch('/api/entries', { method: 'POST', headers: apiHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ date: date, poids: poids }) }).catch(function () {});
    } catch (e) { fnSwallow('124-measurements:144', e); }
  }

  function toast(msg) {
    try { if (typeof window.foodnoteToast === 'function') return window.foodnoteToast(msg); if (typeof showToast === 'function') return showToast(msg); } catch (e) { fnSwallow('124-measurements:148', e); }
  }

  // ── Carousel natif (style Journal/Sport) ──────────────────
  function renderCarousel() {
    var box = $('mesures-day-carousel');
    if (!box) return;
    var offsets = [-3, -2, -1, 0, 1, 2, 3];
    var today = todayISO();
    box.innerHTML = offsets.map(function (off) {
      var iso = offsetISO(currentDate, off);
      var active = iso === currentDate ? ' active' : '';
      var isToday = iso === today ? ' is-today' : '';
      var has = _cache[iso] && Object.keys(_cache[iso]).some(function (k) { return k !== 'date' && _cache[iso][k] != null; }) ? ' has-entry' : ' is-empty';
      var wd = (typeof foodnoteDayShort === 'function') ? foodnoteDayShort(iso) : iso.slice(8);
      var num = (typeof foodnoteDayNumber === 'function') ? foodnoteDayNumber(iso) : iso.slice(8);
      var mon = (typeof foodnoteDayMonth === 'function') ? foodnoteDayMonth(iso) : '';
      return '<button type="button" class="journal-day-card journal-simple-day-card' + active + isToday + has + '" onclick="selectMesuresDate(\'' + iso + '\')">' +
        '<span class="journal-simple-weekday">' + esc(wd) + '</span>' +
        '<span class="journal-simple-number">' + esc(num) + '</span>' +
        '<span class="journal-simple-month">' + esc(mon) + '</span>' +
        '</button>';
    }).join('');
  }

  function updateDatePill() {
    var pill = $('mesures-date-pill');
    if (pill) pill.textContent = (typeof formatDate === 'function') ? formatDate(currentDate) : currentDate;
    var inp = $('mesures-f-date');
    if (inp) inp.value = currentDate;
  }

  window.shiftMesuresDate = function (delta) { loadMesures(offsetISO(currentDate, Number(delta) || 0)); };
  window.selectMesuresDate = function (val) { if (val) loadMesures(val); };
  window.openMesuresDatePicker = function () { var inp = $('mesures-f-date'); if (inp) { inp.style.display = ''; try { inp.showPicker ? inp.showPicker() : inp.focus(); } catch (e) { inp.focus(); } } };
  window.saveMesures = saveMesures;
  window.renderMesuresPage = function () { loadMesures(currentDate); };

  function hookPage() {
    if (typeof window.showPage === 'function' && !window.showPage.__fnMesuresWrapped) {
      var orig = window.showPage;
      window.showPage = function (id) {
        var res = orig.apply(this, arguments);
        if (typeof id === 'string' && id.indexOf('mesures') !== -1) setTimeout(function () { loadMesures(currentDate); }, 30);
        return res;
      };
      window.showPage.__fnMesuresWrapped = true;
    }
  }
  function init() {
    hookPage();
    var page = $('page-mesures');
    if (page && page.classList.contains('active')) loadMesures(currentDate);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
