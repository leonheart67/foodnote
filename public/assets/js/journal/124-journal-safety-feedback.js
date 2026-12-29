/*
 * FoodNote — retours de sécurité du Journal.
 * Rôle : afficher des messages temporaires liés aux actions sensibles du Journal
 *        (annulation de suppression, avertissement de journée différente).
 * Gère : toast discret avec action optionnelle, temporisation, accessibilité minimale.
 * Ne doit pas gérer : suppression réelle, restauration des données, calculs nutritionnels ou SQLite.
 */
(function foodnoteJournalSafetyFeedbackModule() {
  'use strict';

  const STATE = {
    timer: null,
    node: null,
    action: null
  };

  function esc(value) {
    return String(value ?? '').replace(/[&<>'"]/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[c]));
  }

  function ensureNode() {
    if (STATE.node && document.body.contains(STATE.node)) return STATE.node;
    const node = document.createElement('div');
    node.className = 'journal-safety-toast';
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.innerHTML = `
      <span class="journal-safety-toast-text"></span>
      <button type="button" class="journal-safety-toast-action" hidden></button>
      <button type="button" class="journal-safety-toast-close" aria-label="Fermer">×</button>
    `;
    node.querySelector('.journal-safety-toast-close').addEventListener('click', hide);
    node.querySelector('.journal-safety-toast-action').addEventListener('click', () => {
      const action = STATE.action;
      hide();
      if (typeof action === 'function') action();
    });
    document.body.appendChild(node);
    STATE.node = node;
    return node;
  }

  function hide() {
    if (STATE.timer) clearTimeout(STATE.timer);
    STATE.timer = null;
    STATE.action = null;
    if (STATE.node) {
      STATE.node.classList.remove('is-visible', 'is-warning');
      STATE.node.querySelector('.journal-safety-toast-action')?.setAttribute('hidden', '');
    }
  }

  function show(message, options = {}) {
    const node = ensureNode();
    const actionBtn = node.querySelector('.journal-safety-toast-action');
    node.querySelector('.journal-safety-toast-text').innerHTML = esc(message);
    STATE.action = typeof options.action === 'function' ? options.action : null;
    node.classList.toggle('is-warning', !!options.warning);
    if (STATE.action && actionBtn) {
      actionBtn.textContent = options.actionLabel || 'Annuler';
      actionBtn.removeAttribute('hidden');
    } else if (actionBtn) {
      actionBtn.setAttribute('hidden', '');
    }
    if (STATE.timer) clearTimeout(STATE.timer);
    requestAnimationFrame(() => node.classList.add('is-visible'));
    STATE.timer = setTimeout(hide, Math.max(2200, Number(options.duration || 6500)));
  }

  function showUndo(message, onUndo) {
    show(message, { action:onUndo, actionLabel:'Annuler', duration:8000 });
  }

  function warnDay(message) {
    show(message, { warning:true, duration:5200 });
  }

  window.foodnoteJournalSafetyFeedback = {
    show,
    showUndo,
    warnDay,
    hide
  };
})();
