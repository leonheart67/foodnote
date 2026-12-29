/*
 * 123-frequent-sports.js — Activités rapides personnalisées.
 * -----------------------------------------------------------
 * Affiche, en haut de la page Sport, des chips d'accès rapide vers les activités
 * les plus utilisées par CET utilisateur (compteur incrémental local, pas de scan
 * d'historique). Un tap pré-remplit une ligne via addSportRow(nom, kcalH, heures).
 *
 * - Le registre est alimenté à chaque sauvegarde de séance (bumpSportFreq), appelé
 *   depuis saveSportPayloadForDate.
 * - Pour un nouvel utilisateur sans historique, on propose un set générique tiré de
 *   SPORTS_BASE (marche, vélo, course, muscu, rando, natation).
 * - 100 % générique : personnalisé par l'usage réel de chaque utilisateur.
 */
(function () {
  'use strict';
  if (window.__fnFrequentSports) return;
  window.__fnFrequentSports = true;

  var STORE_KEY = 'foodnote_sport_freq';
  var MAX_CHIPS = 6;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) { return String(s || '').trim().toLowerCase(); }

  function loadStore() {
    try {
      var raw = (typeof safeLocalGet === 'function') ? safeLocalGet(STORE_KEY, '') : localStorage.getItem(STORE_KEY);
      return raw ? (JSON.parse(raw) || {}) : {};
    } catch (e) { return {}; }
  }
  function saveStore(obj) {
    try {
      var s = JSON.stringify(obj);
      if (typeof safeLocalSet === 'function') safeLocalSet(STORE_KEY, s); else localStorage.setItem(STORE_KEY, s);
    } catch (e) { fnSwallow('123-frequent-sports:39', e); }
  }

  // Incrémente le compteur d'une activité (appelé à la sauvegarde d'une séance).
  function bumpSportFreq(nom, kcalH, heures) {
    nom = String(nom || '').trim();
    if (!nom) return;
    kcalH = Number(kcalH) || 0;
    heures = Number(heures) || 0;
    var store = loadStore();
    var key = norm(nom);
    var g = store[key] || (store[key] = { nom: nom, count: 0, kcalH: kcalH, hours: {} });
    g.count++;
    g.nom = nom;
    if (kcalH > 0) g.kcalH = kcalH; // garde le dernier kcal/h utilisé
    if (heures > 0) {
      var hk = String(heures);
      g.hours = g.hours || {};
      g.hours[hk] = (g.hours[hk] || 0) + 1;
    }
    saveStore(store);
  }

  // Liste triée des activités fréquentes (avec durée la plus utilisée).
  function frequentList() {
    var store = loadStore();
    var arr = Object.keys(store).map(function (k) {
      var g = store[k], bestH = 0, bestC = -1;
      var hrs = g.hours || {};
      Object.keys(hrs).forEach(function (h) { if (hrs[h] > bestC) { bestC = hrs[h]; bestH = Number(h); } });
      return { nom: g.nom, kcalH: Number(g.kcalH) || 0, heures: bestH || 1, count: g.count || 0 };
    });
    arr.sort(function (a, b) { return b.count - a.count; });
    return arr.slice(0, MAX_CHIPS);
  }

  // Suggestions par défaut pour un utilisateur sans historique.
  // On lit la config RÉELLE (getSports() = sports_config perso, sinon SPORTS_BASE)
  // et on matche par mot-clé au lieu d'une égalité stricte sur le libellé : les
  // noms varient ("VTT (modéré)", "Vélo tout terrain"…), et l'égalité stricte
  // faisait tomber presque toutes les propositions (il n'en restait qu'une).
  function allSports() {
    try {
      if (typeof getSports === 'function') {
        var cfg = getSports();
        if (Array.isArray(cfg) && cfg.length) return cfg;
      }
    } catch (e) { fnSwallow('123-frequent-sports:86', e); }
    return (typeof SPORTS_BASE !== 'undefined' && Array.isArray(SPORTS_BASE)) ? SPORTS_BASE : [];
  }
  function defaultSuggestions() {
    var base = allSports();
    if (!base.length) return [];
    var wanted = [
      ['marche'], ['vtt', 'vélo', 'velo', 'cyclis'], ['course', 'running', 'jogging'],
      ['muscu', 'renfor', 'poids'], ['rando'], ['natation', 'nage']
    ];
    var out = [], used = {};
    wanted.forEach(function (keys) {
      var hit = base.find(function (s) {
        var n = norm(s.nom);
        return !used[norm(s.nom)] && keys.some(function (k) { return n.indexOf(k) !== -1; });
      });
      if (hit) { used[norm(hit.nom)] = 1; out.push({ nom: hit.nom, kcalH: Number(hit.kcalH) || 0, heures: 1, count: 0 }); }
    });
    // Complète avec les premiers sports disponibles si le thème n'a pas tout couvert.
    for (var i = 0; i < base.length && out.length < MAX_CHIPS; i++) {
      var s = base[i];
      if (s && s.nom && !used[norm(s.nom)]) { used[norm(s.nom)] = 1; out.push({ nom: s.nom, kcalH: Number(s.kcalH) || 0, heures: 1, count: 0 }); }
    }
    return out.slice(0, MAX_CHIPS);
  }

  function shortName(nom) {
    // Retire la précision entre parenthèses pour des chips compactes.
    return String(nom || '').replace(/\s*\([^)]*\)\s*/g, '').trim() || nom;
  }

  function render() {
    var host = document.getElementById('fn-sport-quick');
    if (!host) return;
    var list = frequentList();
    var isDefault = false;
    if (!list.length) { list = defaultSuggestions(); isDefault = true; }
    if (!list.length) { host.innerHTML = ''; return; }

    var label = isDefault ? 'Suggestions' : 'Activités rapides';
    var chips = list.map(function (s) {
      return '<button type="button" class="fn-ui-chip fn-freq-sport-chip" ' +
        'data-nom="' + esc(encodeURIComponent(s.nom)) + '" ' +
        'data-kcalh="' + (Number(s.kcalH) || 0) + '" ' +
        'data-heures="' + (Number(s.heures) || 1) + '" ' +
        'title="' + esc(s.nom) + ' · ' + (Number(s.kcalH) || 0) + ' kcal/h">' +
        '🏃 ' + esc(shortName(s.nom)) +
        '<small> · ' + (Number(s.heures) || 1) + 'h</small></button>';
    }).join('');

    host.innerHTML =
      '<div class="fn-freq-sport-wrap">' +
        '<div class="fn-freq-sport-label">' + esc(label) + '</div>' +
        '<div class="fn-freq-sport-chips">' + chips + '</div>' +
      '</div>';

    host.querySelectorAll('.fn-freq-sport-chip').forEach(function (b) {
      b.addEventListener('click', function () {
        var nom = decodeURIComponent(b.getAttribute('data-nom') || '');
        var kcalH = Number(b.getAttribute('data-kcalh')) || 0;
        var heures = Number(b.getAttribute('data-heures')) || 1;
        // La ligne est pré-remplie mais marquée "non confirmée" : elle ne sera
        // enregistrée que si l'utilisateur la valide en l'éditant (durée, sport…).
        if (typeof addSportRow === 'function') addSportRow(nom, kcalH, heures, 0, { unconfirmed: true });
      });
    });
  }

  // Exports
  window.bumpSportFreq = bumpSportFreq;
  window.renderFrequentSports = render;

  // Rendu initial + au passage sur la page sport (via showPage si dispo).
  function init() {
    render();
    if (typeof window.showPage === 'function' && !window.showPage.__fnFreqSportWrapped) {
      var orig = window.showPage;
      window.showPage = function (id) {
        var res = orig.apply(this, arguments);
        if (typeof id === 'string' && id.indexOf('sport') !== -1) setTimeout(render, 30);
        return res;
      };
      window.showPage.__fnFreqSportWrapped = true;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
