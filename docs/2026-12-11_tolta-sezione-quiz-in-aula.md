# Tolta la sezione "Quiz fatto in aula" — 11/12/2026

## Perché
In home c'era la card "Quiz fatto in aula" con il ripasso a quiz della lezione 18
(06/11/2025, dispensa p. 186). Linda ha spiegato che sono quiz dell'anno scorso,
già presenti tra le altre domande, e che la sezione ingombra la home.

## Controllo fatto prima di toglierla
Le 14 domande della sezione erano solo un rimando a domande della banca dati
(per id), non copie. Tutte e 14 esistono e sono nell'argomento
"6. Recettori Somatosensitivi e Sensi Speciali":
306, 316, 280, 283, 292, 311, 288, 290, 299, 303, 305, 296, 321, 330.
Nessuna domanda è stata tolta dalla banca: restano 513.

L'unica informazione propria della sezione era la risposta data in aula alla
domanda 288 (corpuscoli di Ruffini: "Pressione costante"). È già nella nota
"da verificare con il docente" (campo `n`) della domanda 288, quindi resta visibile.

## Cosa è cambiato
- `public/questions.js`: tolta la riga `window.QUIZ_AULA=[...]`.
- `public/app.js`: tolti `AULA`, `aulaQs`, `vAulaCard` (la card in home) e
  l'azione `aula-start`. L'opzione `keepOrder` di `startQuiz` resta (non dà fastidio).
- `public/style.css`: tolti gli stili `.aula-*`.
- `LEGGIMI.txt`: sezione aggiornata.

## Come rimetterla
È tutto nella storia di git: il commit prima di questo ha la versione con la
sezione (`git show 345abf3:public/app.js`, e così per gli altri file).
