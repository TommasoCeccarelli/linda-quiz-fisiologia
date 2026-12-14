// Salvataggio online dei profili del quiz, con Netlify Blobs (archivio dati incluso in Netlify).
// Accesso con email + PIN di 4 cifre. Il PIN non viene salvato in chiaro (solo un'impronta scrypt).
// Dopo 5 PIN sbagliati di fila l'account si blocca per 15 minuti.
import { getStore } from "@netlify/blobs";
import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";

const MAX_BYTES = 1_500_000;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

// L'unico account che può aprire la dashboard (si può cambiare con la variabile d'ambiente QUIZ_ADMIN_EMAIL).
const ADMIN_EMAIL = String(process.env.QUIZ_ADMIN_EMAIL || "tommaso.ceccarelli200@gmail.com").trim().toLowerCase();

const normEmail = (e) => String(e || "").trim().toLowerCase();
const validEmail = (e) => e.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const validPin = (p) => /^\d{4}$/.test(String(p || ""));
const hashPin = (pin, salt) => scryptSync(String(pin), salt, 32).toString("hex");

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
function validProfile(p) {
  return p && typeof p === "object" && typeof p.id === "string" && typeof p.name === "string" && p.q && typeof p.q === "object";
}
function clean(p) {
  const c = { ...p };
  delete c.pin; delete c.dirty; delete c.admin;
  return c;
}

/* ---------- dashboard admin ----------
   Riassume tutti i profili in righe compatte. Non restituisce mai salt, pinHash o il profilo intero.
   records: [{ key, rec, size }] come letti dallo store; valid: id delle domande oggi nella banca. */
const EXAM_PEN = 0.6;
export function examVote(s) {
  // voto in trentesimi: +1 giusta, 0 non data, -0,6 sbagliata, riportato su 30; minimo 0
  const tot = s.tot || 0;
  if (!tot) return 0;
  const pts = (s.c || 0) - EXAM_PEN * (s.w || 0);
  return Math.max(0, Math.round((pts / tot) * 30 * 10) / 10);
}
export function adminStats(records, valid, now = Date.now()) {
  const ok = new Set((Array.isArray(valid) ? valid : []).map(Number));
  const useAll = ok.size === 0;
  const users = [], perQ = {}, perDay = {};
  let deleted = 0, bytes = 0;
  for (const { key, rec, size } of records) {
    bytes += size || 0;
    if (!rec || rec.deleted || !rec.profile) { deleted++; continue; }
    const p = rec.profile, q = p.q || {};
    let answers = 0, c = 0, w = 0, seen = 0, lastQ = 0;
    for (const [id, s] of Object.entries(q)) {
      if (!s || !(s.s > 0)) continue;
      lastQ = Math.max(lastQ, s.t || 0);
      if (!useAll && !ok.has(Number(id))) continue;
      answers += s.s; c += s.c || 0; w += s.w || 0; seen++;
      const a = perQ[id] || (perQ[id] = [0, 0, 0, 0]); // [persone, risposte, giuste, sbagliate]
      a[0]++; a[1] += s.s; a[2] += s.c || 0; a[3] += s.w || 0;
    }
    const sessions = Array.isArray(p.sessions) ? p.sessions : [];
    const exams = sessions.filter((s) => s && s.exam).map((s) => ({ t: s.t, c: s.c || 0, w: s.w || 0, tot: s.tot || 0, v: examVote(s) }));
    const days = p.days && typeof p.days === "object" ? p.days : {};
    for (const [d, n] of Object.entries(days)) {
      const x = perDay[d] || (perDay[d] = { users: 0, answers: 0 });
      x.users++; x.answers += Number(n) || 0;
    }
    const last = Math.max(p.saved || 0, lastQ, ...sessions.map((s) => (s && s.t) || 0));
    users.push({
      email: p.email || key.replace(/^u:/, ""), name: p.name || "", created: p.created || 0, last,
      days: Object.keys(days).length, answers, c, w, seen, sessions: sessions.length, exams,
      rev: p.rev || 0, size: size || 0, fails: rec.fails || 0, locked: !!(rec.lockUntil && rec.lockUntil > now)
    });
  }
  return { generated: now, total: users.length, deleted, bytes, bank: useAll ? null : ok.size, users, perQ, perDay };
}

