/*
 * FoodNote — Couche d'accès aux données (storage adapter).
 *
 * Rôle : frontière UNIQUE entre l'interface et le stockage. Tout le reste de
 *        l'app passe (à terme) par FoodNoteStorage au lieu d'appeler /api/ en direct.
 *
 * Deux implémentations (« backends ») derrière la même interface :
 *   - 'server' : instance hébergée actuelle. Délègue aux fonctions existantes
 *                (getEntries, postEntryNative, …). COMPORTEMENT INCHANGÉ.
 *   - 'local'  : APK autonome, SQLite sur l'appareil. À implémenter pour le
 *                build « amis » (zéro serveur).
 *
 * Sélection au build via window.FOODNOTE_STORAGE_BACKEND (défaut : 'server').
 *
 * --- ÉTAPE 1 : domaine « entries » uniquement ---
 * Les autres domaines (foods, recipes, profile, settings, unit-weights, phases)
 * viendront se brancher ici de la même façon, un par un, testés à chaque fois.
 *
 * Contrat « entries » :
 *   getAll()            -> Array            (synchrone, cache mémoire, ordre décroissant)
 *   loadSummary()       -> Promise<void>    (boot rapide : résumé, details=0)
 *   loadFull(force)     -> Promise<void>    (détails complets : details=1)
 *   save(entry, opts)   -> Promise<Entry>   (upsert ; retourne l'entrée sauvegardée normalisée)
 *   remove(id)          -> Promise<void>    (suppression d'un jour)
 *   saveWeight(v)       -> Promise<Entry>   (pesée du jour, sans écraser le reste)
 */
