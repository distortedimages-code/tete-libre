// Stockage local (IndexedDB) : éléments + fichiers. Notifie l'interface à chaque changement.

const DB_NAME = "tete-libre";
let db;
const items = new Map();
const listeners = new Set();

function req(r) {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
function tx(store, mode = "readonly") { return db.transaction(store, mode).objectStore(store); }

export async function open() {
  db = await new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore("items", { keyPath: "id" });
      d.createObjectStore("blobs", { keyPath: "id" });
      d.createObjectStore("meta");
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const all = await req(tx("items").getAll());
  for (const it of all) items.set(it.id, it);
}

// identifiant de cet appareil (pour savoir qui a lancé une analyse)
export const DEVICE = (() => { try { let d = localStorage.getItem("tete-libre-device"); if (!d) { d = "dev_" + Math.random().toString(36).slice(2, 10); localStorage.setItem("tete-libre-device", d); } return d; } catch { return "dev_x"; } })();
export const uid = (p = "x") => p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const all = () => [...items.values()];
export const get = (id) => items.get(id);
export const live = (type) => all().filter((x) => !x.deleted && (!type || x.type === type));

let notifyTimer = null;
function notify() {
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => listeners.forEach((f) => f()), 16);
}
export const onChange = (f) => listeners.add(f);

// historique : fonction appelée à chaque écriture faite sur cet appareil (pas pour ce qui vient du serveur)
let auditor = null;
export const setAuditor = (f) => { auditor = f; };
const audit = (prev, next) => { try { auditor?.(prev, next); } catch { /* l'historique ne doit jamais bloquer */ } };

// enregistre (fusion) et marque à synchroniser
export async function put(item, { silent = false, remote = false, noAudit = false } = {}) {
  const prev = items.get(item.id) || {};
  const next = { ...prev, ...item };
  if (!remote) { next.updatedAt = Date.now(); next.dirty = 1; }
  items.set(next.id, next);
  await req(tx("items", "readwrite").put(next));
  if (!remote && !noAudit) audit(prev, next);
  if (!silent) notify();
  return next;
}
// remplace entièrement un élément (pour « Annuler »)
export async function replace(item) {
  const prev = items.get(item.id) || {};
  const next = { ...item, updatedAt: Date.now(), dirty: 1 };
  audit(prev, next);
  items.set(next.id, next);
  await req(tx("items", "readwrite").put(next));
  notify();
  return next;
}
export async function putMany(list, opts) {
  for (const it of list) await put(it, { ...opts, silent: true });
  notify();
}
export async function remove(id) {
  const it = items.get(id);
  if (!it) return;
  await put({ id, deleted: true });
}
export async function hardClear() {
  items.clear();
  await req(tx("items", "readwrite").clear());
  await req(tx("blobs", "readwrite").clear());
  await req(tx("meta", "readwrite").clear());
  notify();
}

// fichiers
export async function putBlob(id, blob) { await req(tx("blobs", "readwrite").put({ id, blob })); }
export async function getBlob(id) { const r = await req(tx("blobs").get(id)); return r ? r.blob : null; }

// méta (curseur de synchro, etc.)
export async function getMeta(k) { return req(tx("meta").get(k)); }
export async function setMeta(k, v) { return req(tx("meta", "readwrite").put(v, k)); }

// fusion d'éléments venant du serveur (le plus récent gagne)
export async function mergeRemote(rows) {
  let changed = false;
  for (const row of rows) {
    const remote = { ...row.data, id: row.id, deleted: !!row.deleted };
    const local = items.get(row.id);
    if (local && local.dirty && (local.updatedAt || 0) > (remote.updatedAt || 0)) continue;
    if (local && !local.dirty && local.updatedAt === remote.updatedAt && !!local.deleted === remote.deleted) continue;
    remote.dirty = 0;
    items.set(row.id, remote);
    await req(tx("items", "readwrite").put(remote));
    changed = true;
  }
  if (changed) notify();
}
export const dirtyItems = () => all().filter((x) => x.dirty);
export async function markClean(ids) {
  for (const id of ids) {
    const it = items.get(id);
    if (it) { it.dirty = 0; await req(tx("items", "readwrite").put(it)); }
  }
}

// réglages partagés (élément « settings ») et locaux (cet appareil)
export function shared() { return items.get("settings") || { id: "settings", type: "settings" }; }
export async function saveShared(patch) { await put({ id: "settings", type: "settings", ...shared(), ...patch }); }
const LKEY = "tete-libre-local";
export function local() { try { return JSON.parse(localStorage.getItem(LKEY)) || {}; } catch { return {}; } }
export function saveLocal(patch) { localStorage.setItem(LKEY, JSON.stringify({ ...local(), ...patch })); notify(); }
