// Solo sul sito centrale: riceve la copia dei profili mandata da ogni istanza (report.mjs)
// e la salva nello store "istanze", un elemento per sito. La legge la dashboard admin (profile.mjs).
import { getStore } from "@netlify/blobs";
import { isCentral } from "./profile.mjs";

const MAX_BYTES = 20_000_000;

export default async (req, context) => {
  if (req.method !== "POST") return new Response("metodo_non_supportato", { status: 405 });
  if (!isCentral(context && context.site && context.site.url)) return new Response("non_centrale", { status: 404 });
  const text = await req.text();
  if (text.length > MAX_BYTES) return new Response("troppo_grande", { status: 413 });
  let body;
  try { body = JSON.parse(text); } catch { return new Response("json_non_valido", { status: 400 }); }
  let host;
  try { host = new URL(body.site).host; } catch { return new Response("sito_non_valido", { status: 400 }); }
  if (!Array.isArray(body.profiles)) return new Response("profili_mancanti", { status: 400 });
  const profiles = body.profiles.filter((x) => x && x.profile && typeof x.profile === "object" && typeof x.profile.email === "string")
    .map((x) => ({ profile: x.profile, fails: Number(x.fails) || 0, lockUntil: Number(x.lockUntil) || 0, size: Number(x.size) || 0 }));
  await getStore({ name: "istanze", consistency: "strong" })
    .setJSON("i:" + host, { site: "https://" + host, at: Date.now(), profiles });
  return new Response("ok " + profiles.length);
};

export const config = { path: "/api/stats" };
