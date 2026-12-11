/* Quiz Fisiologia Cellulare.
   I profili sono salvati nel browser (localStorage) e, se il sito è su Netlify con la funzione
   /api/profile, anche online (Netlify Blobs): entrando con lo stesso nome si ritrova lo stesso
   profilo su ogni dispositivo. Senza connessione l'app funziona lo stesso e sincronizza dopo. */
(function () {
  'use strict';

  var DATA = window.QUIZ_DATA || [];
  var CH = window.QUIZ_CHAPTERS || [];
  // capitolo "Domande aggiuntive (da confermare)": -1 se non c'è
  var XC = typeof window.QUIZ_EXTRA_CH === 'number' && CH[window.QUIZ_EXTRA_CH] ? window.QUIZ_EXTRA_CH : -1;
  function noExtraChs() { return CH.map(function (_, i) { return i; }).filter(function (i) { return i !== XC; }); }
  function isNoExtra(chs) { return XC >= 0 && chs.length === CH.length - 1 && chs.indexOf(XC) < 0; }
  var AULA = window.QUIZ_AULA || [];
  var BY_ID = {};
  DATA.forEach(function (q) { BY_ID[q.id] = q; });
  var LETTERS = 'ABCDEFGH';
  var TOTAL = DATA.length;

  /* ---------- storage (con ripiego in memoria se il browser lo blocca) ---------- */
  var mem = {};
  var store = {
    get: function (k) {
      try { var v = localStorage.getItem(k); if (v !== null) return v; } catch (e) {}
      return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
    },
    set: function (k, v) { mem[k] = v; try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { delete mem[k]; try { localStorage.removeItem(k); } catch (e) {} }
  };
  var K_INDEX = 'qfc.index', K_PROF = 'qfc.p.';

  function loadIndex() {
    try {
      var o = JSON.parse(store.get(K_INDEX) || 'null');
      if (o && Array.isArray(o.ids)) return o;
    } catch (e) {}
    return { ids: [], current: null };
  }
  function saveIndex() { store.set(K_INDEX, JSON.stringify(index)); }
  function loadProfile(id) {
    try {
      var p = JSON.parse(store.get(K_PROF + id) || 'null');
      if (p && p.id) return normProfile(p);
    } catch (e) {}
    return null;
  }
  function normProfile(p) {
    p.q = p.q || {}; p.sessions = p.sessions || []; p.days = p.days || {};
    p.settings = p.settings || {};
    return p;
  }
  function saveLocal(p) { store.set(K_PROF + p.id, JSON.stringify(p)); }
  function saveProfile() {
    if (!S.profile) return;
    S.profile.dirty = true; saveLocal(S.profile); schedulePush();
  }
  function makeProfile(name) {
    return normProfile({ id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name, created: Date.now(), rev: 0 });
  }
  // mette p nel dispositivo come profilo attivo (sostituendo l'eventuale copia locale replaceId)
  function adoptProfile(p, replaceId) {
    if (replaceId && replaceId !== p.id) store.del(K_PROF + replaceId);
    index.ids = index.ids.filter(function (i) { return i !== replaceId && i !== p.id; });
    index.ids.push(p.id); index.current = p.id; saveIndex();
    S.profile = p; saveLocal(p);
  }
  function findLocalByEmail(email) {
    var k = nemail(email);
    for (var i = 0; i < index.ids.length; i++) {
      var p = loadProfile(index.ids[i]);
      if (p && p.email && nemail(p.email) === k) return p;
    }
    return null;
  }
  function removeLocal(id) {
    store.del(K_PROF + id);
    index.ids = index.ids.filter(function (i) { return i !== id; });
    if (index.current === id) index.current = null;
    saveIndex();
  }

  /* ---------- salvataggio online (Netlify Blobs tramite /api/profile) ---------- */
  var API = '/api/profile';
  var sync = { timer: null, busy: false, again: false };
  function nemail(e) { return String(e || '').trim().toLowerCase(); }
  function validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
  function validPin(p) { return /^\d{4}$/.test(p); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function forServer(p) { var c = clone(p); delete c.dirty; delete c.pin; return c; }

  function api(action, email, pin, profile, keepalive) {
    var body = JSON.stringify({ action: action, email: email, pin: pin, profile: profile ? forServer(profile) : undefined });
    return fetch(API, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, cache: 'no-store',
      keepalive: !!keepalive && body.length < 60000
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (o) {
        o.status = r.status;
        if (o.profile) o.profile = normProfile(o.profile);
        return o;
      });
    });
  }
  function pinMsg(o) {
    if (o.status === 429) return 'Troppi PIN sbagliati: riprova tra ' + (o.retryIn || 15) + ' minuti.';
    if (o.status === 401) return 'PIN errato.' + (o.left ? ' Tentativi rimasti: ' + o.left + '.' : '');
    return 'Qualcosa non ha funzionato. Riprova.';
  }

  // unisce due copie dello stesso profilo (es. due dispositivi): per ogni domanda tiene la storia più lunga
  function mergeProfiles(local, remote) {
    var out = normProfile(clone(remote)), a = normProfile(clone(local));
    var resetAt = Math.max(a.resetAt || 0, out.resetAt || 0);
    out.resetAt = resetAt || undefined;
    var keep = function (x) { return x && (x.t || 0) >= resetAt; };
    var q = {};
    Object.keys(out.q).forEach(function (k) { if (keep(out.q[k])) q[k] = out.q[k]; });
    Object.keys(a.q).forEach(function (k) {
      var x = a.q[k], y = q[k];
      if (!keep(x)) return;
      if (!y || (x.s || 0) > (y.s || 0) || ((x.s || 0) === (y.s || 0) && (x.t || 0) > (y.t || 0))) q[k] = x;
    });
    out.q = q;
    var seen = {}, sess = [];
    out.sessions.concat(a.sessions).forEach(function (s) {
      var id = s.t + '|' + (s.label || '') + '|' + s.n;
      if (seen[id] || (s.t || 0) < resetAt) return;
      seen[id] = 1; sess.push(s);
    });
    out.sessions = sess.sort(function (x, y) { return y.t - x.t; }).slice(0, 200);
    var minDay = resetAt ? dayKey(new Date(resetAt)) : '';
    var days = {};
    [out.days, a.days].forEach(function (d) {
      Object.keys(d).forEach(function (k) { if (k >= minDay) days[k] = Math.max(days[k] || 0, d[k]); });
    });
    out.days = days;
    out.settings = a.settings && Object.keys(a.settings).length ? a.settings : out.settings;
    out.created = Math.min(a.created || Infinity, out.created || Infinity) || Date.now();
    out.rev = remote.rev || 0;
    return out;
  }

  function schedulePush() {
    clearTimeout(sync.timer);
    sync.timer = setTimeout(push, 1200);
  }
  function deletedElsewhere(id) {
    removeLocal(id); S.profile = null; go('profiles');
    toast('Questo profilo è stato eliminato da un altro dispositivo.');
  }
  // invia il profilo attivo; in caso di conflitto unisce con la copia online e riprova
  function push(keepalive) {
    clearTimeout(sync.timer);
    var p = S.profile;
    if (!p || !p.dirty || !p.email || !p.pin) return Promise.resolve();
    if (sync.busy) { sync.again = true; return Promise.resolve(); }
    sync.busy = true;
    var sentId = p.id;
    return api('save', p.email, p.pin, p, keepalive).then(function (o) {
      if (!S.profile || S.profile.id !== sentId) return;
      if (o.status === 200 && o.ok) {
        S.profile.rev = o.rev; S.profile.dirty = false; saveLocal(S.profile);
      } else if (o.status === 409 && o.profile) {
        var merged = mergeProfiles(S.profile, o.profile);
        merged.email = S.profile.email; merged.pin = S.profile.pin; merged.dirty = true;
        adoptProfile(merged, sentId);
        if (S.view !== 'quiz') render();
        sync.again = true;
      } else if (o.status === 404 && o.deletedId === sentId) {
        deletedElsewhere(sentId);
      }
    }).catch(function () { /* offline: riproverà più tardi */ })
      .then(function () {
        sync.busy = false;
        if (sync.again) { sync.again = false; push(); }
      });
  }
  // scarica la versione online del profilo attivo e la applica (o la unisce se qui ci sono modifiche non inviate)
  function pull() {
    var p = S.profile; if (!p || !p.email || !p.pin) return Promise.resolve();
    var id = p.id;
    return api('login', p.email, p.pin).then(function (o) {
      if (!S.profile || S.profile.id !== id) return;
      if (o.status === 404) {
        if (o.deletedId === id) return deletedElsewhere(id);
        return;
      }
      if (o.status !== 200 || !o.profile) return;
      var r = o.profile;
      if (r.id === id && (r.rev || 0) === (S.profile.rev || 0)) { if (S.profile.dirty) return push(); return; }
      var next = (r.id === id && !S.profile.dirty && (r.rev || 0) > (S.profile.rev || 0)) ? r : mergeProfiles(S.profile, r);
      next.dirty = next !== r;
      next.email = S.profile.email; next.pin = S.profile.pin;
      adoptProfile(next, id);
      applySavedSetup();
      if (S.view !== 'quiz') render();
      if (next.dirty) return push();
    }).catch(function () {});
  }
  // accesso con email + PIN. fromLocal = profilo di questo dispositivo da unire all'account (facoltativo)
  function login(email, pin, fromLocal) {
    email = nemail(email);
    var local = fromLocal || findLocalByEmail(email);
    return api('login', email, pin).then(function (o) {
      if (o.status === 404) return { notFound: true };
      if (o.status !== 200 || !o.profile) return { error: pinMsg(o) };
      var r = o.profile, p;
      if (local) { p = (local.id === r.id && !local.dirty && (r.rev || 0) >= (local.rev || 0)) ? r : mergeProfiles(local, r); p.dirty = p !== r; }
      else { p = r; p.dirty = false; }
      p.email = email; p.pin = pin;
      adoptProfile(p, local && local.id);
      if (p.dirty) push();
      return { profile: p };
    }, function () {
      if (local && local.email && local.pin === pin) { adoptProfile(local); return { profile: local, offline: true }; }
      return { error: 'Serve la connessione a internet per accedere.' };
    });
  }
  // crea l'account online (con i dati del profilo locale fromLocal, se c'è)
  function createAccount(email, pin, name, fromLocal) {
    email = nemail(email);
    var p = fromLocal ? normProfile(clone(fromLocal)) : makeProfile(name);
    p.name = name; p.rev = 0;
    return api('create', email, pin, p).then(function (o) {
      if (o.status === 409) return { error: 'Esiste già un profilo con questa email: torna indietro e accedi con il tuo PIN.' };
      if (o.status !== 200 || !o.ok) return { error: 'Non è stato possibile creare il profilo. Riprova.' };
      p.rev = o.rev; p.email = email; p.pin = pin; p.dirty = false;
      adoptProfile(p, fromLocal && fromLocal.id);
      return { profile: p };
    }, function () { return { error: 'Serve la connessione a internet per creare il profilo.' }; });
  }

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shuffle(a) { // Fisher-Yates
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function fmtDate(ts) {
    var d = new Date(ts);
    return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear();
  }
  function fmtDateTime(ts) {
    var d = new Date(ts);
    return fmtDate(ts) + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function fmtDur(sec) {
    sec = Math.max(0, Math.round(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    if (m >= 60) return Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
    return m ? m + ' min ' + s + ' s' : s + ' s';
  }
  function pct(a, b) { return b ? Math.round(100 * a / b) : 0; }
  function chName(i) { return (i + 1) + '. ' + CH[i]; }
  function initial(name) { return (name || '?').trim().charAt(0).toUpperCase() || '?'; }

  var IC = {
    check: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    x: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    okc: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/></svg>',
    koc: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m9 9 6 6M15 9l-6 6"/></svg>',
    play: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4v16l14-8z"/></svg>',
    arrow: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
    chev: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
  };

  /* ---------- statistiche per domanda ---------- */
  function st(id) { return S.profile.q[id] || null; }
  function isSeen(s) { return !!(s && s.s > 0); }
  function isActiveErr(s) { return !!(s && s.w > 0 && (s.st || 0) < 2); }
  function isRecovered(s) { return !!(s && s.w > 0 && (s.st || 0) >= 2); }

  function record(q, selOrig) {
    var p = S.profile, s = p.q[q.id];
    if (!s) s = p.q[q.id] = { s: 0, c: 0, w: 0, st: 0, ws: {} };
    s.s++; s.t = Date.now();
    var ok = selOrig === q.a;
    if (ok) { s.c++; s.st = (s.st || 0) + 1; }
    else { s.w++; s.st = 0; s.ws = s.ws || {}; s.ws[selOrig] = (s.ws[selOrig] || 0) + 1; }
    var k = dayKey(); p.days[k] = (p.days[k] || 0) + 1;
    saveProfile();
    return ok;
  }

  function totals() {
    var p = S.profile, t = { answers: 0, correct: 0, wrong: 0, seen: 0, errs: 0, recovered: 0 };
    DATA.forEach(function (q) {
      var s = p.q[q.id]; if (!s) return;
      t.answers += s.s; t.correct += s.c; t.wrong += s.w;
      if (s.s > 0) t.seen++;
      if (isActiveErr(s)) t.errs++;
      if (isRecovered(s)) t.recovered++;
    });
    return t;
  }
  function streakDays() {
    var days = S.profile.days, d = new Date(), n = 0;
    if (!days[dayKey(d)]) d.setDate(d.getDate() - 1);
    while (days[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  /* ---------- ordine delle opzioni ---------- */
  var PINNED = /^(nessun[ao]|tutt[ei])\s+(delle|le|i)?\s*precedenti\.?$/i;
  var LETTER_REF = /^(solo\s+)?[A-F]\s+e\s+[A-F]$/i;
  function buildOrder(q) {
    var idx = q.o.map(function (_, i) { return i; });
    if (q.o.some(function (o) { return LETTER_REF.test(o.trim()); })) return idx; // opzioni che citano le lettere: non si mescola
    var free = idx.filter(function (i) { return !PINNED.test(q.o[i].trim()); });
    var pinned = idx.filter(function (i) { return PINNED.test(q.o[i].trim()); });
    return shuffle(free).concat(pinned); // "Nessuna/Tutte le precedenti" restano in fondo
  }

  /* ---------- stato ---------- */
  var index = loadIndex();
  var S = {
    view: 'profiles', profile: null,
    setup: { chapter: 'all', count: 50, mode: 'all', feedback: true },
    quiz: null, results: null,
    errTab: 'todo', errChapter: 'all', resTab: 'wrong',
    pending: {}, formErr: ''
  };
  if (index.current) {
    S.profile = loadProfile(index.current);
    if (S.profile) {
      S.view = 'home';
      applySavedSetup();
    } else { index.current = null; }
  }
  setTimeout(function () { if (S.profile) pull(); }, 0);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') pull();
    else push(true);
  });
  window.addEventListener('pagehide', function () { push(true); });
  window.addEventListener('online', function () { pull(); });
  function applySavedSetup() {
    var s = S.profile.settings || {};
    var chs = Array.isArray(s.chapters) ? s.chapters : (typeof s.chapter === 'number' ? [s.chapter] : []);
    chs = chs.filter(function (i) { return typeof i === 'number' && CH[i]; });
    S.setup = {
      chapters: chs.length === CH.length ? [] : chs, // [] = tutti gli argomenti
      count: s.count || 50, mode: 'all', feedback: s.feedback !== false
    };
  }
  function persistSetup() {
    S.profile.settings = { chapters: S.setup.chapters.slice(), count: S.setup.count, feedback: S.setup.feedback };
    saveProfile();
  }

  function pool(chs, mode) {
    return DATA.filter(function (q) {
      if (chs.length && chs.indexOf(q.c) < 0) return false;
      var s = st(q.id);
      if (mode === 'new') return !isSeen(s);
      if (mode === 'err') return isActiveErr(s);
      return true;
    });
  }

  /* ---------- rendering ---------- */
  var $app = document.getElementById('app');
  var $right = document.getElementById('topbar-right');
  var $foot = document.getElementById('foot');
  var $modal = document.getElementById('modal-root');

  function go(view, keepScroll) {
    S.view = view; render();
    if (!keepScroll) window.scrollTo(0, 0);
  }

  function render() {
    var html;
    if (!S.profile && S.view !== 'profiles' && S.view !== 'create') S.view = 'profiles';
    switch (S.view) {
      case 'profiles': html = vProfiles(); break;
      case 'create': html = vCreate(); break;
      case 'link': html = vLink(); break;
      case 'quiz': html = vQuiz(); break;
      case 'exam': html = S.exam ? vExam() : vHome(); break;
      case 'results': html = vResults(); break;
      case 'profile': html = vProfile(); break;
      case 'errors': html = vErrors(); break;
      default: html = vHome();
    }
    $app.innerHTML = html;
    renderTopbar();
    $foot.textContent = 'Quiz Fisiologia Cellulare • ' + TOTAL + ' Quesiti • Mescolamento casuale Fisher-Yates di domande e opzioni';
  }

  function renderTopbar() {
    if (S.view === 'quiz') {
      $right.innerHTML = '<button class="chip-btn" data-action="quit">' + IC.x + ' Termina</button>';
    } else if (S.view === 'exam') {
      $right.innerHTML = '<button class="chip-btn" data-action="ex-submit">Consegna</button>';
    } else if (S.profile && S.view !== 'profiles' && S.view !== 'create') {
      $right.innerHTML = '<button class="chip-btn" data-action="profile" aria-label="Apri il profilo di ' + esc(S.profile.name) + '"><span class="avatar">' + esc(initial(S.profile.name)) + '</span><span class="chip-name">' + esc(S.profile.name) + '</span></button>';
    } else { $right.innerHTML = ''; }
  }

  /* ----- profili e accesso ----- */
  function errLine() { return S.formErr ? '<p class="err" role="alert">' + esc(S.formErr) + '</p>' : ''; }
  var PIN_ATTR = ' type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required';
  function vProfiles() {
    var list = index.ids.map(function (id) {
      var p = loadProfile(id); if (!p) return '';
      var seen = 0, ans = 0;
      Object.keys(p.q).forEach(function (k) { if (p.q[k].s > 0) { seen++; ans += p.q[k].s; } });
      var sub = p.email ? esc(p.email) : 'Solo su questo dispositivo · da collegare a un\'email';
      return '<button class="who" data-action="pick-profile" data-id="' + esc(id) + '"><span class="avatar lg" style="width:44px;height:44px;font-size:18px">' + esc(initial(p.name)) + '</span><span class="w-main"><b>' + esc(p.name) + '</b><span>' + sub + ' · ' + seen + '/' + TOTAL + ' domande viste</span></span>' + IC.arrow + '</button>';
    }).join('');
    return '<section class="hero"><span class="pill">Profili di studio</span><h1>Chi sta studiando?</h1><p>Ogni profilo ha la sua memoria: domande fatte, errori da ripassare e statistiche personali. Accedi con la tua email e il tuo PIN e ritrovi i progressi su qualsiasi dispositivo.</p></section>' +
      (list ? '<section class="card"><h2>Profili su questo dispositivo</h2>' + list + '</section>' : '') +
      '<section class="card"><h2>Accedi o crea il tuo profilo</h2>' +
      '<form class="auth-form" data-form="login">' +
      '<label class="f-lab" for="f-email">Email</label><input class="input" id="f-email" name="email" type="email" inputmode="email" autocomplete="email" placeholder="nome@email.it" value="' + esc(S.pending.email || '') + '" required>' +
      '<label class="f-lab" for="f-pin">PIN (4 cifre)</label><input class="input pin" id="f-pin" name="pin"' + PIN_ATTR + ' placeholder="••••">' +
      errLine() +
      '<button class="btn btn-teal" type="submit">Entra</button></form>' +
      '<p class="muted small" style="margin-top:12px">Prima volta? Scrivi la tua email e scegli un PIN di 4 cifre: ti chiederemo il nome e di confermare il PIN.</p></section>';
  }
  function vCreate() {
    var P = S.pending, from = P.fromId ? loadProfile(P.fromId) : null;
    return '<button class="back" data-action="back-login">' + IC.back + ' Indietro</button>' +
      '<section class="card"><h2>Crea il tuo profilo</h2>' +
      '<p class="muted small" style="margin-bottom:14px">Non c\'è ancora un profilo per <b>' + esc(P.email) + '</b>.' + (from ? ' I progressi di "' + esc(from.name) + '" su questo dispositivo verranno salvati nel nuovo profilo.' : '') + '</p>' +
      '<form class="auth-form" data-form="create">' +
      '<label class="f-lab" for="f-name">Il tuo nome</label><input class="input" id="f-name" name="name" maxlength="30" autocomplete="given-name" value="' + esc(from ? from.name : '') + '" required>' +
      '<label class="f-lab" for="f-pin2">Conferma il PIN</label><input class="input pin" id="f-pin2" name="pin2"' + PIN_ATTR + ' placeholder="••••">' +
      errLine() +
      '<button class="btn btn-teal" type="submit">Crea profilo</button></form>' +
      '<p class="muted small" style="margin-top:12px">Ricorda il PIN: serve per entrare dagli altri dispositivi.</p></section>';
  }
  function vLink() {
    return '<button class="back" data-action="home">' + IC.back + ' Indietro</button>' +
      '<section class="card"><h2>Salva online "' + esc(S.profile.name) + '"</h2>' +
      '<p class="muted small" style="margin-bottom:14px">Collega questo profilo alla tua email: i progressi fatti qui vengono salvati online e li ritrovi su ogni dispositivo. Se hai già un profilo con questa email, i progressi vengono uniti.</p>' +
      '<form class="auth-form" data-form="link">' +
      '<label class="f-lab" for="l-email">Email</label><input class="input" id="l-email" name="email" type="email" inputmode="email" autocomplete="email" value="' + esc(S.pending.email || '') + '" required>' +
      '<label class="f-lab" for="l-pin">PIN (4 cifre)</label><input class="input pin" id="l-pin" name="pin"' + PIN_ATTR + ' placeholder="••••">' +
      errLine() +
      '<button class="btn btn-teal" type="submit">Continua</button></form></section>';
  }

  /* ----- home ----- */
  function vHome() {
    var t = totals(), su = S.setup;
    var chapCounts = CH.map(function (_, i) {
      var qs = DATA.filter(function (q) { return q.c === i; });
      var seen = qs.filter(function (q) { return isSeen(st(q.id)); }).length;
      return { n: qs.length, seen: seen };
    });
    var avail = pool(su.chapters, su.mode).length;
    var nAll = pool(su.chapters, 'all').length, nNew = pool(su.chapters, 'new').length, nErr = pool(su.chapters, 'err').length;
    var n = su.count === 'all' ? avail : Math.min(su.count, avail);

    var strip = '<section class="card strip"><span class="avatar lg" style="width:48px;height:48px;font-size:20px">' + esc(initial(S.profile.name)) + '</span>' +
      '<div class="strip-main"><b>Ciao ' + esc(S.profile.name) + '</b><div class="muted small">' +
      (t.answers ? t.answers + ' risposte · ' + pct(t.correct, t.answers) + '% esatte · ' + t.seen + '/' + TOTAL + ' domande viste' : 'Nessuna domanda fatta finora: inizia il primo quiz.') +
      '</div></div><div class="strip-actions">' +
      '<button class="btn btn-sm ' + (t.errs ? 'btn-danger' : 'btn-ghost') + '" data-action="errors">I miei errori (' + t.errs + ')</button>' +
      '<button class="btn btn-sm btn-ghost" data-action="profile">Profilo e statistiche</button></div></section>' +
      (S.profile.email ? '' : '<section class="card notice"><b>Questo profilo è salvato solo su questo dispositivo.</b><p class="muted small">Collegalo a un\'email con un PIN per ritrovare i progressi anche sugli altri dispositivi.</p><button class="btn btn-teal btn-sm" data-action="link">Salva online</button></section>');

    var hero = '<section class="hero"><span class="pill">Database Ufficiale Completo</span><h1>Allenamento Prova Intermedia</h1>' +
      '<p>Estrazione casuale senza ripetizioni e rimescolamento dinamico delle opzioni di risposta a ogni singola sessione.</p>' +
      '<div class="hero-stats"><div class="hstat"><b>' + TOTAL + '</b><span>Domande totali</span></div>' +
      '<div class="hstat"><b>' + t.seen + '</b><span>Già viste</span></div>' +
      '<div class="hstat"><b>' + t.errs + '</b><span>Da ripassare</span></div></div>' +
      '<div class="chap-list">' + CH.map(function (c, i) {
        return '<div class="chap-row"><span>' + esc(chName(i)) + '</span><span><span class="mini">' + chapCounts[i].seen + ' viste</span><b>' + chapCounts[i].n + '</b></span></div>';
      }).join('') + '</div></section>';

    var countBtn = function (v, label) {
      var dis = v !== 'all' && v > avail;
      return '<button class="opt-btn' + (su.count === v ? ' on' : '') + '" data-action="set-count" data-v="' + v + '"' + (dis ? ' disabled' : '') + ' aria-pressed="' + (su.count === v) + '">' + label + '</button>';
    };
    var modeBtn = function (v, label, cnt) {
      return '<button class="opt-btn' + (su.mode === v ? ' on' : '') + '" data-action="set-mode" data-v="' + v + '" aria-pressed="' + (su.mode === v) + '">' + label + '<small>' + cnt + ' domande</small></button>';
    };
    var setup = '<section class="card">' +
      '<div class="field"><div class="label"><span>1. Scegli gli argomenti</span><span class="muted small" style="font-weight:600">puoi sceglierne quanti vuoi</span></div>' +
      '<div class="ch-pick"><button class="ch-chip all' + (!su.chapters.length ? ' on' : '') + '" data-action="toggle-ch" data-v="all" aria-pressed="' + !su.chapters.length + '"><span class="tick">' + IC.check + '</span><span>Tutti gli argomenti</span><small>' + TOTAL + '</small></button>' +
      (XC >= 0 ? '<button class="ch-chip all' + (isNoExtra(su.chapters) ? ' on' : '') + '" data-action="toggle-ch" data-v="noextra" aria-pressed="' + isNoExtra(su.chapters) + '"><span class="tick">' + IC.check + '</span><span>Tutti tranne le domande aggiuntive</span><small>' + (TOTAL - chapCounts[XC].n) + '</small></button>' : '') +
      CH.map(function (c, i) {
        var on = su.chapters.indexOf(i) >= 0;
        return '<button class="ch-chip' + (on ? ' on' : '') + '" data-action="toggle-ch" data-v="' + i + '" aria-pressed="' + on + '"><span class="tick">' + IC.check + '</span><span>' + esc(chName(i)) + '</span><small>' + chapCounts[i].n + '</small></button>';
      }).join('') + '</div></div>' +
      '<div class="field"><div class="label">2. Cosa vuoi ripassare</div><div class="grid3">' +
      modeBtn('all', 'Tutte le domande', nAll) + modeBtn('new', 'Mai viste', nNew) + modeBtn('err', 'I miei errori', nErr) + '</div></div>' +
      '<div class="field"><div class="label"><span>3. Numero di Domande della Batteria</span><span class="badge">' + avail + ' disponibili</span></div><div class="grid2">' +
      countBtn(20, '20 Domande') + countBtn(50, '50 Domande') + countBtn(100, '100 Domande') + countBtn('all', 'Tutte') + '</div></div>' +
      '<div class="toggle-row"><div><b>Feedback immediato</b><span>Mostra subito se la risposta è esatta o errata, con la spiegazione (consigliato per lo studio). Se lo spegni vedi tutto solo alla fine, come all\'esame.</span></div>' +
      '<button class="switch" role="switch" aria-checked="' + su.feedback + '" aria-label="Feedback immediato" data-action="toggle-feedback"></button></div>' +
      '<button class="btn btn-primary" data-action="start"' + (n ? '' : ' disabled') + '>' + IC.play + (n ? 'Inizia Quiz (' + n + ' Domande Casuali)' : 'Nessuna domanda disponibile con questi filtri') + '</button>' +
      '</section>';
    return strip + vExamCard() + vAulaCard() + hero + setup;
  }

  /* ----- quiz fatti in aula (dalla dispensa) ----- */
  function aulaQs(A) { return A.ids.map(function (id) { return BY_ID[id]; }).filter(Boolean); }
  function vAulaCard() {
    if (!AULA.length) return '';
    return AULA.map(function (A, k) {
      var qs = aulaQs(A);
      if (!qs.length) return '';
      var ra = A.risposte_aula || {};
      var list = qs.map(function (q, i) {
        // Se in aula è stata data una risposta diversa dalla banca dati, si mostrano entrambe: la chiave non si cambia.
        var diff = ra[q.id] && ra[q.id] !== q.o[q.a];
        var lines = diff
          ? '<div class="line ok">Risposta della banca dati: ' + esc(q.o[q.a]) + '</div><div class="line ko">Risposta data in aula: ' + esc(ra[q.id]) + '</div>'
          : '<div class="line ok">Risposta data in aula: ' + esc(q.o[q.a]) + '</div>';
        return '<details class="rev"><summary><span class="dot num">' + (i + 1) + '</span><span class="rq">' + esc(q.q) + '<small>' + esc(chName(q.c)) + '</small></span><span class="chev">' + IC.chev + '</span></summary><div class="rev-body">' +
          lines + expBox(q, 'neutral', 'Teoria') + '</div></details>';
      }).join('');
      return '<section class="card aula-card"><span class="pill">Quiz fatto in aula</span><h2>Lezione ' + A.lezione + ' · ' + esc(A.data) + '</h2>' +
        '<p class="muted small" style="margin-bottom:16px">' + esc(A.titolo) + ': le ' + qs.length + ' domande del ripasso a quiz fatto a lezione (dispensa, pagina ' + A.pagina + '), con le risposte date in aula e la spiegazione presa dalla teoria. Le domande sono le stesse della banca dati.</p>' +
        '<button class="btn btn-primary" data-action="aula-start" data-v="' + k + '">' + IC.play + 'Rifai il quiz (' + qs.length + ' domande, in ordine)</button>' +
        '<details class="aula-list"><summary>Vedi domande, risposte e teoria</summary>' + list + '</details></section>';
    }).join('');
  }

  /* ----- quiz ----- */
  function startQuiz(questions, opts) {
    var items = (opts.keepOrder ? questions.slice() : shuffle(questions)).map(function (q) { return { q: q, order: buildOrder(q), sel: null, done: false, showExp: false }; });
    S.quiz = { items: items, idx: 0, c: 0, w: 0, feedback: opts.feedback, label: opts.label, start: Date.now() };
    go('quiz');
  }

  function hasExp(q) { return !!(q.e || q.n); }
  function expBox(q, cls, title) {
    // Domande senza teoria nella dispensa: niente riquadro, basta la risposta corretta.
    if (!hasExp(q)) return '';
    return '<div class="explain ' + cls + '"><h4>' + title + '</h4>' + (q.e ? '<p>' + esc(q.e) + '</p>' : '') +
      (q.p && q.p.length ? '<div class="src">Dispensa: ' + (q.p.length > 1 ? 'pagine ' : 'pagina ') + q.p.join(', ') + '</div>' : '') +
      (q.n ? '<div class="note"><b>Da verificare con il docente:</b> ' + esc(q.n) + '</div>' : '') + '</div>';
  }

  function vQuiz() {
    var Z = S.quiz, it = Z.items[Z.idx], q = it.q, last = Z.idx === Z.items.length - 1;
    var s = st(q.id);
    var corrPos = it.order.indexOf(q.a);
    var answered = it.done && Z.feedback;
    var prog = '<section class="card progress-card"><div class="prog-top"><b>Domanda ' + (Z.idx + 1) + ' di ' + Z.items.length + '</b>' +
      (Z.feedback ? '<div class="tags"><span class="tag ok">' + IC.check + ' Esatte: ' + Z.c + '</span><span class="tag ko">' + IC.x + ' Errate: ' + Z.w + '</span></div>' : '<span class="muted small">Modalità esame: risultati alla fine</span>') +
      '</div><div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + Z.items.length + '" aria-valuenow="' + Z.idx + '"><i style="width:' + (100 * (Z.idx + (it.done ? 1 : 0)) / Z.items.length) + '%"></i></div></section>';

    var answers = it.order.map(function (orig, pos) {
      var cls = 'ans', ico = '';
      if (answered) {
        if (pos === corrPos) { cls += ' right'; ico = IC.okc; }
        else if (pos === it.sel) { cls += ' wrong'; ico = IC.koc; }
        else cls += ' dim';
      } else if (pos === it.sel) cls += ' sel';
      return '<button class="' + cls + '" data-action="answer" data-pos="' + pos + '"' + (answered ? ' disabled' : '') + '><span class="letter">' + LETTERS[pos] + '</span><span class="txt">' + esc(q.o[orig]) + '</span>' + (ico ? '<span class="ico">' + ico + '</span>' : '') + '</button>';
    }).join('');

    var after = '';
    if (answered) {
      var ok = it.sel === corrPos;
      after += '<div id="verdict" class="verdict ' + (ok ? 'ok' : 'ko') + '">' + (ok ? IC.check + ' Esatta!' : IC.x + ' Errata — Risposta corretta: <u>' + LETTERS[corrPos] + '</u>') + '</div>';
      if (!ok) {
        after += expBox(q, 'ko', 'Perché la risposta giusta è ' + LETTERS[corrPos]);
      } else if (it.showExp) {
        after += expBox(q, 'ok', 'Spiegazione');
      } else if (hasExp(q)) {
        after += '<button class="linkish" data-action="show-exp">Vedi la spiegazione</button>';
      }
      after += '<button class="btn btn-dark" data-action="next">' + (last ? 'Vedi i risultati' : 'Prossima Domanda') + ' ' + IC.arrow + '</button>';
    } else if (!Z.feedback) {
      after += '<div style="height:22px"></div><button class="btn btn-dark" data-action="confirm"' + (it.sel === null ? ' disabled' : '') + '>' + (last ? 'Conferma e vedi i risultati' : 'Conferma e continua') + ' ' + IC.arrow + '</button>';
    }
    var chips = '<div class="q-meta"><span class="q-chip">' + esc(chName(q.c)) + '</span>' +
      (isActiveErr(s) && !it.done ? '<span class="q-chip warn">Già sbagliata ' + s.w + (s.w === 1 ? ' volta' : ' volte') + '</span>' : '') + '</div>';
    return prog + '<section class="card">' + chips + '<h2 class="q-text">' + esc(q.q) + '</h2><div class="answers">' + answers + '</div>' + after +
      '<p class="kbd-hint">Da tastiera: lettere A–' + LETTERS[it.order.length - 1] + ' per rispondere, Invio per proseguire.</p></section>';
  }

  function answer(pos) {
    var Z = S.quiz; if (!Z) return;
    var it = Z.items[Z.idx];
    if (pos < 0 || pos >= it.order.length) return;
    if (Z.feedback) {
      if (it.done) return;
      it.sel = pos; it.done = true;
      if (record(it.q, it.order[pos])) Z.c++; else Z.w++;
      render();
      var v = document.getElementById('verdict');
      if (v && v.scrollIntoView) v.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } else {
      it.sel = pos; render();
    }
  }
  function confirmAnswer() {
    var Z = S.quiz, it = Z.items[Z.idx];
    if (it.sel === null || it.done) return;
    it.done = true;
    if (record(it.q, it.order[it.sel])) Z.c++; else Z.w++;
    next();
  }
  function next() {
    var Z = S.quiz;
    if (Z.idx >= Z.items.length - 1) return finish();
    Z.idx++; render(); window.scrollTo(0, 0);
  }
  function finish() {
    var Z = S.quiz; if (!Z) return;
    var done = Z.items.filter(function (it) { return it.done; });
    var sec = (Date.now() - Z.start) / 1000;
    if (done.length) {
      S.profile.sessions.unshift({ t: Date.now(), label: Z.label, n: done.length, tot: Z.items.length, c: Z.c, w: Z.w, sec: Math.round(sec), fb: Z.feedback });
      S.profile.sessions = S.profile.sessions.slice(0, 200);
      saveProfile();
    }
    S.results = { items: Z.items, c: Z.c, w: Z.w, n: done.length, tot: Z.items.length, sec: sec, label: Z.label };
    S.resTab = Z.w ? 'wrong' : 'all';
    S.quiz = null;
    go(done.length ? 'results' : 'home');
  }

  /* ----- simulazione esame ----- */
  var EXAM_N = 60, EXAM_MIN = 50, K_EXAM = 'qfc.exam.';
  var examTick = null;
  // 60 domande distribuite fra tutti gli argomenti in proporzione a quante domande ha ciascuno
  // (le domande aggiuntive non confermate restano fuori dalla simulazione)
  function examPick() {
    var by = CH.map(function (_, i) { return i === XC ? [] : shuffle(DATA.filter(function (q) { return q.c === i; })); });
    var tot = by.reduce(function (a, l) { return a + l.length; }, 0), n = Math.min(EXAM_N, tot);
    var share = by.map(function (l, i) { var x = n * l.length / tot; return { i: i, k: Math.min(l.length, Math.max(l.length ? 1 : 0, Math.floor(x))), r: x - Math.floor(x) }; });
    var used = share.reduce(function (a, b) { return a + b.k; }, 0);
    share.slice().sort(function (a, b) { return b.r - a.r; }).forEach(function (x) {
      if (used < n && x.k < by[x.i].length) { x.k++; used++; }
    });
    while (used > n) { var big = share.slice().sort(function (a, b) { return b.k - a.k; })[0]; big.k--; used--; }
    var out = [];
    share.forEach(function (x) { out = out.concat(by[x.i].slice(0, x.k)); });
    return shuffle(out);
  }
  function saveExam() { if (S.exam && S.profile) store.set(K_EXAM + S.profile.id, JSON.stringify(S.exam)); }
  function clearExam() { if (S.profile) store.del(K_EXAM + S.profile.id); }
  function loadExam() {
    if (!S.profile) return null;
    try {
      var e = JSON.parse(store.get(K_EXAM + S.profile.id) || 'null');
      if (e && e.items && e.items.length && e.items.every(function (it) { return BY_ID[it.id]; })) return e;
    } catch (x) {}
    return null;
  }
  function examLeft(e) { return Math.max(0, Math.round((e.deadline - Date.now()) / 1000)); }
  function fmtClock(sec) { var m = Math.floor(sec / 60), s2 = sec % 60; return m + ':' + ('0' + s2).slice(-2); }
  function startExam() {
    var qs = examPick(), now = Date.now();
    S.exam = { start: now, deadline: now + EXAM_MIN * 60000, idx: 0, items: qs.map(function (q) { return { id: q.id, order: buildOrder(q), sel: null, flag: false }; }) };
    saveExam(); openExam();
  }
  function openExam() {
    clearInterval(examTick);
    examTick = setInterval(function () {
      if (!S.exam) { clearInterval(examTick); return; }
      var left = examLeft(S.exam);
      var el = document.getElementById('ex-timer');
      if (el) { el.textContent = fmtClock(left); el.className = 'ex-timer' + (left <= 300 ? ' warn' : ''); }
      if (left <= 0) submitExam(true);
    }, 1000);
    if (examLeft(S.exam) <= 0) return submitExam(true);
    go('exam');
  }
  function submitExam(timeUp) {
    var E = S.exam; if (!E) return;
    clearInterval(examTick); closeModal();
    var c = 0, w = 0, items = [];
    E.items.forEach(function (it) {
      var q = BY_ID[it.id], done = it.sel !== null;
      if (done) { if (record(q, it.order[it.sel])) c++; else w++; }
      items.push({ q: q, order: it.order, sel: it.sel, done: done });
    });
    var sec = Math.min((Date.now() - E.start) / 1000, EXAM_MIN * 60);
    var n = c + w;
    S.profile.sessions.unshift({ t: Date.now(), label: 'Simulazione esame', exam: 1, n: n, tot: items.length, c: c, w: w, sec: Math.round(sec), fb: false });
    S.profile.sessions = S.profile.sessions.slice(0, 200);
    saveProfile();
    S.results = { items: items, c: c, w: w, n: n, tot: items.length, sec: sec, label: 'Simulazione esame · ' + items.length + ' domande in ' + EXAM_MIN + ' minuti', exam: true, timeUp: !!timeUp };
    S.resTab = 'wrong';
    S.exam = null; clearExam();
    go('results');
    if (timeUp) toast('Tempo scaduto: la simulazione è stata consegnata.');
  }
  function vExamCard() {
    var e = loadExam();
    var past = S.profile.sessions.filter(function (x) { return x.exam; }).slice(0, 3);
    var hist = past.length ? '<div class="ex-hist">' + past.map(function (x) {
      return '<div class="ex-row"><span>' + fmtDateTime(x.t) + '</span><b>' + x.c + '/' + x.tot + ' esatte (' + pct(x.c, x.tot) + '%)</b></div>';
    }).join('') + '</div>' : '';
    var btn;
    if (e && examLeft(e) > 0) btn = '<button class="btn btn-primary" data-action="exam-resume">' + IC.play + 'Riprendi la simulazione (' + fmtClock(examLeft(e)) + ' rimasti)</button>';
    else if (e) btn = '<button class="btn btn-primary" data-action="exam-resume">Tempo scaduto: vedi il risultato</button>';
    else btn = '<button class="btn btn-primary" data-action="exam-start">' + IC.play + 'Inizia la simulazione</button>';
    return '<section class="card exam-card"><span class="pill">Simulazione esame</span><h2>' + EXAM_N + ' domande in ' + EXAM_MIN + ' minuti</h2>' +
      '<p class="muted small" style="margin-bottom:16px">Domande prese da tutti gli argomenti, in proporzione a quante ne ha ciascuno' + (XC >= 0 ? ' (escluse le domande aggiuntive da confermare)' : '') + '. Nessun aiuto durante la prova: puoi spostarti tra le domande e cambiare risposta, e vedi il risultato solo alla consegna. Allo scadere del tempo la prova si consegna da sola.</p>' +
      btn + (past.length ? '<p class="muted small" style="margin:16px 0 6px;font-weight:700">Ultime simulazioni</p>' + hist : '') + '</section>';
  }
  function vExam() {
    var E = S.exam, it = E.items[E.idx], q = BY_ID[it.id], last = E.idx === E.items.length - 1;
    var answered = E.items.filter(function (x) { return x.sel !== null; }).length, left = examLeft(E);
    var prog = '<section class="card progress-card"><div class="prog-top"><b>Domanda ' + (E.idx + 1) + ' di ' + E.items.length + '</b>' +
      '<span class="ex-timer' + (left <= 300 ? ' warn' : '') + '" id="ex-timer" aria-label="Tempo rimasto">' + fmtClock(left) + '</span></div>' +
      '<div class="bar"><i style="width:' + (100 * answered / E.items.length) + '%"></i></div><p class="muted small" style="margin-top:8px">' + answered + ' risposte date su ' + E.items.length + '</p></section>';
    var answers = it.order.map(function (orig, pos) {
      return '<button class="ans' + (pos === it.sel ? ' sel' : '') + '" data-action="ex-answer" data-pos="' + pos + '"><span class="letter">' + LETTERS[pos] + '</span><span class="txt">' + esc(q.o[orig]) + '</span></button>';
    }).join('');
    var nav = '<div class="ex-nav"><button class="btn btn-ghost" data-action="ex-prev"' + (E.idx ? '' : ' disabled') + '>' + IC.back + ' Precedente</button>' +
      '<button class="btn btn-ghost' + (it.flag ? ' on' : '') + '" data-action="ex-flag">' + (it.flag ? 'Segnata ✓' : 'Segna per dopo') + '</button>' +
      (last ? '<button class="btn btn-dark" data-action="ex-submit">Consegna</button>' : '<button class="btn btn-dark" data-action="ex-next">Successiva ' + IC.arrow + '</button>') + '</div>';
    var grid = '<section class="card"><h2 style="font-size:17px">Vai alla domanda</h2><div class="ex-grid">' + E.items.map(function (x, i) {
      return '<button class="ex-n' + (x.sel !== null ? ' done' : '') + (x.flag ? ' flag' : '') + (i === E.idx ? ' cur' : '') + '" data-action="ex-go" data-i="' + i + '" aria-label="Domanda ' + (i + 1) + '">' + (i + 1) + '</button>';
    }).join('') + '</div><p class="muted small" style="margin-top:10px">Verde = risposta data · giallo = segnata per dopo</p>' +
      '<button class="btn btn-primary" style="margin-top:14px" data-action="ex-submit">Consegna la simulazione</button>' +
      '<button class="linkish" style="margin-top:10px" data-action="ex-abandon">Abbandona senza salvare</button></section>';
    return prog + '<section class="card"><div class="q-meta"><span class="q-chip">' + esc(chName(q.c)) + '</span></div><h2 class="q-text">' + esc(q.q) + '</h2><div class="answers">' + answers + '</div>' + nav + '</section>' + grid;
  }

  /* ----- risultati ----- */
  function revItem(it, open) {
    var q = it.q, corr = q.o[q.a];
    var ok = it.done && it.order[it.sel] === q.a;
    var dot = !it.done ? '<span class="dot skip">–</span>' : ok ? '<span class="dot ok">' + IC.check + '</span>' : '<span class="dot ko">' + IC.x + '</span>';
    return '<details class="rev"' + (open ? ' open' : '') + '><summary>' + dot + '<span class="rq">' + esc(q.q) + '<small>' + esc(chName(q.c)) + '</small></span><span class="chev">' + IC.chev + '</span></summary><div class="rev-body">' +
      (it.done && !ok ? '<div class="line ko">Hai risposto: ' + esc(q.o[it.order[it.sel]]) + '</div>' : '') +
      (!it.done ? '<div class="line muted">Non risposta</div>' : '') +
      '<div class="line ok">Risposta corretta: ' + esc(corr) + '</div>' + expBox(q, ok ? 'ok' : it.done ? 'ko' : 'neutral', 'Spiegazione') + '</div></details>';
  }
  function vResults() {
    var R = S.results, p = R.exam ? pct(R.c, R.tot) : pct(R.c, R.n);
    var msg = p >= 90 ? 'Ottimo lavoro!' : p >= 75 ? 'Molto bene, ci sei quasi.' : p >= 60 ? 'Buona base: ripassa gli errori.' : 'Da ripassare: guarda le spiegazioni qui sotto.';
    var wrong = R.items.filter(function (it) { return it.done && it.order[it.sel] !== it.q.a; });
    var skipped = R.items.filter(function (it) { return !it.done; });
    var list = S.resTab === 'wrong' ? wrong : S.resTab === 'skip' ? skipped : R.exam ? R.items : R.items.filter(function (it) { return it.done; });
    return '<section class="card score"><div class="ring" style="--p:' + p + '"><div>' + p + '%</div></div><h1>' + msg + '</h1><p class="muted">' + esc(R.label) + (R.exam ? ' · ' + (R.timeUp ? 'consegnata allo scadere del tempo' : 'consegnata dopo ' + fmtDur(R.sec)) : '') + (!R.exam && R.n < R.tot ? ' · interrotto dopo ' + R.n + (R.n === 1 ? ' domanda' : ' domande') + ' su ' + R.tot : '') + '</p>' +
      '<div class="tiles"><div class="tile ok"><b>' + R.c + '</b><span>Esatte</span></div><div class="tile ko"><b>' + R.w + '</b><span>Errate</span></div>' + (R.exam ? '<div class="tile"><b>' + skipped.length + '</b><span>Non risposte</span></div>' : '<div class="tile"><b>' + R.n + '</b><span>Risposte</span></div>') + '<div class="tile"><b>' + fmtDur(R.sec) + '</b><span>Tempo</span></div></div></section>' +
      '<section class="card"><div class="btn-row">' +
      (wrong.length ? '<button class="btn btn-teal" data-action="retry-wrong">Rifai subito le ' + wrong.length + ' sbagliate</button>' : '') +
      '<button class="btn btn-ghost" data-action="home">Nuovo quiz</button><button class="btn btn-ghost" data-action="errors">I miei errori</button></div></section>' +
      '<section class="card"><h2>Rivedi le risposte</h2><div class="tabs"><button class="tab' + (S.resTab === 'wrong' ? ' on' : '') + '" data-action="res-tab" data-v="wrong">Errate (' + wrong.length + ')</button>' + (R.exam && skipped.length ? '<button class="tab' + (S.resTab === 'skip' ? ' on' : '') + '" data-action="res-tab" data-v="skip">Non risposte (' + skipped.length + ')</button>' : '') + '<button class="tab' + (S.resTab === 'all' ? ' on' : '') + '" data-action="res-tab" data-v="all">Tutte (' + (R.exam ? R.tot : R.n) + ')</button></div>' +
      (list.length ? list.map(function (it) { return revItem(it, S.resTab === 'wrong' && list.length <= 5); }).join('') : '<p class="empty">' + (S.resTab === 'skip' ? 'Hai risposto a tutte le domande.' : 'Nessun errore in questa sessione.') + '</p>') + '</section>';
  }

  /* ----- errori ----- */
  function errList(tab, chapter) {
    return DATA.filter(function (q) {
      var s = st(q.id);
      if (chapter !== 'all' && q.c !== chapter) return false;
      return tab === 'todo' ? isActiveErr(s) : isRecovered(s);
    }).sort(function (a, b) { var x = st(a.id), y = st(b.id); return (y.w - x.w) || ((y.t || 0) - (x.t || 0)); });
  }
  function vErrors() {
    var nTodo = errList('todo', 'all').length, nRec = errList('rec', 'all').length;
    var list = errList(S.errTab, S.errChapter);
    var items = list.map(function (q) {
      var s = st(q.id);
      var wrongs = Object.keys(s.ws || {}).map(function (k) { return { i: +k, n: s.ws[k] }; }).sort(function (a, b) { return b.n - a.n; });
      return '<details class="rev"><summary><span class="dot ' + (S.errTab === 'todo' ? 'ko' : 'ok') + '">' + (S.errTab === 'todo' ? IC.x : IC.check) + '</span><span class="rq">' + esc(q.q) +
        '<small>' + esc(chName(q.c)) + ' <span class="count-pill">sbagliata ' + s.w + '×</span>' + (s.c ? '<span class="count-pill ok">esatta ' + s.c + '×</span>' : '') + '</small></span><span class="chev">' + IC.chev + '</span></summary><div class="rev-body">' +
        wrongs.map(function (w) { return q.o[w.i] !== undefined ? '<div class="line ko">Hai risposto: ' + esc(q.o[w.i]) + (w.n > 1 ? ' (' + w.n + ' volte)' : '') + '</div>' : ''; }).join('') +
        '<div class="line ok">Risposta corretta: ' + esc(q.o[q.a]) + '</div>' + expBox(q, 'neutral', 'Teoria: perché') +
        '<p class="muted small" style="margin-top:8px">Ultima risposta: ' + (s.t ? fmtDateTime(s.t) : '—') + '</p></div></details>';
    }).join('');
    return '<button class="back" data-action="home">' + IC.back + ' Torna al quiz</button>' +
      '<section class="card"><h2 style="font-size:22px;margin-bottom:6px">I miei errori</h2><p class="muted" style="margin-bottom:18px">Qui restano le domande che hai sbagliato, con la tua risposta e la spiegazione. Una domanda passa tra le "Recuperate" quando la azzecchi 2 volte di fila.</p>' +
      '<div class="tabs"><button class="tab' + (S.errTab === 'todo' ? ' on' : '') + '" data-action="err-tab" data-v="todo">Da ripassare (' + nTodo + ')</button><button class="tab' + (S.errTab === 'rec' ? ' on' : '') + '" data-action="err-tab" data-v="rec">Recuperate (' + nRec + ')</button></div>' +
      '<div class="field" style="margin-bottom:16px"><select data-change="err-chapter" aria-label="Filtra per argomento"><option value="all">Tutti gli argomenti</option>' +
      CH.map(function (c, i) { return '<option value="' + i + '"' + (S.errChapter === i ? ' selected' : '') + '>' + esc(chName(i)) + '</option>'; }).join('') + '</select></div>' +
      (S.errTab === 'todo' && list.length ? '<button class="btn btn-primary" style="margin-bottom:20px" data-action="practice-errors">' + IC.play + 'Ripassa questi errori (' + list.length + ' domande)</button>' : '') +
      (items || '<p class="empty">' + (S.errTab === 'todo' ? 'Nessun errore da ripassare qui. Continua ad allenarti!' : 'Ancora nessuna domanda recuperata.') + '</p>') + '</section>';
  }

  /* ----- profilo ----- */
  function vProfile() {
    var p = S.profile, t = totals();
    var chap = CH.map(function (c, i) {
      var qs = DATA.filter(function (q) { return q.c === i; });
      var g = 0, r = 0, a = 0, ok = 0;
      qs.forEach(function (q) { var s = st(q.id); if (!isSeen(s)) return; a += s.s; ok += s.c; if ((s.st || 0) > 0) g++; else r++; });
      return '<div class="cbar"><div class="cbar-top"><span>' + esc(chName(i)) + '</span><span>' + (g + r) + '/' + qs.length + ' viste' + (a ? ' · ' + pct(ok, a) + '% esatte' : '') + '</span></div>' +
        '<div class="track"><i class="g" style="width:' + (100 * g / qs.length) + '%"></i><i class="r" style="width:' + (100 * r / qs.length) + '%"></i></div></div>';
    }).join('');
    var worst = DATA.filter(function (q) { return isActiveErr(st(q.id)); }).sort(function (a, b) { return st(b.id).w - st(a.id).w; }).slice(0, 5);
    var sess = p.sessions.slice(0, 12).map(function (s) {
      return '<tr><td>' + fmtDateTime(s.t) + '</td><td>' + esc(s.label || '') + '</td><td class="num"><b>' + s.c + '/' + s.n + '</b> (' + pct(s.c, s.n) + '%)</td><td class="num">' + fmtDur(s.sec) + '</td></tr>';
    }).join('');
    return '<button class="back" data-action="home">' + IC.back + ' Torna al quiz</button>' +
      '<section class="card"><div class="prof-head"><span class="avatar lg">' + esc(initial(p.name)) + '</span><div style="flex:1;min-width:180px"><h1>' + esc(p.name) + '</h1><p class="muted small">' + (p.email ? esc(p.email) + ' · ' : 'Solo su questo dispositivo · ') + 'creato il ' + fmtDate(p.created) + '</p></div>' +
      '<div class="strip-actions"><button class="btn btn-sm btn-ghost" data-action="rename">Rinomina</button><button class="btn btn-sm btn-ghost" data-action="switch-profile">Cambia profilo</button>' + (p.email ? '<button class="btn btn-sm btn-ghost" data-action="logout">Esci da questo dispositivo</button>' : '<button class="btn btn-sm btn-teal" data-action="link">Salva online</button>') + '</div></div>' +
      '<div class="tiles"><div class="tile"><b>' + t.answers + '</b><span>Risposte date</span></div><div class="tile teal"><b>' + pct(t.correct, t.answers) + '%</b><span>Precisione</span></div>' +
      '<div class="tile"><b>' + t.seen + '/' + TOTAL + '</b><span>Domande viste</span></div><div class="tile ko"><b>' + t.errs + '</b><span>Errori da ripassare</span></div>' +
      '<div class="tile ok"><b>' + t.recovered + '</b><span>Errori recuperati</span></div><div class="tile"><b>' + p.sessions.length + '</b><span>Sessioni</span></div>' +
      '<div class="tile"><b>' + streakDays() + '</b><span>Giorni di fila</span></div><div class="tile"><b>' + Object.keys(p.days).length + '</b><span>Giorni di studio</span></div></div></section>' +
      '<section class="card"><h2>Avanzamento per argomento</h2><div class="legend"><span><i style="background:#10b981"></i>ultima risposta esatta</span><span><i style="background:#f43f5e"></i>ultima risposta errata</span><span><i style="background:#e2e8f0"></i>mai vista</span></div>' + chap + '</section>' +
      '<section class="card"><h2>Domande che sbagli di più</h2>' + (worst.length ? worst.map(function (q) {
        return '<div class="rev"><div style="padding:13px 16px;font-weight:600">' + esc(q.q) + '<div class="muted small" style="font-weight:600;margin-top:3px">' + esc(chName(q.c)) + ' <span class="count-pill">sbagliata ' + st(q.id).w + '×</span></div></div></div>';
      }).join('') + '<button class="btn btn-teal" style="margin-top:8px" data-action="errors">Apri tutti i miei errori con le spiegazioni</button>' : '<p class="empty">Nessun errore da ripassare al momento.</p>') + '</section>' +
      '<section class="card"><h2>Ultime sessioni</h2>' + (sess ? '<div style="overflow-x:auto"><table class="sess"><thead><tr><th>Data</th><th>Quiz</th><th class="num">Punteggio</th><th class="num">Tempo</th></tr></thead><tbody>' + sess + '</tbody></table></div>' : '<p class="empty">Ancora nessuna sessione completata.</p>') + '</section>' +
      '<section class="card"><h2>Backup e dati</h2><p class="muted small" style="margin-bottom:14px">' + (p.email ? 'I progressi sono salvati online: accedendo con ' + esc(p.email) + ' e il tuo PIN li ritrovi su qualsiasi dispositivo.' : 'Per ora i progressi sono salvati solo su questo dispositivo.') + ' Se vuoi, puoi anche scaricare una copia di backup.</p>' +
      '<div class="btn-row"><button class="btn btn-ghost" data-action="export">Esporta backup</button><button class="btn btn-ghost" data-action="import">Importa backup</button></div>' +
      '<input type="file" id="import-file" accept="application/json,.json" hidden>' +
      '<div class="btn-row" style="margin-top:12px"><button class="btn btn-danger" data-action="reset">Azzera i progressi</button><button class="btn btn-danger" data-action="delete-profile">Elimina questo profilo</button></div></section>';
  }

  /* ---------- modale e toast ---------- */
  function modal(o) {
    $modal.innerHTML = '<div class="modal-bg" data-action="modal-cancel-bg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-title"><h3 id="m-title">' + esc(o.title) + '</h3><p>' + esc(o.text) + '</p>' +
      (o.input !== undefined ? '<input class="input" id="m-input" maxlength="30" value="' + esc(o.input) + '" style="margin:-6px 0 20px" aria-label="' + esc(o.title) + '">' : '') +
      '<div class="btn-row"><button class="btn btn-ghost" data-action="modal-cancel">Annulla</button><button class="btn ' + (o.danger ? 'btn-danger' : 'btn-teal') + '" data-action="modal-ok">' + esc(o.ok) + '</button></div></div></div>';
    modal.cb = o.cb;
    var f = document.getElementById('m-input') || $modal.querySelector('[data-action="modal-ok"]');
    if (f) f.focus();
  }
  function closeModal() { $modal.innerHTML = ''; modal.cb = null; }
  var toastT;
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = msg; clearTimeout(toastT);
    toastT = setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 3200);
  }

  /* ---------- azioni ---------- */
  function setupLabel() {
    var su = S.setup;
    var chs = su.chapters.slice().sort(function (a, b) { return a - b; });
    var base = !chs.length ? 'Tutti gli argomenti' : isNoExtra(chs) ? 'Tutti tranne le aggiuntive' : chs.length === 1 ? chName(chs[0]) : 'Argomenti ' + chs.map(function (i) { return i + 1; }).join(', ');
    return base + (su.mode === 'new' ? ' · mai viste' : su.mode === 'err' ? ' · i miei errori' : '');
  }

  var ACT = {
    home: function () {
      if (S.view === 'quiz') return ACT.quit();
      if (S.view === 'exam') { clearInterval(examTick); S.exam = null; go('home'); return toast('La simulazione resta in sospeso: il tempo continua a scorrere.'); }
      go(S.profile ? 'home' : 'profiles');
    },
    'exam-start': function () {
      modal({ title: 'Iniziare la simulazione?', text: EXAM_N + ' domande da tutti gli argomenti' + (XC >= 0 ? ' (senza le aggiuntive)' : '') + ', ' + EXAM_MIN + ' minuti di tempo. Il timer parte subito e continua anche se chiudi la pagina.', ok: 'Inizia', cb: startExam });
    },
    'exam-resume': function () { var e = loadExam(); if (!e) return render(); S.exam = e; openExam(); },
    'ex-answer': function (el) { var E = S.exam; if (!E) return; E.items[E.idx].sel = +el.getAttribute('data-pos'); saveExam(); render(); },
    'ex-next': function () { var E = S.exam; if (E && E.idx < E.items.length - 1) { E.idx++; saveExam(); render(); window.scrollTo(0, 0); } },
    'ex-prev': function () { var E = S.exam; if (E && E.idx > 0) { E.idx--; saveExam(); render(); window.scrollTo(0, 0); } },
    'ex-go': function (el) { var E = S.exam; if (!E) return; E.idx = +el.getAttribute('data-i'); saveExam(); render(); window.scrollTo(0, 0); },
    'ex-flag': function () { var E = S.exam; if (!E) return; var it = E.items[E.idx]; it.flag = !it.flag; saveExam(); render(); },
    'ex-submit': function () {
      var E = S.exam; if (!E) return;
      var miss = E.items.filter(function (x) { return x.sel === null; }).length;
      modal({ title: 'Consegnare la simulazione?', text: miss ? 'Hai ancora ' + miss + (miss === 1 ? ' domanda senza risposta' : ' domande senza risposta') + '. Rimangono ' + fmtClock(examLeft(E)) + ' minuti.' : 'Hai risposto a tutte le domande. Vedrai subito il risultato con le spiegazioni.', ok: 'Consegna', cb: function () { submitExam(false); } });
    },
    'ex-abandon': function () {
      modal({ title: 'Abbandonare la simulazione?', text: 'Le risposte di questa simulazione non verranno salvate né conteggiate nelle statistiche.', ok: 'Abbandona', danger: true, cb: function () { clearInterval(examTick); S.exam = null; clearExam(); go('home'); } });
    },
    profile: function () { go('profile'); },
    errors: function () { S.errTab = 'todo'; go('errors'); },
    'pick-profile': function (el) {
      var p = loadProfile(el.getAttribute('data-id')); if (!p) return;
      S.profile = p; index.current = p.id; saveIndex(); applySavedSetup(); fixCount(); go('home'); pull();
    },
    'switch-profile': function () { clearInterval(examTick); S.exam = null; go('profiles'); },
    'set-count': function (el) { var v = el.getAttribute('data-v'); S.setup.count = v === 'all' ? 'all' : +v; persistSetup(); go('home', true); },
    'toggle-ch': function (el) {
      var v = el.getAttribute('data-v'), chs = S.setup.chapters;
      if (v === 'all') chs = [];
      else if (v === 'noextra') chs = noExtraChs();
      else {
        v = +v;
        chs = chs.indexOf(v) >= 0 ? chs.filter(function (i) { return i !== v; }) : chs.concat([v]);
        if (chs.length === CH.length) chs = [];
      }
      S.setup.chapters = chs; fixCount(); persistSetup(); go('home', true);
    },
    'set-mode': function (el) { S.setup.mode = el.getAttribute('data-v'); fixCount(); go('home', true); },
    'toggle-feedback': function () { S.setup.feedback = !S.setup.feedback; persistSetup(); go('home', true); },
    start: function () {
      var su = S.setup, qs = shuffle(pool(su.chapters, su.mode));
      if (su.count !== 'all') qs = qs.slice(0, su.count);
      if (qs.length) startQuiz(qs, { feedback: su.feedback, label: setupLabel() });
    },
    'aula-start': function (el) {
      var A = AULA[+el.getAttribute('data-v')], qs = A ? aulaQs(A) : [];
      if (qs.length) startQuiz(qs, { feedback: true, keepOrder: true, label: 'Quiz in aula · Lezione ' + A.lezione });
    },
    answer: function (el) { answer(+el.getAttribute('data-pos')); },
    'show-exp': function () { S.quiz.items[S.quiz.idx].showExp = true; render(); },
    next: function () { next(); },
    confirm: function () { confirmAnswer(); },
    quit: function () {
      var done = S.quiz.items.filter(function (it) { return it.done; }).length;
      modal({ title: 'Terminare il quiz?', text: done ? 'Hai risposto a ' + done + (done === 1 ? ' domanda' : ' domande') + ' su ' + S.quiz.items.length + '. Le risposte date restano salvate e vedrai il riepilogo.' : 'Non hai ancora risposto a nessuna domanda. Tornerai alla schermata iniziale.', ok: 'Termina', danger: true, cb: finish });
    },
    'res-tab': function (el) { S.resTab = el.getAttribute('data-v'); go('results', true); },
    'retry-wrong': function () {
      var qs = S.results.items.filter(function (it) { return it.done && it.order[it.sel] !== it.q.a; }).map(function (it) { return it.q; });
      if (qs.length) startQuiz(qs, { feedback: true, label: 'Ripasso degli errori della sessione' });
    },
    'err-tab': function (el) { S.errTab = el.getAttribute('data-v'); go('errors', true); },
    'practice-errors': function () {
      var qs = errList('todo', S.errChapter);
      if (qs.length) startQuiz(qs, { feedback: true, label: 'Ripasso dei miei errori' + (S.errChapter === 'all' ? '' : ' · ' + chName(S.errChapter)) });
    },
    rename: function () {
      modal({ title: 'Rinomina profilo', text: 'Scrivi il nuovo nome del profilo.', input: S.profile.name, ok: 'Salva', cb: function (v) {
        v = (v || '').trim().slice(0, 30); if (!v) return; S.profile.name = v; saveProfile(); render();
      } });
    },
    link: function () { S.pending = {}; S.formErr = ''; go('link'); },
    'back-login': function () { S.formErr = ''; go(S.pending.fromId ? 'link' : 'profiles'); },
    logout: function () {
      var p = S.profile;
      var doIt = function () { removeLocal(p.id); S.profile = null; S.pending = {}; go('profiles'); toast('Sei uscita/o. I tuoi progressi restano salvati online.'); };
      if (!p.dirty) return doIt();
      push().then(function () {
        if (S.profile && S.profile.dirty) modal({ title: 'Uscire senza sincronizzare?', text: 'Alcuni progressi recenti non sono ancora stati salvati online (manca la connessione). Se esci ora andranno persi.', ok: 'Esci comunque', danger: true, cb: doIt });
        else doIt();
      });
    },
    reset: function () {
      modal({ title: 'Azzerare i progressi?', text: 'Verranno cancellati errori, statistiche e sessioni di "' + S.profile.name + '". L\'operazione non si può annullare.', ok: 'Azzera tutto', danger: true, cb: function () {
        S.profile.q = {}; S.profile.sessions = []; S.profile.days = {}; S.profile.resetAt = Date.now(); saveProfile(); render(); toast('Progressi azzerati.');
      } });
    },
    'delete-profile': function () {
      var p = S.profile;
      modal({ title: 'Eliminare il profilo?', text: 'Il profilo "' + p.name + '" e tutti i suoi dati verranno eliminati' + (p.email ? ', anche online e dagli altri dispositivi' : ' da questo dispositivo') + '. L\'operazione non si può annullare.', ok: 'Elimina profilo', danger: true, cb: function () {
        clearTimeout(sync.timer);
        if (!p.email) { removeLocal(p.id); S.profile = null; go('profiles'); return; }
        api('delete', p.email, p.pin).then(function (o) {
          if (o.status === 200 || o.status === 404) { removeLocal(p.id); S.profile = null; go('profiles'); toast('Profilo eliminato.'); }
          else toast(pinMsg(o));
        }, function () { toast('Serve la connessione a internet per eliminare il profilo.'); });
      } });
    },
    'export': function () {
      var data = JSON.stringify({ app: 'quiz-fisiologia-cellulare', version: 1, exported: new Date().toISOString(), profile: S.profile }, null, 1);
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      a.download = 'quiz-fisiologia-' + S.profile.name.replace(/[^\w\-]+/g, '_') + '-' + dayKey() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      toast('Backup scaricato.');
    },
    'import': function () { var f = document.getElementById('import-file'); if (f) f.click(); },
    'modal-cancel': function () { closeModal(); },
    'modal-cancel-bg': function (el, ev) { if (ev.target === el) closeModal(); },
    'modal-ok': function () {
      var cb = modal.cb, inp = document.getElementById('m-input'), v = inp ? inp.value : undefined;
      closeModal(); if (cb) cb(v);
    }
  };
  function fixCount() {
    var avail = pool(S.setup.chapters, S.setup.mode).length;
    if (S.setup.count !== 'all' && S.setup.count > avail) S.setup.count = 'all';
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest ? ev.target.closest('[data-action]') : null;
    if (!el || el.disabled) return;
    var fn = ACT[el.getAttribute('data-action')];
    if (fn) fn(el, ev);
  });
  document.addEventListener('change', function (ev) {
    var el = ev.target, k = el.getAttribute && el.getAttribute('data-change');
    if (k === 'err-chapter') { S.errChapter = el.value === 'all' ? 'all' : +el.value; go('errors', true); }
    else if (el.id === 'import-file' && el.files && el.files[0]) {
      var r = new FileReader();
      r.onload = function () {
        try {
          var o = JSON.parse(r.result), p = o && o.profile;
          if (!p || !p.id || typeof p.name !== 'string' || typeof p.q !== 'object') throw new Error('formato');
          var cur = S.profile;
          var m = mergeProfiles(normProfile(p), cur);
          m.id = cur.id; m.name = cur.name; m.email = cur.email; m.pin = cur.pin; m.rev = cur.rev; m.dirty = true;
          adoptProfile(m, cur.id); saveProfile();
          applySavedSetup(); go('profile');
          toast('Backup importato nel profilo "' + m.name + '".');
        } catch (e) { toast('File non valido: scegli un backup esportato da questa app.'); }
      };
      r.readAsText(el.files[0]);
    }
  });
  document.addEventListener('submit', function (ev) {
    var f = ev.target;
    var kind = f.getAttribute('data-form');
    if (kind !== 'login' && kind !== 'create' && kind !== 'link') return;
    ev.preventDefault();
    var btn = f.querySelector('button[type="submit"]');
    if (btn && btn.disabled) return;
    var fail = function (msg) { S.formErr = msg; render(); var i = $app.querySelector('.pin'); if (i) i.focus(); };
    var done = function (res) {
      if (res.error) return fail(res.error);
      S.formErr = ''; S.pending = {}; applySavedSetup(); fixCount(); go('home');
      if (res.offline) toast('Sei offline: i progressi verranno sincronizzati appena torna la connessione.');
      else toast('Ciao ' + res.profile.name + ', progressi caricati.');
    };
    var busy = function () { if (btn) { btn.disabled = true; btn.textContent = 'Attendi…'; } };
    if (kind === 'login' || kind === 'link') {
      var email = nemail(f.elements.email.value), pin = f.elements.pin.value.trim();
      S.pending = { email: email, fromId: kind === 'link' ? S.profile.id : null };
      if (!validEmail(email)) return fail('Scrivi un indirizzo email valido.');
      if (!validPin(pin)) return fail('Il PIN deve essere di 4 cifre.');
      busy();
      login(email, pin, kind === 'link' ? S.profile : null).then(function (res) {
        if (res.notFound) { S.pending.pin = pin; S.formErr = ''; go('create'); var n = document.getElementById('f-name'); if (n && !n.value) n.focus(); else { var c = document.getElementById('f-pin2'); if (c) c.focus(); } return; }
        done(res);
      });
    } else {
      var P = S.pending, name = (f.elements.name.value || '').trim().slice(0, 30), pin2 = f.elements.pin2.value.trim();
      if (!name) return fail('Scrivi il tuo nome.');
      if (pin2 !== P.pin) return fail('I due PIN non coincidono. Riscrivi il PIN che hai scelto.');
      busy();
      createAccount(P.email, P.pin, name, P.fromId ? loadProfile(P.fromId) : null).then(done);
    }
  });
  document.addEventListener('keydown', function (ev) {
    if ($modal.firstChild) {
      if (ev.key === 'Escape') closeModal();
      else if (ev.key === 'Enter' && document.activeElement && document.activeElement.id === 'm-input') ACT['modal-ok']();
      return;
    }
    if (S.view === 'exam' && S.exam && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      var E = S.exam, eit = E.items[E.idx], kk = ev.key.toLowerCase(), ep = 'abcdefgh'.indexOf(kk);
      if (kk.length === 1 && ep < 0 && kk >= '1' && kk <= '8') ep = +kk - 1;
      if (kk.length === 1 && ep >= 0 && ep < eit.order.length) { ev.preventDefault(); eit.sel = ep; saveExam(); render(); }
      else if (ev.key === 'ArrowRight' || ev.key === 'Enter') { ev.preventDefault(); ACT['ex-next'](); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); ACT['ex-prev'](); }
      return;
    }
    if (S.view !== 'quiz' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var Z = S.quiz, it = Z.items[Z.idx], k = ev.key.toLowerCase();
    var pos = 'abcdefgh'.indexOf(k);
    if (k.length === 1 && pos < 0 && k >= '1' && k <= '8') pos = +k - 1;
    if (k.length === 1 && pos >= 0 && pos < it.order.length) { ev.preventDefault(); answer(pos); }
    else if (ev.key === 'Enter') {
      if (Z.feedback && it.done) { ev.preventDefault(); next(); }
      else if (!Z.feedback && it.sel !== null) { ev.preventDefault(); confirmAnswer(); }
    }
  });

  if (!DATA.length) {
    $app.innerHTML = '<section class="card"><h2>Domande non trovate</h2><p>Il file <b>questions.js</b> non è stato caricato. Controlla che sia nella stessa cartella di index.html.</p></section>';
  } else {
    fixCountSafe();
    render();
  }
  function fixCountSafe() { if (S.profile) fixCount(); }
})();
