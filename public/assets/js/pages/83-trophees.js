/*
 * 83-trophees.js — Trophées / succès FoodNote
 * --------------------------------------------
 * - Moteur PUR : computeStats(entries, targets, streak) -> buildTrophies(stats).
 *   Aucune dépendance DOM, facilement testable.
 * - Persistance légère des dates de déblocage (localStorage), pour « dernier trophée ».
 * - Page dédiée : renderTrophees() rend #page-trophees.
 * - API globale window.FoodNoteTrophies : { list, summary, showDetail } pour le teaser Récap.
 * - Réutilise foodnoteTrackingStreak() (module 80) si présent, sinon série locale.
 * - Volontairement positif : pas de badge « raté », uniquement débloqué / en cours / verrouillé.
 */
(function () {
  'use strict';

  var TIER_LABELS = ['Bronze', 'Argent', 'Or'];
  var UNLOCK_KEY = 'foodnote_trophies_unlocks';

  /* ---------- utilitaires purs ---------- */

  function num(v, d) {
    var x = Number(v);
    return Number.isFinite(x) ? x : (d === undefined ? 0 : d);
  }

  function todayISO() { return new Date().toISOString().slice(0, 10); }

  function daysBetween(aIso, bIso) {
    var a = Date.parse(String(aIso) + 'T12:00:00');
    var b = Date.parse(String(bIso) + 'T12:00:00');
    if (Number.isNaN(a) || Number.isNaN(b)) return Infinity;
    return Math.round((b - a) / 86400000);
  }

  function readMacro(entry, key) {
    var m = entry && entry.macros ? entry.macros : {};
    var aliases = ({
      kcal: ['kcal', 'calories'],
      prot: ['prot', 'proteines', 'protein'],
      gluc: ['gluc', 'glucides', 'carbs'],
      lip: ['lip', 'lipides', 'fat']
    })[key] || [key];
    var i, v;
    for (i = 0; i < aliases.length; i++) { v = Number(m[aliases[i]]); if (Number.isFinite(v)) return v; }
    for (i = 0; i < aliases.length; i++) { v = Number(entry && entry[aliases[i]]); if (Number.isFinite(v)) return v; }
    return 0;
  }

  function readWeight(entry) {
    var v = entry && (entry.poids != null ? entry.poids : entry.weight);
    return num(v, 0);
  }

  // Normalise et trie (plus récent d'abord) les entrées du journal.
  function getEntriesNorm() {
    var raw = [];
    try { if (typeof window.getEntries === 'function') raw = window.getEntries() || []; } catch (e) { raw = []; }
    return raw
      .filter(Boolean)
      .map(function (e) {
        return {
          date: String((e && e.date) || ''),
          kcal: readMacro(e, 'kcal'),
          prot: readMacro(e, 'prot'),
          gluc: readMacro(e, 'gluc'),
          lip: readMacro(e, 'lip'),
          poids: readWeight(e)
        };
      })
      .filter(function (e) { return e.date; })
      .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
  }

  function getTargets() {
    var p = {};
    try { p = (typeof loadProfil === 'function') ? (loadProfil() || {}) : (window.PROFIL || {}); } catch (e) { p = window.PROFIL || {}; }
    return {
      kcal: num(p.cibleKcal, 0),
      prot: num(p.cibleProt, 0),
      gluc: num(p.cibleGluc, 0),
      lip: num(p.cibleLip, 0)
    };
  }

  function getStreak() {
    try {
      if (typeof window.foodnoteTrackingStreak === 'function' && typeof window.getEntries === 'function') {
        return num(window.foodnoteTrackingStreak(window.getEntries() || []), 0);
      }
    } catch (e) { fnSwallow('83-trophees:89', e); }
    // Repli local : jours consécutifs loggés jusqu'à aujourd'hui.
    var set = {};
    getEntriesNorm().forEach(function (e) { if (e.kcal > 0) set[e.date] = 1; });
    var c = 0, t = todayISO(), d;
    for (var i = 0; i < 60; i++) {
      d = new Date(Date.parse(t + 'T12:00:00') - i * 86400000).toISOString().slice(0, 10);
      if (set[d]) c++; else break;
    }
    return c;
  }

  /* ---------- statistiques (pures) ---------- */

  function computeStats(entries, targets, streak) {
    var t = targets || {};
    var logged = entries.filter(function (e) { return e.kcal > 0; });
    var loggedDates = logged.map(function (e) { return e.date; }).sort();
    var today = todayISO();

    var last7 = {};
    logged.forEach(function (e) {
      var d = daysBetween(e.date, today);
      if (d >= 0 && d <= 6) last7[e.date] = 1;
    });

    var inTarget = 0, macroDays = 0;
    var within = function (val, target, tol) { return target > 0 && Math.abs(val - target) <= target * tol; };
    logged.forEach(function (e) {
      if (within(e.kcal, t.kcal, 0.10)) inTarget++;
      if (within(e.prot, t.prot, 0.15) && within(e.gluc, t.gluc, 0.15) && within(e.lip, t.lip, 0.15)) macroDays++;
    });

    var weighed = entries.filter(function (e) { return e.poids > 0; });
    var weighDates = weighed.map(function (e) { return e.date; }).sort();

    return {
      loggedDays: loggedDates.length,
      firstLogged: loggedDates[0] || null,
      last7Count: Object.keys(last7).length,
      streak: num(streak, 0),
      inTarget: inTarget,
      macroDays: macroDays,
      hasTargets: t.kcal > 0,
      hasMacroTargets: t.prot > 0 && t.gluc > 0 && t.lip > 0,
      weighIns: weighDates.length,
      firstWeigh: weighDates[0] || null
    };
  }

  /* ---------- évaluation des paliers ---------- */

  // Palier atteint pour une valeur donnée + progression vers le palier suivant.
  function tierEval(value, tiers) {
    var reached = -1, i;
    for (i = 0; i < tiers.length; i++) { if (value >= tiers[i]) reached = i; }
    if (reached < 0) {
      return { state: 'progress', tierIndex: -1, current: value, target: tiers[0] };
    }
    if (reached >= tiers.length - 1) {
      return { state: 'unlocked', tierIndex: reached, current: value, target: tiers[reached] };
    }
    return { state: 'unlocked', tierIndex: reached, current: value, target: tiers[reached + 1] };
  }

  function single(value, target) {
    return value >= target
      ? { state: 'unlocked', tierIndex: 0, current: value, target: target }
      : { state: 'progress', tierIndex: -1, current: value, target: target };
  }

  /* ---------- définition + construction des trophées ---------- */

  function buildTrophies(stats) {
    var defs = [];

    defs.push(decorate({
      id: 'premiere_journee', group: 'Régularité', icon: '🚩', name: 'Première journée',
      desc: 'Tu as enregistré ta toute première journée.',
      hint: 'Enregistre une journée complète dans le Journal.',
      date: stats.firstLogged
    }, single(stats.loggedDays, 1)));

    defs.push(decorate({
      id: 'semaine_pleine', group: 'Régularité', icon: '📅', name: 'Semaine pleine',
      desc: '7 journées loggées sur les 7 derniers jours.',
      hint: 'Logge chaque jour pendant une semaine.'
    }, single(stats.last7Count, 7)));

    defs.push(decorate({
      id: 'serie', tiered: true, group: 'Régularité', icon: '🔥', name: 'Série de suivi',
      desc: 'Des jours de suivi enchaînés sans interruption.',
      hint: 'Logge plusieurs jours d’affilée (7, puis 30, puis 100).'
    }, tierEval(stats.streak, [7, 30, 100])));

    defs.push(decorate({
      id: 'dans_la_cible', tiered: true, group: 'Objectifs', icon: '🎯', name: 'Dans la cible',
      desc: 'Des journées proches de ta cible calorique (±10 %).',
      hint: stats.hasTargets ? 'Vise ta cible kcal sur plusieurs journées.' : 'Définis d’abord tes cibles dans Objectif.'
    }, stats.hasTargets ? tierEval(stats.inTarget, [1, 5, 15]) : { state: 'locked', tierIndex: -1, current: 0, target: 1 }));

    defs.push(decorate({
      id: 'macros_completes', group: 'Objectifs', icon: '🥗', name: 'Macros au complet',
      desc: 'Une journée où protéines, glucides et lipides tombent juste (±15 %).',
      hint: stats.hasMacroTargets ? 'Équilibre tes 3 macros sur une même journée.' : 'Définis tes cibles de macros dans Objectif.'
    }, stats.hasMacroTargets ? single(stats.macroDays, 1) : { state: 'locked', tierIndex: -1, current: 0, target: 1 }));

    defs.push(decorate({
      id: 'assidu', tiered: true, group: 'Jalons', icon: '📈', name: 'Assidu',
      desc: 'Le nombre total de journées enregistrées.',
      hint: 'Continue à logger tes journées (10, 50, 100).'
    }, tierEval(stats.loggedDays, [10, 50, 100])));

    defs.push(decorate({
      id: 'premiere_pesee', group: 'Jalons', icon: '⚖️', name: 'Première pesée',
      desc: 'Tu as renseigné ton poids pour la première fois.',
      hint: 'Ajoute ton poids sur une journée.',
      date: stats.firstWeigh
    }, single(stats.weighIns, 1)));

    return defs;
  }

  function decorate(def, ev) {
    def.state = ev.state;
    def.tierIndex = ev.tierIndex;
    def.tierLabel = (def.tiered && ev.tierIndex >= 0) ? (TIER_LABELS[ev.tierIndex] || '') : '';
    def.current = Math.round(ev.current);
    def.target = Math.round(ev.target);
    def.pct = ev.target > 0 ? Math.max(0, Math.min(1, ev.current / ev.target)) : 0;
    return def;
  }

  /* ---------- persistance des déblocages ---------- */

  function readUnlocks() {
    try {
      var raw = (typeof safeLocalGet === 'function') ? safeLocalGet(UNLOCK_KEY, '') : localStorage.getItem(UNLOCK_KEY);
      return raw ? (JSON.parse(raw) || {}) : {};
    } catch (e) { return {}; }
  }
  function writeUnlocks(map) {
    try {
      var s = JSON.stringify(map);
      if (typeof safeLocalSet === 'function') safeLocalSet(UNLOCK_KEY, s); else localStorage.setItem(UNLOCK_KEY, s);
    } catch (e) { fnSwallow('83-trophees:234', e); }
  }

  // Renseigne t.unlockDate ; enregistre la date du jour pour tout trophée nouvellement débloqué.
  function decorateDates(trophies) {
    var map = readUnlocks(), changed = false, today = todayISO();
    trophies.forEach(function (t) {
      if (t.state === 'unlocked') {
        if (!map[t.id]) { map[t.id] = t.date || today; changed = true; }
        t.unlockDate = map[t.id];
      } else {
        t.unlockDate = null;
      }
    });
    if (changed) writeUnlocks(map);
    return trophies;
  }

  /* ---------- API ---------- */

  function list() {
    var entries = getEntriesNorm();
    var stats = computeStats(entries, getTargets(), getStreak());
    return decorateDates(buildTrophies(stats));
  }

  function summary() {
    var ts = list();
    var total = ts.length;
    var unlocked = ts.filter(function (t) { return t.state === 'unlocked'; });
    var last = unlocked.slice().sort(function (a, b) {
      return String(b.unlockDate || '').localeCompare(String(a.unlockDate || ''));
    })[0] || null;
    var next = ts.filter(function (t) { return t.state === 'progress'; })
      .sort(function (a, b) { return b.pct - a.pct; })[0] || null;
    return {
      unlocked: unlocked.length, total: total,
      last: last ? { id: last.id, name: last.name, tierLabel: last.tierLabel, date: last.unlockDate } : null,
      next: next ? { id: next.id, name: next.name, current: next.current, target: next.target } : null
    };
  }

  /* ---------- rendu (page) ---------- */

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  function ringSVG(pct) {
    var C = 150.8;
    var off = (C * (1 - Math.max(0, Math.min(1, pct)))).toFixed(1);
    return '<svg class="fn-tr-ring" viewBox="0 0 56 56" aria-hidden="true">' +
      '<circle class="fn-tr-ring-bg" cx="28" cy="28" r="24"></circle>' +
      '<circle class="fn-tr-ring-fg" cx="28" cy="28" r="24" style="stroke-dasharray:' + C + ';stroke-dashoffset:' + off + '"></circle>' +
      '</svg>';
  }

  function medalHTML(t) {
    // Tier réel pour les trophées à paliers ; les trophées « simples » débloqués
    // sont traités comme un tier « or » unique (une seule marche, la plus haute).
    var tierIdx = t.tiered ? Math.max(0, t.tierIndex) : 2;
    if (t.state === 'unlocked') {
      return '<div class="fn-tr-medal is-unlocked" data-tier="' + tierIdx + '"><span class="fn-tr-medal-shine"></span>' +
        '<span class="fn-tr-emoji">' + t.icon + '</span>' +
        '<span class="fn-tr-check">✓</span></div>';
    }
    if (t.state === 'progress') {
      return '<div class="fn-tr-medal is-progress">' + ringSVG(t.pct) +
        '<span class="fn-tr-count">' + t.current + '<i>/' + t.target + '</i></span></div>';
    }
    return '<div class="fn-tr-medal is-locked"><span class="fn-tr-emoji">🔒</span></div>';
  }

  function cellHTML(t) {
    var status = t.state === 'unlocked'
      ? (t.tierLabel ? '<span class="fn-tr-tier" data-tier="' + Math.max(0, t.tierIndex) + '">' + t.tierLabel + '</span>' : '<span class="fn-tr-tier" data-tier="2">Débloqué</span>')
      : (t.state === 'progress' ? '<span class="fn-tr-status">En cours</span>' : '<span class="fn-tr-status">Verrouillé</span>');
    return '<button type="button" class="fn-tr-cell" data-state="' + t.state + '" onclick="FoodNoteTrophies.showDetail(\'' + t.id + '\')">' +
      medalHTML(t) +
      '<span class="fn-tr-name">' + esc(t.name) + '</span>' + status +
      '</button>';
  }

  function frDate(iso) { if (!iso) return ''; var p = String(iso).split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : iso; }

  function detailHTML(t) {
    if (!t) return '<div class="fn-tr-detail-hint">Touche un trophée pour voir le détail.</div>';
    var line;
    if (t.state === 'unlocked') {
      line = '✓ Débloqué' + (t.tierLabel ? ' · ' + t.tierLabel : '') + (t.unlockDate ? ' · le ' + frDate(t.unlockDate) : '');
      if (t.tierIndex >= 0 && t.target > t.current) line += ' — prochain palier : ' + t.target;
    } else if (t.state === 'progress') {
      line = 'En cours · ' + t.current + ' / ' + t.target + ' — ' + t.hint;
    } else {
      line = 'Verrouillé · ' + t.hint;
    }
    return '<div class="fn-tr-detail-card" data-state="' + t.state + '">' +
      '<div class="fn-tr-detail-head"><span class="fn-tr-detail-emoji">' + (t.state === 'locked' ? '🔒' : t.icon) + '</span>' +
      '<b>' + esc(t.name) + '</b></div>' +
      '<p class="fn-tr-detail-desc">' + esc(t.desc) + '</p>' +
      '<p class="fn-tr-detail-status">' + esc(line) + '</p></div>';
  }

  var _cache = [];

  function showDetail(id) {
    var t = _cache.filter(function (x) { return x.id === id; })[0];
    var host = document.getElementById('fn-tr-detail');
    if (host) host.innerHTML = detailHTML(t);
  }

  function render() {
    var page = document.getElementById('page-trophees');
    if (!page) return;
    _cache = list();
    var groups = ['Régularité', 'Objectifs', 'Jalons'];
    var unlocked = _cache.filter(function (t) { return t.state === 'unlocked'; }).length;

    var html = '<div class="fn-v2-page fn-tr-page">' +
      '<section class="fn-v2-panel fn-v2-hero fn-tr-hero">' +
        '<div class="fn-v2-hero-main">' +
          '<span class="fn-v2-hero-icon" aria-hidden="true">🏆</span>' +
          '<div><span class="fn-v2-kicker">Succès</span><h1>Trophées</h1>' +
          '<p>Tes jalons depuis le début, sans pression.</p></div>' +
        '</div>' +
        '<div class="fn-tr-score"><b>' + unlocked + '</b><span>/ ' + _cache.length + '</span></div>' +
      '</section>';

    groups.forEach(function (g) {
      var items = _cache.filter(function (t) { return t.group === g; });
      if (!items.length) return;
      html += '<section class="fn-v2-panel fn-v2-panel-pad fn-tr-group" data-group="' + esc(g) + '">' +
        '<div class="fn-tr-group-title">' + esc(g) + '</div>' +
        '<div class="fn-tr-grid">' + items.map(cellHTML).join('') + '</div>' +
        '</section>';
    });

    html += '<section class="fn-v2-panel fn-v2-panel-pad fn-tr-detail-wrap" id="fn-tr-detail">' +
      detailHTML(null) + '</section>';

    html += '</div>';
    page.innerHTML = html;
  }

  window.FoodNoteTrophies = {
    list: list,
    summary: summary,
    showDetail: showDetail,
    // exposés pour tests unitaires
    _computeStats: computeStats,
    _buildTrophies: buildTrophies,
    _tierEval: tierEval
  };
  window.renderTrophees = render;
})();
