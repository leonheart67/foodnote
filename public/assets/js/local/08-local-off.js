/*
 * FoodNote — Backend LOCAL OpenFoodFacts (build autonome).
 *
 * Pas de base OFF embarquée (640 Mo, impossible dans une APK). À la place :
 *   - recherche + code-barres en DIRECT sur l'API publique OFF (gratuite, sans clé) ;
 *   - chaque produit récupéré est mis en cache dans SQLite (table off_products) ->
 *     les produits déjà scannés/cherchés redeviennent disponibles hors-ligne.
 *
 * En APK Capacitor, fetch() est routé en natif (CapacitorHttp) -> pas de souci CORS.
 *
 * Formes renvoyées (identiques à ce que le serveur renvoyait) :
 *   search(q)     -> { products: [{nom, kcal100, prot100, gluc100, lip100, fibres100, sel100, code, brands, meta, source}], source }
 *   barcode(code) -> { found: bool, product: {…}|null, source }
 *
 * Exposé : window.FoodNoteLocalOff.
 */
(function () {
  'use strict';

  // Recherche texte : l'ancien cgi/search.pl est déprécié et renvoie des 503 au niveau mondial.
  // On utilise désormais Search-a-licious (search.openfoodfacts.org), endpoint officiel de remplacement.
  var SAL_SEARCH = 'https://search.openfoodfacts.org/search';
  var SAL_FIELDS = 'code,product_name,product_name_fr,generic_name,generic_name_fr,brands,nutriments';
  var OFF_PRODUCT = 'https://world.openfoodfacts.org/api/v2/product/';
  var OFF_FIELDS = 'code,product_name_fr,product_name,generic_name_fr,generic_name,nutriments,brands';

  function DB() {
    if (!window.FoodNoteLocalDb) throw new Error('[local-off] FoodNoteLocalDb absent');
    return window.FoodNoteLocalDb;
  }
  function r1(x) { return Math.round((Number(x) || 0) * 10) / 10; }

  // Produit OFF brut -> forme normalisée (pour 100 g).
  function mapOff(p) {
    p = p || {};
    var n = p.nutriments || {};
    var kcal = Number(n['energy-kcal_100g']);
    if (!isFinite(kcal) || !kcal) {
      var kj = Number(n['energy-kj_100g'] || n['energy_100g'] || 0);
      kcal = kj ? kj / 4.184 : 0;
    }
    var brand = Array.isArray(p.brands)
      ? String(p.brands[0] || '').trim()
      : String(p.brands || '').split(',')[0].trim();
    return {
      code: String(p.code || ''),
      nom: p.product_name_fr || p.product_name || p.generic_name_fr || p.generic_name || '',
      brands: brand,
      meta: brand,
      kcal100: Math.round(kcal || 0),
      prot100: r1(n.proteins_100g || 0),
      gluc100: r1(n.carbohydrates_100g || 0),
      lip100: r1(n.fat_100g || 0),
      fibres100: r1(n.fiber_100g || 0),
      sel100: r1(n.salt_100g || 0),
      source: 'off'
    };
  }

  function cachePut(prod) {
    if (!prod || !prod.code) return;
    DB().run(
      "INSERT OR REPLACE INTO off_products (code,nom,brands,kcal100,prot100,gluc100,lip100,fibres100,sel100,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [prod.code, prod.nom || '', prod.brands || '', prod.kcal100, prod.prot100, prod.gluc100, prod.lip100, prod.fibres100, prod.sel100, new Date().toISOString()]
    );
  }
  function cacheGet(code) {
    var r = DB().get("SELECT * FROM off_products WHERE code=?", [String(code)]);
    if (!r) return null;
    return {
      code: r.code, nom: r.nom, brands: r.brands, meta: r.brands,
      kcal100: r.kcal100, prot100: r.prot100, gluc100: r.gluc100, lip100: r.lip100,
      fibres100: r.fibres100, sel100: r.sel100, source: 'off'
    };
  }

  // Repli hors-ligne : recherche par nom dans le cache des produits déjà vus.
  function cacheSearch(q) {
    try {
      var like = '%' + String(q || '').toLowerCase() + '%';
      var rows = DB().all(
        "SELECT * FROM off_products WHERE LOWER(nom) LIKE ? ORDER BY LENGTH(nom) ASC LIMIT 12",
        [like]
      );
      return (rows || []).map(function (r) {
        return {
          code: r.code, nom: r.nom, brands: r.brands, meta: r.brands,
          kcal100: r.kcal100, prot100: r.prot100, gluc100: r.gluc100, lip100: r.lip100,
          fibres100: r.fibres100, sel100: r.sel100, source: 'off'
        };
      });
    } catch (e) { return []; }
  }

  // Recherche texte via Search-a-licious, avec mise en cache et repli local hors-ligne.
  function search(q) {
    return DB().init().then(function () {
      var url = SAL_SEARCH + '?q=' + encodeURIComponent(q || '') +
        '&page_size=12&lang=fr&fields=' + SAL_FIELDS;
      return fetch(url, { headers: { 'Accept': 'application/json', 'User-Agent': 'FoodNote/1.0 (build autonome)' } })
        .then(function (r) { if (!r.ok) throw new Error('OFF search HTTP ' + r.status); return r.json(); })
        .then(function (d) {
          var hits = d.hits || d.products || [];
          var list = hits.map(mapOff).filter(function (x) { return x.nom && x.kcal100 > 0; });
          try { list.forEach(cachePut); DB().persist(); } catch (e) { fnSwallow('08-local-off:105', e); }
          return { products: list, source: 'off-search' };
        })
        .catch(function (e) {
          console.warn('[local-off] recherche live indisponible, repli cache', e);
          var cached = cacheSearch(q);
          return { products: cached, source: cached.length ? 'off-cache' : 'off-error', error: String(e && e.message || e) };
        });
    });
  }

  // Code-barres : live d'abord (frais), repli sur le cache si hors-ligne.
  function barcode(code) {
    return DB().init().then(function () {
      var clean = String(code || '').replace(/\D/g, '');
      if (!clean) return { found: false, product: null, source: 'off' };
      var cached = cacheGet(clean);
      var url = OFF_PRODUCT + encodeURIComponent(clean) + '.json?fields=' + OFF_FIELDS;
      return fetch(url, { headers: { 'Accept': 'application/json', 'User-Agent': 'FoodNote/1.0 (build autonome)' } })
        .then(function (r) { if (!r.ok) throw new Error('OFF HTTP ' + r.status); return r.json(); })
        .then(function (d) {
          if (d && d.status === 1 && d.product) {
            var prod = mapOff(Object.assign({ code: clean }, d.product));
            try { cachePut(prod); DB().persist(); } catch (e) { fnSwallow('08-local-off:128', e); }
            return { found: true, product: prod, source: 'off-live' };
          }
          if (cached) return { found: true, product: cached, source: 'cache' };
          return { found: false, product: null, source: 'off-live' };
        })
        .catch(function (e) {
          if (cached) return { found: true, product: cached, source: 'cache' };
          return { found: false, product: null, source: 'off-error', error: String(e && e.message || e) };
        });
    });
  }

  window.FoodNoteLocalOff = {
    search: search,
    barcode: barcode,
    _mapOff: mapOff,
    _cacheGet: cacheGet,
    _cachePut: cachePut
  };
})();
