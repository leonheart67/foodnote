/*
 * FoodNote — amorçage des bases locales au démarrage (build autonome uniquement).
 * Rôle : en mode storage 'local', importer une fois la base CIQUAL embarquée dans la
 *   base sql.js si elle est encore vide (sinon recherche CIQUAL = 0 résultat).
 *   L'adaptateur expose FoodNoteStorage.ciqual.ensureLoaded() mais rien ne l'appelait au boot.
 * Ne doit pas gérer : le mode serveur (no-op total), la logique de recherche, l'UI.
 * En mode serveur, ce module ne fait STRICTEMENT rien.
 */
(function () {
  'use strict';

  function isLocalBuild() {
    var be = (window.FoodNoteStorage && window.FoodNoteStorage.backend) || window.FOODNOTE_STORAGE_BACKEND;
    return be === 'local';
  }

  var tries = 0;
  function seed() {
    if (!isLocalBuild()) return;
    var S = window.FoodNoteStorage;
    // L'adaptateur / les modules locaux peuvent ne pas être prêts au tout premier tick.
    if (!(S && S.ciqual && typeof S.ciqual.ensureLoaded === 'function') || !window.FoodNoteLocalCiqual) {
      if (tries++ < 40) return void setTimeout(seed, 250);
      console.warn('[FoodNote local] amorçage CIQUAL abandonné : adaptateur indisponible.');
      return;
    }
    Promise.resolve(S.ciqual.ensureLoaded())
      .then(function (r) {
        if (r && r.loaded) console.info('[FoodNote local] CIQUAL importé au boot :', r.count, 'aliments.');
      })
      .catch(function (e) {
        console.warn('[FoodNote local] amorçage CIQUAL échec :', e && e.message);
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', seed, { once: true });
  else seed();
})();
