// Partage entre appareils via Supabase : table « items » + espace de fichiers « docs ».
import * as store from "./store.js";

let sb = null, session = null, url = null, anon = null;
let state = "off"; // off | ready | syncing | error
let lastError = "";
let lastOk = 0;
const subs = new Set();
const setState = (s, e = "") => { state = s; lastError = e; subs.forEach((f) => f()); };
export const status = () => ({ state, lastError, lastOk, email: session?.user?.email || null, configured: !!sb });
export const onStatus = (f) => subs.add(f);
export const isOn = () => !!(sb && session);

export async function init(cfg) {
  if (!cfg.sbUrl || !cfg.sbKey) { sb = null; setState("off"); return false; }
  const { createClient } = await import("./vendor/supabase.js");
  url = cfg.sbUrl.replace(/\/$/, "");
  anon = cfg.sbKey;
  sb = createClient(url, anon, { auth: { persistSession: true, storageKey: "tete-libre-auth", autoRefreshToken: true } });
  const { data } = await sb.auth.getSession();
  session = data.session;
  sb.auth.onAuthStateChange((_e, s) => { session = s; setState(s ? "ready" : "off"); });
  setState(session ? "ready" : "off");
  return !!session;
}

export async function login(email, password) {
  if (!sb) throw new Error("Renseigne d'abord l'adresse et la clé Supabase.");
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === "Invalid login credentials" ? "E-mail ou mot de passe incorrect." : error.message);
  session = data.session;
  setState("ready");
}
export async function logout() { if (sb) await sb.auth.signOut(); session = null; setState("off"); }

const strip = (it) => { const { dirty, ...rest } = it; return rest; };

let running = null;
export function syncNow() {
  if (!isOn()) return Promise.resolve(false);
  if (running) return running;
  running = (async () => {
    setState("syncing");
    try {
      await uploadPendingFiles();
      const dirty = store.dirtyItems();
      for (let i = 0; i < dirty.length; i += 200) {
        const chunk = dirty.slice(i, i + 200);
        const { error } = await sb.from("items").upsert(chunk.map((it) => ({ id: it.id, kind: it.type, data: strip(it), deleted: !!it.deleted })));
        if (error) throw error;
        await store.markClean(chunk.map((x) => x.id));
      }
      const since = (await store.getMeta("lastPull")) || null;
      let q = sb.from("items").select("id,data,deleted,updated_at").order("updated_at", { ascending: true }).limit(5000);
      if (since) q = q.gt("updated_at", new Date(new Date(since).getTime() - 120000).toISOString());
      const { data, error } = await q;
      if (error) throw error;
      if (data.length) {
        await store.mergeRemote(data);
        await store.setMeta("lastPull", data.at(-1).updated_at);
      }
      lastOk = Date.now();
      setState("ready");
      return true;
    } catch (e) {
      setState("error", e.message || String(e));
      return false;
    } finally { running = null; }
  })();
  return running;
}

// fichiers : envoi des pièces encore locales, téléchargement à la demande
async function uploadPendingFiles() {
  for (const it of store.all()) {
    if (!it.files || it.deleted) continue;
    let changed = false;
    const files = [];
    for (const f of it.files) {
      if (!f.path) {
        const blob = await store.getBlob(f.id);
        if (blob) {
          const path = `${f.id}/${(f.name || "fichier").replace(/[^\w.\-]+/g, "_").slice(-80)}`;
          const { error } = await sb.storage.from("docs").upload(path, blob, { upsert: true, contentType: blob.type || f.mime || "application/octet-stream" });
          if (!error) { files.push({ ...f, path }); changed = true; continue; }
        }
      }
      files.push(f);
    }
    if (changed) await store.put({ id: it.id, files }, { silent: true });
  }
}
export async function downloadFile(f) {
  if (!isOn() || !f.path) return null;
  const { data, error } = await sb.storage.from("docs").download(f.path);
  if (error) return null;
  await store.putBlob(f.id, data);
  return data;
}

// appel de ChatGPT via la fonction serveur (la clé OpenAI reste sur Supabase)
export async function callAnalyse(body) {
  if (!isOn()) throw new Error("NO_KEY");
  const r = await fetch(`${url}/functions/v1/analyse`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: anon, Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 404) throw new Error("NO_KEY");
  return { ok: r.ok, status: r.status, data };
}
