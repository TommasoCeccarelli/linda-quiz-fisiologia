# Domande aggiuntive (da confermare) — 11/12/2026

## Perché
Il file `dispensa/DOMANDE AGGIUNTIVE FISIOLOGIA.pdf` contiene 45 domande extra
(n. 469–513). Erano già nella banca dati, ma sparse negli argomenti. Il docente
non le ha ancora confermate, quindi devono stare in una categoria a parte, da
poter escludere quando si crea un'esercitazione.

## Cosa è cambiato
- `public/questions.js`
  - nuovo argomento n. 9 in `QUIZ_CHAPTERS`: "Domande aggiuntive (da confermare)";
  - `window.QUIZ_EXTRA_CH=8` (indice di quell'argomento);
  - le domande con id 468–512 (= n. 469–513 del PDF) hanno `c: 8`; il campo
    `c0` conserva l'argomento in cui stavano prima.
    Prima erano: 3. Le Sinapsi (6), 2. I Potenziali (1), 5. Funzione Muscolare (7),
    6. Recettori Somatosensitivi e Sensi Speciali (22), 7. Riflessi (9).
  - testi, opzioni, risposte (`a`) e spiegazioni non sono cambiati.
- `public/app.js`
  - pulsante "Tutti tranne le domande aggiuntive" nella scelta degli argomenti
    (468 domande);
  - la simulazione d'esame non usa le domande aggiuntive;
  - l'etichetta della sessione nelle statistiche dice "Tutti tranne le aggiuntive".
- `LEGGIMI.txt`: sezione "Domande aggiuntive (da confermare)".

I progressi salvati non cambiano: sono legati all'id della domanda, non all'argomento.

## Come è stato fatto (script in `docs/script/`)
1. `abbina_domande_aggiuntive.py`: legge il testo del PDF e abbina ogni domanda
   alla banca (somiglianza del testo con difflib). Tutte le 45 domande trovate,
   id 468–512 in ordine.
2. `sposta_domande_aggiuntive.py`: aggiunge l'argomento e sposta le 45 domande
   (riscrive solo quelle righe di `questions.js`).
3. `test_ui_1.py`, `test_ui_2.py`: test nel browser (Playwright) sul sito servito
   in locale. Risultati: 468 domande con "Tutti tranne le aggiuntive", 45 con il
   solo argomento 9, simulazione d'esame di 60 domande senza aggiuntive, nessun
   errore nella pagina.

Gli script hanno ancora i percorsi della cartella di lavoro usata allora: per
riusarli, cambia le variabili dei percorsi in cima al file.

## Quando il docente conferma le domande
In `public/questions.js` rimetti `c` uguale a `c0` nelle domande confermate
(puoi farlo anche solo per alcune). Se le confermi tutte, puoi togliere
l'argomento 9 e `QUIZ_EXTRA_CH`: l'app funziona anche senza.
