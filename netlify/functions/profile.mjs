// Salvataggio online dei profili del quiz, con Netlify Blobs (archivio dati incluso in Netlify).
// Accesso con email + PIN di 4 cifre. Il PIN non viene salvato in chiaro (solo un'impronta scrypt).
// Dopo 5 PIN sbagliati di fila l'account si blocca per 15 minuti.
import { getStore } from "@netlify/blobs";
import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";

const MAX_BYTES = 1_500_000;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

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
  delete c.pin; delete c.dirty;
  return c;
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

  if (action === "login") return json({ profile: live.profile });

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
