// node snapshot.js <outDir> [url] : empreinte par propriétés calculées (cssText est VIDE en headless) + rectangle; SHOTS=1 pour les captures
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const fs = require('fs'), path = require('path');
const out = process.argv[2]; const URL = process.argv[3] || 'http://localhost:3100/';
fs.mkdirSync(out, { recursive: true });
const PAGES = ['journal', 'mesures', 'sport', 'historique', 'donnees', 'stats', 'objectif', 'profil', 'ia', 'bases', 'recap', 'trophees', 'onboarding', 'recettes', 'themelab'];
const VPS = JSON.parse(process.env.VPS || '{"mobile":[390,844],"tablet":[820,1000],"desktop":[1280,900]}');
const THEMES = (process.env.THEMES || 'light,dark').split(',');
const EXTRA = require('./extra_states.js');

function collect() {
  const PROPS = ["display", "position", "top", "right", "bottom", "left", "float", "clear", "z-index", "overflow-x", "overflow-y", "box-sizing", "width", "height", "min-width", "min-height", "max-width", "max-height", "margin-top", "margin-right", "margin-bottom", "margin-left", "padding-top", "padding-right", "padding-bottom", "padding-left", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius", "outline-width", "outline-style", "outline-color", "outline-offset", "background-color", "background-image", "background-position", "background-size", "background-repeat", "color", "opacity", "visibility", "transform", "transform-origin", "box-shadow", "text-shadow", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "word-spacing", "text-align", "text-indent", "text-transform", "text-decoration-line", "text-overflow", "white-space", "word-break", "overflow-wrap", "flex-direction", "flex-wrap", "flex-grow", "flex-shrink", "flex-basis", "justify-content", "align-items", "align-self", "align-content", "gap", "row-gap", "column-gap", "grid-template-columns", "grid-template-rows", "grid-column-start", "grid-column-end", "grid-row-start", "grid-row-end", "order", "cursor", "pointer-events", "content", "filter", "backdrop-filter", "object-fit", "object-position", "list-style-type", "vertical-align", "aspect-ratio", "fill", "stroke", "stroke-width", "clip-path", "mix-blend-mode", "animation-name", "transition-property", "-webkit-line-clamp", "-webkit-text-fill-color", "scroll-snap-type", "scroll-snap-align", "user-select", "resize", "appearance", "accent-color"];
  const sty = (cs, r) => PROPS.map(p => cs.getPropertyValue(p)).join('|') + (r ? '|R' + Math.round(r.x) + ',' + Math.round(r.y) + ',' + Math.round(r.width) + ',' + Math.round(r.height) : '');
  const dict = {}, els = {};
  const h = (s) => { let x = 5381; for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return s.length + ':' + x; };
  const pathOf = (el) => { const p = []; for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) { const i = Array.prototype.indexOf.call(n.parentElement ? n.parentElement.children : [], n); p.push(n.tagName.toLowerCase() + (n.id ? '#' + n.id : ':' + i)); } return p.reverse().join('>'); };
  const reg = (s) => { const k = h(s); if (!dict[k]) dict[k] = s; return k; };
  document.querySelectorAll('body, body *').forEach(el => {
    if (/^(script|style|link|meta|noscript)$/i.test(el.tagName)) return;
    const key = pathOf(el); els[key] = reg(sty(getComputedStyle(el), el.getBoundingClientRect()));
    for (const ps of ['::before', '::after']) { const c = getComputedStyle(el, ps); if (c.content && c.content !== 'none' && c.content !== 'normal') els[key + ps] = reg(sty(c)); }
  });
  return { dict, els };
}
const closeAll = async (page) => page.evaluate(() => { for (const f of ['closeFoodAddModal', 'closeProfileMenu', 'closeSidebar', 'closeMealQuickAddBubble']) { try { window[f] && window[f](); } catch (e) {} } document.querySelectorAll('#fn-freq-bubble').forEach(e => e.remove()); }).catch(() => null);

(async () => {
  const browser = await chromium.launch(); const summary = {}; const t0 = Date.now();
  for (const [vpName, [w, h]] of Object.entries(VPS)) for (const theme of THEMES) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: 'reduce', timezoneId: 'Europe/Paris', locale: 'fr-FR' });
    await ctx.addInitScript((t) => { try { localStorage.setItem('foodnote_theme', t); localStorage.setItem('theme', t); localStorage.setItem('foodnote_onboarding_done', '1'); localStorage.setItem('foodnote_ai_provider', 'groq'); } catch (e) {} }, theme);
    await ctx.clock.setFixedTime(new Date('2026-12-29T09:00:00+01:00')); const page = await ctx.newPage();
    await page.goto(URL, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
    await page.evaluate((t) => { document.body.dataset.theme = t; document.documentElement.dataset.theme = t; }, theme);
    const states = PAGES.map(p => ({ id: 'page_' + p, run: async () => { await closeAll(page); await page.evaluate((p) => { showPage(p); document.querySelectorAll('details').forEach(d => d.open = true); }, p); } }));
    for (const ex of EXTRA) states.push({ id: 'x_' + ex.id, run: async () => ex.run(page) });
    for (const st of states) {
      try { await st.run(); } catch (e) { continue; }
      await page.waitForTimeout(350);
      await page.evaluate(() => document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { a.cancel(); } }));
      const name = `${vpName}_${theme}_${st.id}`;
      const data = await page.evaluate(collect);
      fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(data));
      if (process.env.SHOTS) await page.screenshot({ path: path.join(out, name + '.png') });
      summary[name] = Object.keys(data.els).length;
      await page.keyboard.press('Escape').catch(() => {});
    }
    await ctx.close(); console.log(vpName, theme, Math.round((Date.now() - t0) / 1000) + 's');
  }
  fs.writeFileSync(path.join(out, '_summary.json'), JSON.stringify(summary, null, 1));
  console.log('states', Object.keys(summary).length);
  await browser.close();
})();
