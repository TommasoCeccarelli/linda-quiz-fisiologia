# Regole dell'esame, domande aggiuntive tolte e dashboard: 14/12/2026

## Perché
Email della prof. Sandra Guidi (inoltrata a Tommaso il 14/12/2026) sulla prova del 21/12:
50 domande a scelta multipla, una sola giusta, scelte a caso dalla banca dati, nessuna domanda
nuova, 40 minuti, +1 giusta, 0 non data, −0,6 sbagliata, voto in trentesimi.

Scelte di Tommaso: 40 minuti come all'esame, voto minimo 0/30, "superato" da 18/30,
dashboard legata al suo account del quiz (email + PIN).

## Cosa è cambiato
- `public/questions.js`: tolte le 45 domande aggiuntive (id 468–512), l'argomento 9 e
  `QUIZ_EXTRA_CH`. Restano 468 domande, identiche a prima (controllato confrontando i dati).
  Script: `docs/script/rimuovi_domande_aggiuntive.py`.
- `public/app.js`
  - simulazione: `EXAM_N = 50`, `EXAM_MIN = 40`, `EXAM_PEN = 0.6`, `EXAM_PASS = 18`;
    `examScore()` calcola punti e voto; risultati, storico e pagina profilo mostrano il voto /30
    con il calcolo; si può togliere una risposta durante la prova;
  - le sessioni d'esame salvano anche `pts` e `v` (voto);
  - il conteggio "domande viste" nella lista profili conta solo le domande ancora nella banca;
  - dashboard (`vAdmin`): visibile solo se il server risponde `admin: true` al login.
- `netlify/functions/profile.mjs`: azione `admin` (controllo PIN come per il login, poi
  403 se l'email non è quella admin), `adminStats()` riassume i profili; `login` aggiunge
  `admin: true` solo per l'account admin.
- `public/style.css`: stili per voto e dashboard.

## Test fatti (in locale, prima dell'unico deploy)
Server di test con la funzione vera e un archivio Blobs finto caricato con i 79 profili
scaricati da Netlify il 14/12.
- `adminStats` sui dati veri: 79 utenti, 36.761 risposte totali (come la tabella fatta a mano),
  35.620 sulle 468 domande ufficiali; nessun `salt`/`pinHash` nella risposta.
- Accesso: admin con PIN giusto ok; PIN sbagliato rifiutato (conta i tentativi); utente normale
  → 403 e niente flag admin; niente bottone Dashboard per gli altri.
- Simulazione: 50 domande, 40:00; 4 giuste e 15 sbagliate → −5 punti → 0/30;
  40 giuste, 5 sbagliate, 5 vuote → 37 punti → 22,2/30 "Superato!".
- Dashboard controllata a schermo largo e su telefono (390 px).
