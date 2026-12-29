/*
 * FoodNote — Backend LOCAL du domaine « entries » (build autonome, SQLite).
 *
 * Fournit window.FoodNoteLocalEntries, vers lequel l'adaptateur délègue quand
 * le backend actif est 'local'. S'appuie sur FoodNoteLocalDb (driver).
 *
 * Principe : la base ne stocke que le canonique ; les mappers reconstruisent la
 * forme EXACTE que voit l'UI (mêmes champs/alias que normalizeServerEntry), pour
 * qu'une journée locale soit indistinguable d'une journée serveur.
 *
 * Ce tour-ci : LECTURE (loadFull / loadSummary) + SEED depuis le serveur.
 * Les écritures (save / saveFood / …) viendront ensuite, une par une.
 */
(function () {
  'use strict';

  var DB = function () { return window.FoodNoteLocalDb; };

  function parseJson(v, fallback) {
    if (v == null || v === '') return fallback;
    try { return JSON.parse(v); } catch (e) { return fallback; }
  }
  function num(v) { return (v == null || v === '') ? null : Number(v); }

  // ---------- Mappers : ligne SQLite -> forme canonique (vue par l'UI) ----------
  function foodRowToAliment(fr) {
    var q = num(fr.qty);
    var pu = num(fr.poids_unite);
    return {
      id: fr.id,
      line_uid: fr.line_uid || null,
      nom: fr.nom || '',
      marque: fr.marque || '',
      brand: fr.marque || '',
      qty: q == null ? 0 : q,
      unite: fr.unite || 'g',
      poidsUnite: pu,
      uniteLabel: fr.unite_label || '',
      kcal: Number(fr.kcal || 0), prot: Number(fr.prot || 0),
      gluc: Number(fr.gluc || 0), lip: Number(fr.lip || 0),
      meal: fr.meal || 'none',
      created_at: fr.created_at || null,
      source: fr.source || 'user',
      source_detail: fr.source_detail || null,
      quantity_estimated: fr.quantity_estimated == null ? null : fr.quantity_estimated,
      saved_to_base: fr.saved_to_base ? 1 : 0,
      modified_at: fr.modified_at || null,
      modified_summary: fr.modified_summary || null,
      modified_scope: fr.modified_scope || null,
      entryFoodId: fr.id,
      entry_food_id: fr.id,
      // alias dérivés attendus par l'UI
      quantity: q == null ? 0 : q,
      unit: fr.unite || 'g',
      unit_weight: pu,
      unit_label: fr.unite_label || ''
    };
  }
  function sportRowToSport(sr) {
    return {
      id: sr.id, nom: sr.nom || '',
      heures: Number(sr.heures || 0), kcalH: Number(sr.kcal_h || 0), total: Number(sr.total || 0)
    };
  }
  function rowToEntry(r, foods, sports) {
    var macros = parseJson(r.macros, { kcal: 0, prot: 0, gluc: 0, lip: 0 }) || { kcal: 0, prot: 0, gluc: 0, lip: 0 };
    var depSport = Number(r.dep_sport || 0);
    var netKcal = (r.net_kcal != null) ? Number(r.net_kcal) : Math.round((macros.kcal || 0) - depSport);
    var aliments = (foods || []).map(foodRowToAliment);
    var sportsArr = (sports || []).map(sportRowToSport);
    return {
      id: r.id,
      date: r.date,
      poids: num(r.poids),
      energie: num(r.energie),
      faim: num(r.faim),
      notes: r.notes == null ? null : r.notes,
      extras: parseJson(r.extras, null),
      question: r.question == null ? null : r.question,
      depSport: depSport,
      netKcal: netKcal,
      macros: macros,
      created_at: r.created_at || null,
      updated_at: r.updated_at || null,
      revision: r.revision || 0,
      _revision: r.revision || 0,
      write_id: r.write_id || null,
      client_id: r.client_id || null,
      foodCount: aliments.length,
      food_count: aliments.length,
      sportCount: sportsArr.length,
      sport_count: sportsArr.length,
      _detailsLoaded: true,
      _summaryOnly: false,
      dailyChecklist: parseJson(r.daily_checklist, {}) || {},
      dailyReview: parseJson(r.daily_review, {}) || {},
      aliments: aliments,
      sports: sportsArr,
      kcal: macros.kcal || 0,
      prot: macros.prot || 0,
      gluc: macros.gluc || 0,
      lip: macros.lip || 0,
      net_kcal: netKcal
    };
  }

  // ---------- Helpers d'écriture (utilisés par le seed ; réutilisés plus tard) ----------
  function upsertEntryRow(e) {
    var macros = e.macros || { kcal: e.kcal || 0, prot: e.prot || 0, gluc: e.gluc || 0, lip: e.lip || 0 };
    DB().run(
      "INSERT INTO entries (id,date,poids,energie,faim,notes,extras,question,macros,dep_sport,net_kcal,created_at,updated_at,revision,write_id,client_id,daily_checklist,daily_review) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) " +
      "ON CONFLICT(date) DO UPDATE SET poids=excluded.poids, energie=excluded.energie, faim=excluded.faim, " +
      "notes=excluded.notes, extras=excluded.extras, question=excluded.question, macros=excluded.macros, " +
      "dep_sport=excluded.dep_sport, net_kcal=excluded.net_kcal, updated_at=excluded.updated_at, " +
      "revision=excluded.revision, write_id=excluded.write_id, client_id=excluded.client_id, " +
      "daily_checklist=excluded.daily_checklist, daily_review=excluded.daily_review",
      [
        e.id == null ? null : e.id, e.date,
        e.poids == null ? null : e.poids, e.energie == null ? null : e.energie,
        e.faim == null ? null : e.faim, e.notes == null ? null : e.notes,
        JSON.stringify(e.extras == null ? null : e.extras), e.question == null ? null : e.question,
        JSON.stringify(macros), e.depSport == null ? (e.dep_sport || 0) : e.depSport,
        e.netKcal == null ? (e.net_kcal == null ? null : e.net_kcal) : e.netKcal,
        e.created_at || null, e.updated_at || null,
        e.revision == null ? (e._revision || 0) : e.revision,
        e.write_id || null, e.client_id || null,
        JSON.stringify(e.dailyChecklist || {}), JSON.stringify(e.dailyReview || {})
      ]
    );
  }
  function upsertFoodRow(date, a) {
    var id = a.id != null ? a.id : (a.entryFoodId != null ? a.entryFoodId : (a.entry_food_id != null ? a.entry_food_id : null));
    var uid = a.line_uid || ('fl-seed-' + (id != null ? id : (Date.now().toString(36) + Math.random().toString(36).slice(2, 7))));
    DB().run(
      "INSERT INTO entry_foods (id,entry_date,line_uid,nom,marque,qty,unite,poids_unite,unite_label,kcal,prot,gluc,lip,meal,source,source_detail,quantity_estimated,saved_to_base,modified_at,modified_summary,modified_scope,created_at) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) " +
      "ON CONFLICT(entry_date,line_uid) DO UPDATE SET nom=excluded.nom, marque=excluded.marque, qty=excluded.qty, unite=excluded.unite, " +
      "poids_unite=excluded.poids_unite, unite_label=excluded.unite_label, kcal=excluded.kcal, prot=excluded.prot, " +
      "gluc=excluded.gluc, lip=excluded.lip, meal=excluded.meal, source=excluded.source, source_detail=excluded.source_detail, " +
      "quantity_estimated=excluded.quantity_estimated, saved_to_base=excluded.saved_to_base, modified_at=excluded.modified_at, " +
      "modified_summary=excluded.modified_summary, modified_scope=excluded.modified_scope",
      [
        id, date, uid, a.nom || '', String(a.marque || a.brand || '').trim(),
        a.qty != null ? a.qty : (a.quantity != null ? a.quantity : 0),
        a.unite || a.unit || 'g',
        a.poidsUnite != null ? a.poidsUnite : (a.unit_weight != null ? a.unit_weight : null),
        a.uniteLabel || a.unit_label || '',
        Number(a.kcal || 0), Number(a.prot || 0), Number(a.gluc || 0), Number(a.lip || 0),
        a.meal || 'none', a.source || 'user', a.source_detail || null,
        a.quantity_estimated == null ? null : a.quantity_estimated,
        a.saved_to_base ? 1 : 0,
        a.modified_at || null, a.modified_summary || null, a.modified_scope || null,
        a.created_at || null
      ]
    );
  }
  function replaceSportsForDate(date, sportsArr) {
    DB().run("DELETE FROM entry_sports WHERE entry_date = ?", [date]);
    (sportsArr || []).forEach(function (s) {
      DB().run(
        "INSERT INTO entry_sports (id,entry_date,nom,heures,kcal_h,total) VALUES (?,?,?,?,?,?)",
        [s.id == null ? null : s.id, date, s.nom || '', Number(s.heures || 0), Number(s.kcalH || 0), Number(s.total || 0)]
      );
    });
  }

  // Sauvegarde sports seuls pour une date (équivalent local de postEntrySportsNative).
  // Ne crée la ligne entries que si absente -> ne touche jamais un poids existant.
  function saveSports(date, sportsArr) {
    return DB().init().then(function () {
      if (!date) throw new Error('[local] saveSports : date manquante');
      var exists = DB().get("SELECT 1 AS x FROM entries WHERE date=?", [date]);
      if (!exists) upsertEntryRow({ date: date });
      replaceSportsForDate(date, sportsArr || []);
      recomputeEntry(date);
      return DB().persist().then(function () { return buildEntry(date); });
    });
  }

  // ---------- Lecture ----------
  function loadFull() {
    return DB().init().then(function () {
      var entries = DB().all("SELECT * FROM entries", []);
      var foods = DB().all("SELECT * FROM entry_foods ORDER BY id ASC", []);
      var sports = DB().all("SELECT * FROM entry_sports ORDER BY id ASC", []);
      var foodsByDate = {}, sportsByDate = {};
      foods.forEach(function (f) { (foodsByDate[f.entry_date] = foodsByDate[f.entry_date] || []).push(f); });
      sports.forEach(function (s) { (sportsByDate[s.entry_date] = sportsByDate[s.entry_date] || []).push(s); });
      var list = entries.map(function (r) {
        return rowToEntry(r, foodsByDate[r.date] || [], sportsByDate[r.date] || []);
      });
      if (typeof window.foodnoteSetJournalEntriesCache === 'function') {
        window.foodnoteSetJournalEntriesCache(list, { mode: 'local-sqlite' });
      }
      return list;
    });
  }

  // ---------- Seed depuis le serveur (migration des données actuelles) ----------
  function seedFromServer() {
    return DB().init().then(function () {
      var src = (typeof getEntries === 'function') ? (getEntries() || []) : [];
      var nJ = 0, nF = 0, nS = 0;
      src.forEach(function (e) {
        if (!e || !e.date) return;
        upsertEntryRow(e); nJ++;
        (e.aliments || []).forEach(function (a) { upsertFoodRow(e.date, a); nF++; });
        replaceSportsForDate(e.date, e.sports || []); nS += (e.sports || []).length;
      });
      return DB().persist().then(function () {
        return { jours: nJ, aliments: nF, sports: nS };
      });
    });
  }

  // ---------- Helpers communs aux écritures ----------
  function nowIso() { return new Date().toISOString(); }
  function r1(x) { return Math.round((Number(x) || 0) * 10) / 10; }
  function entryRowOf(date) { return DB().get("SELECT * FROM entries WHERE date=?", [date]); }
  function foodRowsOf(date) { return DB().all("SELECT * FROM entry_foods WHERE entry_date=? ORDER BY id ASC", [date]); }
  function sportRowsOf(date) { return DB().all("SELECT * FROM entry_sports WHERE entry_date=? ORDER BY id ASC", [date]); }
  function buildEntry(date) {
    var r = entryRowOf(date);
    return r ? rowToEntry(r, foodRowsOf(date), sportRowsOf(date)) : null;
  }
  function ensureEntryRow(date) {
    DB().run(
      "INSERT OR IGNORE INTO entries (date, macros, dep_sport, net_kcal, revision, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
      [date, JSON.stringify({ kcal: 0, prot: 0, gluc: 0, lip: 0 }), 0, 0, 0, nowIso(), nowIso()]
    );
  }
  // Recalcule les macros / dépense sport / net du jour à partir de ses lignes —
  // ne touche JAMAIS au poids. C'est la garantie anti-écrasement au niveau stockage.
  function recomputeEntry(date) {
    var foods = foodRowsOf(date), sports = sportRowsOf(date);
    var kcal = 0, prot = 0, gluc = 0, lip = 0, dep = 0;
    foods.forEach(function (f) { kcal += Number(f.kcal || 0); prot += Number(f.prot || 0); gluc += Number(f.gluc || 0); lip += Number(f.lip || 0); });
    sports.forEach(function (s) { dep += Number(s.total || 0); });
    var macros = { kcal: Math.round(kcal), prot: r1(prot), gluc: r1(gluc), lip: r1(lip) };
    var net = Math.round(macros.kcal - dep);
    DB().run("UPDATE entries SET macros=?, dep_sport=?, net_kcal=?, updated_at=?, revision=revision+1 WHERE date=?",
      [JSON.stringify(macros), dep, net, nowIso(), date]);
  }
  function savedFoodFor(date, uid) {
    var fr = DB().get("SELECT * FROM entry_foods WHERE entry_date=? AND line_uid=?", [date, uid]);
    return fr ? foodRowToAliment(fr) : null;
  }

  // ---------- Écritures (mêmes contrats de retour que le serveur) ----------
  // saveFood : upsert d'une ligne (par line_uid) -> entrée complète + _savedFood.
  function saveFood(date, food, options) {
    return DB().init().then(function () {
      ensureEntryRow(date);
      var f = {}; for (var k in food) { if (Object.prototype.hasOwnProperty.call(food, k)) f[k] = food[k]; }
      var uid = f.line_uid || f.lineUid || ('fl-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
      f.line_uid = uid;
      upsertFoodRow(date, f);
      recomputeEntry(date);
      return DB().persist().then(function () {
        var entry = buildEntry(date);
        if (entry) entry._savedFood = savedFoodFor(date, uid);
        return entry;
      });
    });
  }
  // updateFood : modif d'une ligne par id -> entrée complète + _savedFood.
  function updateFood(id, food, options) {
    return DB().init().then(function () {
      var row = DB().get("SELECT entry_date, line_uid FROM entry_foods WHERE id=?", [id]);
      if (!row) throw new Error('[local] ligne aliment introuvable id=' + id);
      var date = row.entry_date;
      var f = {}; for (var k in food) { if (Object.prototype.hasOwnProperty.call(food, k)) f[k] = food[k]; }
      f.line_uid = f.line_uid || row.line_uid;
      f.id = id;
      upsertFoodRow(date, f);
      recomputeEntry(date);
      return DB().persist().then(function () {
        var entry = buildEntry(date);
        if (entry) entry._savedFood = savedFoodFor(date, f.line_uid);
        return entry;
      });
    });
  }
  function removeFood(id) {
    return DB().init().then(function () {
      var row = DB().get("SELECT entry_date FROM entry_foods WHERE id=?", [id]);
      if (!row) return null;
      var date = row.entry_date;
      DB().run("DELETE FROM entry_foods WHERE id=?", [id]);
      recomputeEntry(date);
      return DB().persist().then(function () { return buildEntry(date); });
    });
  }
  function removeFoodByUid(date, uid) {
    return DB().init().then(function () {
      DB().run("DELETE FROM entry_foods WHERE entry_date=? AND line_uid=?", [date, uid]);
      recomputeEntry(date);
      return DB().persist().then(function () { return buildEntry(date); });
    });
  }
  function removeFoodByMatch(date, match) {
    return DB().init().then(function () {
      match = match || {};
      var where = ["entry_date=?"], params = [date];
      if (match.line_uid) { where.push("line_uid=?"); params.push(match.line_uid); }
      if (match.nom) { where.push("nom=?"); params.push(match.nom); }
      if (match.marque != null || match.brand != null) { where.push("COALESCE(marque,'')=?"); params.push(String(match.marque || match.brand || '')); }
      if (match.meal) { where.push("meal=?"); params.push(match.meal); }
      DB().run("DELETE FROM entry_foods WHERE " + where.join(" AND "), params);
      recomputeEntry(date);
      return DB().persist().then(function () { return buildEntry(date); });
    });
  }
  // save : full-save d'une journée (remplacement complet des lignes) -> entrée complète.
  // Le poids fourni est conservé tel quel ; recomputeEntry ne recalcule que les macros.
  function save(entry, options) {
    return DB().init().then(function () {
      if (!entry || !entry.date) throw new Error('[local] save : date manquante');
      var date = entry.date;
      upsertEntryRow(entry);
      DB().run("DELETE FROM entry_foods WHERE entry_date=?", [date]);
      (entry.aliments || []).forEach(function (a) { upsertFoodRow(date, a); });
      replaceSportsForDate(date, entry.sports || []);
      recomputeEntry(date);
      return DB().persist().then(function () { return buildEntry(date); });
    });
  }
  function remove(id) {
    return DB().init().then(function () {
      var row = DB().get("SELECT date FROM entries WHERE id=?", [id]);
      var date = row && row.date;
      DB().run("DELETE FROM entries WHERE id=?", [id]);
      if (date) {
        DB().run("DELETE FROM entry_foods WHERE entry_date=?", [date]);
        DB().run("DELETE FROM entry_sports WHERE entry_date=?", [date]);
      }
      return DB().persist().then(function () { return { id: id, date: date }; });
    });
  }

  window.FoodNoteLocalEntries = {
    loadFull: loadFull,
    loadSummary: loadFull,   // en local, tout est dispo : le résumé = le complet
    seedFromServer: seedFromServer,
    // écritures
    save: save,
    saveFood: saveFood,
    saveSports: saveSports,
    updateFood: updateFood,
    removeFood: removeFood,
    removeFoodByUid: removeFoodByUid,
    removeFoodByMatch: removeFoodByMatch,
    remove: remove,
    // exposés pour réutilisation / debug
    _upsertEntryRow: upsertEntryRow,
    _upsertFoodRow: upsertFoodRow,
    _replaceSportsForDate: replaceSportsForDate,
    _recomputeEntry: recomputeEntry,
    _buildEntry: buildEntry,
    _rowToEntry: rowToEntry
  };
})();
