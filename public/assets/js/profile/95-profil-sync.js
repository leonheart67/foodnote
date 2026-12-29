/*
 * FoodNote — synchro du profil depuis le serveur (source de vérité).
 *
 * Aligne le profil local sur le serveur (mode serveur uniquement ; no-op en local).
 *
 * CAUSE RÉELLE de l'écart de badge "restant" identifiée :
 * la cible affichée est ADAPTATIVE (getProfilAutoTargets / calcCiblesAuto), pas
 * cibleKcal. Or getProfilAutoTargets lit EN PRIORITÉ les champs DOM du formulaire
 * config (cfg-objectif, cfg-poids, cfg-taille, cfg-age, cfg-activite). Quand le DOM
 * est désynchronisé du profil (ex. cfg-objectif='perte' alors que profil='recomp'),
 * la cible est calculée avec le mauvais facteur de phase → badge faux.
 *
 * Correctif : après sync, on réaligne les champs DOM cfg-* sur le profil serveur,
 * PUIS on re-render. Ainsi le calcul adaptatif lit la bonne phase/les bonnes valeurs.
 */
(function () {
  'use strict';

  function isLocalBuild() {
    var be = (window.FoodNoteStorage && window.FoodNoteStorage.backend) || window.FOODNOTE_STORAGE_BACKEND;
    return be === 'local';
  }

  function headers() {
    if (typeof window.apiUserHeaders === 'function') {
      try { return window.apiUserHeaders({ 'Accept': 'application/json' }); } catch (e) { fnSwallow('95-profil-sync:26', e); }
    }
    return { 'Accept': 'application/json' };
  }

  function callIf(name) {
    try { var f = window[name]; if (typeof f === 'function') { f(); return true; } } catch (e) { fnSwallow('95-profil-sync:32', e); }
    return false;
  }

  // Aligne un champ DOM sur la valeur profil, seulement si la valeur diffère,
  // et déclenche un 'change' pour que l'app recalcule ce qui en dépend.
  function setField(id, value) {
    if (value === undefined || value === null || String(value).trim() === '') return;
    var el = document.getElementById(id);
    if (!el) return;
    if (String(el.value) === String(value)) return;
    el.value = value;
    try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) { fnSwallow('95-profil-sync:44', e); }
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { fnSwallow('95-profil-sync:45', e); }
  }

  function syncDomFromProfile(p) {
    if (!p || typeof p !== 'object') return;
    // L'objectif est le champ critique : il pilote le facteur de phase de la cible adaptative.
    setField('cfg-objectif', p.objectif || p.phase);
    setField('cfg-poids', p.poidsRef != null ? p.poidsRef : p.poids);
    setField('cfg-taille', p.taille != null ? p.taille : p.height);
    setField('cfg-age', p.age);
    setField('cfg-sexe', p.sexe || p.gender);
    setField('cfg-activite', p.activite != null ? p.activite : p.activityFactor);
  }

  function rerender() {
    callIf('renderObjectif');
    callIf('renderObjectifShell');
    callIf('renderObjectifMethod');
    callIf('updateProfilSummary');
    callIf('renderJournalDayCarousel');
    callIf('renderJournalDashboardBadges');
    callIf('foodnoteRefreshJournalDerivedUI');
    // NOTE: on n'appelle PAS __fnAdaptRender ici. Son render applique un palier
    // (applyTargets) au passage, donc le rappeler répétitivement pouvait figer
    // une cible sur un état partiel. La carte adaptative se rend d'elle-même.
    try { document.dispatchEvent(new CustomEvent('foodnote:profil-synced')); } catch (e) { fnSwallow('95-profil-sync:70', e); }
  }

  var _inFlight = false;

  function syncProfil() {
    if (isLocalBuild()) return;
    if (typeof fetch !== 'function') return;
    if (_inFlight) return;
    _inFlight = true;
    fetch('/api/profile', { headers: headers() })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        var serverProfile = d && d.profile;
        if (!d || d.exists === false || !serverProfile || typeof serverProfile !== 'object') return;
        if ('_profileMissingServer' in serverProfile) { try { delete serverProfile._profileMissingServer; } catch (e) { fnSwallow('95-profil-sync:85', e); } }
        if (typeof window.saveProfil === 'function') {
          window.saveProfil(serverProfile, { localOnly: true });
        } else {
          try { localStorage.setItem('foodnote_profil', JSON.stringify(serverProfile)); } catch (e) { fnSwallow('95-profil-sync:89', e); }
        }
        // 1) réaligne le DOM config sur le profil serveur (corrige cfg-objectif désynchronisé)
        syncDomFromProfile(serverProfile);
        // 2) re-render (la cible adaptative lira la bonne phase)
        rerender();
        // 3) filet : certains champs DOM ne sont montés qu'un peu après le boot
        setTimeout(function () { syncDomFromProfile(serverProfile); rerender(); }, 500);
        try { console.info('[FoodNote] profil synchronisé + DOM aligné (objectif=' + (serverProfile.objectif || serverProfile.phase) + ').'); } catch (e) { fnSwallow('95-profil-sync:97', e); }
      })
      .catch(function (e) {
        try { console.warn('[FoodNote] synchro profil indisponible :', e && e.message); } catch (e2) { fnSwallow('95-profil-sync:100', e2); }
      })
      .then(function () { _inFlight = false; });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncProfil, { once: true });
  } else {
    syncProfil();
  }
  window.addEventListener('load', function () { syncProfil(); setTimeout(syncProfil, 800); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') syncProfil();
  });
  window.addEventListener('pageshow', syncProfil);
  window.addEventListener('focus', syncProfil);
  document.addEventListener('resume', syncProfil, false);

  window.FoodNoteProfilSync = { sync: syncProfil };
})();
