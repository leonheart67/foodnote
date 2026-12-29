/*
 * FoodNote — métadonnées discrètes des lignes alimentaires du Journal.
 * Rôle : afficher une petite bulle d’informations non essentielles pour un aliment déjà rendu.
 * Gère : bouton discret ⓘ, popover/bottom sheet mobile, formatage des métadonnées reçues du DOM.
 * Ne doit pas gérer : création des métadonnées, calcul nutritionnel, sauvegarde SQLite, ajout au repas.
 */
(function foodnoteJournalFoodMetaModule() {
  'use strict';

  let activePopover = null;

  function esc(value) {
    return String(value ?? '').replace(/[&<>'"]/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[c]));
  }

  function readMetaFromButton(button) {
    const row = button && button.closest && button.closest('.food-row-compact');
    if (!row || !row.dataset.foodnoteMeta) return null;
    try {
      const parsed = JSON.parse(row.dataset.foodnoteMeta);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function formatDateTime(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    try {
      return date.toLocaleString('fr-FR', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
      }).replace(',', ' à');
    } catch (_) {
      const y = date.getFullYear();
      const m = String(date.getMonth() + 1).padStart(2, '0');
      const d = String(date.getDate()).padStart(2, '0');
      const hh = String(date.getHours()).padStart(2, '0');
      const mm = String(date.getMinutes()).padStart(2, '0');
      return `${d}/${m}/${y} à ${hh}:${mm}`;
    }
  }

  function boolLabel(value) {
    if (value === true || value === 1 || value === '1') return 'oui';
    if (value === false || value === 0 || value === '0') return 'non';
    return '';
  }

  function buildRows(meta) {
    const rows = [];
    const added = formatDateTime(meta.created_at || meta.added_at);
    if (added) rows.push(['Ajouté le', added]);

    if (meta.source) rows.push(['Source', meta.source]);
    const estimated = boolLabel(meta.quantity_estimated);
    if (estimated) rows.push(['Quantité estimée', estimated]);
    if (meta.source_detail || meta.added_from) rows.push(['Ajouté depuis', meta.source_detail || meta.added_from]);
    const saved = boolLabel(meta.saved_to_base);
    if (saved) rows.push(['Enregistré en base', saved]);

    const modified = formatDateTime(meta.modified_at || meta.modifiedAt);
    if (modified) rows.push(['Modifié le', modified]);
    if (meta.modified_summary || meta.modifiedSummary) rows.push(['Modification', meta.modified_summary || meta.modifiedSummary]);
    if (meta.modified_scope || meta.modifiedScope) rows.push(['Portée', meta.modified_scope || meta.modifiedScope]);

    return rows;
  }

  function closePopover() {
    if (activePopover) activePopover.remove();
    activePopover = null;
    document.querySelectorAll('.food-line-meta-btn.is-open').forEach(btn => btn.classList.remove('is-open'));
  }

  function positionPopover(popover, button) {
    const rect = button.getBoundingClientRect();
    const mobile = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
    popover.classList.toggle('food-line-meta-popover--mobile', !!mobile);
    if (mobile) return;
    const width = Math.min(260, Math.max(220, popover.offsetWidth || 240));
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width));
    const top = Math.max(12, Math.min(window.innerHeight - 12, rect.bottom + 8));
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
  }

  function openPopover(button) {
    const meta = readMetaFromButton(button);
    const rows = meta ? buildRows(meta) : [];
    closePopover();
    if (!rows.length) return;

    const popover = document.createElement('div');
    popover.className = 'food-line-meta-popover';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'Informations de l’aliment');
    popover.innerHTML = `
      <div class="food-line-meta-popover-head">
        <strong>Infos</strong>
        <button type="button" class="food-line-meta-close" aria-label="Fermer">×</button>
      </div>
      <dl class="food-line-meta-list">
        ${rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}
      </dl>
    `;
    document.body.appendChild(popover);
    activePopover = popover;
    button.classList.add('is-open');
    positionPopover(popover, button);
  }

  document.addEventListener('click', ev => {
    const metaButton = ev.target && ev.target.closest && ev.target.closest('.food-line-meta-btn');
    if (metaButton) {
      ev.preventDefault();
      ev.stopPropagation();
      if (metaButton.classList.contains('is-open')) closePopover();
      else openPopover(metaButton);
      return;
    }
    if (ev.target && ev.target.closest && ev.target.closest('.food-line-meta-popover')) {
      if (ev.target.closest('.food-line-meta-close')) closePopover();
      return;
    }
    closePopover();
  }, true);

  window.addEventListener('resize', closePopover, { passive: true });
  window.foodnoteCloseJournalFoodMeta = closePopover;
})();
