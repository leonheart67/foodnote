/*
 * FoodNote — Backend LOCAL des domaines « config » (profile / settings / phases).
 *
 * Faible volume -> stockés en JSON dans la table kv générique (clé -> valeur JSON).
 * Les contrats de retour reproduisent les réponses serveur (notamment la forme
 * { user_id, exists, source, profile, targets, phases, updated_at } de /api/profile).
 *
 * Exposé : window.FoodNoteLocalConfig.
 */
(function () {
  'use strict';

  function DB() {
    if (!window.FoodNoteLocalDb) throw new Error('[local-config] FoodNoteLocalDb absent');
    return window.FoodNoteLocalDb;
  }
  function kvGet(key) {
    var r = DB().get("SELECT value FROM kv WHERE key=?", [key]);
    if (!r) return null;
    try { return JSON.parse(r.value); } catch (e) { return null; }
  }
  function kvSet(key, val) {
    DB().run("INSERT INTO kv (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      [key, JSON.stringify(val == null ? null : val)]);
  }

  // ---------- settings (par clé namespacée) ----------
  function settingGet(key) { return DB().init().then(function () { return kvGet('setting:' + key); }); }
  function settingSet(key, value) {
    return DB().init().then(function () { kvSet('setting:' + key, value); return DB().persist(); });
  }
  function settingsGetAll() {
    return DB().init().then(function () {
      var rows = DB().all("SELECT key,value FROM kv WHERE key LIKE 'setting:%'", []);
      var out = {};
      rows.forEach(function (r) { try { out[r.key.slice(8)] = JSON.parse(r.value); } catch (e) { fnSwallow('06-local-config:36', e); } });
      return out;
    });
  }

  // ---------- profile (blob) -> forme réponse serveur ----------
  function profileGet() {
    return DB().init().then(function () {
      var p = kvGet('profile');
      if (!p) return { user_id: 'default', exists: false, source: 'local', profile: null, targets: null, phases: [], updated_at: null };
      return {
        user_id: 'default', exists: true, source: 'local', profile: p,
        targets: { kcal: p.cibleKcal, prot: p.cibleProt, gluc: p.cibleGluc, lip: p.cibleLip, source: 'local' },
        phases: p.phases || [], updated_at: p._updated_at || null
      };
    });
  }
  // accepte soit l'objet profil direct, soit { profile: {...} }
  function profileSave(input) {
    return DB().init().then(function () {
      var p = (input && input.profile) ? input.profile : input;
      p = p || {};
      p._updated_at = new Date().toISOString();
      kvSet('profile', p);
      return DB().persist().then(function () { return profileGet(); });
    });
  }

  // ---------- phases (blob) ----------
  function phasesGet() {
    return DB().init().then(function () { return { user_id: 'default', phases: kvGet('phases') || [] }; });
  }
  function phasesSave(input) {
    return DB().init().then(function () {
      var ph = Array.isArray(input) ? input : ((input && input.phases) || []);
      kvSet('phases', ph);
      return DB().persist().then(function () { return phasesGet(); });
    });
  }

  // ---------- seed depuis le serveur ----------
  function seedFromServer() {
    return DB().init().then(function () {
      return Promise.all([
        fetch('/api/profile').then(function (r) { return r.json(); }).catch(function () { return null; }),
        fetch('/api/settings').then(function (r) { return r.json(); }).catch(function () { return {}; }),
        fetch('/api/phases').then(function (r) { return r.json(); }).catch(function () { return { phases: [] }; })
      ]).then(function (res) {
        var prof = res[0], sett = res[1] || {}, phas = res[2] || {};
        if (prof && prof.profile) { var pp = prof.profile; pp._updated_at = prof.updated_at || null; kvSet('profile', pp); }
        Object.keys(sett || {}).forEach(function (k) { kvSet('setting:' + k, sett[k]); });
        kvSet('phases', (phas && phas.phases) || []);
        return DB().persist().then(function () {
          return { profile: (prof && prof.exists) ? 1 : 0, settings: Object.keys(sett || {}).length, phases: ((phas && phas.phases) || []).length };
        });
      });
    });
  }

  window.FoodNoteLocalConfig = {
    settings: { get: settingGet, set: settingSet, getAll: settingsGetAll },
    profile: { get: profileGet, save: profileSave },
    phases: { get: phasesGet, save: phasesSave },
    seedFromServer: seedFromServer
  };
})();
