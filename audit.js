// Tête libre · historique d'activité
// Chaque modification faite sur cet appareil est décrite en une ligne lisible, regroupée par geste,
// et enregistrée comme élément « log » : il se synchronise avec les autres appareils.
import * as store from "./store.js";
import * as L from "./logic.js";

const MAX_LINES = 40;
const KEEP = 900;
let buf = [];
let timer = null;
let label = null;
let me = "";

export function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "PC";
  return "Navigateur";
}
export function setMe(name) { me = name || ""; }

// regroupe les écritures d'un même geste sous un titre (import, annulation…)
export async function during(text, fn) {
  flush();
  label = text;
  try { return await fn(); } finally { flush(); label = null; }
}

const eur = (n) => (n ? L.eur(n) : "");
const nm = (d) => d.supplier || d.title || d.name || d.subject || "document";
const kindLabel = (d) => (L.KINDS[d.kind] || L.KINDS.autre).label.toLowerCase();
const short = (s, n = 60) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const SETTINGS = { budget: "budget", lots: "lots", members: "personnes", payers: "payeurs", funding: "financement", moeName: "maître d'œuvre", receptionDate: "date de réception", gmailClientId: "Gmail", gmailSince: "Gmail", gmailQuery: "Gmail" };
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// qui a fait le changement
function actorOf(prev, next) {
  if (next.type === "mail" && !prev.id) return "Gmail";
  if (next.type === "doc" && next.analysis === "done" && prev.analysis !== "done" && (prev.analysis || !prev.id)) return "ChatGPT";
  if (next.type === "coach" || next.type === "checkai" || next.id === "moe-analysis") return "ChatGPT";
  return me || "Quelqu'un";
}

function describe(prev, next) {
  const out = [];
  const add = (icon, text) => out.push({ icon, text: short(text, 110), ref: next.type === "doc" || next.type === "mail" ? next.id : null });
  const t = next.type;
  if (!t || t === "log") return out;
  if (!prev.id) {
    if (next.deleted) return out;
    if (t === "doc") {
      if (next.analysis === "pending" || next.analysis === "waiting") add("file-upload", `Dépôt : ${next.title || "document"}`);
      else add((L.KINDS[next.kind] || L.KINDS.autre).icon, `Ajout : ${kindLabel(next)} ${nm(next)}${next.ttc ? " · " + eur(next.ttc) : ""}`);
    } else if (t === "todo") add("checkbox", `À faire : ${next.title}`);
    else if (t === "note") add("photo", `Photo ou note${next.lot ? " · " + next.lot : ""}${next.text ? " : " + next.text : ""}`);
    else if (t === "grief") add("alert-triangle", `Souci noté : ${next.text}`);
    else if (t === "event") add("calendar", `Agenda : ${next.title}${next.date ? " · " + L.shortDate(next.date) : ""}`);
    else if (t === "artisan") add("user", `Nouvel artisan : ${next.name}`);
    else if (t === "mail" && next.relevant) add("mail", `Mail rangé : ${next.artisan || next.fromName || ""} · ${next.subject || ""}`);
    else if (t === "coach") add("sparkles", "Point du chantier fait");
    else if (t === "check") add(next.status === "fait" ? "circle-check" : next.status === "a_faire" ? "checkbox" : "circle-off", `Pense-bête « ${next.title || next.key} » : ${next.status === "fait" ? "fait" : next.status === "a_faire" ? "à faire" : "pas concerné"}`);
    else if (t === "checkai") add("sparkles", "Pense-bêtes revus par ChatGPT");
    else if (next.id === "moe-analysis") add("sparkles", "Soucis analysés avec le contrat");
    return out;
  }
  if (!prev.deleted && next.deleted) { if (t !== "mail" || prev.relevant) add("trash", `Supprimé : ${t === "todo" ? "à faire « " + prev.title + " »" : t === "doc" ? kindLabel(prev) + " " + nm(prev) : nm(prev)}`); return out; }
  if (prev.deleted && !next.deleted) { add("arrow-back-up", `Rétabli : ${nm(next)}`); return out; }
  if (next.deleted) return out;

  if (t === "check") {
    if (next.status !== prev.status) add(next.status === "fait" ? "circle-check" : next.status === "a_faire" ? "checkbox" : "circle-off", `Pense-bête « ${next.title || next.key} » : ${next.status === "fait" ? "fait" : next.status === "a_faire" ? "à faire" : "pas concerné"}`);
    return out;
  }
  if (t === "settings") {
    const keys = [...new Set(Object.keys(SETTINGS).filter((k) => !same(prev[k], next[k])).map((k) => SETTINGS[k]))];
    if (keys.length) add("settings", `Réglages : ${keys.join(", ")}`);
    if (!same(prev.budget, next.budget) && next.budget) add("wallet", `Budget : ${eur(prev.budget) || "—"} → ${eur(next.budget)}`);
    if (!same(prev.receptionDate, next.receptionDate) && next.receptionDate) add("key", `Réception fixée au ${L.longDate(next.receptionDate)}`);
    return out;
  }
  const n = nm(next);
  if (t === "doc") {
    if (prev.analysis !== "done" && next.analysis === "done") { add("sparkles", `Lu : ${kindLabel(next)} ${n}${L.ttcOf(next) ? " · " + eur(L.ttcOf(next)) : ""}${next.lot ? " · " + next.lot : ""}`); return out; }
    if (next.status !== prev.status && next.status) add(next.status === "payee" || next.status === "reglee_direct" || next.status === "signe" ? "circle-check" : next.status === "refuse" ? "x" : "clock", `${n} : ${L.STATUS[next.status]?.label || next.status}${next.paidBy && next.paidBy !== prev.paidBy ? " par " + next.paidBy : ""}`);
    else if (next.paidBy !== prev.paidBy && next.paidBy) add("user", `${n} : payée par ${next.paidBy}`);
    if (next.ttc !== prev.ttc && (next.ttc || prev.ttc)) add("coin-euro", `${n} : montant ${eur(prev.ttc) || "—"} → ${eur(next.ttc) || "—"}`);
    if (next.lot !== prev.lot && next.lot) add("hammer", `${n} rangé dans ${next.lot}`);
    if (next.supplier !== prev.supplier && next.supplier && prev.supplier) add("user", `${prev.supplier} → ${next.supplier}`);
    if (next.kind !== prev.kind && next.kind && prev.kind && prev.kind !== "autre") add("file", `${n} : c'est ${kindLabel(next) === "document" ? "un document" : "un " + kindLabel(next)}`);
    if (next.date !== prev.date && next.date && prev.date) add("calendar", `${n} : daté du ${L.shortDate(next.date)}`);
    if (next.dueDate !== prev.dueDate && next.dueDate) add("calendar-due", `${n} : à payer avant le ${L.shortDate(next.dueDate)}`);
    if (next.delivery !== prev.delivery && next.delivery === "livre") add("package", `${n} : livré`);
    if (next.trackingNumber !== prev.trackingNumber && next.trackingNumber) add("truck-delivery", `${n} : suivi ${next.trackingNumber}`);
    if ((next.files || []).length > (prev.files || []).length && prev.files) add("camera", `${n} : page ajoutée`);
    if (next.devisId !== prev.devisId) add("link", next.devisId ? `${n} rattachée à un devis` : `${n} détachée du devis`);
    if (next.groupId !== prev.groupId && next.groupId) add("versions", `${n} : nouvelle version`);
    if (next.retenueVersee && !prev.retenueVersee) add("shield-check", `${n} : retenue de garantie versée`);
    const dz = (next.doubts || []).find((x, i) => x.done && !(prev.doubts || [])[i]?.done && x.answer);
    if (dz) add("help-circle", `« ${dz.q} » ${dz.answer === "oui" ? "Oui" : "Non"}`);
  } else if (t === "todo") {
    if (next.done !== prev.done) add(next.done ? "circle-check" : "arrow-back-up", `${next.done ? "Fait" : "À refaire"} : ${next.title}`);
    else if (next.title !== prev.title || next.date !== prev.date) add("checkbox", `À faire modifié : ${next.title}${next.date ? " · " + L.shortDate(next.date) : ""}`);
  } else if (t === "event") {
    if (next.date !== prev.date || next.title !== prev.title || next.time !== prev.time) add("calendar", `Agenda : ${next.title} · ${L.shortDate(next.date)}${next.time ? " " + next.time : ""}`);
  } else if (t === "grief") {
    if (next.status !== prev.status) add(next.status === "regle" ? "circle-check" : "alert-triangle", `Souci ${next.status === "regle" ? "réglé" : "rouvert"} : ${next.text}`);
  } else if (t === "artisan") {
    if (next.lot !== prev.lot && next.lot) add("user", `${next.name} → ${next.lot}`);
  } else if (t === "mail") {
    if (next.hidden && !prev.hidden) add("eye-off", `Mail masqué : ${next.subject || ""}`);
    if (next.lot !== prev.lot && next.lot && prev.lot) add("mail", `Mail rangé dans ${next.lot}`);
  } else if (t === "note") {
    if (next.text !== prev.text) add("notes", `Note modifiée${next.lot ? " · " + next.lot : ""}`);
  }
  return out;
}

