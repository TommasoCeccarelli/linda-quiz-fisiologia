import json
P = '/opt/data/work/linda-quiz-fisiologia/public/questions.js'
IDS = set(range(468, 513))  # domande aggiuntive PDF n. 469-513
src = open(P).read()
out, moved = [], 0
for line in src.split('\n'):
    if line.startswith('window.QUIZ_CHAPTERS='):
        ch = json.loads(line[len('window.QUIZ_CHAPTERS='):].rstrip(';'))
        assert len(ch) == 8
        ch.append('Domande aggiuntive (da confermare)')
        line = 'window.QUIZ_CHAPTERS=' + json.dumps(ch, ensure_ascii=False) + ';\n' + \
               '// Capitolo delle domande aggiuntive non ancora confermate dal docente (escludibile)\n' + \
               'window.QUIZ_EXTRA_CH=8;'
    elif line.startswith('{"id"'):
        tail = ''
        body = line
        for t in ('];', ','):
            if body.endswith(t):
                tail, body = t, body[:-len(t)]
                break
        d = json.loads(body)
        if d['id'] in IDS:
            assert d['c'] != 8
            new = {}
            for k, v in d.items():
                new[k] = v
                if k == 'c':
                    new['c'] = 8
                    new['c0'] = v  # argomento originale
            d = new
            moved += 1
        line = json.dumps(d, ensure_ascii=False, separators=(',', ':')) + tail
    out.append(line)
assert moved == 45, moved
open(P, 'w').write('\n'.join(out))
print('spostate', moved)
