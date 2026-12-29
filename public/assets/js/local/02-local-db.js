/*
 * FoodNote — Driver de base SQLite locale (build autonome).
 *
 * Rôle : couche fine au-dessus du moteur SQLite. AUCUNE logique métier ici
 *        (pas de mapping d'entrées) — uniquement init, schéma, persistance,
 *        et les primitives run / all / get.
 *
 * Moteur web : sql.js (SQLite compilé en WASM), persisté dans IndexedDB.
 * Plus tard (Capacitor natif) : on remplace UNIQUEMENT ce fichier par un driver
 *        @capacitor-community/sqlite exposant la même interface. Le backend
 *        « entries » (SQL + mappers) ne changera pas.
 *
 * Interface exposée : window.FoodNoteLocalDb
 *   init()            -> Promise<void>   (idempotent : ouvre la base + applique le schéma)
 *   run(sql, params)  -> void            (INSERT/UPDATE/DELETE ; marque la base à persister)
 *   all(sql, params)  -> Array<Object>   (lignes)
 *   get(sql, params)  -> Object | null   (1re ligne)
 *   persist()         -> Promise<void>   (écrit le blob dans IndexedDB)
 *   exportBlob()      -> Uint8Array      (dump brut, pour sauvegarde/seed)
 *   importBlob(bytes) -> Promise<void>   (remplace la base par un dump)
 *   reset()           -> Promise<void>   (vide la base et le stockage)
 */
