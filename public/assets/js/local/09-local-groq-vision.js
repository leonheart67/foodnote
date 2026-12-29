/*
 * FoodNote — Pipeline « photo plat » (vision-meal) porté côté CLIENT pour le build autonome.
 *
 * Reproduit fidèlement le handler serveur /api/groq/vision-meal (pipeline V4) :
 *   1) appel Groq Vision (image + prompt) -> reconnaissance aliments + quantités ;
 *   2) 2e appel Groq texte OBLIGATOIRE (batch nutrition) -> vraies kcal/macros ;
 *   3) enrichissement local (FoodNoteLocalFoods + FoodNoteLocalCiqual) en filet de sécurité ;
 *   4) validation (refus si une ligne reste sans nutrition exploitable) ;
 *   5) même forme de sortie { ok, suggestions, items, debug_nutrition, ... } que le serveur.
 *
 * La clé Groq utilisée = celle du pote (localStorage 'groq_api_key'). Appels directs à
 * api.groq.com (en APK, CapacitorHttp -> natif, pas de CORS).
 *
 * Exposé : window.FoodNoteLocalGroqVision.visionMeal({ image, note, meal }).
 */
(function () {
  'use strict';

  var GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
  var VISION_MODEL = 'qwen/qwen3.6-27b';

  function getKey() {
    try {
      var names = (window.fnAiProvider ? window.fnAiProvider().keyNames : null) || ['groq_api_key', 'foodnote_groq_api_key'];
      for (var i = 0; i < names.length; i++) { var v = localStorage.getItem(names[i]); if (v) return String(v).trim(); }
      return '';
    }
    catch (e) { return ''; }
  }

  // --- helpers JSON (équivalents minimaux des foodnoteJson* serveur) ---
  function jnum(v, fb) {
    if (v === null || v === undefined || v === '') return fb || 0;
    if (typeof v === 'number') return isFinite(v) ? v : (fb || 0);
    var s = String(v).replace(',', '.').replace(/[^0-9.\-]/g, '');
    var n = parseFloat(s);
    return isFinite(n) ? n : (fb || 0);
  }
  function jtext(v, fb) {
    if (v === null || v === undefined) return fb || '';
    var s = String(v).trim();
    return s || (fb || '');
  }
  function jbool(v, fb) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    var r = String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (['true', 'vrai', 'yes', 'oui', '1'].indexOf(r) >= 0) return true;
    if (['false', 'faux', 'no', 'non', '0'].indexOf(r) >= 0) return false;
    return fb || false;
  }
  function nameKey(name) { return String(name || '').trim().toLowerCase(); }

  // --- extraction d'un bloc JSON (verbatim serveur) ---
  function extractJsonBlock(text) {
    var raw = String(text || '').trim();
    if (!raw) return '';
    var fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    var candidate = fenced ? fenced[1].trim() : raw;
    var firstObj = candidate.indexOf('{');
    var firstArr = candidate.indexOf('[');
    var first = firstObj < 0 ? firstArr : firstArr < 0 ? firstObj : Math.min(firstObj, firstArr);
    if (first < 0) return candidate;
    var lastObj = candidate.lastIndexOf('}');
    var lastArr = candidate.lastIndexOf(']');
    var last = Math.max(lastObj, lastArr);
    return last > first ? candidate.slice(first, last + 1) : candidate;
  }

  function normItemType(value) {
    var raw = jtext(value, '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s-]+/g, '_');
    if (['aliment_simple', 'simple', 'ingredient_simple', 'aliment'].indexOf(raw) >= 0) return 'aliment_simple';
    if (['plat_compose', 'composed_dish', 'plat', 'recette', 'dish'].indexOf(raw) >= 0) return 'plat_compose';
    if (['sauce_extra', 'sauce', 'extra', 'condiment', 'huile'].indexOf(raw) >= 0) return 'sauce_extra';
    if (['boisson', 'drink', 'liquide'].indexOf(raw) >= 0) return 'boisson';
    if (['incertain', 'uncertain', 'a_verifier', 'unknown'].indexOf(raw) >= 0) return 'incertain';
    return 'aliment_simple';
  }

  // --- normalisation des suggestions (verbatim serveur) ---
  function normalizeSuggestions(parsed) {
    var list = Array.isArray(parsed) ? parsed
      : Array.isArray(parsed && parsed.suggestions) ? parsed.suggestions
      : Array.isArray(parsed && parsed.items) ? parsed.items
      : Array.isArray(parsed && parsed.aliments) ? parsed.aliments
      : [];
    var normK = function (key) {
      return String(key || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    };
    var pickValue = function (obj, keys) {
      if (!obj || typeof obj !== 'object') return undefined;
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
      }
      var entries = Object.keys(obj).map(function (k) { return [k, normK(k)]; });
      var wantedList = keys.map(normK);
      for (var w = 0; w < wantedList.length; w++) {
        var wanted = wantedList[w];
        var found = entries.find(function (e) { return e[1] === wanted || e[1].indexOf(wanted) >= 0 || wanted.indexOf(e[1]) >= 0; });
        if (found && obj[found[0]] !== undefined && obj[found[0]] !== null && obj[found[0]] !== '') return obj[found[0]];
      }
      return undefined;
    };
    var pickNumber = function (item, nutrition, itemKeys, nutritionKeys, fallback) {
      nutritionKeys = nutritionKeys || itemKeys; fallback = fallback || 0;
      var direct = pickValue(item, itemKeys);
      if (direct !== undefined) return jnum(direct, fallback);
      var nested = pickValue(nutrition, nutritionKeys);
      if (nested !== undefined) return jnum(nested, fallback);
      return fallback;
    };
    var keys = {
      qty: ['qty', 'quantity_g', 'quantite', 'quantité', 'poids', 'grammes', 'grams', 'g', 'portion_g'],
      kcal100: ['kcal100', 'kcal_100g', 'kcalPer100', 'calories100', 'calories_100g', 'caloriesPer100', 'energy_kcal_100g', 'energie_100g', 'énergie_100g', 'kcal_per_100g', 'calories_per_100g'],
      prot100: ['prot100', 'prot_100g', 'protPer100', 'proteins100', 'protein100', 'proteines100', 'protéines100', 'proteins_100g', 'protein_100g', 'proteines_100g', 'protéines_100g', 'protein_per_100g', 'proteins_per_100g'],
      gluc100: ['gluc100', 'gluc_100g', 'glucPer100', 'carbs100', 'carbohydrates100', 'glucides100', 'carbohydrates_100g', 'carbs_100g', 'glucides_100g', 'carbs_per_100g', 'carbohydrates_per_100g'],
      lip100: ['lip100', 'lip_100g', 'lipPer100', 'fat100', 'lipides100', 'graisses100', 'fat_100g', 'lipides_100g', 'graisses_100g', 'matières_grasses_100g', 'matieres_grasses_100g', 'fat_per_100g'],
      kcal: ['kcal', 'calories', 'calorie', 'calories_kcal', 'energy_kcal', 'energie', 'énergie', 'energie_kcal', 'kcal_total', 'total_kcal', 'calories_total', 'total_calories'],
      prot: ['prot', 'proteines', 'protéines', 'proteins', 'protein', 'protein_g', 'proteins_g', 'proteines_g', 'protéines_g', 'prot_g', 'protein_total', 'total_prot', 'total_protein'],
      gluc: ['gluc', 'glucides', 'carbohydrates', 'carbs', 'hydrates', 'carbs_g', 'glucides_g', 'gluc_g', 'carbohydrates_g', 'glucides_total', 'total_gluc', 'total_carbs', 'total_carbohydrates'],
      lip: ['lip', 'lipides', 'fat', 'graisses', 'matières grasses', 'matieres grasses', 'fat_g', 'lipides_g', 'lip_g', 'fat_total', 'total_lip', 'total_fat']
    };
    return list.map(function (item) {
      var nom = jtext(item && (item.nom || item.name || item.aliment || item.food || item.ingredient || item.plat), '');
      if (!nom) return null;
      var itemType = normItemType(item && (item.item_type || item.type || item.food_type || item.categorie || item.category));
      var nutrition = (item && (item.nutrition || item.nutriments || item.macros || item.macro || item.nutrition_estimee || item.nutrition_estimee_par_portion || item.nutrition_per_serving || item.per_serving)) || {};
      var qty = Math.max(1, Math.round(pickNumber(item, nutrition, keys.qty, keys.qty, 100)));
      var kcal100 = pickNumber(item, nutrition, keys.kcal100);
      var prot100 = pickNumber(item, nutrition, keys.prot100);
      var gluc100 = pickNumber(item, nutrition, keys.gluc100);
      var lip100 = pickNumber(item, nutrition, keys.lip100);
      var kcal = Math.max(0, Math.round(pickNumber(item, nutrition, keys.kcal)));
      var prot = Math.max(0, Math.round(pickNumber(item, nutrition, keys.prot) * 10) / 10);
      var gluc = Math.max(0, Math.round(pickNumber(item, nutrition, keys.gluc) * 10) / 10);
      var lip = Math.max(0, Math.round(pickNumber(item, nutrition, keys.lip) * 10) / 10);
      if (!kcal && kcal100 > 0) kcal = Math.round(kcal100 * qty / 100);
      if (!prot && prot100 > 0) prot = Math.round((prot100 * qty / 100) * 10) / 10;
      if (!gluc && gluc100 > 0) gluc = Math.round((gluc100 * qty / 100) * 10) / 10;
      if (!lip && lip100 > 0) lip = Math.round((lip100 * qty / 100) * 10) / 10;
      var notes = jtext(item && (item.notes || item.note || item.commentaire || item.reason), itemType === 'plat_compose' ? 'Plat composé : détail des ingrédients non estimé depuis la photo.' : '');
      return {
        idx: isFinite(Number(item && item.idx)) ? Number(item.idx) : null,
        nom: nom,
        item_type: itemType,
        decomposition_recommended: jbool(item && (item.decomposition_recommended !== undefined ? item.decomposition_recommended : (item.decomposition !== undefined ? item.decomposition : item.decomposer)), false),
        save_to_base: (item && item.save_to_base === undefined) ? itemType !== 'incertain' : jbool(item && item.save_to_base, itemType !== 'incertain'),
        qty: qty, kcal: kcal, prot: prot, gluc: gluc, lip: lip,
        kcal100: kcal100 > 0 ? Math.round(kcal100) : (qty > 0 && kcal > 0 ? Math.round(kcal * 100 / qty) : 0),
        prot100: prot100 > 0 ? Math.round(prot100 * 10) / 10 : (qty > 0 && prot > 0 ? Math.round(prot * 1000 / qty) / 10 : 0),
        gluc100: gluc100 > 0 ? Math.round(gluc100 * 10) / 10 : (qty > 0 && gluc > 0 ? Math.round(gluc * 1000 / qty) / 10 : 0),
        lip100: lip100 > 0 ? Math.round(lip100 * 10) / 10 : (qty > 0 && lip > 0 ? Math.round(lip * 1000 / qty) / 10 : 0),
        confidence_food: jtext(item && (item.confidence_food || item.confiance_aliment || item.confiance || item.food_confidence), ''),
        confidence_quantity: jtext(item && (item.confidence_quantity || item.confiance_quantite || item['confiance_quantité'] || item.quantity_confidence), ''),
        notes: notes,
        nutrition_source: jtext(item && (item.nutrition_source || item.source_nutrition), ''),
        source: (window.fnAiName ? window.fnAiName() : 'Groq') + ' Vision',
        aiProvider: (window.fnAiName ? window.fnAiName() : 'Groq')
      };
    }).filter(Boolean);
  }

  function hasNutritionTotals(item) {
    if (!item || typeof item !== 'object') return false;
    var kcal = Number(item.kcal !== undefined ? item.kcal : (item.calories !== undefined ? item.calories : item.energy_kcal)) || 0;
    var prot = Number(item.prot !== undefined ? item.prot : (item.proteines !== undefined ? item.proteines : (item.protein !== undefined ? item.protein : item.proteins))) || 0;
    var gluc = Number(item.gluc !== undefined ? item.gluc : (item.glucides !== undefined ? item.glucides : (item.carbs !== undefined ? item.carbs : item.carbohydrates))) || 0;
    var lip = Number(item.lip !== undefined ? item.lip : (item.lipides !== undefined ? item.lipides : (item.fat !== undefined ? item.fat : item.graisses))) || 0;
    return kcal > 0 && (prot > 0 || gluc > 0 || lip > 0);
  }

  function batchNutritionPrompt(suggestions) {
    var safeItems = (Array.isArray(suggestions) ? suggestions : []).map(function (item, idx) {
      return {
        idx: idx,
        nom: String((item && (item.nom || item.name)) || 'Aliment').slice(0, 90),
        item_type: String((item && item.item_type) || 'aliment_simple').slice(0, 30),
        qty: Math.max(1, Math.round(Number(item && item.qty || 100) || 100)),
        notes: String((item && item.notes) || '').slice(0, 160)
      };
    });
    return 'Tu es un assistant nutrition pour FoodNote.\n' +
      'On a déjà identifié ces éléments depuis une photo. Il manque des calories/macros exploitables. Ta tâche n\'est PAS de reconnaître l\'image : tu dois seulement estimer les valeurs nutritionnelles réalistes pour chaque ligne déjà détectée.\n' +
      'Règles impératives :\n' +
      '- retourne EXACTEMENT une suggestion par élément reçu, dans le même ordre ;\n' +
      '- conserve idx, nom, item_type et qty ;\n' +
      '- kcal/prot/gluc/lip sont les valeurs TOTALES pour qty grammes consommés, pas pour 100 g ;\n' +
      '- ajoute aussi kcal100/prot100/gluc100/lip100 ;\n' +
      '- utilise des nombres, jamais null, inconnu, N/A ou chaîne vide ;\n' +
      '- si l\'élément est un plat composé (taboulé, lasagnes, couscous, paella, salade composée, pizza, burger, pâtes bolognaise), estime le plat complet sans le décomposer ;\n' +
      '- si tu es incertain, donne une estimation prudente et mets l\'incertitude dans notes ;\n' +
      '- ne renvoie aucune phrase hors JSON.\n' +
      'Format exact :\n' +
      '{"suggestions":[{"idx":0,"nom":"Riz cuit","item_type":"aliment_simple","qty":180,"kcal":234,"prot":4.9,"gluc":50.4,"lip":0.5,"kcal100":130,"prot100":2.7,"gluc100":28,"lip100":0.3,"notes":"estimation nutrition batch"}]}\n' +
      'Éléments à estimer :\n' +
      JSON.stringify(safeItems, null, 2);
  }

  // Appel IA brut -> { content } ou throw. URL + modèle suivent le fournisseur
  // choisi (window.fnAiProvider/fnAiModel exposés par 94) ; repli Groq sinon.
  function groqChat(apiKey, payload) {
    var url = (window.fnAiProvider ? window.fnAiProvider().url : GROQ_URL);
    if (window.fnAiModel && payload && payload.model) {
      try { payload.model = window.fnAiModel(payload.model); } catch (e) { fnSwallow('09-local-groq-vision:206', e); }
    }
    return fetch(url, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.text().then(function (txt) {
        var data; try { data = JSON.parse(txt); } catch (e) { data = { raw: txt }; }
        if (!r.ok) {
          var msg = (data && data.error && data.error.message) || (data && data.error) || txt || ('Erreur ' + (window.fnAiName ? window.fnAiName() : 'Groq'));
          var err = new Error(msg); err.statusCode = r.status; throw err;
        }
        return String((data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '').trim();
      });
    });
  }

  // Étape 2 : batch nutrition obligatoire (verbatim serveur, modèle réutilisé).
  function completeNutrition(apiKey, model, suggestions, force) {
    var list = Array.isArray(suggestions) ? suggestions : [];
    if (!list.length) return Promise.resolve({ suggestions: list, completed: false });
    if (!force && list.every(hasNutritionTotals)) return Promise.resolve({ suggestions: list, completed: false });
    var payload = {
      model: model, temperature: 0.02, max_tokens: 1800,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: batchNutritionPrompt(list) }]
    };
    return groqChat(apiKey, payload).then(function (content) {
      var parsed; try { parsed = JSON.parse(extractJsonBlock(content)); } catch (e) { return { suggestions: list, completed: false }; }
      var batch = normalizeSuggestions(parsed);
      if (!batch.length) return { suggestions: list, completed: false };
      var byName = new Map(batch.map(function (it) { return [nameKey(it.nom || it.name || ''), it]; }));
      var byIdx = new Map();
      batch.forEach(function (it, order) {
        var rawIdx = Number(it.idx);
        byIdx.set(isFinite(rawIdx) && rawIdx >= 0 ? rawIdx : order, it);
      });
      var merged = list.map(function (item, idx) {
        var candidate = byIdx.get(idx) || batch[idx] || byName.get(nameKey(item.nom || item.name || ''));
        if (!candidate || !hasNutritionTotals(candidate)) return item;
        var qty = Math.max(1, Number(item.qty || item.defaut || candidate.qty || 100) || 100);
        var candidateQty = Math.max(1, Number(candidate.qty || candidate.defaut || qty) || qty);
        var scale = candidateQty > 0 ? qty / candidateQty : 1;
        var out = Object.assign({}, item);
        out.qty = qty; out.defaut = qty;
        out.kcal = Math.round(Number(candidate.kcal || 0) * scale);
        out.prot = Math.round(Number(candidate.prot || 0) * scale * 10) / 10;
        out.gluc = Math.round(Number(candidate.gluc || 0) * scale * 10) / 10;
        out.lip = Math.round(Number(candidate.lip || 0) * scale * 10) / 10;
        out.kcal100 = Math.round(Number(candidate.kcal100 || (out.kcal * 100 / qty) || 0));
        out.prot100 = Math.round(Number(candidate.prot100 || (out.prot * 100 / qty) || 0) * 10) / 10;
        out.gluc100 = Math.round(Number(candidate.gluc100 || (out.gluc * 100 / qty) || 0) * 10) / 10;
        out.lip100 = Math.round(Number(candidate.lip100 || (out.lip * 100 / qty) || 0) * 10) / 10;
        out.nutrition_source = 'groq_batch_obligatoire';
        out.notes = [out.notes, ((window.fnAiName ? window.fnAiName() : 'Groq') + ' Vision — nutrition recalculée en batch obligatoire')].filter(Boolean).join(' · ');
        return out;
      });
      return { suggestions: merged, completed: true };
    }).catch(function () { return { suggestions: list, completed: false }; });
  }

  // Variantes de nom essayées contre CIQUAL (équivalent foodnoteVisionSearchTerms).
  function visionSearchTerms(name) {
    var base = String(name || '').trim();
    if (!base) return [];
    var terms = [];
    var push = function (t) { t = String(t || '').trim(); if (t && terms.indexOf(t) < 0) terms.push(t); };
    push(base);
    push(base.replace(/\(.*?\)/g, '').trim());          // sans parenthèses
    push(base.split(/[,(]/)[0].trim());                  // avant virgule/parenthèse
    var words = base.split(/\s+/);
    if (words.length > 1) { push(words.slice(0, 2).join(' ')); push(words[0]); }
    return terms.slice(0, 5);
  }

  // Référence depuis la base perso locale (équivalent foodnoteVisionNutritionFromUserFoods).
  function nutritionFromUserFoods(nom) {
    if (!(window.FoodNoteLocalFoods && window.FoodNoteLocalFoods.getAll)) return Promise.resolve(null);
    return Promise.resolve(window.FoodNoteLocalFoods.getAll()).then(function (foods) {
      foods = foods || [];
      var key = nameKey(nom);
      if (!key) return null;
      var exact = foods.find(function (f) { return nameKey(f.nom) === key; });
      var hit = exact || foods.find(function (f) { var k = nameKey(f.nom); return k && (k.indexOf(key) >= 0 || key.indexOf(k) >= 0); });
      if (hit && Number(hit.kcal100 || 0) > 0) {
        return { kcal100: hit.kcal100, prot100: hit.prot100, gluc100: hit.gluc100, lip100: hit.lip100, nutrition_source: 'base' };
      }
      return null;
    }).catch(function () { return null; });
  }

  // Équivalent foodnoteVisionNutritionReference : base perso d'abord, puis CIQUAL (multi-termes).
  function localNutritionReference(nom) {
    if (!nameKey(nom)) return Promise.resolve(null);
    return nutritionFromUserFoods(nom).then(function (userRef) {
      if (userRef) return userRef;
      if (!(window.FoodNoteLocalCiqual && window.FoodNoteLocalCiqual.search)) return null;
      var terms = visionSearchTerms(nom);
      return terms.reduce(function (p, term) {
        return p.then(function (found) {
          if (found) return found;
          return Promise.resolve(window.FoodNoteLocalCiqual.search(term, 8)).then(function (res) {
            var prod = (res && res.products || []).find(function (r) { return Number(r.kcal100 || 0) > 0; });
            return prod ? { kcal100: prod.kcal100, prot100: prod.prot100, gluc100: prod.gluc100, lip100: prod.lip100, nutrition_source: 'ciqual' } : null;
          }).catch(function () { return null; });
        });
      }, Promise.resolve(null));
    });
  }

  function enrich(suggestions) {
    var list = Array.isArray(suggestions) ? suggestions : [];
    var out = [];
    return list.reduce(function (p, item) {
      return p.then(function () {
        var row = Object.assign({}, item);
        var qty = Math.max(1, Number(row.qty || 100) || 100);
        var hasN = Number(row.kcal || 0) > 0 || Number(row.prot || 0) > 0 || Number(row.gluc || 0) > 0 || Number(row.lip || 0) > 0;
        if (!hasN) {
          return localNutritionReference(row.nom || row.name || '').then(function (ref) {
            if (ref) {
              row.kcal = Math.round((Number(ref.kcal100 || 0) || 0) * qty / 100);
              row.prot = Math.round(((Number(ref.prot100 || 0) || 0) * qty / 100) * 10) / 10;
              row.gluc = Math.round(((Number(ref.gluc100 || 0) || 0) * qty / 100) * 10) / 10;
              row.lip = Math.round(((Number(ref.lip100 || 0) || 0) * qty / 100) * 10) / 10;
              row.kcal100 = Math.round(Number(ref.kcal100 || 0) || 0);
              row.prot100 = Math.round((Number(ref.prot100 || 0) || 0) * 10) / 10;
              row.gluc100 = Math.round((Number(ref.gluc100 || 0) || 0) * 10) / 10;
              row.lip100 = Math.round((Number(ref.lip100 || 0) || 0) * 10) / 10;
              row.nutrition_source = ref.nutrition_source || 'reference';
              row.notes = [row.notes, 'Nutrition complétée depuis ' + (ref.nutrition_source === 'ciqual' ? 'CIQUAL' : 'la base personnelle')].filter(Boolean).join(' · ');
            }
            out.push(row);
          });
        }
        row.nutrition_source = row.nutrition_source || 'groq_vision';
        out.push(row);
        return null;
      });
    }, Promise.resolve()).then(function () { return out; });
  }

  function missingNutrition(suggestions) {
    return (Array.isArray(suggestions) ? suggestions : []).filter(function (x) { return !hasNutritionTotals(x); });
  }

  // Étape 5 : mise en forme finale pour le client (verbatim foodnoteCanonicalVisionSuggestionForClient).
  function canonicalForClient(item) {
    item = item || {};
    var qty = Math.max(1, Math.round(Number(item.qty != null ? item.qty : (item.defaut != null ? item.defaut : 100)) || 100));
    var kcal = Math.round(Number(item.kcal || 0) || 0);
    var prot = Math.round((Number(item.prot || 0) || 0) * 10) / 10;
    var gluc = Math.round((Number(item.gluc || 0) || 0) * 10) / 10;
    var lip = Math.round((Number(item.lip || 0) || 0) * 10) / 10;
    var kcal100 = Number(item.kcal100 || 0) > 0 ? Math.round(Number(item.kcal100)) : Math.round(kcal * 100 / qty);
    var prot100 = Number(item.prot100 || 0) > 0 ? Math.round(Number(item.prot100) * 10) / 10 : Math.round(prot * 1000 / qty) / 10;
    var gluc100 = Number(item.gluc100 || 0) > 0 ? Math.round(Number(item.gluc100) * 10) / 10 : Math.round(gluc * 1000 / qty) / 10;
    var lip100 = Number(item.lip100 || 0) > 0 ? Math.round(Number(item.lip100) * 10) / 10 : Math.round(lip * 1000 / qty) / 10;
    var nom = String(item.nom || item.name || 'Aliment IA').trim();
    return Object.assign({}, item, {
      nom: nom, name: nom, qty: qty, defaut: qty, unite: 'g',
      kcal: kcal, calories: kcal, energy_kcal: kcal,
      prot: prot, proteines: prot, 'protéines': prot, protein: prot, proteins: prot,
      gluc: gluc, glucides: gluc, carbs: gluc, carbohydrates: gluc,
      lip: lip, lipides: lip, fat: lip,
      kcal100: kcal100, kcal_100g: kcal100,
      prot100: prot100, prot_100g: prot100,
      gluc100: gluc100, gluc_100g: gluc100,
      lip100: lip100, lip_100g: lip100,
      nutrition: { kcal: kcal, prot: prot, gluc: gluc, lip: lip, kcal100: kcal100, prot100: prot100, gluc100: gluc100, lip100: lip100 },
      macros: { kcal: kcal, prot: prot, gluc: gluc, lip: lip }
    });
  }

  // --- Pipeline complet (équivalent du handler /api/groq/vision-meal) ---
  function visionMeal(opts) {
    opts = opts || {};
    var apiKey = getKey();
    if (!apiKey) {
      return Promise.reject(new Error(('Clé ' + (window.fnAiName ? window.fnAiName() : 'Groq') + ' absente. Renseigne ta clé dans la page IA pour activer l’analyse photo.')));
    }
    var image = String(opts.image || opts.imageDataUrl || opts.photo || '');
    if (!image) return Promise.reject(new Error('Photo plat : aucune image à analyser.'));
    var note = String(opts.note || opts.description || '').trim().slice(0, 600);
    var model = String(opts.model || VISION_MODEL).trim();

    var prompt = 'Tu es un assistant nutrition pour FoodNote. Analyse cette photo de repas.\n' +
      'Objectif : proposer des éléments nutritionnels saisissables, réutilisables et validables par l\'utilisateur.\n' +
      (note ? ('Contexte utilisateur optionnel : ' + note + '\n') : '') +
      'Réponds UNIQUEMENT en JSON valide, sans markdown.\n' +
      'Chaque suggestion DOIT contenir obligatoirement : nom, item_type, qty, kcal, prot, gluc, lip. Tu peux aussi ajouter kcal100/prot100/gluc100/lip100 si tu connais une valeur de référence.\n' +
      'Si tu reconnais un aliment ou un plat, tu DOIS estimer ses kcal/prot/gluc/lip pour la quantité consommée. N\'utilise jamais null, inconnu, N/A ou une chaîne vide pour ces valeurs.\n' +
      'Format exact :\n' +
      '{\n  "suggestions": [\n    {\n      "nom": "Poulet grillé",\n      "item_type": "aliment_simple",\n      "qty": 140,\n      "kcal": 230,\n      "prot": 35,\n      "gluc": 0,\n      "lip": 8,\n      "kcal100": 164,\n      "prot100": 25,\n      "gluc100": 0,\n      "lip100": 5.7,\n      "confidence_food": "high",\n      "confidence_quantity": "medium",\n      "decomposition_recommended": false,\n      "save_to_base": true,\n      "notes": "quantité à vérifier"\n    }\n  ]\n}\n' +
      'Règles de découpage :\n' +
      '- une suggestion = un élément nutritionnel saisissable, pas forcément un ingrédient brut ;\n' +
      '- sépare les éléments seulement s\'ils sont clairement distincts dans l\'assiette, estimables séparément et corrigeables séparément par l\'utilisateur ;\n' +
      '- garde les plats composés ou mélangés en une seule ligne générique : taboulé, lasagnes, couscous, paella, gratin, soupe, curry, pizza, pâtes bolognaise, salade composée mélangée ;\n' +
      '- ne décompose jamais automatiquement un plat composé en semoule/tomate/huile/etc. depuis une simple photo ;\n' +
      '- burger + frites = deux lignes si les frites sont séparées ; poulet + riz + haricots verts = trois lignes ; taboulé seul = une ligne ;\n' +
      '- nom doit rester réutilisable : "Taboulé", "Poulet grillé", "Riz cuit". N\'inclus pas date, restaurant, assiette ou contexte photo dans le nom ;\n' +
      '- item_type doit être l\'un de : aliment_simple, plat_compose, sauce_extra, boisson, incertain ;\n' +
      '- sauce/huile : ligne séparée seulement si visible, à part ou significative. Sinon note l\'incertitude dans notes ;\n' +
      '- qty en grammes consommés ; kcal/prot/gluc/lip pour cette quantité, pas pour 100 g ;\n' +
      '- kcal/prot/gluc/lip sont obligatoires pour chaque ligne et doivent être à la racine de chaque objet suggestion, pas dans un objet imbriqué nutrition/macros ; si l\'estimation est incertaine, fournis la meilleure estimation prudente et indique l\'incertitude dans notes ;\n' +
      '- les macros sont les totaux de la portion : exemple 180 g de taboulé = environ 270 kcal, pas les valeurs pour 100 g ;\n' +
      '- utilise confidence_food et confidence_quantity avec high, medium ou low ;\n' +
      '- si tu hésites entre détailler et regrouper, regroupe en plat_compose avec notes ;\n' +
      '- ne fais aucune phrase hors JSON.';

    var payload = {
      model: model, temperature: opts.temperature != null ? opts.temperature : 0.1,
      max_tokens: opts.max_tokens || 1400,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: image } }
      ] }]
    };

    return groqChat(apiKey, payload).then(function (content) {
      var parsed;
      try { parsed = JSON.parse(extractJsonBlock(content)); }
      catch (e) { var err = new Error(((window.fnAiName ? window.fnAiName() : 'Groq') + ' Vision : réponse non JSON exploitable.')); err.raw = content.slice(0, 1200); throw err; }
      var suggestions = normalizeSuggestions(parsed);
      // batch nutrition obligatoire (force) puis enrichissement local
      return completeNutrition(apiKey, model, suggestions, true).then(function (batch) {
        return enrich(batch.suggestions).then(function (enriched) {
          if (!enriched.length) {
            throw new Error(((window.fnAiName ? window.fnAiName() : 'Groq') + ' Vision n’a renvoyé aucune suggestion exploitable avec calories et macros. Reprends une photo plus nette ou ajoute une précision texte.'));
          }
          var missing = missingNutrition(enriched);
          if (missing.length) {
            var e2 = new Error(((window.fnAiName ? window.fnAiName() : 'Groq') + ' a identifié des aliments mais la nutrition n’a pas produit de calories/macros exploitables. Analyse refusée pour éviter un ajout incomplet.'));
            e2.missing_nutrition = missing.map(function (x) { return x.nom || x.name || 'Aliment IA'; });
            throw e2;
          }
          var finalSugg = enriched.map(canonicalForClient);
          return {
            ok: true,
            model: model,
            nutrition_completed: !!batch.completed,
            nutrition_mode: 'groq_batch_obligatoire_v4',
            suggestions: finalSugg,
            items: finalSugg,
            debug_nutrition: finalSugg.map(function (x) { return { nom: x.nom, qty: x.qty, kcal: x.kcal, prot: x.prot, gluc: x.gluc, lip: x.lip, source: x.nutrition_source || '' }; }),
            raw: content
          };
        });
      });
    });
  }

  // --- Appel Groq Vision JSON générique (équivalent foodnoteCallGroqVisionJson serveur) ---
  // image présent -> content array [text, image_url] ; sinon prompt texte simple.
  // response_format json_object ; renvoie l'objet JSON parsé (throw si non-JSON).
  function callVisionJson(apiKey, model, prompt, image, maxTokens, temperature) {
    var content = image
      ? [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }]
      : prompt;
    var payload = {
      model: model || VISION_MODEL,
      temperature: (temperature === undefined || temperature === null) ? 0.0 : temperature,
      max_tokens: maxTokens || 800,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: content }]
    };
    return groqChat(apiKey, payload).then(function (raw) {
      var parsed;
      try { parsed = JSON.parse(extractJsonBlock(raw)); }
      catch (e) { var err = new Error(((window.fnAiName ? window.fnAiName() : 'Groq') + ' Vision : réponse non JSON exploitable.')); err.statusCode = 502; throw err; }
      return { parsed: parsed, raw: raw };
    });
  }

  // --- Prompt tableau nutritionnel (verbatim serveur /nutrition-label-fallback) ---
  function nutritionLabelPrompt(ocrText) {
    return "Tu es un lecteur d'étiquette nutritionnelle pour FoodNote.\n" +
      "Objectif : extraire UNIQUEMENT les valeurs nutritionnelles POUR 100 g d'un produit. Si la photo contient aussi une colonne par portion, privilégie la colonne pour 100 g. Si seules des valeurs par portion existent avec un poids de portion clair, convertis en valeurs pour 100 g.\n" +
      (ocrText ? ("Texte OCR local fourni par FoodNote, possiblement faux :\n" + ocrText + "\n") : '') +
      "Réponds UNIQUEMENT en JSON valide, sans markdown, au format :\n" +
      "{\n" +
      '  "product_name": "Nom produit court",\n' +
      '  "per_100g": { "kcal": 82, "prot": 8.7, "gluc": 10, "lip": 0.2 },\n' +
      '  "confidence": "high|medium|low",\n' +
      '  "notes": "point à vérifier si nécessaire"\n' +
      "}\n" +
      "Règles :\n" +
      "- ne crée pas un repas ; il s'agit d'un aliment à enregistrer dans la base ;\n" +
      "- kcal/prot/gluc/lip sont obligatoires et numériques ;\n" +
      "- kcal = kilocalories, pas kJ ;\n" +
      "- prot/gluc/lip en grammes pour 100 g ;\n" +
      "- si une valeur est illisible, donne la meilleure lecture prudente et indique l'incertitude dans notes ;\n" +
      "- aucune écriture en base, seulement extraction.";
  }

  // --- Prompt recette photo (verbatim serveur /recipe-photo-fallback) ---
  function recipePhotoPrompt(ocrText, servings, eaten) {
    return "Tu es un assistant recette pour FoodNote. Lis cette photo de recette, liste d'ingrédients ou préparation.\n" +
      "Objectif : produire une recette structurée : ingrédients individuels éditables + total recette.\n" +
      (ocrText ? ("Texte OCR local fourni par FoodNote, possiblement faux :\n" + ocrText + "\n") : '') +
      "La recette fait environ " + servings + " portion(s). L'utilisateur mangera " + eaten + " portion(s), mais les valeurs demandées doivent rester POUR 100 g du plat complet.\n" +
      "Réponds UNIQUEMENT en JSON valide, sans markdown, au format :\n" +
      "{\n" +
      '  "recipe_name": "Nom du plat court",\n' +
      '  "servings": 8,\n' +
      '  "total_weight_g": 920,\n' +
      '  "ingredients": [\n' +
      "    {\n" +
      '      "name": "Courgettes",\n' +
      '      "quantity_g": 500,\n' +
      '      "unit": "g",\n' +
      '      "kcal": 85,\n' +
      '      "prot": 6.0,\n' +
      '      "gluc": 15.0,\n' +
      '      "lip": 1.5,\n' +
      '      "kcal100": 17,\n' +
      '      "prot100": 1.2,\n' +
      '      "gluc100": 3.0,\n' +
      '      "lip100": 0.3,\n' +
      '      "confidence": "high|medium|low",\n' +
      '      "save_to_base": true\n' +
      "    }\n" +
      "  ],\n" +
      '  "per_100g": { "kcal": 132, "prot": 6.5, "gluc": 9.8, "lip": 7.1 },\n' +
      '  "confidence": "high|medium|low",\n' +
      '  "notes": "quantités estimées à vérifier"\n' +
      "}\n" +
      "Règles :\n" +
      "- analyse la recette comme un plat complet ;\n" +
      "- estime les quantités manquantes de façon réaliste ;\n" +
      "- total_weight_g est le poids final estimé du plat ;\n" +
      "- kcal/prot/gluc/lip sont les valeurs pour 100 g du plat complet ;\n" +
      "- n'écris rien en SQLite ; l'utilisateur validera dans FoodNote.";
  }

  // Lecture locale d'un tableau nutritionnel par Groq Vision.
  // Renvoie le JSON Groq brut ({product_name, per_100g, confidence, notes}) digéré ensuite
  // par normalizeGroqNutritionLabelFallbackPayload côté 94.
  function nutritionLabel(opts) {
    opts = opts || {};
    var apiKey = getKey();
    if (!apiKey) return Promise.reject(new Error(('Clé ' + (window.fnAiName ? window.fnAiName() : 'Groq') + ' absente. Renseigne-la dans la page IA.')));
    var image = opts.image || opts.imageDataUrl || opts.photo || '';
    var ocrText = String(opts.ocrText || opts.text || '').trim().slice(0, 4000);
    if (!image && !ocrText) return Promise.reject(new Error(('Image ou texte OCR requis pour la relecture ' + (window.fnAiName ? window.fnAiName() : 'Groq') + '.')));
    var model = VISION_MODEL;
    return callVisionJson(apiKey, model, nutritionLabelPrompt(ocrText), image, 800, 0.0).then(function (r) {
      var p = r.parsed || {};
      p.ok = true;
      p.model = model;
      return p;
    });
  }

  // Lecture locale d'une recette photo par Groq Vision.
  // Renvoie le JSON Groq brut ({recipe_name, servings, total_weight_g, ingredients, per_100g, ...})
  // digéré ensuite par normalizeGroqRecipeFallbackPayload côté 94.
  function recipePhoto(opts) {
    opts = opts || {};
    var apiKey = getKey();
    if (!apiKey) return Promise.reject(new Error(('Clé ' + (window.fnAiName ? window.fnAiName() : 'Groq') + ' absente. Renseigne-la dans la page IA.')));
    var image = opts.image || opts.imageDataUrl || opts.photo || '';
    if (!image) return Promise.reject(new Error(('Aucune image de recette à envoyer à ' + (window.fnAiName ? window.fnAiName() : 'Groq') + '.')));
    var ocrText = String(opts.ocrText || opts.text || '').trim().slice(0, 5000);
    var servings = Math.max(1, jnum(opts.servings || opts.portions || 4, 4));
    var eaten = Math.max(0.1, jnum(opts.eaten || opts.consumed_servings || 1, 1));
    var model = VISION_MODEL;
    return callVisionJson(apiKey, model, recipePhotoPrompt(ocrText, servings, eaten), image, 2200, 0.1).then(function (r) {
      var p = r.parsed || {};
      p.ok = true;
      p.model = model;
      p.servings = p.servings || servings;
      return p;
    });
  }

  window.FoodNoteLocalGroqVision = {
    visionMeal: visionMeal,
    nutritionLabel: nutritionLabel,
    recipePhoto: recipePhoto,
    _normalizeSuggestions: normalizeSuggestions,
    _extractJsonBlock: extractJsonBlock,
    _batchNutritionPrompt: batchNutritionPrompt
  };
})();
