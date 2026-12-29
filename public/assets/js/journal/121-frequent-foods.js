/*
 * FoodNote — 121-frequent-foods.js
 * Rôle : Calculer les aliments fréquents par repas et ajouter le bouton étoile à côté du bouton “+” des repas.
 * Ne doit pas gérer : le rendu CSS, les styles inline, les modules Journal, SQLite serveur ou l’import de données alimentaires.
 */
(function () {
  if (window.__fnFrequentFoods) return;
  window.__fnFrequentFoods = true;

  var BTN_CLASS = 'fn-freq-btn';
  var BUBBLE_ID = 'fn-freq-bubble';
  var cache = null, cacheAt = 0;

  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  }
  function r0(n) { return Math.round(Number(n) || 0); }
  function r1(n) { return Math.round((Number(n) || 0) * 10) / 10; }
  function per100(v100, total, qty) {
    if (v100 !== undefined && v100 !== null && v100 !== '') return Number(v100) || 0;
    if (total !== undefined && qty > 0) return (Number(total) || 0) / qty * 100;
    return undefined;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Date locale (pas UTC) au format YYYY-MM-DD, pour matcher le format des entrées.
  function isoDateOffset(offsetDays) {
    var d = new Date();
    d.setDate(d.getDate() + (offsetDays || 0));
    var y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  /* --- agrégation de l'historique --------------------------------------- */
  async function getEntries() {
    try {
      if (typeof window.loadEntriesFullNative === 'function') return await window.loadEntriesFullNative();
    } catch (e) { fnSwallow('121-frequent-foods:39', e); }
    return (window._db && window._db.journal_entries) || [];
  }

  async function computeFrequents(force) {
    if (cache && !force && (Date.now() - cacheAt < 120000)) return cache;
    var entries = await getEntries();
    var byMeal = {};
    (entries || []).forEach(function (e) {
      ((e && e.aliments) || []).forEach(function (a) {
        var nom = (a.nom || a.name || '').trim();
        var qty = Number(a.qty) || 0;
        if (!nom || qty <= 0) return;
        var meal = a.meal || 'lunch';
        var key = norm(nom);
        byMeal[meal] = byMeal[meal] || {};
        var g = byMeal[meal][key] || (byMeal[meal][key] = { nom: nom, count: 0, qtys: {}, bddId: a.bddId || null });
        g.count++;
        var qk = String(r0(qty));
        g.qtys[qk] = (g.qtys[qk] || 0) + 1;
        var k = per100(a.kcal100, a.kcal, qty), p = per100(a.prot100, a.prot, qty),
            gl = per100(a.gluc100, a.gluc, qty), l = per100(a.lip100, a.lip, qty);
        if (g.k === undefined && k !== undefined) g.k = k;
        if (g.p === undefined && p !== undefined) g.p = p;
        if (g.gl === undefined && gl !== undefined) g.gl = gl;
        if (g.l === undefined && l !== undefined) g.l = l;
        if (!g.bddId && a.bddId) g.bddId = a.bddId;
      });
    });
    var out = {};
    Object.keys(byMeal).forEach(function (meal) {
      var arr = Object.keys(byMeal[meal]).map(function (key) {
        var g = byMeal[meal][key], bestQ = 0, bestC = -1;
        Object.keys(g.qtys).forEach(function (q) { if (g.qtys[q] > bestC) { bestC = g.qtys[q]; bestQ = Number(q); } });
        return { nom: g.nom, qty: bestQ || 100, count: g.count, bddId: g.bddId,
          kcal100: r0(g.k || 0), prot100: r1(g.p || 0), gluc100: r1(g.gl || 0), lip100: r1(g.l || 0) };
      });
      arr.sort(function (a, b) { return b.count - a.count; });
      out[meal] = arr.slice(0, 8);
    });
    cache = out; cacheAt = Date.now();
    return out;
  }

  // Aliments mangés HIER pour ce repas — pas d'agrégation/tri par fréquence,
  // on liste tel quel ce qui a été loggé, dans l'ordre où c'était saisi.
  async function computeYesterday(meal) {
    var entries = await getEntries();
    var yISO = isoDateOffset(-1);
    var entry = (entries || []).find(function (e) { return e && e.date === yISO; });
    var aliments = (entry && entry.aliments) || [];
    return aliments.filter(function (a) { return (a.meal || 'lunch') === meal; }).map(function (a) {
      var qty = Number(a.qty) || 0;
      var nom = (a.nom || a.name || '').trim();
      return {
        nom: nom, qty: qty || 100, bddId: a.bddId || null,
        kcal100: r0(per100(a.kcal100, a.kcal, qty) || 0),
        prot100: r1(per100(a.prot100, a.prot, qty) || 0),
        gluc100: r1(per100(a.gluc100, a.gluc, qty) || 0),
        lip100: r1(per100(a.lip100, a.lip, qty) || 0)
      };
    }).filter(function (it) { return it.nom; });
  }

  /* Les styles .fn-freq-* sont dans modules/57-frequent-foods.css. */

  /* --- bulle ------------------------------------------------------------ */
  // La bulle Fréquents/Hier est un popover ancré au bouton étoile.
  // Contrairement à une fenêtre fixe indépendante, sa position est recalculée
  // sur les scrolls (y compris ceux d'un conteneur interne) afin que l'écart
  // bouton -> bulle reste constant. Le mobile conserve sa feuille basse.
  var bubbleAnchor = null;
  var bubblePlacement = null;
  var bubblePositionRaf = 0;
  var bubbleScrollBound = false;

  function stopBubbleTracking() {
    if (bubblePositionRaf) {
      cancelAnimationFrame(bubblePositionRaf);
      bubblePositionRaf = 0;
    }
    if (bubbleScrollBound) {
      document.removeEventListener('scroll', scheduleBubblePosition, true);
      window.removeEventListener('scroll', scheduleBubblePosition, true);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('scroll', scheduleBubblePosition);
      }
      bubbleScrollBound = false;
    }
    bubbleAnchor = null;
    bubblePlacement = null;
  }

  function closeBubble() {
    stopBubbleTracking();
    var b = document.getElementById(BUBBLE_ID);
    if (b) b.remove();
    document.removeEventListener('click', onDocClick, true);
  }

  function scheduleBubblePosition() {
    if (bubblePositionRaf) return;
    bubblePositionRaf = requestAnimationFrame(function () {
      bubblePositionRaf = 0;
      positionBubbleFromAnchor(false);
    });
  }

  function positionBubbleFromAnchor(choosePlacement) {
    var b = document.getElementById(BUBBLE_ID);
    var anchor = bubbleAnchor;
    if (!b || !anchor || !anchor.isConnected) {
      if (b) closeBubble();
      return;
    }

    // La feuille basse mobile reste pilotée uniquement par le CSS.
    if (window.innerWidth <= 520 || b.classList.contains('is-mobile-sheet')) return;

    var rc = anchor.getBoundingClientRect();
    var w = b.offsetWidth || 360;
    var viewportHeight = window.innerHeight;
    var edge = 12;
    var gap = 12;
    var left = Math.min(Math.max(edge, rc.right - w), Math.max(edge, window.innerWidth - w - edge));

    // À chaque mesure "forte" (ouverture / changement d'onglet), on enlève
    // d'abord la contrainte précédente afin de choisir le côté sur la hauteur
    // réellement souhaitée par le contenu.
    if (choosePlacement) b.style.removeProperty('--fn-popover-max-height');
    var desiredHeight = Math.min(b.scrollHeight || b.offsetHeight || 0, Math.max(1, viewportHeight - edge * 2));
    var spaceBelow = Math.max(1, viewportHeight - rc.bottom - gap - edge);
    var spaceAbove = Math.max(1, rc.top - gap - edge);

    if (choosePlacement || !bubblePlacement) {
      bubblePlacement = (spaceBelow >= Math.min(220, Math.max(1, desiredHeight)) || spaceBelow >= spaceAbove) ? 'below' : 'above';
      b.dataset.placement = bubblePlacement;
    }

    // Le shell reste attaché au bouton, mais sa hauteur suit l'espace réellement
    // disponible de ce côté. Le corps interne devient alors scrollable au lieu
    // de déborder visuellement hors du fond arrondi.
    var sideSpace = bubblePlacement === 'below' ? spaceBelow : spaceAbove;
    b.style.setProperty('--fn-popover-max-height', Math.floor(sideSpace) + 'px');

    b.style.left = Math.round(left) + 'px';
    if (bubblePlacement === 'above') {
      b.style.top = Math.round(rc.top - b.offsetHeight - gap) + 'px';
    } else {
      b.style.top = Math.round(rc.bottom + gap) + 'px';
    }

    var arrowX = Math.max(28, Math.min(w - 28, rc.left + rc.width / 2 - left));
    b.style.setProperty('--fn-popover-arrow-x', Math.round(arrowX) + 'px');
  }

  function startBubbleTracking(anchor) {
    stopBubbleTracking();
    bubbleAnchor = anchor;
    document.addEventListener('scroll', scheduleBubblePosition, true);
    window.addEventListener('scroll', scheduleBubblePosition, true);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('scroll', scheduleBubblePosition, { passive: true });
    }
    bubbleScrollBound = true;
  }

  function onDocClick(e) {
    var b = document.getElementById(BUBBLE_ID);
    if (b && !b.contains(e.target) && !(e.target.closest && e.target.closest('.' + BTN_CLASS))) closeBubble();
  }
  function toast(msg) {
    var t = document.getElementById('fn-freq-toast') || document.createElement('div');
    t.id = 'fn-freq-toast';
    t.className = 'fn-freq-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('is-visible'); });
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('is-visible'); }, 1600);
  }

  var lastTab = 'freq'; // mémorise le dernier onglet choisi, partagé entre les repas

  function itemsHTML(items, emptyMsg) {
    if (!items.length) return '<div class="fn-freq-empty">' + emptyMsg + '</div>';
    return items.map(function (it, i) {
      return '<button type="button" class="fn-freq-item fn-popover-control" data-i="' + i + '">' +
        '<div class="fn-freq-main"><div class="fn-freq-name">' + esc(it.nom) + '</div>' +
        '<div class="fn-freq-macros"><span class="mk">\uD83D\uDD25 ' + it.kcal100 + '</span><span class="mp">\uD83C\uDF56 ' + it.prot100 + '</span><span class="mg">\uD83C\uDF5E ' + it.gluc100 + '</span><span class="ml">\uD83E\uDD51 ' + it.lip100 + '</span></div></div>' +
        '<span class="fn-freq-qty">' + r0(it.qty) + ' g</span></button>';
    }).join('');
  }

  function wireItemClicks(root, items, meal, sourceTag) {
    root.querySelectorAll('.fn-freq-item').forEach(function (el) {
      el.addEventListener('click', function () {
        var it = items[Number(el.getAttribute('data-i'))];
        if (!it) return;
        try {
          window.addCustomAliment({
            nom: it.nom, defaut: it.qty,
            kcal100: it.kcal100, prot100: it.prot100, gluc100: it.gluc100, lip100: it.lip100,
            bddId: it.bddId || null, source: sourceTag, meal: meal, forceNutritionUpdate: true
          });
          toast('\u2713 ' + it.nom + ' ajout\u00e9 (' + r0(it.qty) + ' g)');
        } catch (e) { console.warn('[FoodNote] freq add', e); }
        closeBubble();
      });
    });
  }

  async function renderTab(tab, meal, bodyEl) {
    lastTab = tab;
    bodyEl.innerHTML = '<div class="fn-freq-empty">Chargement\u2026</div>';
    if (tab === 'hier') {
      var items = [];
      try { items = await computeYesterday(meal); } catch (e) { fnSwallow('121-frequent-foods:256', e); }
      bodyEl.innerHTML = itemsHTML(items, 'Tu n\u2019as rien logg\u00e9 hier pour ce repas.');
      wireItemClicks(bodyEl, items, meal, 'yesterday');
    } else {
      var data = {};
      try { data = await computeFrequents(false); } catch (e) { fnSwallow('121-frequent-foods:261', e); }
      var freqItems = data[meal] || [];
      bodyEl.innerHTML = itemsHTML(freqItems, 'Pas encore d\'historique pour ce repas.<br>Ajoute des aliments, ils appara\u00eetront ici.');
      wireItemClicks(bodyEl, freqItems, meal, 'history');
    }
  }

  async function openBubble(meal, anchor, mealLabel) {
    closeBubble();
    var b = document.createElement('div');
    b.id = BUBBLE_ID;
    b.className = 'fn-anchored-popover';
    b.setAttribute('role', 'dialog');
    b.setAttribute('aria-label', 'Aliments fréquents pour ' + (mealLabel || meal));
    var head =
      '<div class="fn-anchored-popover__pointer" aria-hidden="true"></div>' +
      '<div class="fn-anchored-popover__head">' +
        '<div class="fn-anchored-popover__title">' +
          '<span class="fn-anchored-popover__icon" aria-hidden="true">\u2B50</span>' +
          '<div class="fn-anchored-popover__copy">' +
            '<strong class="fn-anchored-popover__heading">Ajouter au ' + esc(mealLabel || meal) + '</strong>' +
            '<small class="fn-anchored-popover__subtitle">Retrouve rapidement tes habitudes et le repas d\u2019hier.</small>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="fn-anchored-popover__close fn-popover-control" data-freq-close="1" aria-label="Fermer">\u00d7</button>' +
      '</div>' +
      '<div class="fn-anchored-popover__body">' +
        '<div class="fn-freq-tabs">' +
          '<button type="button" class="fn-freq-tab fn-popover-control" data-tab="freq">\u2B50 Fr\u00e9quents</button>' +
          '<button type="button" class="fn-freq-tab fn-popover-control" data-tab="hier">\uD83D\uDCC5 Hier</button>' +
        '</div>' +
        '<div class="fn-freq-body" id="fn-freq-body"></div>' +
      '</div>';
    b.innerHTML = head;
    document.body.appendChild(b);

    b.querySelector('[data-freq-close]').addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      closeBubble();
    });

    // Feuille basse sur mobile ; popover ancré au bouton étoile sur desktop.
    var isMobile = window.innerWidth <= 520;
    b.classList.toggle('is-mobile-sheet', isMobile);
    if (!isMobile) {
      startBubbleTracking(anchor);
      // Position provisoire pendant le chargement, puis position finale après rendu
      // des aliments (la hauteur réelle de la bulle est alors connue).
      positionBubbleFromAnchor(true);
    }

    var bodyEl = b.querySelector('#fn-freq-body');
    var tabBtns = b.querySelectorAll('.fn-freq-tab');
    function setActiveTab(tab) {
      tabBtns.forEach(function (t) { t.classList.toggle('is-active', t.getAttribute('data-tab') === tab); });
    }
    tabBtns.forEach(function (t) {
      t.addEventListener('click', function () {
        var tab = t.getAttribute('data-tab');
        setActiveTab(tab);
        renderTab(tab, meal, bodyEl);
      });
    });
    setActiveTab(lastTab);
    await renderTab(lastTab, meal, bodyEl);
    if (!isMobile && document.getElementById(BUBBLE_ID) === b) {
      positionBubbleFromAnchor(true);
    }

    setTimeout(function () { document.addEventListener('click', onDocClick, true); }, 0);
  }

  /* --- injection du bouton à côté du "+" -------------------------------- */
  function ensureButtons() {
    var addBtns = document.querySelectorAll('.meal-group[data-meal] .meal-group-add-btn');
    addBtns.forEach(function (add) {
      if (add.nextElementSibling && add.nextElementSibling.classList && add.nextElementSibling.classList.contains(BTN_CLASS)) return;
      var group = add.closest('.meal-group[data-meal]');
      if (!group) return;
      var meal = group.getAttribute('data-meal');
      var label = (group.querySelector('.meal-group-title') || {}).textContent || meal;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = BTN_CLASS;
      btn.title = 'Aliments fr\u00e9quents & hier \u2014 ' + label;
      btn.setAttribute('aria-label', btn.title);
      btn.textContent = '\u2B50';
      btn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        openBubble(meal, btn, (label || '').trim());
      });
      add.parentNode.insertBefore(btn, add.nextSibling);
    });
  }

  var scheduled = false;
  function schedule() { if (scheduled) return; scheduled = true; requestAnimationFrame(function () { scheduled = false; ensureButtons(); }); }
  try { new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) { fnSwallow('121-frequent-foods:359', e); }
  window.addEventListener('resize', closeBubble);
  if (document.readyState !== 'loading') ensureButtons();
  else document.addEventListener('DOMContentLoaded', ensureButtons);
})();
