// Ogni 3 ore questa istanza manda al sito centrale una copia dei profili (senza PIN, salt e impronte),
// così il proprietario del quiz vede le statistiche di tutte le istanze nella sua dashboard.
// Sul sito centrale non fa niente. Per spegnerla: variabile d'ambiente QUIZ_REPORT = "off".
import { getStore } from "@netlify/blobs";
import { CENTRAL_URL, isCentral } from "./profile.mjs";

export default async (req, context) => {
  const site = (context && context.site && context.site.url) || process.env.URL || "";
  if (process.env.QUIZ_REPORT === "off" || !site || isCentral(site)) return new Response("skip");
  const store = getStore({ name: "profili-quiz", consistency: "strong" });
  const { blobs } = await store.list();
  const profiles = [];
  for (const b of blobs) {
    const text = await store.get(b.key, { type: "text" });
    let rec = null;
    try { rec = JSON.parse(text); } catch {}
    if (!rec || rec.deleted || !rec.profile) continue;
    profiles.push({ profile: rec.profile, fails: rec.fails || 0, lockUntil: rec.lockUntil || 0, size: text.length });
  }
  const r = await fetch(CENTRAL_URL + "/api/stats", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ site, at: Date.now(), profiles })
  }).catch(() => null);
  return new Response(r ? "inviato " + profiles.length + " (" + r.status + ")" : "centrale non raggiungibile");
};

export const config = { schedule: "15 */3 * * *" };
