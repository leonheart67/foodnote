/*
 * 125-adaptive-target.js — Objectif adaptatif (maintenance mesurée -> phase active)
 * --------------------------------------------------------------------------------
 * Mesure ta maintenance réelle (TDEE) à partir des apports loggés et de la tendance
 * de poids, puis l'INJECTE dans le calcul de ta PHASE ACTIVE (via 50 :
 * foodnotePhaseTargetsFromTDEE). La phase applique son propre déficit/surplus et
 * recalcule kcal + macros.
 *
 *   TDEE_mesuré ≈ apport_moyen − (pente_poids_kg_par_jour × 7700)
 *   cibles      = phase_active.appliquée_à(TDEE_effectif)
 *
 * ── CORRECTIF ARCHITECTURE (séparation calcul / affichage / application) ──
 * AVANT : l'auto-apply (applyTargets) était appelé DANS render(). Comme render()
 * tourne à chaque affichage de la page Objectif, au boot, au retour premier plan,
 * et que compute() lit getEntries() (historique parfois partiel au boot), la cible
 * profil était écrasée par une valeur calculée sur des données incomplètes, puis
 * POSTée au serveur -> divergence/régression/flash entre appareils.
 *
 * MAINTENANT :
 *  - render() AFFICHE seulement, ne mute jamais l'état.
 *  - l'application auto se fait dans maybeAutoApply(), appelée une seule fois par
 *    cycle, APRÈS que l'historique soit chargé (garde _autoApplyChecked), au plus
 *    une fois tous les 7 jours, et seulement si la confiance n'est pas faible.
 *  - garde supplémentaire : on n'applique pas si l'historique a trop peu de jours
 *    par rapport à ce qu'on a déjà vu (anti-écrasement sur données partielles).
 *
 * 100 % côté client. N'écrit les cibles qu'au palier (7 j) ou clic Appliquer.
 */
