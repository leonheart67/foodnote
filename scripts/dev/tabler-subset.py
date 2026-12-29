#!/usr/bin/env python3
"""FoodNote — réduit Tabler Icons aux seules icônes utilisées.
Rôle : lit les classes `ti-*` utilisées dans public/ (HTML/JS/CSS hors vendor), garde ces icônes dans
       public/vendor/tabler/ (CSS + polices woff2/woff réduites) à partir des originaux complets de vendor-src/tabler/.
Usage : python3 scripts/dev/tabler-subset.py     (à relancer quand une NOUVELLE icône `ti-xxx` est utilisée)
Dépendances : pip install fonttools brotli
Ne doit pas gérer : l'affichage des icônes, ni le choix des icônes.
"""
import os, re, sys, subprocess, tempfile
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'vendor-src', 'tabler'); OUT = os.path.join(ROOT, 'public', 'vendor', 'tabler')
used = set()
for base in (os.path.join(ROOT, 'public'), os.path.join(ROOT, 'server.js'), os.path.join(ROOT, 'scripts')):
    paths = [base] if os.path.isfile(base) else [os.path.join(d, f) for d, _, fs in os.walk(base) for f in fs]
    for p in paths:
        if '/vendor/' in p or not re.search(r'\.(html|js|css|json|md)$', p): continue
        if p.endswith('tabler-subset.py'): continue
        used |= set(re.findall(r'\bti-[a-z0-9]+(?:-[a-z0-9]+)*', open(p, encoding='utf8', errors='ignore').read()))
css = open(os.path.join(SRC, 'tabler-icons.min.css'), encoding='utf8').read()
head = css[:css.index('}', css.index('.ti{')) + 1]                       # licence + @font-face + .ti
rules = dict(re.findall(r'\.(ti-[a-z0-9-]+):before\{content:"\\([0-9a-f]+)"\}', css))
missing = sorted(u for u in used if u not in rules)
keep = sorted(u for u in used if u in rules)
if missing: print('ATTENTION classes ti-* absentes de Tabler (ignorées):', ', '.join(missing))
codes = [rules[k] for k in keep]
head = re.sub(r'src:url\([^;]*?\)\}', 'src:url("./fonts/tabler-icons.woff2?v=3.44.0-sub") format("woff2"),url("./fonts/tabler-icons.woff?v=3.44.0-sub") format("woff")}', head, count=1)
os.makedirs(os.path.join(OUT, 'fonts'), exist_ok=True)
out_css = '/* Sous-ensemble généré par scripts/dev/tabler-subset.py : ne pas éditer à la main. */\n' + head + ''.join('.%s:before{content:"\\%s"}' % (k, rules[k]) for k in keep) + '\n'
open(os.path.join(OUT, 'tabler-icons.min.css'), 'w', encoding='utf8').write(out_css)
uni = ','.join('U+' + c for c in codes)
for flavor, srcf in (('woff2', 'tabler-icons.woff2'), ('woff', 'tabler-icons.woff')):
    subprocess.run(['pyftsubset', os.path.join(SRC, srcf), '--unicodes=' + uni, '--flavor=' + flavor, '--layout-features=', '--no-hinting',
                    '--output-file=' + os.path.join(OUT, 'fonts', 'tabler-icons.' + flavor)], check=True)
print('icônes gardées:', len(keep)); [print('  ', k) for k in keep]