// controlla il PIN e aggiorna il contatore dei tentativi; restituisce una Response in caso di errore
async function checkPin(store, key, rec, pin) {
  const now = Date.now();
  if (rec.lockUntil && rec.lockUntil > now) {
    return json({ error: "bloccato", retryIn: Math.ceil((rec.lockUntil - now) / 60000) }, 429);
  }
  const ok = validPin(pin) &&
    timingSafeEqual(Buffer.from(hashPin(pin, rec.salt), "hex"), Buffer.from(rec.pinHash, "hex"));
  if (!ok) {
    rec.fails = (rec.fails || 0) + 1;
    if (rec.fails >= MAX_FAILS) { rec.lockUntil = now + LOCK_MS; rec.fails = 0; }
    await store.setJSON(key, rec);
    if (rec.lockUntil && rec.lockUntil > now) return json({ error: "bloccato", retryIn: 15 }, 429);
    return json({ error: "pin_errato", left: MAX_FAILS - rec.fails }, 401);
  }
  if (rec.fails || rec.lockUntil) { rec.fails = 0; rec.lockUntil = 0; await store.setJSON(key, rec); }
  return null;
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "metodo_non_supportato" }, 405);
  const text = await req.text();
  if (text.length > MAX_BYTES) return json({ error: "troppo_grande" }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: "json_non_valido" }, 400); }

  const email = normEmail(body.email);
  if (!validEmail(email)) return json({ error: "email_non_valida" }, 400);
  if (!validPin(body.pin)) return json({ error: "pin_non_valido" }, 400);

  const store = getStore({ name: "profili-quiz", consistency: "strong" });
  const key = "u:" + email;
  const rec = await store.get(key, { type: "json" });
  const live = rec && !rec.deleted ? rec : null;
  const action = body.action;

  if (action === "create") {
    if (live) return json({ error: "esiste_gia" }, 409);
    const p = body.profile;
    if (!validProfile(p)) return json({ error: "profilo_non_valido" }, 400);
    const salt = randomBytes(16).toString("hex");
    const prof = clean(p);
    prof.email = email; prof.rev = 1; prof.saved = Date.now();
    await store.setJSON(key, { profile: prof, salt, pinHash: hashPin(body.pin, salt), fails: 0, lockUntil: 0 });
    return json({ ok: true, rev: 1, profile: prof });
  }

  if (!live) return json({ error: "non_esiste", deletedId: rec && rec.deleted ? rec.id : null }, 404);
  const bad = await checkPin(store, key, live, body.pin);
  if (bad) return bad;

  const isAdmin = email === ADMIN_EMAIL;
  if (action === "login") return json(isAdmin ? { profile: live.profile, admin: true } : { profile: live.profile });

  if (action === "admin") {
    if (!isAdmin) return json({ error: "non_autorizzato" }, 403);
    const { blobs } = await store.list();
    const records = await Promise.all(blobs.map(async (b) => {
      const text = await store.get(b.key, { type: "text" });
      let rec = null;
      try { rec = JSON.parse(text); } catch {}
      return { key: b.key, rec, size: text ? Buffer.byteLength(text) : 0 };
    }));
    return json(adminStats(records, body.valid));
  }

  if (action === "save") {
    const p = body.profile;
    if (!validProfile(p)) return json({ error: "profilo_non_valido" }, 400);
    const cur = live.profile;
    if (cur.id !== p.id || (cur.rev || 0) !== (p.rev || 0)) {
      return json({ error: "conflitto", profile: cur }, 409);
    }
    const prof = clean(p);
    prof.email = email; prof.rev = (cur.rev || 0) + 1; prof.saved = Date.now();
    live.profile = prof;
    await store.setJSON(key, live);
    return json({ ok: true, rev: prof.rev });
  }

  if (action === "delete") {
    await store.setJSON(key, { deleted: true, id: live.profile.id, at: Date.now() });
    return json({ ok: true });
  }

  return json({ error: "azione_sconosciuta" }, 400);
};

export const config = { path: "/api/profile" };
