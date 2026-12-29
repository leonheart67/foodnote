// node smoke.js <out.json> <url> : erreurs JS/console/HTTP + empreinte du texte de chaque page/état
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright'); const fs=require('fs');
const EXTRA=require('./extra_states.js');
const PAGES=['journal','mesures','sport','historique','donnees','stats','objectif','profil','ia','bases','recap','trophees','onboarding','recettes','themelab'];
(async()=>{ const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:390,height:844},timezoneId:'Europe/Paris',locale:'fr-FR'});
 await ctx.addInitScript(()=>{try{localStorage.setItem('foodnote_onboarding_done','1')}catch(e){}});
 await ctx.clock.setFixedTime(new Date('2026-12-29T09:00:00+01:00'));
 const page=await ctx.newPage(); const errs=[],bad=[]; page.on('pageerror',e=>errs.push(String(e.message).slice(0,150))); page.on('console',m=>{if(m.type()==='error')errs.push('console:'+m.text().slice(0,150))}); page.on('response',r=>{if(r.status()>=400)bad.push(r.status()+' '+r.url().replace(/^https?:\/\/[^/]+/,''))});
 await page.goto(process.argv[3],{waitUntil:'networkidle'}); await page.waitForTimeout(1500);
 const res={};
 for(const p of PAGES){ await page.evaluate(p=>{try{showPage(p)}catch(e){}},p); await page.waitForTimeout(400); res['page_'+p]=await page.evaluate(()=>{const t=document.body.innerText.replace(/\s+/g,' ');let h=0;for(let i=0;i<t.length;i++)h=(h*31+t.charCodeAt(i))|0;return t.length+':'+h}); }
 for(const ex of EXTRA){ try{await ex.run(page);}catch(e){res['x_'+ex.id]='ERR';continue;} await page.waitForTimeout(400); res['x_'+ex.id]=await page.evaluate(()=>{const t=document.body.innerText.replace(/\s+/g,' ');let h=0;for(let i=0;i<t.length;i++)h=(h*31+t.charCodeAt(i))|0;return t.length+':'+h}); await page.keyboard.press('Escape').catch(()=>{}); }
 const sw=await page.evaluate(()=>window.__fnSwallowed||null);
 fs.writeFileSync(process.argv[2],JSON.stringify({res,errs:[...new Set(errs)],bad:[...new Set(bad)],swallowed:sw},null,1)); await b.close(); })();
