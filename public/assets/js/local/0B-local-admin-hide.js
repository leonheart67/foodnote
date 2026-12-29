/*
 * FoodNote — masquage des outils admin serveur en build local (pote autonome).
 * Rôle : en mode storage 'local' uniquement, masquer les cartes/boutons qui n'ont pas
 *   de serveur derrière (import CIQUAL/OFF, MQTT/Home Assistant, sauvegardes SQLite serveur,
 *   auto-backup, export/import JSON, zone de réinitialisation), pour éviter des boutons morts.
 * Ne doit pas gérer : le mode serveur (rien n'est touché), ni la logique métier.
 * En mode serveur, ce module ne fait STRICTEMENT rien.
 */
(function () {
  'use strict';

  function isLocalBuild() {
    var be = (window.FoodNoteStorage && window.FoodNoteStorage.backend) || window.FOODNOTE_STORAGE_BACKEND;
    return be === 'local';
  }

  // Cartes entières masquées (dépendent d'un endpoint serveur indisponible en autonome).
  var HIDE_CARD_IDS = [
    'ciqual-card',          // import CIQUAL (base déjà embarquée)
    'off-card',             // mise à jour OpenFoodFacts (recherche live + cache local)
    'fn-mqtt-card',         // Home Assistant & MQTT
    'data-backup-card',     // download/restore foodnote.db serveur
    'data-auto-backup-card',// auto backup journalier serveur
    'data-diagnostic-card', // diagnostic + reconstruction serveur
    'data-json-card',       // export JSON serveur
    'data-export-card',     // export avancé serveur
    'data-import-card'      // restauration JSON serveur
  ];

  // Boutons isolés à masquer dans des cartes par ailleurs conservées.
  var HIDE_BUTTON_SELECTORS = [
    'button[onclick*="checkSQLiteBackup"]' // « Vérifier sauvegarde SQLite » (serveur)
  ];

  function apply() {
    if (!isLocalBuild()) return;
    if (document.body) document.body.classList.add('foodnote-local-build');

    HIDE_CARD_IDS.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });

    // Zone sensible (réinitialisations) : les actions passent par le serveur -> masquée en local.
    Array.prototype.forEach.call(document.querySelectorAll('.danger-zone'), function (el) {
      el.style.display = 'none';
    });

    HIDE_BUTTON_SELECTORS.forEach(function (sel) {
      Array.prototype.forEach.call(document.querySelectorAll(sel), function (b) {
        b.style.display = 'none';
      });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply, { once: true });
  else apply();
  // Le contenu différé peut (re)créer des éléments : on réapplique après son chargement.
  window.addEventListener('foodnote:deferred-ready', apply);
})();
