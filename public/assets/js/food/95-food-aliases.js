/*
 * FoodNote — Panneau « Aliments & noms alternatifs » (page Bases de données).
 *
 * Gère : logique du panneau de noms alternatifs et interactions avec l'API aliments.
 * Ne doit pas gérer : styles visuels (voir assets/css/modules/63-food-aliases-page.css).
 * Il rend dans #variants-root, hôte historique conservé pour compatibilité DOM, et
 * s'appuie uniquement sur l'API exposée par 97-food-add-domain-core.js :
 *   window.getBDD()                      -> liste des aliments de la base perso
 *   window.foodMergeAsAlias(dupId, keep)  -> fusionne un doublon dans un aliment
 *   window.foodRemoveAlias(id, alias)     -> retire un nom alternatif
 *
 * Modèle : UN SEUL aliment en base, retrouvable sous plusieurs libellés. Fusionner
 * un doublon le supprime de la base et transforme son nom en nom alternatif de
 * l'aliment conservé. L'historique n'est pas modifié (les lignes du journal
 * stockent des valeurs copiées, pas une référence vers la base).
 */
(function () {
  'use strict';

  var VERSION = 'food_aliases_brand_v1_20260917';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(x) { var n = Number(x); return isFinite(n) ? n : 0; }
  function brandOf(f) { return String(f && (f.marque || f.brand || f.brands) || '').split(',')[0].trim(); }
  function labelOf(f) { var b = brandOf(f); return String(f && f.nom || '') + (b ? ' · ' + b : ''); }
  function byNom(a, b) {
    var n = String(a && a.nom || '').localeCompare(String(b && b.nom || ''), 'fr');
    return n || brandOf(a).localeCompare(brandOf(b), 'fr');
  }

  function allFoods() {
    try {
      var list = (typeof window.getBDD === 'function') ? window.getBDD() : null;
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }

  function aliasesOf(f) {
    var raw = f && f.aliases;
    if (typeof raw === 'string') {
      var s = raw.trim();
      if (!s) return [];
      if (s.charAt(0) === '[') { try { raw = JSON.parse(s); } catch (e) { raw = s.split('|'); } }
      else raw = s.split('|');
    }
    if (!Array.isArray(raw)) return [];
    return raw.map(function (a) { return String(a == null ? '' : a).trim(); }).filter(Boolean);
  }

  function foodVals(f) {
    return num(f && f.kcal100) + ' kcal · ' + num(f && f.prot100) + 'P / ' +
      num(f && f.gluc100) + 'G / ' + num(f && f.lip100) + 'L (100 g)';
  }

  function render() {
    var root = document.getElementById('variants-root');
    if (!root) return;

    if (typeof window.getBDD !== 'function' || typeof window.foodMergeAsAlias !== 'function') {
      root.innerHTML = '<div class="fn-ui-muted">Module aliments pas encore prêt. Reviens dans un instant ou recharge la page.</div>';
      return;
    }

    var list = allFoods().filter(function (f) { return f && f.id != null; });
    if (!list.length) {
      root.innerHTML = '<div class="fn-ui-muted">Ta base perso est vide pour l’instant. Ajoute des aliments, puis reviens ici pour regrouper les doublons.</div>';
      return;
    }

    var options = list.slice().sort(byNom).map(function (f) {
      return '<option value="' + esc(f.id) + '">' + esc(labelOf(f)) + '</option>';
    }).join('');

    var withAliases = list.filter(function (f) { return aliasesOf(f).length; }).sort(byNom);
    var groupsHtml = withAliases.length ? withAliases.map(function (f) {
      return '<div class="fna-group">' +
        '<div class="fna-main"><b>' + esc(labelOf(f)) + '</b> <span class="fn-ui-muted">' + esc(foodVals(f)) + '</span></div>' +
        '<div class="fna-list">' + aliasesOf(f).map(function (a) {
          return '<div class="fna-item"><span>= ' + esc(a) + '</span>' +
            '<button type="button" class="fn-ui-button fn-btn fna-del" data-id="' + esc(f.id) + '" data-alias="' + esc(a) + '">retirer</button></div>';
        }).join('') + '</div>' +
        '</div>';
    }).join('') : '<div class="fn-ui-muted">Aucun nom alternatif pour l’instant. Fusionne deux doublons ci-dessus : il ne restera qu’un aliment, trouvable sous les deux noms.</div>';

    root.innerHTML =
      '<div class="fna-form">' +
        '<div class="fna-row">' +
          '<select class="fna-sel-dup" aria-label="Doublon à absorber">' + options + '</select>' +
          '<span class="fn-ui-plain-note">est la même chose que</span>' +
          '<select class="fna-sel-keep" aria-label="Aliment conservé">' + options + '</select>' +
          '<button type="button" class="fn-ui-button fn-ui-button-primary fn-btn fna-merge">Fusionner</button>' +
        '</div>' +
        '<div class="fna-msg fn-ui-muted">Le premier disparaît de la base ; son nom devient un nom alternatif du second. Ton historique n’est pas modifié.</div>' +
      '</div>' +
      '<div class="fna-groups">' + groupsHtml + '</div>';

    var mergeBtn = root.querySelector('.fna-merge');
    if (mergeBtn) mergeBtn.onclick = function () {
      var d = root.querySelector('.fna-sel-dup');
      var k = root.querySelector('.fna-sel-keep');
      var msg = root.querySelector('.fna-msg');
      if (!d || !k) return;
      if (d.value === k.value) { if (msg) msg.textContent = '⚠️ Choisis deux aliments différents.'; return; }
      var dupName = d.options[d.selectedIndex] ? d.options[d.selectedIndex].text : '';
      var keepName = k.options[k.selectedIndex] ? k.options[k.selectedIndex].text : '';
      if (!window.confirm('Fusionner ?\n\n« ' + dupName + ' » sera supprimé de la base.\n« ' + keepName + ' » restera, et sera aussi trouvable sous le nom « ' + dupName + ' ».')) return;
      try {
        window.foodMergeAsAlias(d.value, k.value);
        render();
      } catch (e) {
        if (msg) msg.textContent = '⚠️ ' + (e && e.message ? e.message : e);
      }
    };

    Array.prototype.forEach.call(root.querySelectorAll('.fna-del'), function (btn) {
      btn.onclick = function () {
        try { window.foodRemoveAlias(btn.getAttribute('data-id'), btn.getAttribute('data-alias')); render(); } catch (e) { fnSwallow('95-food-aliases:121', e); }
      };
    });
  }

  window.FoodNoteFoodAliases = { render: render, VERSION: VERSION };
  // Compatibilité avec l'ancien bouton/nom de module pendant la migration du DOM.
  window.FoodNoteVariants = window.FoodNoteFoodAliases;

  // Rendu à l'ouverture de la page « Bases de données » + un rendu initial.
  function hook() {
    var nav = document.getElementById('nav-bases');
    if (nav && !nav.__fnaHooked) {
      nav.__fnaHooked = true;
      nav.addEventListener('click', function () { setTimeout(render, 60); });
    }
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hook, { once:true });
  else hook();
  window.addEventListener('foodnote:food-add-domain:ready', function () { setTimeout(render, 0); });
})();
