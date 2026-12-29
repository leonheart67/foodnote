// États supplémentaires (surcouches, popovers, modales) pour élargir la couverture.
const ev = (page, fn, arg) => page.evaluate(fn, arg).catch(() => null);
const closeAll = (page) => page.evaluate(() => {
  for (const f of ['closeFoodAddModal', 'closeProfileMenu', 'closeSidebar', 'closeMealQuickAddBubble']) { try { window[f] && window[f](); } catch (e) {} }
  document.querySelectorAll('[id*="bubble"],[id*="popover"],[class*="popover"]').forEach(e => { if (e.id === 'fn-freq-bubble') e.remove(); });
  document.querySelectorAll('.fn-overlay,.modal-open,.is-open').forEach(e => e.classList.remove('is-open', 'modal-open'));
}).catch(() => null);
module.exports = [
  { id: 'journal-base', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('journal'); }); } },
  { id: 'foodmodal', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('journal'); openFoodAddModal(); }); } },
  { id: 'foodmodal-meal', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('journal'); openFoodAddForMeal('lunch'); }); } },
  { id: 'capture-picker', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('journal'); window.openFoodNoteCapture && window.openFoodNoteCapture(); }); } },
  { id: 'meal-quick-add', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('journal'); const b = document.querySelector('.meal-group-add-btn'); b && b.click(); }); } },
  { id: 'freq-bubble', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('journal'); const b = document.querySelector('.fn-freq-btn'); b && b.click(); }); await p.waitForTimeout(1200); await ev(p, () => { const t = [...document.querySelectorAll('.fn-freq-tab')]; t[1] && t[1].click(); }); } },
  { id: 'line-meta', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('journal'); const b = document.querySelector('.food-line-meta-btn'); b && b.click(); }); } },
  { id: 'food-row-expand', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('journal'); document.querySelectorAll('.food-compact-row, .food-item').forEach((e, i) => { if (i < 3) e.click(); }); }); } },
  { id: 'notif-center', run: async (p) => { await closeAll(p); await ev(p, () => { try { openFoodnoteNotificationCenter(); } catch (e) {} }); } },
  { id: 'daily-review', run: async (p) => { await closeAll(p); await ev(p, () => { try { openFoodnoteDailyReview(); } catch (e) {} }); } },
  { id: 'program-page', run: async (p) => { await closeAll(p); await ev(p, () => { try { openFoodnoteProgramPage(); } catch (e) {} }); } },
  { id: 'profile-menu', run: async (p) => { await closeAll(p); await ev(p, () => { try { toggleProfileMenu(); } catch (e) {} }); } },
  { id: 'sidebar', run: async (p) => { await closeAll(p); await ev(p, () => { try { toggleSidebar(); } catch (e) {} }); } },
  { id: 'sidebar-collapsed', run: async (p) => { await closeAll(p); await ev(p, () => { try { toggleSidebarCollapsed(); } catch (e) {} }); } },
  { id: 'journal-date-picker', run: async (p) => { await closeAll(p); await ev(p, () => { try { showPage('journal'); openJournalDatePicker(); } catch (e) {} }); } },
  { id: 'stats-hebdo', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('stats'); setStatsPanel('hebdo'); }); } },
  { id: 'stats-mensuel', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('stats'); setStatsPanel('mensuel'); }); } },
  { id: 'page-onboarding', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('onboarding'); }); } },
  { id: 'page-recettes', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('recettes'); }); } },
  { id: 'page-themelab', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('themelab'); }); } },
  { id: 'sport-rows', run: async (p) => { await closeAll(p); await ev(p, () => { showPage('sport'); try { addSportRow(); } catch (e) {} }); } },
];
