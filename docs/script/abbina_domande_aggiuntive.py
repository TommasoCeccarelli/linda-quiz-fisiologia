import re, json, difflib, sys
txt = open('/opt/data/cache/scratch/domagg/d.txt').read()
txt = re.sub(r'===== PAGINA \d+ =====\n\s*\d+\s*\n', '\n', txt)
start = txt.index('DOMANDE AGGIUNTIVE')
body = txt[start:]
qs = re.findall(r'\n(\d+)\)\s(.*?)\n(?=A\))', body, re.S)
src = open('/opt/data/work/linda-quiz-fisiologia/public/questions.js').read()
lines = [l.rstrip(',\n') for l in src.split('\n') if l.startswith('{"id"')]
lines[-1] = lines[-1].rstrip('];')
data = [json.loads(l) for l in lines]
norm = lambda s: re.sub(r'[^a-z]', '', s.lower())
res = []
for n, q in qs:
    q = ' '.join(q.split())
    best = max(data, key=lambda d: difflib.SequenceMatcher(None, norm(d['q']), norm(q)).ratio())
    r = difflib.SequenceMatcher(None, norm(best['q']), norm(q)).ratio()
    res.append((int(n), best['id'], best['c'], round(r, 2)))
    print(n, best['id'], best['c'], round(r, 2), q[:60], '|', best['q'][:60])
print(len(res))
json.dump(res, open('/opt/data/cache/scratch/domagg/match.json', 'w'))
