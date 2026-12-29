/*
 * FoodNote beta 0.24.30 — Récap V2
 *
 * Rôle :
 * - Reconstruire la page Récap avec la base visuelle V2 commune à Objectif.
 * - Lire les journées existantes via getEntries(), sans modifier les données.
 * - Afficher un bilan clair : dernière journée, tendances 7 jours, conseils simples.
 * - Marquer sémantiquement les cartes d’indicateur par macro pour harmoniser les couleurs.
 * - Garder les indicateurs non nutritionnels sur une surface neutre commune.
 * - Conserver les mêmes données et hooks sans reprendre les anciens composants visuels instables.
 *
 * Ne doit pas gérer :
 * - La sauvegarde SQLite.
 * - La modification des repas.
 * - Les anciens badges compacts Récap.
 * - Les statistiques avancées de la page Stats.
 */
(function(){
  'use strict';

  const DAY = 86400000;

  function $(id){ return document.getElementById(id); }

  function esc(value) {
    return String(value ?? '').replace(/[&<>'"]/g, c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    }[c]));
  }

  function n(value, fallback = 0) {
    const x = Number(value);
    return Number.isFinite(x) ? x : fallback;
  }

  function round(value, digits = 0) {
    const factor = Math.pow(10, digits);
    return Math.round(n(value) * factor) / factor;
  }

  function pct(value, target) {
    const t = n(target);
    if (t <= 0) return 0;
    return Math.max(0, Math.min(140, Math.round((n(value) / t) * 100)));
  }

  function todayISO() {
    const fn = window.foodnoteLocalISODate;
    if (typeof fn === 'function') return fn();
    return new Date().toISOString().slice(0, 10);
  }

  function parseISO(iso) {
    const d = new Date(String(iso || todayISO()) + 'T12:00:00');
    return Number.isNaN(d.getTime()) ? new Date(todayISO() + 'T12:00:00') : d;
  }

  function daysBetween(refIso, iso) {
    return Math.floor((parseISO(refIso).getTime() - parseISO(iso).getTime()) / DAY);
  }

  function fmtDateFR(iso) {
    if (!iso) return '—';
    const parts = String(iso).split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : String(iso);
  }

  function profile() {
    try {
      if (typeof window.loadProfil === 'function') return window.loadProfil() || {};
    } catch (e) { fnSwallow('82-recap:75', e); }
    return window.PROFIL || {};
  }

  function targets() {
    const p = profile();
    return {
      kcal: n(p.cibleKcal, 2200),
      prot: n(p.cibleProt, 120),
      gluc: n(p.cibleGluc, 270),
      lip: n(p.cibleLip, 70)
    };
  }

  function macro(entry, key) {
    const m = entry && entry.macros ? entry.macros : {};
    const aliases = {
      kcal: ['kcal', 'calories'],
      prot: ['prot', 'proteines', 'protein'],
      gluc: ['gluc', 'glucides', 'carbs'],
      lip: ['lip', 'lipides', 'fat']
    }[key] || [key];

    for (const k of aliases) {
      const value = n(m[k], NaN);
      if (Number.isFinite(value)) return value;
    }
    for (const k of aliases) {
      const value = n(entry && entry[k], NaN);
      if (Number.isFinite(value)) return value;
    }
    return 0;
  }

  function sport(entry) {
    return n(entry && (entry.depSport ?? entry.sportKcal ?? entry.sport ?? entry.sportCalories), 0);
  }

  function weight(entry) {
    return n(entry && (entry.poids ?? entry.weight), 0);
  }

  function normalizeEntry(entry) {
    return {
      raw: entry,
      date: String(entry && entry.date || ''),
      kcal: macro(entry, 'kcal'),
      prot: macro(entry, 'prot'),
      gluc: macro(entry, 'gluc'),
      lip: macro(entry, 'lip'),
      sport: sport(entry),
      poids: weight(entry)
    };
  }

  function getEntriesSafe() {
    try {
      if (typeof window.getEntries === 'function') {
        return (window.getEntries() || [])
          .filter(Boolean)
          .map(normalizeEntry)
          .filter(e => e.date)
          .sort((a, b) => String(b.date).localeCompare(String(a.date)));
      }
    } catch(e) {
      console.warn('[FoodNote Recap] getEntries indisponible', e);
    }
    return [];
  }

  function validEntries(entries) {
    return (entries || []).filter(e => n(e.kcal) > 0);
  }


  // Journée résumée = dernière journée COMPLÈTE avant aujourd'hui (hier ou la plus
  // récente loggée). Évite de doublonner la page de saisie avec la journée en cours.
  function latestCompletedEntry(entries) {
    const today = todayISO();
    const past = validEntries(entries).filter(e => e.date && String(e.date) < today);
    if (!past.length) return null;
    past.sort((a, b) => (String(a.date) < String(b.date) ? 1 : String(a.date) > String(b.date) ? -1 : 0));
    return past[0];
  }

  function windowEntries(entries, refIso, fromDay, toDay) {
    return (entries || []).filter(e => {
      const d = daysBetween(refIso, e.date);
      return d >= fromDay && d <= toDay;
    });
  }

  function avg(values) {
    const clean = (values || []).map(n).filter(v => Number.isFinite(v));
    if (!clean.length) return 0;
    return clean.reduce((sum, v) => sum + v, 0) / clean.length;
  }

  function aggregate(entries) {
    const valid = validEntries(entries);
    const weights = valid.map(e => e.poids).filter(v => v > 0);
    return {
      count: valid.length,
      kcal: avg(valid.map(e => e.kcal)),
      prot: avg(valid.map(e => e.prot)),
      gluc: avg(valid.map(e => e.gluc)),
      lip: avg(valid.map(e => e.lip)),
      sport: avg(valid.map(e => e.sport)),
      net: avg(valid.map(e => e.kcal - e.sport)),
      poids: avg(weights),
      poidsCount: weights.length
    };
  }

  function deltaText(current, previous, unit) {
    if (!previous || Math.abs(previous) < 0.01) return '—';
    const diff = current - previous;
    if (Math.abs(diff) < 0.5) return 'stable';
    return `${diff > 0 ? '+' : ''}${round(diff)}${unit ? ' ' + unit : ''}`;
  }

  function toneForMacro(value, targetValue) {
    const p = pct(value, targetValue);
    if (p < 75) return 'low';
    if (p > 115) return 'high';
    return 'ok';
  }

  function metricHTML({icon, label, value, unit, sub, tone, progress, macro}) {
    const safeProgress = Math.max(0, Math.min(140, n(progress)));
    const macroAttr = macro ? ` data-macro="${esc(macro)}" data-role="macro"` : ' data-role="neutral"';
    const toneAttr = ` data-tone="${esc(tone || 'neutral')}"`;
    return `
      <article class="fn-v2-indicator-card fn-v2-macro-card"${macroAttr}${toneAttr}>
        <div class="fn-v2-indicator-icon" aria-hidden="true">${esc(icon)}</div>
        <div class="fn-v2-indicator-copy">
          <span class="fn-v2-indicator-label">${esc(label)}</span>
          <strong>${esc(value)}<em>${unit ? ' ' + esc(unit) : ''}</em></strong>
          <small>${esc(sub || '')}</small>
        </div>
        <div class="fn-v2-progress" aria-hidden="true"><i style="width:${safeProgress}%"></i></div>
      </article>`;
  }

  function trendHTML({title, value, unit, sub, icon, macro}) {
    const macroAttr = macro ? ` data-macro="${esc(macro)}" data-role="macro"` : ' data-role="neutral"';
    return `
      <article class="fn-v2-indicator-card fn-v2-trend-card"${macroAttr}>
        <div class="fn-v2-indicator-icon" aria-hidden="true">${esc(icon || '•')}</div>
        <div class="fn-v2-indicator-copy">
          <span class="fn-v2-indicator-label">${esc(title)}</span>
          <strong>${esc(value)}<em>${unit ? ' ' + esc(unit) : ''}</em></strong>
          <small>${esc(sub || '')}</small>
        </div>
      </article>`;
  }

  function adviceHTML(type, title, text) {
    return `
      <article class="fn-v2-advice-card" data-tone="${esc(type)}">
        <b>${esc(title)}</b>
        <p>${esc(text)}</p>
      </article>`;
  }

  // Génère un POOL de conseils pondérés (priorité = pertinence) puis remonte les plus
  // pertinents du jour. Le contenu varie donc selon les vraies données, au lieu de
  // répéter les mêmes lignes. Regarde : calories, 3 macros, poids, sport, régularité,
  // semaine vs semaine passée, journée vs moyenne 7 j.
  function buildAdvice(day, week, target, prev) {
    if (!day || !day.kcal) {
      return [['info', 'Aucune journée complète', 'Renseigne une journée pour obtenir un vrai récap.']];
    }
    const pool = [];
    const add = (tone, title, text, prio) => pool.push({ tone, title, text, prio });
    const P = prev || {};

    // Calories
    if (target.kcal > 0) {
      const kp = pct(day.kcal, target.kcal);
      const dev = Math.abs(kp - 100);
      if (kp > 115) add('warn', 'Calories hautes', 'La journée dépasse nettement la cible. Regarde surtout les portions denses.', 60 + dev);
      else if (kp < 75) add('warn', 'Calories basses', 'Journée très basse. Évite de descendre trop fort si tu veux préserver le muscle.', 60 + dev);
      else add('ok', 'Calories cohérentes', 'La journée reste proche de la cible prévue.', 15);
    }

    // Protéines
    if (target.prot > 0) {
      const pp = pct(day.prot, target.prot);
      if (pp < 80) add('warn', 'Protéines à renforcer', 'Sous la cible. Ajoute une source protéinée au prochain repas.', 52 + (80 - pp) * 0.3);
      else if (pp > 140) add('info', 'Protéines très hautes', 'Bien au-dessus de la cible — pas un souci, juste à noter.', 24);
      else add('ok', 'Protéines correctes', 'Apport protéique suffisant pour soutenir le muscle.', 12);
    }

    // Glucides
    if (target.gluc > 0) {
      const gp = pct(day.gluc, target.gluc);
      if (gp > 135) add('info', 'Glucides élevés', 'Au-dessus de la cible glucides ce jour-là.', 38 + (gp - 135) * 0.2);
      else if (gp < 60) add('info', 'Glucides bas', 'En dessous de la cible glucides — utile selon ta phase.', 34);
    }

    // Lipides
    if (target.lip > 0) {
      const lp = pct(day.lip, target.lip);
      if (lp > 140) add('info', 'Lipides élevés', 'Au-dessus de la cible lipides — souvent ce qui fait grimper les kcal.', 36 + (lp - 140) * 0.2);
      else if (lp < 55) add('info', 'Lipides bas', 'Sous la cible lipides : garde un minimum pour les hormones.', 30);
    }

    // Journée vs ta moyenne 7 jours (donne de la variété au quotidien)
    if (week.count >= 3 && week.kcal > 0) {
      const dd = round(day.kcal - week.kcal);
      if (Math.abs(dd) >= 250) add('info', 'Vs ta moyenne', `Journée ${dd > 0 ? 'plus chargée' : 'plus légère'} que ta moyenne 7 j (~${Math.abs(dd)} kcal).`, 26);
    }

    // Tendance 7 jours (toujours un repère)
    if (week.count >= 3) add('info', 'Tendance 7 jours', `Moyenne nette : ${round(week.net)} kcal/jour sur ${week.count} journée(s).`, 22);
    else add('info', 'Tendance à fiabiliser', 'Quelques journées de plus rendront les tendances vraiment parlantes.', 8);

    // Semaine vs semaine précédente
    if (week.count >= 3 && P.count >= 3 && P.net > 0) {
      const d = round(week.net - P.net);
      if (Math.abs(d) >= 80) add('info', 'Vs semaine passée', `~${Math.abs(d)} kcal/jour ${d < 0 ? 'de moins' : 'de plus'} que la semaine précédente.`, 25);
    }

    // Poids
    if (week.poidsCount >= 2 && P.poids > 0 && week.poids > 0) {
      const dw = Math.round((week.poids - P.poids) * 10) / 10;
      if (Math.abs(dw) >= 0.3) add('info', 'Poids', `Moyenne ${dw < 0 ? 'en baisse' : 'en hausse'} de ${Math.abs(dw)} kg vs semaine passée.`, 27);
      else add('ok', 'Poids stable', 'Poids moyen stable d’une semaine à l’autre.', 11);
    }

    // Régularité
    if (week.count >= 7) add('ok', 'Semaine complète', 'Tous les jours loggés — c’est ce qui rend le récap fiable.', 14);
    else if (week.count <= 3) add('info', 'Régularité', `${week.count} jour(s) loggé(s) cette semaine. Un peu plus fiabilise le bilan.`, 20);

    // Sport
    if (day.sport > 0) add('ok', 'Activité du jour', `~${round(day.sport)} kcal dépensés en sport ce jour-là.`, 17);

    if (!pool.length) add('ok', 'Journée enregistrée', 'Continue à logger pour faire ressortir des tendances.', 5);

    return pool.sort((a, b) => b.prio - a.prio).slice(0, 4).map(x => [x.tone, x.title, x.text]);
  }

  function skeletonHTML(day, weekCount) {
    const dateLabel = day && day.date ? fmtDateFR(day.date) : fmtDateFR(todayISO());
    return `
      <div class="fn-v2-page fn-v2-page-recap">
        <section class="fn-v2-panel fn-v2-hero">
          <div class="fn-v2-hero-main">
            <span aria-hidden="true" class="fn-v2-hero-icon">✅</span>
            <div>
              <span class="fn-v2-kicker">Bilan</span>
              <h1>Récap</h1>
              <p>Vue claire de la dernière journée, des écarts aux objectifs et de la tendance récente.</p>
            </div>
          </div>
          <div class="fn-v2-actions">
            <span class="fn-v2-pill">Dernière journée : ${esc(dateLabel)}</span>
            <span class="fn-v2-pill">${esc(weekCount)} j analysé(s)</span>
          </div>
        </section>

        <div id="fn-recap-trophy-teaser"></div>

        <section class="fn-v2-panel fn-v2-panel-pad">
          <div class="fn-v2-section-head">
            <span aria-hidden="true">🍽️</span>
            <div><b>Journée résumée</b><small>Objectifs du profil</small></div>
          </div>
          <div class="fn-v2-indicator-grid fn-v2-grid-five" id="fn-recap-metrics"></div>
        </section>

        <section class="fn-v2-panel fn-v2-panel-pad">
          <div class="fn-v2-section-head">
            <span aria-hidden="true">📈</span>
            <div><b>Tendance récente</b><small>7 derniers jours renseignés autour de la référence</small></div>
          </div>
          <div class="fn-v2-indicator-grid fn-v2-trend-grid" id="fn-recap-trends"></div>
        </section>

        <section class="fn-v2-panel fn-v2-panel-pad">
          <div class="fn-v2-section-head">
            <span aria-hidden="true">💡</span>
            <div><b>Lecture rapide</b><small>Conseils simples, sans remplacer ton analyse</small></div>
          </div>
          <div class="fn-v2-advice-grid" id="fn-recap-advice"></div>
        </section>
      </div>`;
  }

  function renderEmpty(page) {
    page.innerHTML = `
      <div class="fn-v2-page fn-v2-page-recap">
        <section class="fn-v2-panel fn-v2-hero">
          <div class="fn-v2-hero-main">
            <span aria-hidden="true" class="fn-v2-hero-icon">✅</span>
            <div>
              <span class="fn-v2-kicker">Bilan</span>
              <h1>Récap</h1>
              <p>Le Récap résume ta dernière journée terminée (la veille). Reviens demain pour le bilan d’aujourd’hui.</p>
            </div>
          </div>
        </section>
        <section class="fn-v2-panel fn-v2-panel-pad">
          <div class="fn-v2-muted">Dès qu’une journée passée est enregistrée, calories, macros, tendance et conseils s’affichent ici.</div>
        </section>
      </div>`;
  }

  // Teaser Trophées : consomme l'API découplée window.FoodNoteTrophies si présente.
  function fillTrophyTeaser() {
    var host = document.getElementById('fn-recap-trophy-teaser');
    if (!host) return;
    if (!window.FoodNoteTrophies || typeof window.FoodNoteTrophies.summary !== 'function') { host.innerHTML = ''; return; }
    var s;
    try { s = window.FoodNoteTrophies.summary(); } catch (e) { host.innerHTML = ''; return; }
    if (!s || !s.total) { host.innerHTML = ''; return; }
    var sub = s.last
      ? 'Dernier : ' + esc(s.last.name) + (s.last.tierLabel ? ' · ' + esc(s.last.tierLabel) : '')
      : (s.next ? 'Prochain : ' + esc(s.next.name) + ' (' + s.next.current + '/' + s.next.target + ')'
                : 'Logge tes journées pour débloquer tes premiers trophées.');
    host.innerHTML =
      '<button type="button" class="fn-tr-teaser" onclick="showPage(\'trophees\', document.getElementById(\'nav-trophees\'))">' +
        '<span class="fn-tr-teaser-ico" aria-hidden="true">🏆</span>' +
        '<span class="fn-tr-teaser-main">' +
          '<span class="fn-tr-teaser-count">' + s.unlocked + '/' + s.total + ' trophées</span><br>' +
          '<span class="fn-tr-teaser-sub">' + sub + '</span>' +
        '</span>' +
        '<span class="fn-tr-teaser-go">Voir tout ›</span>' +
      '</button>';
  }

  function renderRecap() {
    const page = $('page-recap');
    if (!page) return;

    page.classList.add('fn-page');
    const entries = getEntriesSafe();
    const day = latestCompletedEntry(entries);

    if (!day) {
      renderEmpty(page);
      return;
    }

    const ref = day.date || todayISO();
    const weekEntries = windowEntries(entries, ref, 0, 6);
    const prevEntries = windowEntries(entries, ref, 7, 13);
    const week = aggregate(weekEntries);
    const prev = aggregate(prevEntries);
    const t = targets();

    page.innerHTML = skeletonHTML(day, week.count);
    fillTrophyTeaser();

    const net = day.kcal - day.sport;
    const metrics = $('fn-recap-metrics');
    if (metrics) {
      metrics.innerHTML = [
        metricHTML({
          icon: '🔥',
          label: 'Calories',
          value: round(day.kcal),
          unit: 'kcal',
          sub: `objectif ${round(t.kcal)} kcal`,
          macro: 'kcal',
          tone: toneForMacro(day.kcal, t.kcal),
          progress: pct(day.kcal, t.kcal)
        }),
        metricHTML({
          icon: '⚖️',
          label: 'Net après sport',
          value: round(net),
          unit: 'kcal',
          sub: day.sport ? `sport ${round(day.sport)} kcal` : 'sans sport déclaré',
          macro: 'kcal',
          tone: toneForMacro(net, t.kcal),
          progress: pct(net, t.kcal)
        }),
        metricHTML({
          icon: '🍖',
          label: 'Protéines',
          value: round(day.prot),
          unit: 'g',
          sub: `objectif ${round(t.prot)} g`,
          macro: 'prot',
          tone: toneForMacro(day.prot, t.prot),
          progress: pct(day.prot, t.prot)
        }),
        metricHTML({
          icon: '🍞',
          label: 'Glucides',
          value: round(day.gluc),
          unit: 'g',
          sub: `objectif ${round(t.gluc)} g`,
          macro: 'gluc',
          tone: toneForMacro(day.gluc, t.gluc),
          progress: pct(day.gluc, t.gluc)
        }),
        metricHTML({
          icon: '🥑',
          label: 'Lipides',
          value: round(day.lip),
          unit: 'g',
          sub: `objectif ${round(t.lip)} g`,
          macro: 'lip',
          tone: toneForMacro(day.lip, t.lip),
          progress: pct(day.lip, t.lip)
        })
      ].join('');
    }

    const trends = $('fn-recap-trends');
    if (trends) {
      trends.innerHTML = [
        trendHTML({
          icon: '🔥',
          macro: 'kcal',
          title: 'Calories moyennes',
          value: round(week.kcal),
          unit: 'kcal',
          sub: `7 jours · ${deltaText(week.kcal, prev.kcal, 'kcal')} vs avant`
        }),
        trendHTML({
          icon: '⚖️',
          macro: 'kcal',
          title: 'Net moyen',
          value: round(week.net),
          unit: 'kcal',
          sub: `sport moyen ${round(week.sport)} kcal/j`
        }),
        trendHTML({
          icon: '🍖',
          macro: 'prot',
          title: 'Protéines moyennes',
          value: round(week.prot),
          unit: 'g',
          sub: `${deltaText(week.prot, prev.prot, 'g')} vs avant`
        }),
        trendHTML({
          icon: '⚙️',
          title: 'Données utilisées',
          value: week.count,
          unit: 'j',
          sub: week.count >= 3 ? 'tendance exploitable' : 'à fiabiliser'
        })
      ].join('');
    }

    const advice = $('fn-recap-advice');
    if (advice) {
      advice.innerHTML = buildAdvice(day, week, t, prev)
        .map(item => adviceHTML(item[0], item[1], item[2]))
        .join('');
    }

    try { window.foodnoteLastRecapDayISO = ref; } catch (e) { fnSwallow('82-recap:534', e); }
  }

  window.renderRecap = renderRecap;

  document.addEventListener('DOMContentLoaded', () => {
    const page = $('page-recap');
    if (page && page.classList.contains('active')) renderRecap();
  });
})();
