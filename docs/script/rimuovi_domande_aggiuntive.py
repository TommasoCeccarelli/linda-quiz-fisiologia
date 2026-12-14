"""Toglie dalla banca dati le 45 domande aggiuntive non confermate (argomento 9, c = 8).

Motivo (14/12/2026): la prof ha scritto che all'esame del 21/12 le domande saranno
scelte solo dalla banca dati ufficiale, senza nuovi quesiti.

Uso: python3 docs/script/rimuovi_domande_aggiuntive.py public/questions.js
Riscrive il file: toglie l'argomento "Domande aggiuntive", QUIZ_EXTRA_CH e le domande con c = 8.
Le altre righe restano identiche (una domanda per riga).
"""
import json
import re
import sys

path = sys.argv[1]
lines = open(path, encoding="utf-8").read().split("\n")

out, removed, kept, extra_ch = [], [], 0, None
for line in lines:
    if line.startswith("window.QUIZ_EXTRA_CH="):
        extra_ch = int(re.search(r"=(\d+)", line).group(1))
        continue
    if line.startswith("// Capitolo delle domande aggiuntive"):
        continue
    out.append(line)

assert extra_ch is not None, "QUIZ_EXTRA_CH non trovato"

# argomenti
ch_line = next(i for i, l in enumerate(out) if l.startswith("window.QUIZ_CHAPTERS="))
chs = json.loads(out[ch_line][len("window.QUIZ_CHAPTERS="):].rstrip(";"))
assert extra_ch == len(chs) - 1, "l'argomento aggiuntivo non è l'ultimo"
print("argomento tolto:", chs[extra_ch])
out[ch_line] = "window.QUIZ_CHAPTERS=" + json.dumps(chs[:extra_ch], ensure_ascii=False) + ";"

# domande: una per riga, la prima inizia con window.QUIZ_DATA=[ e l'ultima finisce con ];
start = next(i for i, l in enumerate(out) if l.startswith("window.QUIZ_DATA=["))
end = next(i for i in range(start, len(out)) if out[i].rstrip().endswith("];"))
body = []
for i in range(start, end + 1):
    l = out[i]
    if i == start:
        l = l[len("window.QUIZ_DATA=["):]
    l = l.rstrip()
    if i == end:
        l = l[:-2]
    l = l.rstrip(",")
    q = json.loads(l)
    if q.get("c") == extra_ch:
        removed.append(q["id"])
    else:
        body.append(l)
        kept += 1

new_block = ["window.QUIZ_DATA=[" + body[0] + ","] + [b + "," for b in body[1:-1]] + [body[-1] + "];"]
out = out[:start] + new_block + out[end + 1:]
open(path, "w", encoding="utf-8").write("\n".join(out))
print("domande tolte:", len(removed), "id", min(removed), "-", max(removed))
print("domande rimaste:", kept)
