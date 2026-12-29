/*
 * FoodNote — Backend LOCAL CIQUAL (base nutritionnelle de référence, build autonome).
 *
 * Données embarquées dans l'APK (asset JSON, ~0,7 Mo) puis importées UNE FOIS dans
 * la table SQLite locale. Aucun téléchargement à l'exécution. Recherche 100 % offline.
 *
 * Forme d'une ligne (confirmée) : nom, groupe, kcal100, prot100, gluc100, lip100, fibres100, sel100.
 * Contrat search() identique au serveur : { products: [...], source }.
 *
 * Exposé : window.FoodNoteLocalCiqual.
 */
(function () {
  'use strict';

  var ASSET_URL = 'assets/data/ciqual.json';

  function DB() {
    if (!window.FoodNoteLocalDb) throw new Error('[local-ciqual] FoodNoteLocalDb absent');
    return window.FoodNoteLocalDb;
  }
  function num(v) { return (v === null || v === undefined || v === '') ? null : Number(v); }

  function count() {
    return DB().init().then(function () {
      var r = DB().get("SELECT COUNT(*) AS n FROM ciqual", []);
      return r ? Number(r.n) : 0;
    });
  }

  // Import en masse (remplace tout le contenu). list = tableau de lignes CIQUAL.
  function importData(list) {
    return DB().init().then(function () {
      DB().run("DELETE FROM ciqual", []);
      (list || []).forEach(function (it) {
        DB().run(
          "INSERT OR REPLACE INTO ciqual (code,nom,groupe,kcal100,prot100,gluc100,lip100,fibres100,sel100) VALUES (?,?,?,?,?,?,?,?,?)",
          [String(it.code || ''), it.nom || '', it.groupe || '', num(it.kcal100), num(it.prot100), num(it.gluc100), num(it.lip100), num(it.fibres100), num(it.sel100)]
        );
      });
      return DB().persist().then(function () { return { count: (list || []).length }; });
    });
  }

  // Charge l'asset JSON embarqué et l'importe.
  function loadAsset(url) {
    url = url || ASSET_URL;
    return DB().init().then(function () {
      return fetch(url)
        .then(function (r) { if (!r.ok) throw new Error('asset CIQUAL introuvable : ' + url); return r.json(); })
        .then(function (d) {
          var list = Array.isArray(d) ? d : (d.products || d.data || d.ciqual || []);
          return importData(list);
        });
    });
  }

  // Garantit que la base est peuplée : importe l'asset seulement si la table est vide.
  function ensureLoaded(url) {
    return count().then(function (n) {
      if (n > 0) return { count: n, loaded: false };
      return loadAsset(url).then(function (r) { return { count: r.count, loaded: true }; });
    });
  }

  // Recherche locale. Pertinence simple : noms les plus courts d'abord.
  function search(q, limit) {
    return DB().init().then(function () {
      var lim = Math.max(1, Math.min(50, Number(limit) || 20));
      var like = '%' + String(q || '').toLowerCase() + '%';
      var rows = DB().all(
        "SELECT nom,groupe,kcal100,prot100,gluc100,lip100,fibres100,sel100 FROM ciqual " +
        "WHERE LOWER(nom) LIKE ? ORDER BY LENGTH(nom) ASC LIMIT ?",
        [like, lim]
      );
      return { products: rows, source: 'local-sqlite' };
    });
  }

  window.FoodNoteLocalCiqual = {
    count: count,
    importData: importData,
    loadAsset: loadAsset,
    ensureLoaded: ensureLoaded,
    search: search
  };
})();
