/*
 * FoodNote — Backend LOCAL du domaine « recipes » (build autonome, SQLite).
 *
 * Table recipes : colonnes canoniques + ingrédients en JSON (jamais requêtés seuls).
 * Le mapper reconstruit la forme EXACTE renvoyée par le serveur, y compris les
 * doublons camel/snake (name/nom, total_weight/totalWeight…) et les dérivés
 * (kcal100, nutrition_per_portion), pour que l'UI ne voie aucune différence.
 *
 * Contrats (identiques au serveur) :
 *   loadAll()      -> { recipes: [...] }
 *   saveOne(p)     -> { recipe: {...} }   (POST si pas d'id, PUT sinon)
 *   remove(id)     -> { ok: true }
 *   search(q)      -> { items: [{recipe_id, nom, meta, kcal100, prot100, gluc100, lip100}] }
 *
 * Exposé : window.FoodNoteLocalRecipes.
 */
(function () {
  'use strict';

  function DB() {
    if (!window.FoodNoteLocalDb) throw new Error('[local-recipes] FoodNoteLocalDb absent');
    return window.FoodNoteLocalDb;
  }
  function r1(x) { return Math.round((Number(x) || 0) * 10) / 10; }
  function pj(v, fb) { try { return v ? JSON.parse(v) : fb; } catch (e) { return fb; } }
  function normOverride(v) {
    if (v == null || v === '') return null;
    var o = v;
    if (typeof v === 'string') { try { o = JSON.parse(v); } catch (e) { return null; } }
    if (!o || typeof o !== 'object') return null;
    var k = Math.round(Number(o.kcal100) || 0), p = r1(o.prot100), g = r1(o.gluc100), l = r1(o.lip100);
    if (k <= 0 && p <= 0 && g <= 0 && l <= 0) return null;
    return { kcal100: k, prot100: p, gluc100: g, lip100: l };
  }
  function ensureRecipeColumns() {
    try {
      var cols = DB().all("PRAGMA table_info(recipes)", []).map(function (c) { return c.name; });
      if (cols.indexOf('nutrition_override') === -1) DB().run("ALTER TABLE recipes ADD COLUMN nutrition_override TEXT", []);
      if (cols.indexOf('variants_json') === -1) DB().run("ALTER TABLE recipes ADD COLUMN variants_json TEXT DEFAULT '[]'", []);
      if (cols.indexOf('default_variant_id') === -1) DB().run("ALTER TABLE recipes ADD COLUMN default_variant_id TEXT DEFAULT 'base'", []);
    } catch (e) { fnSwallow('05-local-recipes:41', e); }
  }

  function normalizeVariant(v, index) {
    if (!v || typeof v !== 'object') return null;
    var id = String(v.id || ('variant_' + (index + 1))).trim().replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 64);
    if (!id || id === 'base') id = 'variant_' + (index + 1);
    var ingredients = Array.isArray(v.ingredients) ? v.ingredients : [];
    var totals = computeTotals(ingredients);
    var tw = Number(v.total_weight != null ? v.total_weight : (v.totalWeight != null ? v.totalWeight : totals.weight)) || totals.weight;
    var portions = Math.max(0.1, Number(v.portions || 1) || 1);
    var ov = normOverride(v.nutrition_override != null ? v.nutrition_override : v.nutritionOverride);
    var k100 = tw > 0 ? Math.round(totals.kcal / tw * 100) : Number(v.kcal100 || 0);
    var p100 = tw > 0 ? r1(totals.prot / tw * 100) : r1(v.prot100);
    var g100 = tw > 0 ? r1(totals.gluc / tw * 100) : r1(v.gluc100);
    var l100 = tw > 0 ? r1(totals.lip / tw * 100) : r1(v.lip100);
    if (ov) { k100 = ov.kcal100; p100 = ov.prot100; g100 = ov.gluc100; l100 = ov.lip100; }
    var kT = ov ? Math.round(k100 * tw / 100) : Math.round(totals.kcal);
    var pT = ov ? r1(p100 * tw / 100) : r1(totals.prot);
    var gT = ov ? r1(g100 * tw / 100) : r1(totals.gluc);
    var lT = ov ? r1(l100 * tw / 100) : r1(totals.lip);
    return {
      id: id,
      name: String(v.name || v.label || ('Variante ' + (index + 2))).trim().slice(0, 120) || ('Variante ' + (index + 2)),
      portions: portions,
      total_weight: tw,
      totalWeight: tw,
      ingredients: ingredients,
      nutrition_override: ov,
      kcal_total: kT, prot_total: pT, gluc_total: gT, lip_total: lT,
      kcal100: k100, prot100: p100, gluc100: g100, lip100: l100,
      nutrition_per_portion: { kcal: Math.round(kT / portions), prot: r1(pT / portions), gluc: r1(gT / portions), lip: r1(lT / portions) }
    };
  }

  function normalizeVariants(raw) {
    var list = raw;
    if (typeof raw === 'string') list = pj(raw, []);
    if (!Array.isArray(list)) return [];
    var seen = {};
    return list.map(function (v, i) { return normalizeVariant(v, i); }).filter(function (v) {
      if (!v || seen[v.id]) return false;
      seen[v.id] = true;
      return true;
    });
  }

  function recipeVariantForUse(recipe, variantId) {
    var variants = Array.isArray(recipe.variants) ? recipe.variants : [];
    var wanted = String(variantId || recipe.default_variant_id || 'base');
    if (wanted !== 'base') {
      var found = variants.find(function (v) { return String(v.id) === wanted; });
      if (found) return found;
    }
    return recipe;
  }

  // ---------- Mapper : ligne SQLite -> recette (forme serveur complète) ----------
  function rowToRecipe(r) {
    var ing = pj(r.ingredients, []) || [];
    var tw = Number(r.total_weight || 0);
    var portions = Number(r.portions || 1) || 1;
    var kT = Number(r.kcal_total || 0), pT = Number(r.prot_total || 0), gT = Number(r.gluc_total || 0), lT = Number(r.lip_total || 0);
    var per100 = tw > 0
      ? { kcal100: Math.round(kT / tw * 100), prot100: r1(pT / tw * 100), gluc100: r1(gT / tw * 100), lip100: r1(lT / tw * 100) }
      : { kcal100: 0, prot100: 0, gluc100: 0, lip100: 0 };
    var out = {
      id: r.id, name: r.name || '', nom: r.name || '',
      description: r.description || '', notes: r.notes || '',
      portions: portions, total_weight: tw, totalWeight: tw,
      photo_data: r.photo_data || null,
      source: r.source || 'manual',
      creation_source: r.creation_source || 'manual', creationSource: r.creation_source || 'manual',
      is_ai_estimated: !!r.is_ai_estimated, isAiEstimated: !!r.is_ai_estimated,
      raw_scan_text: r.raw_scan_text || '', rawScanText: r.raw_scan_text || '',
      ai_estimation_json: r.ai_estimation_json || 'null',
      kcal_total: kT, prot_total: pT, gluc_total: gT, lip_total: lT,
      kcal100: per100.kcal100, prot100: per100.prot100, gluc100: per100.gluc100, lip100: per100.lip100,
      nutrition_per_portion: { kcal: Math.round(kT / portions), prot: r1(pT / portions), gluc: r1(gT / portions), lip: r1(lT / portions) },
      ingredients: ing,
      nutrition_override: null,
      variants: normalizeVariants(r.variants_json || '[]'),
      default_variant_id: String(r.default_variant_id || 'base'),
      created_at: r.created_at || null, updated_at: r.updated_at || null
    };
    if (out.default_variant_id !== 'base' && !out.variants.some(function (v) { return String(v.id) === out.default_variant_id; })) out.default_variant_id = 'base';
    // Override /100g : force les valeurs finales, recalcule les totaux depuis
    // le poids, laisse les ingrédients intacts.
    var ov = normOverride(r.nutrition_override);
    if (ov) {
      out.kcal100 = ov.kcal100; out.prot100 = ov.prot100; out.gluc100 = ov.gluc100; out.lip100 = ov.lip100;
      out.kcal_total = Math.round(ov.kcal100 * tw / 100);
      out.prot_total = r1(ov.prot100 * tw / 100);
      out.gluc_total = r1(ov.gluc100 * tw / 100);
      out.lip_total = r1(ov.lip100 * tw / 100);
      out.nutrition_per_portion = { kcal: Math.round(out.kcal_total / portions), prot: r1(out.prot_total / portions), gluc: r1(out.gluc_total / portions), lip: r1(out.lip_total / portions) };
      out.nutrition_override = ov;
    }
    return out;
  }

  function computeTotals(ingredients) {
    var k = 0, p = 0, g = 0, l = 0, w = 0;
    (ingredients || []).forEach(function (it) {
      k += Number(it.kcal || 0); p += Number(it.prot || 0); g += Number(it.gluc || 0); l += Number(it.lip || 0);
      w += Number(it.qty != null ? it.qty : (it.quantity || 0)) || 0;
    });
    return { kcal: k, prot: p, gluc: g, lip: l, weight: w };
  }

  function upsertRecipe(recipe) {
    var id = Number(recipe.id);
    if (!Number.isFinite(id) || id <= 0) id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
    var ingredients = recipe.ingredients || [];
    var t = computeTotals(ingredients);
    var tw = Number(recipe.total_weight != null ? recipe.total_weight : (recipe.totalWeight != null ? recipe.totalWeight : t.weight)) || t.weight;
    var now = new Date().toISOString();
    var ovStr = null;
    var ov = normOverride(recipe.nutrition_override);
    if (ov) ovStr = JSON.stringify(ov);
    var variants = normalizeVariants(recipe.variants || []);
    var defaultVariantId = String(recipe.default_variant_id || recipe.defaultVariantId || 'base');
    if (defaultVariantId !== 'base' && !variants.some(function (v) { return String(v.id) === defaultVariantId; })) defaultVariantId = 'base';
    DB().run(
      "INSERT INTO recipes (id,name,description,notes,portions,total_weight,photo_data,source,creation_source,is_ai_estimated,raw_scan_text,ai_estimation_json,kcal_total,prot_total,gluc_total,lip_total,ingredients,nutrition_override,variants_json,default_variant_id,created_at,updated_at) " +
      "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) " +
      "ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description, notes=excluded.notes, " +
      "portions=excluded.portions, total_weight=excluded.total_weight, photo_data=excluded.photo_data, source=excluded.source, " +
      "creation_source=excluded.creation_source, is_ai_estimated=excluded.is_ai_estimated, raw_scan_text=excluded.raw_scan_text, " +
      "ai_estimation_json=excluded.ai_estimation_json, kcal_total=excluded.kcal_total, prot_total=excluded.prot_total, " +
      "gluc_total=excluded.gluc_total, lip_total=excluded.lip_total, ingredients=excluded.ingredients, " +
      "nutrition_override=excluded.nutrition_override, variants_json=excluded.variants_json, default_variant_id=excluded.default_variant_id, updated_at=excluded.updated_at",
      [
        id, recipe.name || recipe.nom || '', recipe.description || '', recipe.notes || '',
        Number(recipe.portions || 1) || 1, tw, recipe.photo_data || null, recipe.source || 'manual',
        recipe.creation_source || recipe.creationSource || 'manual', (recipe.is_ai_estimated || recipe.isAiEstimated) ? 1 : 0,
        recipe.raw_scan_text || recipe.rawScanText || '', recipe.ai_estimation_json || 'null',
        Math.round(t.kcal), r1(t.prot), r1(t.gluc), r1(t.lip),
        JSON.stringify(ingredients), ovStr, JSON.stringify(variants), defaultVariantId, recipe.created_at || now, now
      ]
    );
    return id;
  }

  function loadAll() {
    return DB().init().then(function () {
      ensureRecipeColumns();
      var rows = DB().all("SELECT * FROM recipes ORDER BY updated_at DESC, id DESC", []);
      return { recipes: rows.map(rowToRecipe) };
    });
  }
  function saveOne(recipe) {
    return DB().init().then(function () {
      ensureRecipeColumns();
      var id = upsertRecipe(recipe);
      return DB().persist().then(function () {
        var r = DB().get("SELECT * FROM recipes WHERE id=?", [id]);
        return { recipe: r ? rowToRecipe(r) : null };
      });
    });
  }
  function remove(id) {
    return DB().init().then(function () {
      DB().run("DELETE FROM recipes WHERE id=?", [Number(id)]);
      return DB().persist().then(function () { return { ok: true }; });
    });
  }
  function search(q) {
    return DB().init().then(function () {
      var like = '%' + String(q || '').toLowerCase() + '%';
      var rows = DB().all("SELECT * FROM recipes WHERE LOWER(name) LIKE ? OR LOWER(COALESCE(variants_json,'')) LIKE ? ORDER BY name ASC LIMIT 8", [like, like]);
      var items = rows.map(function (r) {
        var rec = rowToRecipe(r);
        var use = recipeVariantForUse(rec, rec.default_variant_id);
        var variantCount = 1 + (rec.variants || []).length;
        var variantLabel = use === rec ? 'Classique' : use.name;
        return {
          recipe_id: rec.id, variant_id: use === rec ? 'base' : use.id, nom: rec.name,
          meta: (variantCount > 1 ? (variantCount + ' variantes · ' + variantLabel + ' par défaut · ') : '') + (use.portions || 1) + ' portion(s) · ' + Math.round(use.total_weight || 0) + ' g',
          kcal100: use.kcal100, prot100: use.prot100, gluc100: use.gluc100, lip100: use.lip100
        };
      });
      return { items: items };
    });
  }
  // Seed : récupère les recettes du serveur (via l'API exposée par 92) -> SQLite.
  function seedFromServer() {
    return DB().init().then(function () {
      var api = window.FoodNoteRecipesApi;
      if (!api || !api.loadAll) throw new Error('[local-recipes] FoodNoteRecipesApi absent');
      return api.loadAll().then(function (data) {
        var list = (data && data.recipes) || [];
        list.forEach(function (rec) { upsertRecipe(rec); });
        return DB().persist().then(function () { return { recipes: list.length }; });
      });
    });
  }

  window.FoodNoteLocalRecipes = {
    loadAll: loadAll,
    saveOne: saveOne,
    remove: remove,
    search: search,
    seedFromServer: seedFromServer,
    _rowToRecipe: rowToRecipe,
    _upsertRecipe: upsertRecipe
  };
})();
