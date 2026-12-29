// node flows.js <url>  — scénarios de bout en bout (sport par défaut, recherche progressive, repas mémorisé)
// Usage conseillé : serveur éphémère (voir run.sh). Sort avec le code 1 si un scénario échoue.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:3100/';
const ok = []; const ko = [];
const check = (name, cond, info) => { (cond ? ok : ko).push(name + (info ? ' — ' + info : '')); };
async function newPage(b, iso) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Paris', locale: 'fr-FR' });
  await ctx.addInitScript(() => { try { localStorage.setItem('foodnote_onboarding_done', '1'); } catch (e) {} });
  await ctx.clock.setFixedTime(new Date(iso + 'T09:00:00+01:00'));
  const page = await ctx.newPage();
  await page.goto(URL, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
  return { ctx, page };
}
(async () => {
  const b = await chromium.launch();
  // 1) Jour SANS entrée : aucune séance de sport ne doit être préparée pour l'enregistrement
  { const { ctx, page } = await newPage(b, '2026-12-30');
    const n = await page.evaluate(() => (typeof buildCurrentSportPayload === 'function' ? buildCurrentSportPayload().length : -1));
    check('sport: aucune séance préremplie un jour sans entrée', n === 0, 'séances prêtes à enregistrer = ' + n);
    await ctx.close(); }
  // 2) Recherche « Ajouter > Rechercher » : la base s'affiche vite même si OpenFoodFacts est très lent
  { const { ctx, page } = await newPage(b, '2026-12-29');
    await page.route('**/api/off/search*', async r => { await new Promise(x => setTimeout(x, 9000)); r.continue().catch(() => {}); });
    await page.evaluate(() => window.openFoodNoteCapture());
    await page.click('[data-fn-capture-mode="search"], [data-action="mode-search"], [data-mode="search"]').catch(() => {});
    await page.evaluate(() => { if (!document.getElementById('capture-search-input')) window.FoodNoteCapture.open({ mode: 'search' }); });
    await page.waitForSelector('#capture-search-input'); const t0 = Date.now();
    await page.fill('#capture-search-input', 'poulet'); await page.dispatchEvent('#capture-search-input', 'input');
    await page.waitForSelector('.capture-result-card', { timeout: 15000 }).catch(() => {});
    const dt = Date.now() - t0; const cards = await page.locator('.capture-result-card').count();
    check('recherche: résultats affichés sans attendre OpenFoodFacts', cards > 0 && dt < 4000, dt + ' ms, ' + cards + ' résultats');
    await ctx.close(); }
  // 3) Repas mémorisé : 1er ajout demande le repas, le 2e réutilise le même
  { const { ctx, page } = await newPage(b, '2026-12-29');
    let footBefore = '';
    const add = async (food) => {
      await page.evaluate(() => window.FoodNoteCapture.open({ mode: 'search' }));
      await page.waitForSelector('#capture-search-input');
      await page.fill('#capture-search-input', food); await page.dispatchEvent('#capture-search-input', 'input');
      await page.waitForSelector('.capture-result-card', { timeout: 15000 });
      footBefore = (await page.locator('#capture-footer').innerText().catch(() => '')).replace(/\s+/g, ' ');
      await page.click('[data-action="confirm-selected"]');
      await page.waitForTimeout(1500);
      return await page.evaluate(() => window.FoodNoteCapture.state.current);
    };
    const s1 = await add('banane'); check('repas: 1er ajout demande le repas', s1 === 'meal_select', 'état=' + s1);
    await page.click('[data-action="set-meal"][data-meal="dinner"]'); await page.click('[data-action="confirm-with-meal"]');
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.FoodNoteCapture.close());
    const s2 = await add('poulet'); check('repas: 2e ajout ne redemande pas le repas', s2 === 'saved', 'état=' + s2);
    check('repas: le bouton indique le repas et propose de le changer', /Ajouter au Dîner/.test(footBefore) && /Changer de repas/.test(footBefore), footBefore.slice(0, 90));
    await page.waitForTimeout(4000);
    const meals = await page.evaluate(async () => { const r = await (await fetch('/api/entries?from=2026-12-29&to=2026-12-29&details=1')).json(); return ((r.entries[0] || {}).aliments || []).filter(a => !String(a.line_uid || a.lineUid || '').startsWith('seed-')).map(a => a.nom + ':' + a.meal); });
    check('repas: les deux aliments ajoutés sont bien au dîner', meals.length === 2 && meals.every(m => /:dinner$/.test(m)), JSON.stringify(meals));
    await page.evaluate(() => window.FoodNoteCapture.close());
    await ctx.close(); }
  await b.close();
  console.log(ok.map(x => 'OK   ' + x).join('\n')); console.log(ko.map(x => 'FAIL ' + x).join('\n'));
  process.exitCode = ko.length ? 1 : 0;
})();