(function () {
  'use strict';

  var BACKEND =
    (typeof window !== 'undefined' && window.FOODNOTE_STORAGE_BACKEND) || 'server';

  // Résolution PARESSEUSE : on récupère la fonction globale au moment de l'appel,
  // pas au chargement. Donc l'ordre des <script> n'a aucune importance.
  function g(name) {
    var fn = (typeof window !== 'undefined') ? window[name] : undefined;
    if (typeof fn !== 'function') {
      throw new Error('[storage:server] fonction « ' + name + ' » indisponible');
    }
    return fn;
  }

  // ---- Backend SERVEUR : pass-through fidèle vers l'existant ----
  // Aucune logique ajoutée : on relaie tel quel, le comportement actuel est préservé.
  var serverEntries = {
    getAll:      function ()            { return g('getEntries')(); },
    loadSummary: function ()            { return g('loadEntriesNative')(); },
    loadFull:    function (force)       { return g('loadEntriesFullNative')(!!force); },
    save:        function (entry, opts) { return g('postEntryNative')(entry, opts || {}); },
    remove:      function (id)          { return g('deleteEntryNative')(id); },
    saveWeight:  function (v)           { return g('foodnoteSaveWeightInline')(v); },
    // --- lignes d'aliments (API granulaire : chemin chaud sur ajout/édition) ---
    saveFood:          function (date, food, opts) { return g('postEntryFoodNative')(date, food, opts || {}); },
    updateFood:        function (id, food, opts)   { return g('patchEntryFoodNative')(id, food, opts || {}); },
    removeFood:        function (id)               { return g('deleteEntryFoodNative')(id); },
    removeFoodByUid:   function (date, uid)        { return g('deleteEntryFoodNativeByLineUid')(date, uid); },
    removeFoodByMatch: function (date, match)      { return g('deleteEntryFoodNativeByMatch')(date, match); }
  };

  // ---- Domaine FOODS (base aliments) : backend serveur (pass-through) ----
  var serverFoods = {
    getAll:  function ()     { return g('getBDD')(); },
    loadAll: function ()     { return g('loadFoodsNative')(); },
    saveAll: function ()     { return g('saveFoodsNativeNow')(); },
    saveOne: function (food) { return g('saveSingleFoodNativeNow')(food); }
  };

  // ---- Domaine RECIPES : backend serveur (délègue à l'API exposée par 92) ----
  function recipesApi() {
    var a = window.FoodNoteRecipesApi;
    if (!a) throw new Error('[storage:server] FoodNoteRecipesApi indisponible');
    return a;
  }
  var serverRecipes = {
    loadAll: function ()   { return recipesApi().loadAll(); },
    saveOne: function (p)  { return recipesApi().saveOne(p); },
    remove:  function (id) { return recipesApi().remove(id); },
    search:  function (q)  { return recipesApi().search(q); }
  };

  // ---- Domaines CONFIG (settings / profile / phases) : backend serveur ----
  var serverSettings = {
    get:    function (key)      { return g('loadSettingRemote')(key); },
    set:    function (key, val) { return g('saveSettingRemote')(key, val); },
    getAll: function ()         { return fetch('/api/settings').then(function (r) { return r.json(); }); }
  };
  var serverProfile = {
    get:  function ()  { return fetch('/api/profile').then(function (r) { return r.json(); }); },
    save: function (p) { return fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p && p.profile ? p : { profile: p }) }).then(function (r) { return r.json(); }); }
  };
  var serverPhases = {
    get:  function ()   { return fetch('/api/phases').then(function (r) { return r.json(); }); },
    save: function (ph) { return fetch('/api/phases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phases: Array.isArray(ph) ? ph : (ph && ph.phases) || [] }) }).then(function (r) { return r.json(); }); }
  };

  // ---- Domaine CIQUAL (base de référence) : backend serveur ----
  var serverCiqual = {
    search: function (q, limit) { return fetch('/api/ciqual/search?q=' + encodeURIComponent(q || '') + '&limit=' + (Number(limit) || 20)).then(function (r) { return r.json(); }); },
    count:  function () { return fetch('/api/ciqual/status').then(function (r) { return r.json(); }).then(function (d) { return (d && d.count) || 0; }); },
    ensureLoaded: function () { return Promise.resolve({ count: -1, loaded: false }); } // côté serveur : rien à charger
  };

  // ---- Domaine OFF (OpenFoodFacts) : backend serveur ----
  var serverOff = {
    search:  function (q)    { return fetch('/api/off/search?q=' + encodeURIComponent(q || '')).then(function (r) { return r.json(); }); },
    barcode: function (code) { return fetch('/api/off/barcode/' + encodeURIComponent(code)).then(function (r) { return r.json(); }); }
  };

  // ---- Backend LOCAL : SQLite sur l'appareil (build autonome) — à implémenter ----
  function notImpl(method) {
    return function () {
      throw new Error(
        '[storage:local] entries.' + method + ' non implémenté (build autonome à venir)'
      );
    };
  }
  // Délégation paresseuse vers FoodNoteLocalEntries (fichier 03), comme le backend
  // serveur délègue aux globals. Une méthode non encore fournie lève notImpl.
  function localCall(method) {
    return function () {
      var impl = window.FoodNoteLocalEntries;
      if (impl && typeof impl[method] === 'function') return impl[method].apply(impl, arguments);
      return notImpl(method).apply(null, arguments);
    };
  }
  var localEntries = {
    // getAll lit le cache mémoire (rempli par loadFull local) : identique au serveur.
    getAll:      function () { return g('getEntries')(); },
    loadSummary: localCall('loadSummary'),
    loadFull:    localCall('loadFull'),
    save:        localCall('save'),
    remove:      localCall('remove'),
    saveWeight:  function (v) { return g('foodnoteSaveWeightInline')(v); }, // orchestrateur partagé (persiste via .save)
    saveFood:          localCall('saveFood'),
    updateFood:        localCall('updateFood'),
    removeFood:        localCall('removeFood'),
    removeFoodByUid:   localCall('removeFoodByUid'),
    removeFoodByMatch: localCall('removeFoodByMatch')
  };

  // Délégation locale pour le domaine foods (vers FoodNoteLocalFoods, fichier 04).
  function localFoodCall(method) {
    return function () {
      var impl = window.FoodNoteLocalFoods;
      if (impl && typeof impl[method] === 'function') return impl[method].apply(impl, arguments);
      throw new Error('[storage:local] foods.' + method + ' non implémenté');
    };
  }
  var localFoods = {
    getAll:  function () { return g('getBDD')(); }, // lit le cache (rempli par loadAll local)
    loadAll: localFoodCall('loadAll'),
    saveAll: localFoodCall('saveAll'),
    saveOne: localFoodCall('saveOne')
  };

  // Délégation locale pour le domaine recipes (vers FoodNoteLocalRecipes, fichier 05).
  function localRecipeCall(method) {
    return function () {
      var impl = window.FoodNoteLocalRecipes;
      if (impl && typeof impl[method] === 'function') return impl[method].apply(impl, arguments);
      throw new Error('[storage:local] recipes.' + method + ' non implémenté');
    };
  }
  var localRecipes = {
    loadAll: localRecipeCall('loadAll'),
    saveOne: localRecipeCall('saveOne'),
    remove:  localRecipeCall('remove'),
    search:  localRecipeCall('search')
  };

  // Config locale (vers FoodNoteLocalConfig, fichier 06).
  function localConfig() {
    var c = window.FoodNoteLocalConfig;
    if (!c) throw new Error('[storage:local] FoodNoteLocalConfig absent');
    return c;
  }
  var localSettings = {
    get:    function (key)      { return localConfig().settings.get(key); },
    set:    function (key, val) { return localConfig().settings.set(key, val); },
    getAll: function ()         { return localConfig().settings.getAll(); }
  };
  var localProfile = {
    get:  function ()  { return localConfig().profile.get(); },
    save: function (p) { return localConfig().profile.save(p); }
  };
  var localPhases = {
    get:  function ()   { return localConfig().phases.get(); },
    save: function (ph) { return localConfig().phases.save(ph); }
  };

  function localCiqualImpl() {
    var c = window.FoodNoteLocalCiqual;
    if (!c) throw new Error('[storage:local] FoodNoteLocalCiqual absent');
    return c;
  }
  var localCiqual = {
    search:       function (q, limit) { return localCiqualImpl().search(q, limit); },
    count:        function ()         { return localCiqualImpl().count(); },
    ensureLoaded: function ()         { return localCiqualImpl().ensureLoaded(); }
  };

  function localOffImpl() {
    var o = window.FoodNoteLocalOff;
    if (!o) throw new Error('[storage:local] FoodNoteLocalOff absent');
    return o;
  }
  var localOff = {
    search:  function (q)    { return localOffImpl().search(q); },
    barcode: function (code) { return localOffImpl().barcode(code); }
  };

  var backends = {
    server: { entries: serverEntries, foods: serverFoods, recipes: serverRecipes, settings: serverSettings, profile: serverProfile, phases: serverPhases, ciqual: serverCiqual, off: serverOff },
    local:  { entries: localEntries, foods: localFoods, recipes: localRecipes, settings: localSettings, profile: localProfile, phases: localPhases, ciqual: localCiqual, off: localOff }
  };
  var active = backends[BACKEND] || backends.server;

  function bindDomains(self, name) {
    var b = backends[name];
    self.entries = b.entries; self.foods = b.foods; self.recipes = b.recipes;
    self.settings = b.settings; self.profile = b.profile; self.phases = b.phases; self.ciqual = b.ciqual; self.off = b.off;
  }

  window.FoodNoteStorage = {
    backend: BACKEND,
    entries: active.entries, foods: active.foods, recipes: active.recipes,
    settings: active.settings, profile: active.profile, phases: active.phases, ciqual: active.ciqual, off: active.off,
    // Bascule runtime (test/debug) : FoodNoteStorage.use('local') puis loadFull().
    use: function (name) {
      if (!backends[name]) throw new Error('[storage] backend inconnu : ' + name);
      this.backend = name;
      bindDomains(this, name);
      return this.backend;
    }
  };
})();