// appelé par le stockage à chaque écriture faite sur cet appareil
export function record(prev, next) {
  let lines;
  try { lines = describe(prev || {}, next); } catch { return; }
  if (!lines.length) return;
  const who = label ? me || "Quelqu'un" : actorOf(prev || {}, next);
  for (const l of lines) buf.push({ ...l, who });
  clearTimeout(timer);
  timer = setTimeout(flush, 1500);
}

function flush() {
  clearTimeout(timer);
  if (!buf.length) return;
  const lines = buf; buf = [];
  const groups = new Map();
  for (const l of lines) { if (!groups.has(l.who)) groups.set(l.who, []); groups.get(l.who).push(l); }
  const dev = deviceName();
  const at = Date.now();
  const writes = [];
  for (const [who, ls] of groups) {
    const head = label || (ls.length === 1 ? ls[0].text : summary(who, ls));
    writes.push({ id: store.uid("log"), type: "log", at, who, device: who === "ChatGPT" || who === "Gmail" ? null : dev, title: head, lines: ls.slice(0, MAX_LINES).map(({ icon, text, ref }) => ({ icon, text, ref })), count: ls.length });
  }
  (async () => {
    for (const w of writes) await store.put(w, { silent: false, noAudit: true });
    prune();
  })();
}
function summary(who, ls) {
  if (who === "ChatGPT") return `${ls.length} documents lus`;
  if (who === "Gmail") return `${ls.length} mails rangés`;
  const adds = ls.filter((l) => l.text.startsWith("Ajout") || l.text.startsWith("Dépôt")).length;
  if (adds === ls.length) return `${adds} éléments ajoutés`;
  return `${ls.length} changements`;
}
async function prune() {
  const logs = store.all().filter((x) => x.type === "log" && !x.deleted).sort((a, b) => b.at - a.at);
  for (const x of logs.slice(KEEP)) await store.put({ id: x.id, deleted: true }, { silent: true, noAudit: true });
}