(function () {
  'use strict';

  var SQLJS_DIR = 'assets/vendor/sqljs/';
  var IDB_NAME = 'foodnote-localdb';
  var IDB_STORE = 'kv';
  var IDB_KEY = 'sqlite-blob';

  var SCHEMA = [
    "CREATE TABLE IF NOT EXISTS entries (" +
      "id INTEGER PRIMARY KEY, date TEXT NOT NULL UNIQUE, poids REAL, energie REAL," +
      "faim REAL, notes TEXT, extras TEXT, question TEXT, macros TEXT, dep_sport REAL DEFAULT 0," +
      "net_kcal INTEGER, created_at TEXT, updated_at TEXT, revision INTEGER DEFAULT 0," +
      "write_id TEXT, client_id TEXT, daily_checklist TEXT, daily_review TEXT)",
    "CREATE TABLE IF NOT EXISTS entry_foods (" +
      "id INTEGER PRIMARY KEY, entry_date TEXT NOT NULL, line_uid TEXT, nom TEXT, marque TEXT DEFAULT '', qty REAL," +
      "unite TEXT DEFAULT 'g', poids_unite REAL, unite_label TEXT, kcal REAL, prot REAL," +
      "gluc REAL, lip REAL, meal TEXT, source TEXT, source_detail TEXT, quantity_estimated INTEGER," +
      "saved_to_base INTEGER DEFAULT 0, modified_at TEXT, modified_summary TEXT, modified_scope TEXT," +
      "created_at TEXT)",
    "CREATE INDEX IF NOT EXISTS idx_entry_foods_date ON entry_foods(entry_date)",
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_entry_foods_uid ON entry_foods(entry_date, line_uid)",
    "CREATE TABLE IF NOT EXISTS entry_sports (" +
      "id INTEGER PRIMARY KEY, entry_date TEXT NOT NULL, nom TEXT, heures REAL, kcal_h REAL, total REAL)",
    "CREATE INDEX IF NOT EXISTS idx_entry_sports_date ON entry_sports(entry_date)",
    "CREATE TABLE IF NOT EXISTS foods (" +
      "id INTEGER PRIMARY KEY, nom TEXT NOT NULL, marque TEXT DEFAULT '', kcal100 REAL, prot100 REAL, gluc100 REAL, lip100 REAL," +
      "unite TEXT DEFAULT 'g', poids_unite REAL, unite_label TEXT, source TEXT, favorite INTEGER DEFAULT 0, base INTEGER DEFAULT 0, aliases TEXT DEFAULT '')",
    "CREATE INDEX IF NOT EXISTS idx_foods_nom ON foods(nom)",
    "CREATE TABLE IF NOT EXISTS recipes (" +
      "id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT, notes TEXT, portions REAL DEFAULT 1," +
      "total_weight REAL, photo_data TEXT, source TEXT, creation_source TEXT, is_ai_estimated INTEGER DEFAULT 0," +
      "raw_scan_text TEXT, ai_estimation_json TEXT, kcal_total REAL, prot_total REAL, gluc_total REAL, lip_total REAL," +
      "ingredients TEXT, nutrition_override TEXT, variants_json TEXT DEFAULT '[]', default_variant_id TEXT DEFAULT 'base', created_at TEXT, updated_at TEXT)",
    "CREATE INDEX IF NOT EXISTS idx_recipes_name ON recipes(name)",
    "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT)",
    "CREATE TABLE IF NOT EXISTS ciqual (" +
      "code TEXT PRIMARY KEY, nom TEXT NOT NULL, groupe TEXT," +
      "kcal100 REAL, prot100 REAL, gluc100 REAL, lip100 REAL, fibres100 REAL, sel100 REAL)",
    "CREATE INDEX IF NOT EXISTS idx_ciqual_nom ON ciqual(nom)",
    "CREATE TABLE IF NOT EXISTS off_products (" +
      "code TEXT PRIMARY KEY, nom TEXT, brands TEXT," +
      "kcal100 REAL, prot100 REAL, gluc100 REAL, lip100 REAL, fibres100 REAL, sel100 REAL, updated_at TEXT)"
  ];

  var SQL = null;     // module sql.js
  var db = null;      // instance Database
  var initPromise = null;
  var persistTimer = null;

  // ---- IndexedDB minimal (clé/valeur) ----
  function idbOpen() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = function () {
        req.result.createObjectStore(IDB_STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idbGet(key) {
    return idbOpen().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction(IDB_STORE, 'readonly');
        var rq = tx.objectStore(IDB_STORE).get(key);
        rq.onsuccess = function () { resolve(rq.result || null); };
        rq.onerror = function () { reject(rq.error); };
      });
    });
  }
  function idbSet(key, val) {
    return idbOpen().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function idbDel(key) {
    return idbOpen().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  function applySchema() {
    SCHEMA.forEach(function (ddl) { db.run(ddl); });
    // Migration douce : colonnes ajoutées après coup sur foods (bases existantes).
    try {
      var info = db.exec("PRAGMA table_info(foods)");
      var names = (info[0] && info[0].values ? info[0].values.map(function (r) { return r[1]; }) : []);
      // Marque optionnelle + aliases : les anciennes bases restent compatibles.
      if (names.indexOf('marque') === -1) db.run("ALTER TABLE foods ADD COLUMN marque TEXT DEFAULT ''");
      if (names.indexOf('aliases') === -1) db.run("ALTER TABLE foods ADD COLUMN aliases TEXT DEFAULT ''");
    } catch (e) { fnSwallow('02-local-db:124', e); }
    try {
      var entryInfo = db.exec("PRAGMA table_info(entry_foods)");
      var entryNames = (entryInfo[0] && entryInfo[0].values ? entryInfo[0].values.map(function (r) { return r[1]; }) : []);
      if (entryNames.indexOf('marque') === -1) db.run("ALTER TABLE entry_foods ADD COLUMN marque TEXT DEFAULT ''");
    } catch (e) { fnSwallow('02-local-db:129', e); }
    // Recettes : la recette historique reste la variante « Classique » ; les variantes
    // supplémentaires sont stockées comme un tableau JSON validé par le domaine recipes.
    // Cette migration est additive : aucune recette existante n'est réécrite.
    try {
      var recipeInfo = db.exec("PRAGMA table_info(recipes)");
      var recipeNames = (recipeInfo[0] && recipeInfo[0].values ? recipeInfo[0].values.map(function (r) { return r[1]; }) : []);
      if (recipeNames.indexOf('nutrition_override') === -1) db.run("ALTER TABLE recipes ADD COLUMN nutrition_override TEXT");
      if (recipeNames.indexOf('variants_json') === -1) db.run("ALTER TABLE recipes ADD COLUMN variants_json TEXT DEFAULT '[]'");
      if (recipeNames.indexOf('default_variant_id') === -1) db.run("ALTER TABLE recipes ADD COLUMN default_variant_id TEXT DEFAULT 'base'");
    } catch (e) { fnSwallow('02-local-db:139', e); }
  }

  // Charge sql-wasm.js à la demande : le build serveur ne télécharge rien tant
  // que init() n'est pas appelé (le .wasm, lui, n'arrive qu'au premier initSqlJs).
  function loadSqlJsScript() {
    if (typeof initSqlJs === 'function') return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = SQLJS_DIR + 'sql-wasm.js';
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('[local-db] échec chargement sql-wasm.js')); };
      document.head.appendChild(s);
    });
  }

  function doInit() {
    return loadSqlJsScript()
      .then(function () {
        return initSqlJs({ locateFile: function (f) { return SQLJS_DIR + f; } });
      })
      .then(function (mod) {
        SQL = mod;
        return idbGet(IDB_KEY).catch(function () { return null; });
      })
      .then(function (blob) {
        db = blob ? new SQL.Database(new Uint8Array(blob)) : new SQL.Database();
        applySchema();
      });
  }

  function ensureDb() {
    if (!db) throw new Error('[local-db] base non initialisée : appeler init() d’abord');
  }

  function persist() {
    ensureDb();
    var bytes = db.export();
    // IndexedDB accepte un ArrayBuffer ; on stocke le buffer sous-jacent.
    return idbSet(IDB_KEY, bytes.buffer);
  }
  function schedulePersist() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(function () {
      persist().catch(function (e) { console.warn('[local-db] persistance différée échouée', e); });
    }, 400);
  }

  window.FoodNoteLocalDb = {
    init: function () {
      if (!initPromise) initPromise = doInit();
      return initPromise;
    },
    run: function (sql, params) {
      ensureDb();
      db.run(sql, params || []);
      schedulePersist();
    },
    all: function (sql, params) {
      ensureDb();
      var stmt = db.prepare(sql);
      try {
        if (params && params.length) stmt.bind(params);
        var rows = [];
        while (stmt.step()) rows.push(stmt.getAsObject());
        return rows;
      } finally {
        stmt.free();
      }
    },
    get: function (sql, params) {
      var rows = this.all(sql, params);
      return rows.length ? rows[0] : null;
    },
    persist: persist,
    exportBlob: function () { ensureDb(); return db.export(); },
    importBlob: function (bytes) {
      if (db) { try { db.close(); } catch (e) { fnSwallow('02-local-db:217', e); } }
      db = new SQL.Database(new Uint8Array(bytes));
      applySchema();
      return persist();
    },
    reset: function () {
      if (db) { try { db.close(); } catch (e) { fnSwallow('02-local-db:223', e); } }
      db = SQL ? new SQL.Database() : null;
      if (db) applySchema();
      return idbDel(IDB_KEY);
    }
  };
})();
