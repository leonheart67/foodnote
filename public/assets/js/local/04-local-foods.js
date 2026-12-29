/*
 * FoodNote — Backend LOCAL du domaine « foods » (base aliments, build autonome).
 *
 * Même principe que 03-local-entries : SQLite via FoodNoteLocalDb, et les mappers
 * reconstruisent la forme EXACTE du cache base-aliments (vue par l'UI / getBDD).
 *
 * Exposé : window.FoodNoteLocalFoods (consommé par l'adaptateur en mode 'local').
 * Ce tour-ci : backend complet, testable en isolation. La migration des call sites
 * (loadFoodsNative / saveSingleFoodNativeNow / saveBDD / deleteBDDRow) viendra après.
 */
(function () {
  'use strict';

  function DB() {
    if (!window.FoodNoteLocalDb) throw new Error('[local-foods] FoodNoteLocalDb absent');
    return window.FoodNoteLocalDb;
  }
  function num(v) { return (v === null || v === undefined || v === '') ? null : Number(v); }
  // Noms alternatifs : stockés en TEXT (JSON) dans SQLite, exposés en tableau côté cache.
  function parseAliases(v) {
    var arr = v;
    if (typeof arr === 'string') {
      var t = arr.trim();
      if (!t) return [];
      if (t.charAt(0) === '[') { try { arr = JSON.parse(t); } catch (e) { arr = t.split('|'); } }
      else arr = t.split('|');
    }
    if (!Array.isArray(arr)) return [];
    var seen = {}, out = [];
    arr.forEach(function (raw) {
      var n = String(raw == null ? '' : raw).trim();
      if (!n) return;
      var k = n.toLowerCase();
      if (seen[k]) return;
      seen[k] = 1; out.push(n);
    });
    return out;
  }

  // ---------- Mapper : ligne SQLite -> fiche aliment (forme cache/UI) ----------
  function foodRowToFood(r) {
    return {
      id: r.id, nom: r.nom || '',
      marque: r.marque || '',
      brand: r.marque || '',
      kcal100: Number(r.kcal100 || 0), prot100: Number(r.prot100 || 0),
      gluc100: Number(r.gluc100 || 0), lip100: Number(r.lip100 || 0),
      unite: r.unite || 'g',
      poidsUnite: r.poids_unite != null ? Number(r.poids_unite) : null,
      uniteLabel: r.unite_label || '',
      source: r.source || 'user',
      favorite: !!r.favorite,
      base: !!r.base,
      // Noms alternatifs : le même aliment retrouvable sous plusieurs libellés.
      aliases: parseAliases(r.aliases)
    };
  }

  // ---------- Upsert d'une fiche (réattribue un id local stable si invalide) ----------
  function upsertFood(food) {
    var id = Number(food.id);
    // id négatif/invalide = aperçu reconstruit : on attribue un id local stable (style timestamp).
    if (!Number.isFinite(id) || id <= 0) id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
    DB().run(
      "INSERT INTO foods (id,nom,marque,kcal100,prot100,gluc100,lip100,unite,poids_unite,unite_label,source,favorite,base,aliases) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) " +
      "ON CONFLICT(id) DO UPDATE SET nom=excluded.nom, marque=excluded.marque, kcal100=excluded.kcal100, prot100=excluded.prot100, " +
      "gluc100=excluded.gluc100, lip100=excluded.lip100, unite=excluded.unite, poids_unite=excluded.poids_unite, " +
      "unite_label=excluded.unite_label, source=excluded.source, favorite=excluded.favorite, base=excluded.base, " +
      "aliases=excluded.aliases",
      [
        id, food.nom || '', String(food.marque || food.brand || food.brands || '').trim(), num(food.kcal100), num(food.prot100), num(food.gluc100), num(food.lip100),
        food.unite || 'g', num(food.poidsUnite), food.uniteLabel || '', food.source || 'user',
        food.favorite ? 1 : 0, food.base ? 1 : 0,
        JSON.stringify(parseAliases(food.aliases))
      ]
    );
    return id;
  }

  // ---------- Lecture : SQLite -> cache ----------
  function loadAll() {
    return DB().init().then(function () {
      var rows = DB().all("SELECT * FROM foods ORDER BY nom ASC, COALESCE(marque,'') ASC", []);
      var list = rows.map(foodRowToFood);
      if (typeof window.foodnoteSetFoodsCache === 'function') window.foodnoteSetFoodsCache(list);
      return list;
    });
  }

  // ---------- Écriture d'une fiche -> renvoie la fiche sauvegardée (avec id) ----------
  function saveOne(food) {
    return DB().init().then(function () {
      var id = upsertFood(food);
      return DB().persist().then(function () {
        var r = DB().get("SELECT * FROM foods WHERE id=?", [id]);
        return r ? foodRowToFood(r) : null;
      });
    });
  }

  // ---------- Bulk : upsert de tout le cache (merge) -> {foods:[...]} ----------
  function saveAll() {
    return DB().init().then(function () {
      var cache = (window.getBDD && window.getBDD()) || [];
      cache.forEach(function (f) { upsertFood(f); });
      return DB().persist().then(function () {
        var rows = DB().all("SELECT * FROM foods ORDER BY nom ASC, COALESCE(marque,'') ASC", []);
        var list = rows.map(foodRowToFood);
        if (typeof window.foodnoteSetFoodsCache === 'function') window.foodnoteSetFoodsCache(list);
        return { foods: list };
      });
    });
  }

  // ---------- Suppression (par id si valide, sinon par nom) ----------
  function remove(idOrFood) {
    return DB().init().then(function () {
      var idRaw = (idOrFood && idOrFood.id != null) ? idOrFood.id : idOrFood;
      var id = Number(idRaw);
      if (Number.isFinite(id) && id > 0) {
        DB().run("DELETE FROM foods WHERE id=?", [id]);
      } else {
        var name = (idOrFood && idOrFood.nom) ? idOrFood.nom : String(idOrFood || '');
        var brand = (idOrFood && (idOrFood.marque || idOrFood.brand)) ? String(idOrFood.marque || idOrFood.brand) : '';
        DB().run("DELETE FROM foods WHERE nom=? AND COALESCE(marque,'')=?", [name, brand]);
      }
      return DB().persist();
    });
  }

  // ---------- Seed depuis le serveur (cache base-aliments courant -> SQLite) ----------
  function seedFromServer() {
    return DB().init().then(function () {
      var src = (window.getBDD && window.getBDD()) || [];
      src.forEach(function (f) { upsertFood(f); });
      return DB().persist().then(function () { return { foods: src.length }; });
    });
  }

  window.FoodNoteLocalFoods = {
    getAll: function () { return (window.getBDD && window.getBDD()) || []; },
    loadAll: loadAll,
    saveOne: saveOne,
    saveAll: saveAll,
    remove: remove,
    seedFromServer: seedFromServer,
    _foodRowToFood: foodRowToFood,
    _upsertFood: upsertFood
  };
})();