(function () {
  'use strict';
  var KCAL_PER_KG = 7700;
  var WINDOW_DAYS = 14;
  var KCAL_FLOOR = 500;
  var EWMA_ALPHA = 0.25;
  var REJUDGE_DAYS = 12;        // délai mini entre deux ajustements (~10-14 j)
  var MAX_STEP_KCAL = 150;      // pas borné par ajustement
  var DEADBAND_PCT = 0.10;      // zone morte : écart de vitesse toléré (%/sem)
  var ADHERENCE_TOL = 0.12;     // apport moyen doit être à ±12 % de la cible
  var CONF_WEIGHT = { 'élevée': 1.0, 'moyenne': 0.7, 'faible': 0.4 };
  // La zone morte protège contre le bruit d'une pesée isolée, mais une zone morte
  // fixe (0,10 %/sem) est déjà franchie par UN SEUL matin un peu haut quand on a
  // très peu de pesées (le lissage EWMA n'a pas encore d'inertie et la régression
  // donne un poids disproportionné au dernier point). On élargit donc la zone
  // morte quand la confiance est faible — exactement l'inverse de CONF_WEIGHT,
  // qui lui pondère le TDEE mesuré mais ne protégeait jamais la décision d'agir.
  var CONF_DEADBAND_MULT = { 'élevée': 1, 'moyenne': 2, 'faible': 3.5 };
  // Vitesse de poids VISÉE par phase, en % du poids corporel / semaine.
  var PHASE_TARGET_PCT_WEEK = {
    prise: 0.30, reverse: 0.10, recomp: 0.0, maint: 0.0, maintenance: 0.0,
    perte: -0.50, sechage: -0.75
  };

  // Verrou : l'auto-apply n'est tenté qu'une fois par chargement de page, et
  // seulement après que l'historique paraisse stable.
  var _autoApplyDone = false;
  // Mémorise le plus grand nombre de jours loggés vu dans cette session, pour
  // détecter un historique encore partiel (anti-écrasement au boot).
  var _maxLoggedSeen = 0;

  function $(id) { return document.getElementById(id); }
  function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }
  function todayISO() { return foodnoteLocalISODate(); }
  function addDaysISO(iso, n) { return new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10); }
  function frDate(iso) { if (!iso) return ''; var p = String(iso).split('-'); return p.length === 3 ? p[2] + '/' + p[1] : iso; }
  function lastAutoApply() {
    try { return (typeof safeLocalGet === 'function') ? (safeLocalGet('foodnote_adapt_last_apply', '') || '') : (localStorage.getItem('foodnote_adapt_last_apply') || ''); }
    catch (e) { return ''; }
  }
  function setLastAutoApply(iso) {
    try { if (typeof safeLocalSet === 'function') safeLocalSet('foodnote_adapt_last_apply', iso); else localStorage.setItem('foodnote_adapt_last_apply', iso); }
    catch (e) { fnSwallow('125-adaptive-target:71', e); }
  }
  function readSeries() {
    var entries = (typeof getEntries === 'function' ? getEntries() : []) || [];
    return entries
      .filter(function (e) { return e && e.date; })
      .map(function (e) { var m = e.macros || {}; return { date: e.date, kcal: Number(m.kcal || 0), poids: Number(e.poids || 0) }; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  function smoothWeights(points) {
    var out = [], trend = null;
    for (var i = 0; i < points.length; i++) {
      trend = trend == null ? points[i].kg : EWMA_ALPHA * points[i].kg + (1 - EWMA_ALPHA) * trend;
      out.push({ x: points[i].x, kg: trend });
    }
    return out;
  }
  function linregSlope(pts) {
    var n = pts.length;
    if (n < 2) return { slope: 0, r2: 0, n: n };
    var sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    for (var i = 0; i < n; i++) { var x = pts[i].x, y = pts[i].kg; sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y; }
    var denom = (n * sxx - sx * sx);
    if (denom === 0) return { slope: 0, r2: 0, n: n };
    var slope = (n * sxy - sx * sy) / denom;
    var rNum = (n * sxy - sx * sy);
    var rDen = Math.sqrt(denom * (n * syy - sy * sy));
    return { slope: slope, r2: rDen === 0 ? 0 : Math.pow(rNum / rDen, 2), n: n };
  }
  function currentTargets() {
    var p = (typeof PROFIL === 'object' && PROFIL) ? PROFIL : (window.PROFIL || {});
    return {
      kcal: Math.round(Number(p.cibleKcal || 0)),
      prot: Math.round(Number(p.cibleProt || 0)),
      gluc: Math.round(Number(p.cibleGluc || 0)),
      lip: Math.round(Number(p.cibleLip || 0))
    };
  }
  function compute() {
    var rows = readSeries();
    if (!rows.length) return { ok: false, reason: 'no_data' };
    var lastDate = rows[rows.length - 1].date;
    var windowRows = rows.filter(function (r) { return daysBetween(r.date, lastDate) <= WINDOW_DAYS - 1; });
    var loggedDays = windowRows.filter(function (r) { return r.kcal >= KCAL_FLOOR; });
    var meanIntake = loggedDays.length ? loggedDays.reduce(function (s, r) { return s + r.kcal; }, 0) / loggedDays.length : 0;
    var wPoints = windowRows.filter(function (r) { return r.poids > 0; });
    var firstW = wPoints.length ? wPoints[0].date : lastDate;
    var ptsRaw = wPoints.map(function (r) { return { x: daysBetween(firstW, r.date), kg: r.poids }; });
    var reg = linregSlope(smoothWeights(ptsRaw));
    var weighIns = wPoints.length;
    var spanDays = wPoints.length ? daysBetween(wPoints[0].date, wPoints[wPoints.length - 1].date) : 0;
    if (loggedDays.length < 4 || weighIns < 3 || spanDays < 7) {
      return { ok: false, reason: 'insufficient', loggedDays: loggedDays.length, weighIns: weighIns, spanDays: spanDays };
    }
    var measuredTDEE = Math.round(meanIntake - reg.slope * KCAL_PER_KG);
    if (typeof foodnotePhaseTargetsFromTDEE !== 'function') return { ok: false, reason: 'no_phase' };
    var base = foodnotePhaseTargetsFromTDEE();
    if (!base) return { ok: false, reason: 'profile' };
    var conf = 'faible';
    if (weighIns >= 8 && loggedDays.length >= 10 && reg.r2 >= 0.25) conf = 'élevée';
    else if (weighIns >= 5 && loggedDays.length >= 7) conf = 'moyenne';
    var w = CONF_WEIGHT[conf];
    var effTDEE = Math.round(w * measuredTDEE + (1 - w) * base.tdeeStatic);

    // ── Contrôleur piloté par la phase ────────────────────────────────────────
    // On compare la vitesse de poids RÉELLE à la vitesse VISÉE par la phase active
    // et on corrige les calories pour combler l'écart — seulement si l'apport a été
    // respecté (sinon le levier c'est l'adhérence). Zone morte + pas borné = stable.
    var poids = base.poids || 0;
    var phaseKey = base.activePhaseKey;
    var targetPct = PHASE_TARGET_PCT_WEEK[phaseKey];
    if (targetPct == null) targetPct = 0;
    var actualPct = poids > 0 ? (reg.slope * 7) / poids * 100 : 0;
    var gapPct = targetPct - actualPct;

    var cur = currentTargets();
    var haveTarget = cur.kcal > 0;
    var adherenceOk = haveTarget && Math.abs(meanIntake - cur.kcal) / cur.kcal <= ADHERENCE_TOL;

    var newKcal, deltaKcal = 0, ctrl;
    var effDeadbandPct = DEADBAND_PCT * (CONF_DEADBAND_MULT[conf] || 1);
    if (!haveTarget) {
      // Amorçage : aucune cible existante -> on part de la maintenance mesurée
      // passée dans la phase (surplus/déficit propre à la phase).
      var seed = foodnotePhaseTargetsFromTDEE(effTDEE);
      newKcal = seed ? seed.kcal : Math.round(effTDEE);
      ctrl = 'seed';
    } else if (!adherenceOk) {
      newKcal = cur.kcal; ctrl = 'adherence';
    } else if (Math.abs(gapPct) < effDeadbandPct) {
      newKcal = cur.kcal; ctrl = 'ontrack';
    } else {
      var deltaRaw = (gapPct / 100 * poids) * KCAL_PER_KG / 7;
      deltaKcal = Math.max(-MAX_STEP_KCAL, Math.min(MAX_STEP_KCAL, Math.round(deltaRaw)));
      newKcal = cur.kcal + deltaKcal;
      ctrl = deltaKcal > 0 ? 'up' : 'down';
    }
    newKcal = Math.round(newKcal / 5) * 5;

    var tgt = foodnotePhaseTargetsFromTDEE(effTDEE, { forceKcal: newKcal });
    if (!tgt) return { ok: false, reason: 'profile' };
    return {
      ok: true,
      measuredTDEE: measuredTDEE,
      staticTDEE: base.tdeeStatic,
      effTDEE: effTDEE,
      phaseLabel: (tgt.phase.icon ? tgt.phase.icon + ' ' : '') + (tgt.phase.label || 'phase'),
      phaseKey: phaseKey,
      kcal: tgt.kcal, prot: tgt.prot, gluc: tgt.gluc, lip: tgt.lip,
      current: cur,
      meanIntake: Math.round(meanIntake),
      slopeKgWeek: +(reg.slope * 7).toFixed(2),
      targetPct: targetPct, actualPct: +actualPct.toFixed(2),
      deltaKcal: deltaKcal, ctrl: ctrl, adherenceOk: adherenceOk,
      weighIns: weighIns, loggedDays: loggedDays.length, r2: +reg.r2.toFixed(2),
      conf: conf, blended: w < 1, effDeadbandPct: +effDeadbandPct.toFixed(2)
    };
  }
  function applyTargets(r, btn) {
    try {
      if (typeof saveProfil === 'function') {
        var p = (typeof loadProfil === 'function')
          ? loadProfil()
          : ((typeof PROFIL === 'object' && PROFIL) ? Object.assign({}, PROFIL) : {});
        p.cibleKcal = r.kcal; p.cibleProt = r.prot; p.cibleGluc = r.gluc; p.cibleLip = r.lip;
        saveProfil(p);
        // POST explicite avec le flag applyTarget pour imposer cette cible côté serveur
        // (sinon la cible SQL figée prime et écrase la valeur adaptative).
        try {
          var _be = (window.FoodNoteStorage && window.FoodNoteStorage.backend) || window.FOODNOTE_STORAGE_BACKEND;
          if (typeof fetch === 'function' && _be !== 'local') {
            var _payload = Object.assign({}, p, { applyTarget: true });
            fetch('/api/profile', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(_payload) })
              .catch(function(e){ try{ console.warn('applyTarget POST', e); }catch (_) { fnSwallow('125-adaptive-target:204', _); } });
          }
        } catch (e) { fnSwallow('125-adaptive-target:206', e); }
        if (typeof foodnotePinTargets === 'function') foodnotePinTargets(r.kcal, r.prot, r.gluc, r.lip);
      }
      if ($('cfg-kcal')) $('cfg-kcal').value = r.kcal;
      if ($('cfg-prot')) $('cfg-prot').value = r.prot;
      if ($('cfg-gluc')) $('cfg-gluc').value = r.gluc;
      if ($('cfg-lip')) $('cfg-lip').value = r.lip;
      if (btn) { btn.textContent = '✓ Cibles appliquées'; btn.disabled = true; }
      if (typeof renderObjectif === 'function') renderObjectif();
      if (typeof updateMacros === 'function') updateMacros();
      if (typeof window.foodnoteRefreshJournalMutationViews === 'function') window.foodnoteRefreshJournalMutationViews('adaptive-target', { journalCarousel: true, phaseMini: true, dashboard: true, recap: true });
    } catch (e) { /* silencieux */ }
  }

  // Décide d'appliquer un palier automatiquement — HORS render, une seule fois par
  // cycle, après stabilisation de l'historique. Renvoie l'autoState à afficher.
  function decideAutoState(r, opts) {
    opts = opts || {};
    if (!r || !r.ok) return r;
    var today = todayISO();
    var last = lastAutoApply();
    var changed = !r.current || r.current.kcal !== r.kcal || r.current.prot !== r.prot || r.current.gluc !== r.gluc || r.current.lip !== r.lip;
    var due = !last || daysBetween(last, today) >= REJUDGE_DAYS;
    if (r.conf === 'faible') { r.autoState = 'manual'; return r; }
    if (!changed) { r.autoState = 'synced'; return r; }
    if (!due) { r.autoState = 'pending'; r.nextApply = addDaysISO(last, REJUDGE_DAYS); return r; }
    // due && changed && conf ok : éligible à l'application.
    if (opts.allowApply) {
      applyTargets(r, null);
      setLastAutoApply(today);
      r.current = { kcal: r.kcal, prot: r.prot, gluc: r.gluc, lip: r.lip };
      r.autoState = 'applied';
    } else {
      // Render normal : on n'applique pas ici. On indique juste "à appliquer".
      r.autoState = 'pending';
      r.nextApply = today;
    }
    return r;
  }

  // Tentative d'auto-apply protégée : une seule fois, sur historique jugé stable.
  function maybeAutoApply() {
    if (_autoApplyDone) return;
    var enabled = (typeof isAdaptiveTargetEnabled === 'function') ? isAdaptiveTargetEnabled() : false;
    if (!enabled) return;
    var r;
    try { r = compute(); } catch (e) { return; }
    if (!r || !r.ok) return;
    // Anti-écrasement : si l'historique semble encore partiel (moins de jours loggés
    // que le max vu dans la session), on attend un prochain passage.
    if (r.loggedDays < _maxLoggedSeen) return;
    _maxLoggedSeen = Math.max(_maxLoggedSeen, r.loggedDays);
    var today = todayISO();
    var last = lastAutoApply();
    var changed = !r.current || r.current.kcal !== r.kcal || r.current.prot !== r.prot || r.current.gluc !== r.gluc || r.current.lip !== r.lip;
    var due = !last || daysBetween(last, today) >= REJUDGE_DAYS;
    if (r.conf === 'faible' || !changed || !due) {
      // Rien à appliquer aujourd'hui ; on verrouille pour ne pas re-vérifier en boucle.
      _autoApplyDone = true;
      if (typeof window.__fnAdaptRender === 'function') window.__fnAdaptRender();
      return;
    }
    decideAutoState(r, { allowApply: true });
    _autoApplyDone = true;
    if (typeof window.__fnAdaptRender === 'function') window.__fnAdaptRender();
  }

  var INFO_HTML =
    '<div class="fn-adapt-info" hidden>' +
      '<b>Comment c\'est calculé</b><br>' +
      'Sur 14 jours, on mesure ta <b>vitesse de poids réelle</b> (pesées lissées + régression) et on la compare à la ' +
      '<b>vitesse visée par ta phase</b> (ex. prise +0,3 %/sem, maintien 0). On corrige alors les calories pour combler ' +
      'l\'écart : <i>Δkcal/j = (vitesse visée − vitesse réelle) × 7700 / 7</i>, borné à ±150 kcal. ' +
      'Donc si tu es en prise et que tu ne prends pas malgré un apport conforme → on <b>monte</b> ; si tu montes trop vite → on <b>baisse</b>.<br>' +
      '<span class="fn-adapt-caveat">On n\'ajuste que si ton apport moyen suit ta cible (sinon le problème c\'est l\'adhérence), ' +
      'pas plus d\'un ajustement tous les ~12 jours, et avec une zone morte de 0,1 %/sem pour ne pas courir après le bruit. ' +
      'Maintenance affichée = apport moyen − (variation de poids × 7700). Fiable avec des pesées régulières (matin, à jeun). ' +
      'Rien n\'est appliqué sans ton clic ou le palier automatique.</span>' +
    '</div>';
  var HEAD_HTML =
    '<div class="fn-adapt-head"><span class="fn-adapt-title">🎯 Objectif adaptatif</span>' +
    '<button type="button" class="fn-adapt-i" aria-label="Comment c\'est calculé">i</button></div>';
  function pctTxt(v) { return (v > 0 ? '+' : '') + (Math.round(v * 100) / 100).toString().replace('.', ',') + ' %/sem'; }
  function phaseWhy(r) {
    var t = pctTxt(r.targetPct);
    if (r.phaseKey === 'reverse') return 'on remonte les calories tant que le poids ne grimpe pas plus vite que ' + t + '.';
    if (/perte|seche|sechage/.test(r.phaseKey)) return 'vitesse de perte visée : ' + t + '.';
    if (/prise/.test(r.phaseKey)) return 'vitesse de prise visée : ' + t + '.';
    if (/recomp/.test(r.phaseKey)) return 'poids stable visé (recomposition), ' + t + '.';
    return 'poids stable visé (maintien), ' + t + '.';
  }
  function ctrlMsg(r) {
    var d = r.deltaKcal;
    var realTxt = pctTxt(r.actualPct);
    if (r.ctrl === 'seed') return '🎯 Première cible posée à partir de ta maintenance mesurée.';
    if (r.ctrl === 'adherence') return '⏸️ Apport moyen (' + r.meanIntake + ' kcal) trop éloigné de ta cible actuelle : on n’ajuste pas les calories tant que la cible n’est pas suivie (le levier ici, c’est l’adhérence).';
    if (r.ctrl === 'ontrack') return '✅ Ta vitesse réelle (' + realTxt + ') est déjà dans la cible : rien à changer.';
    if (r.ctrl === 'up') return '⬆️ Tu progresses à ' + realTxt + ', sous la cible : +' + d + ' kcal/j pour t’en rapprocher.';
    if (r.ctrl === 'down') return '⬇️ Tu évolues à ' + realTxt + ', au-dessus de la cible : ' + d + ' kcal/j pour ralentir.';
    return '';
  }
  function cardHtml(r) {
    if (!r.ok && r.reason === 'no_data') {
      return HEAD_HTML + '<div class="fn-adapt-empty">Commence à logger tes repas et ton poids pour activer l\'estimation.</div>' + INFO_HTML;
    }
    if (!r.ok && (r.reason === 'profile' || r.reason === 'no_phase')) {
      return HEAD_HTML + '<div class="fn-adapt-empty">Renseigne poids, taille et âge dans le profil pour activer l\'estimation.</div>' + INFO_HTML;
    }
    if (!r.ok && r.reason === 'insufficient') {
      return HEAD_HTML +
        '<div class="fn-adapt-empty">Pas encore assez de données : ' + r.loggedDays + ' jour(s) loggé(s), ' +
        r.weighIns + ' pesée(s) sur ' + r.spanDays + ' j. Il faut ≥ 4 jours loggés, ≥ 3 pesées et ≥ 7 jours d\'écart.</div>' +
        INFO_HTML;
    }
    var c = r.current;
    var trendTxt = (r.slopeKgWeek > 0 ? '+' : '') + r.slopeKgWeek.toFixed(1).replace('.', ',');
    var formulaTxt = Math.abs(r.measuredTDEE - r.staticTDEE) > 50
      ? ' <span class="fn-adapt-unit">(la formule théorique disait ' + r.staticTDEE + ')</span>' : '';
    var warn = (r.conf === 'faible')
      ? '<p class="fn-adapt-warn">⚠️ Estimation peu fiable : seulement ' + r.weighIns + ' pesées sur ' + r.loggedDays + ' jours loggés. Pèse-toi plus souvent (le matin, à jeun) pour la fiabiliser.</p>'
      : '';
    var footer;
    if (r.autoState === 'manual') {
      footer = '<p class="fn-adapt-auto">ℹ️ Trop peu de données pour l’ajustement automatique. Tu peux appliquer manuellement.</p>' +
        '<button type="button" class="fn-adapt-apply" id="fn-adapt-apply">Appliquer ces cibles</button>';
    } else if (r.autoState === 'applied') {
      footer = '<p class="fn-adapt-auto">✓ Cibles ajustées automatiquement aujourd’hui — prochaine mise à jour dans ~12 jours.</p>';
    } else if (r.autoState === 'synced') {
      footer = '<p class="fn-adapt-auto">✓ Cibles à jour — ajustement automatique actif.</p>';
    } else {
      footer = '<p class="fn-adapt-auto">✓ Ajustement automatique actif — prochaine mise à jour le ' + frDate(r.nextApply) + '.</p>' +
        '<button type="button" class="fn-adapt-apply fn-adapt-apply--ghost" id="fn-adapt-apply">Appliquer maintenant</button>';
    }
    return HEAD_HTML +
      '<p class="fn-adapt-story">Sur 14 jours : tu manges en moyenne <b>' + r.meanIntake + ' kcal/j</b> et ton poids évolue de <b>' + trendTxt + ' kg/sem</b>. ' +
        'Ta maintenance réelle est donc estimée à <b>~' + r.measuredTDEE + ' kcal</b>.' + formulaTxt + '</p>' +
      warn +
      '<p class="fn-adapt-reco"><b>Phase active : ' + r.phaseLabel + '.</b> <span class="fn-adapt-why">' + phaseWhy(r) + '</span></p>' +
      '<p class="fn-adapt-ctrl">' + ctrlMsg(r) + '</p>' +
      '<p class="fn-adapt-prop">🎯 Cible proposée : <b>' + r.kcal + ' kcal</b> · <b>' + r.prot + 'g</b> P · <b>' + r.gluc + 'g</b> G · <b>' + r.lip + 'g</b> L' +
        ' <span class="fn-adapt-unit">(actuelle : ' + (c.kcal || '—') + ' · ' + (c.prot || '—') + '/' + (c.gluc || '—') + '/' + (c.lip || '—') + ')</span></p>' +
      footer +
      INFO_HTML;
  }
  function wire(host, r) {
    var i = host.querySelector('.fn-adapt-i');
    var box = host.querySelector('.fn-adapt-info');
    if (i && box) i.addEventListener('click', function () { box.hidden = !box.hidden; });
    var apply = host.querySelector('#fn-adapt-apply');
    if (apply && r && r.ok) apply.addEventListener('click', function () { applyTargets(r, apply); });
  }

  // render() AFFICHE SEULEMENT. Aucune mutation d'état, aucun applyTargets ici.
  function render() {
    var page = $('page-objectif');
    if (!page) return;
    var host = $('fn-adapt-card');
    var enabled = (typeof isAdaptiveTargetEnabled === 'function') ? isAdaptiveTargetEnabled() : false;
    if (!enabled) { if (host && host.parentNode) host.parentNode.removeChild(host); return; }
    if (!host) {
      host = document.createElement('div');
      host.id = 'fn-adapt-card';
      host.className = 'fn-v2-panel fn-v2-panel-pad fn-adapt-card';
      var root = page.querySelector('#objectif-ui-root') || page;
      var grid = root.querySelector('.fn-v2-indicator-grid');
      var ciblesPanel = grid ? grid.parentNode : null;
      if (ciblesPanel && ciblesPanel.parentNode) ciblesPanel.parentNode.insertBefore(host, ciblesPanel.nextSibling);
      else root.appendChild(host);
    }
    var r;
    try { r = compute(); } catch (e) { r = { ok: false, reason: 'no_data' }; }
    // Calcul de l'état d'affichage SANS appliquer (allowApply: false).
    decideAutoState(r, { allowApply: false });
    host.innerHTML = cardHtml(r);
    wire(host, r);
  }
  window.__fnAdaptRender = render;

  function hookPage() {
    if (typeof window.showPage === 'function' && !window.showPage.__fnAdaptWrapped) {
      var orig = window.showPage;
      window.showPage = function (id) {
        var res = orig.apply(this, arguments);
        if (typeof id === 'string' && id.indexOf('objectif') !== -1) setTimeout(render, 30);
        return res;
      };
      window.showPage.__fnAdaptWrapped = true;
    }
  }
  function init() {
    hookPage();
    var page = $('page-objectif');
    if (page && page.classList.contains('active')) render();
    // Auto-apply : tenté APRÈS chargement de l'historique, hors render, une seule fois.
    // Plusieurs passages différés pour laisser getEntries() se peupler, mais le verrou
    // _autoApplyDone + la garde _maxLoggedSeen empêchent toute application répétée
    // ou sur données partielles.
    setTimeout(maybeAutoApply, 2500);
    setTimeout(maybeAutoApply, 6000);
    document.addEventListener('foodnote:profil-synced', function () { setTimeout(maybeAutoApply, 300); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
