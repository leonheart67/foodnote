const base=process.argv[2]||'http://localhost:3100';
const TODAY=new Date('2026-12-29T09:00:00+01:00');
const post=async(p,b)=>{const r=await fetch(base+p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});const t=await r.text();if(!r.ok)console.log(p,r.status,t.slice(0,200));return t;};
const iso=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
(async()=>{
 await post('/api/profile',{prenom:'Demo',sexe:'H',age:38,taille:178,poids:82,poidsObjectif:76,activite:1.4,objectif:'perte',phases:[{id:'p1',label:'Perte',weeks:8,objectif:'perte'},{id:'p2',label:'Maintien',weeks:4,objectif:'maintien'}],phasesStartDate:iso(new Date(TODAY.getTime()-14*864e5))});
 const meals=['breakfast','lunch','snack','dinner'];
 const foods=[['Flocons d\'avoine',60,230,8,40,4],['Yaourt nature',125,70,5,6,3],['Poulet grillé',140,230,35,0,8],['Riz cuit',180,230,5,50,1],['Banane',120,107,1,27,0],['Saumon',130,260,26,0,17],['Brocoli',150,50,4,8,1],['Pain complet',60,150,6,28,1]];
 for(let i=20;i>=0;i--){const d=new Date(TODAY.getTime()-i*864e5);const date=iso(d);
  const aliments=foods.map((f,k)=>({nom:f[0],qty:f[1],unite:'g',kcal:f[2],prot:f[3],gluc:f[4],lip:f[5],meal:meals[k%4],line_uid:`seed-${date}-${k}`,source:k%3?'Manuel':'CIQUAL'}));
  await post('/api/entries',{date,poids:+(82-i*0.12).toFixed(1),energie:3,faim:2,notes:i%5?'':'Note de démo',aliments,sports:i%2?[]:[{nom:'Course',heures:0.5,kcal_h:600,total:300}],macros:{kcal:aliments.reduce((s,a)=>s+a.kcal,0),prot:aliments.reduce((s,a)=>s+a.prot,0),gluc:aliments.reduce((s,a)=>s+a.gluc,0),lip:aliments.reduce((s,a)=>s+a.lip,0)},force:true});
 }
 const r=await (await fetch(base+'/api/entries?from=2026-12-01&to=2026-12-31&details=1')).json();console.log('entries',r.count,'first foods',(r.entries[0]||{}).aliments?.length);
})();
