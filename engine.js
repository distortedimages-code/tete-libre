// Moteur : dépôt → lecture → analyse ChatGPT → rangement (documents, versions, colis, agenda, artisans, mails).
import * as store from "./store.js";
import * as ai from "./ai.js";
import * as ingest from "./ingest.js";
import * as gmail from "./gmail.js";
import * as sync from "./sync.js";
import { isNetErr, NET_MSG } from "./net.js";
import {
  DEFAULT_LOTS, today, addDays, parseISO, validDate, num, norm, sameName, currentDocs, ttcOf, computeBudget,
} from "./logic.js";

export const DEFAULT_GMAIL_QUERY = "-category:promotions -category:social -category:forums -in:chats";

export function cfg() {
  const l = store.local();
  return { key: l.openaiKey || "", model: l.model || ai.DEFAULT_MODEL, fastModel: l.fastModel || ai.FAST_MODEL };
}
export function settings() {
  const s = store.shared();
  return { ...s, lots: s.lots && s.lots.length ? s.lots : DEFAULT_LOTS };
}
const engineOk = () => ai.hasEngine(cfg());

function ctx() {
  const s = settings();
  const docs = currentDocs(store.all())
    .filter((d) => d.analysis !== "pending" && d.analysis !== "running" && !d.demoHidden)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 150)
    .map((d) => [d.id, d.kind, d.supplier || "", d.number || "", d.date || "", ttcOf(d) || "", d.title || "", d.orderNumber || "", d.trackingNumber || ""].join(" | "));
  return { today: today(), moe: s.moeName, lots: s.lots, artisans: store.live("artisan").slice(0, 60), docs };
}

// ---------- file d'attente (2 analyses en parallèle) ----------
const queue = [];
let active = 0;
const busySubs = new Set();
export const onBusy = (f) => busySubs.add(f);
export const busy = () => active + queue.length;
function enqueue(job) { queue.push(job); pump(); }
function pump() {
  while (active < 2 && queue.length) {
    const j = queue.shift();
    active++;
    busySubs.forEach((f) => f());
    j().catch((e) => console.error(e)).finally(() => { active--; busySubs.forEach((f) => f()); pump(); });
  }
}

const findByHash = (h) => h && store.all().find((x) => !x.deleted && (x.hash === h || (x.hashes || []).includes(h)));
const stem = (n) => (n || "Document").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_-]+/g, " ").trim();
const fileMeta = (id, src) => ({ id, name: src.name, mime: src.mime || src.blob?.type || "", size: src.blob?.size || 0 });

// ---------- dépôt ----------
export async function ingestFiles(files) {
  const res = { added: 0, dup: 0, errs: [], ids: [] };
  for (const f of files) {
    let src;
    try { src = await ingest.prepare(f); } catch (e) { res.errs.push(`${f.name} : ${e.message}`); continue; }
    if (!src) continue;
    if (findByHash(src.hash)) { res.dup++; continue; }
    if (src.kind === "sheet") { res.sheets = [...(res.sheets || []), f]; continue; }
    if (src.kind === "eml") await addMailSource(src, { origin: "depot" });
    else res.ids.push(await addDocSource(src));
    res.added++;
  }
  return res;
}

// Photos déposées ensemble. mode :
//  « auto »   : ChatGPT regroupe lui-même les pages d'un même document
//  « groups » : regroupement choisi à la main (tableau de tableaux de fichiers)
export async function ingestPhotos(files, { mode = "auto", groups = null } = {}) {
  const res = { added: 0, dup: 0, errs: [], ids: [] };
  const prep = [];
  for (const f of files) {
    try { const src = await ingest.prepare(f); if (!src) continue; if (findByHash(src.hash)) { res.dup++; continue; } prep.push({ f, src }); }
    catch (e) { res.errs.push(`${f.name} : ${e.message}`); }
  }
  if (!prep.length) return res;
  const bySrc = new Map(prep.map((x) => [x.f, x.src]));
  const sets = mode === "groups" && groups ? groups.map((g) => g.map((f) => bySrc.get(f)).filter(Boolean)).filter((g) => g.length) : [prep.map((x) => x.src)];
  for (const g of sets) {
    res.ids.push(g.length === 1 ? await addDocSource(g[0]) : await addPhotoSet(g, mode === "groups" ? "pages" : "batch"));
    res.added += g.length;
  }
  return res;
}
// kind « pages » : toutes les photos forment UN document ; « batch » : ChatGPT fait les paquets
async function addPhotoSet(srcs, kind) {
  const id = store.uid("d");
  const files = [], thumbs = [];
  for (const src of srcs) { const fid = store.uid("f"); await store.putBlob(fid, src.blob); files.push(fileMeta(fid, src)); thumbs.push(src.thumb || null); }
  const ph = {
    id, type: "doc", kind: "autre", title: kind === "pages" ? `Document de ${srcs.length} pages` : `${srcs.length} photos`, files, thumb: thumbs[0], thumbs,
    hash: await ingest.sha256(new TextEncoder().encode(srcs.map((x) => x.hash).join("|"))), hashes: srcs.map((x) => x.hash),
    pages: kind === "pages" ? srcs.length : null, createdAt: Date.now(), analysis: engineOk() ? "pending" : "waiting", runBy: store.DEVICE, runAt: Date.now(),
  };
  await store.put(ph);
  const src = { kind, srcs: srcs.map((x) => ({ blob: x.blob, name: x.name })) };
  if (engineOk()) enqueue(() => runDocAnalysis(store.get(id), src));
  return id;
}
async function photoParts(src) {
  const n = src.srcs.length;
  const parts = [{ type: "input_text", text: src.kind === "pages"
    ? `Ces ${n} photos sont les ${n} pages d'UN SEUL document, dans l'ordre. Renvoie un seul élément (source = « 1 »).`
    : `Voici ${n} photos numérotées, prises à la suite. Une même pièce (facture, devis, bon de commande…) peut tenir sur plusieurs photos : regroupe-les en UN SEUL élément et mets dans source les numéros de ses photos séparés par des virgules (ex. « 1,2 »). Chaque photo appartient à un seul élément.` }];
  for (let i = 0; i < n; i++) {
    parts.push({ type: "input_text", text: src.kind === "pages" ? `Page ${i + 1} sur ${n}` : `Photo ${i + 1}` });
    parts.push(...(await ingest.partsFor("image", src.srcs[i].blob, src.srcs[i].name)));
  }
  return parts;
}
// ajoute une page (photo) à un document existant puis le relit en entier
export async function addPage(docId, file) {
  const d = store.get(docId);
  const src = await ingest.prepare(file);
  if (!d || !src) return;
  if (src.kind !== "image" && src.kind !== "pdf") throw new Error("Une photo ou un PDF, s'il te plaît");
  const fid = store.uid("f");
  await store.putBlob(fid, src.blob);
  const files = [...(d.files || []), fileMeta(fid, src)];
  await store.put({ id: docId, files, thumbs: [...(d.thumbs || (d.files || []).map(() => null)), src.thumb || null], hashes: [...(d.hashes || (d.hash ? [d.hash] : [])), src.hash], pages: files.length });
  await reanalyse(store.get(docId));
}

export async function addText(text) {
  const t = (text || "").trim();
  if (!t) return;
  const src = { kind: "text", name: "Texte collé", text: t.slice(0, 30000), hash: await ingest.sha256(new TextEncoder().encode(t)) };
  if (findByHash(src.hash)) return false;
  await addDocSource(src);
  return true;
}

async function addDocSource(src) {
  const id = store.uid("d");
  const files = [];
  if (src.blob) { const fid = store.uid("f"); await store.putBlob(fid, src.blob); files.push(fileMeta(fid, src)); }
  const ph = {
    id, type: "doc", kind: "autre", title: stem(src.name), files, thumb: src.thumb || null, hash: src.hash,
    text: src.kind === "text" ? src.text : null, createdAt: Date.now(), analysis: engineOk() ? "pending" : "waiting", runBy: store.DEVICE, runAt: Date.now(),
  };
  await store.put(ph);
  if (engineOk()) enqueue(() => runDocAnalysis(store.get(id), src));
  return id;
}

async function addMailSource(src, extra = {}) {
  const id = extra.id || store.uid("m");
  const fid = store.uid("f");
  await store.putBlob(fid, src.blob);
  const m = src.mail;
  const prev = store.get(id) || {};
  await store.put({
    ...prev, id, type: "mail", origin: extra.origin || "depot", hash: src.hash,
    subject: m.subject, fromName: m.from.name, fromEmail: m.from.email,
    date: m.date, body: (src.text || "").slice(0, 8000), relevant: prev.relevant ?? true, seen: prev.seen ?? false,
    files: [{ id: fid, name: (m.subject || "mail").slice(0, 60) + ".eml", mime: "message/rfc822", size: src.blob.size }],
    attachments: src.attachments.map((a) => ({ name: a.name, mime: a.mime, size: a.size })),
    analysis: engineOk() ? "pending" : "waiting", runBy: store.DEVICE, runAt: Date.now(), createdAt: prev.createdAt || Date.now(),
  });
  if (engineOk()) enqueue(() => runMailAnalysis(store.get(id), src));
}

// ---------- analyses ----------
async function runDocAnalysis(ph, src) {
  await store.put({ id: ph.id, analysis: "running", error: null, runBy: store.DEVICE, runAt: Date.now() });
  try {
    const multi = src.kind === "pages" || src.kind === "batch";
    const parts = src.kind === "text" ? [{ type: "input_text", text: src.text }] : multi ? await photoParts(src) : await ingest.partsFor(src.kind, src.blob, src.name);
    const res = await ai.analyse(parts, ctx(), cfg());
    let files = () => ph.files || [], thumbs = () => ph.thumb;
    if (src.kind === "pages") res.items = (res.items || []).slice(0, 1).map((it) => ({ ...it, source: "*" }));
    if (src.kind === "batch") {
      // chaque élément récupère ses photos ; les photos oubliées forment un document à part
      const nums = (x) => String(x || "").match(/\d+/g)?.map(Number).filter((k) => k >= 1 && k <= ph.files.length) || [];
      const used = new Set();
      const items = (res.items || []).map((it) => { const pg = nums(it.source).filter((k) => !used.has(k)); pg.forEach((k) => used.add(k)); return { ...it, _p: pg }; }).filter((it) => it._p.length || it.kind !== "autre");
      for (let k = 1; k <= ph.files.length; k++) if (!used.has(k)) items.push({ ...EMPTY_ITEM, title: `Photo ${k}`, summary: "Rien de chiffré lu sur cette photo.", _p: [k] });
      res.items = items.map((it, i) => ({ ...it, source: "p" + i }));
      const pagesOf = (source) => res.items.find((x) => x.source === source)?._p || [];
      files = (source) => pagesOf(source).map((k) => ph.files[k - 1]);
      thumbs = (source) => { const k = pagesOf(source)[0]; return k ? (ph.thumbs || [])[k - 1] || null : null; };
    }
    const ids = await applyResult(res, { ph: store.get(ph.id), files, thumbs });
    window.dispatchEvent(new CustomEvent("tl:filed", { detail: { ph: ph.id, ids } }));
  } catch (e) {
    await store.put({ id: ph.id, analysis: e.message === "NO_KEY" ? "waiting" : "error", error: e.message === "NO_KEY" ? null : e.message });
  }
}

async function runMailAnalysis(mail, src) {
  await store.put({ id: mail.id, analysis: "running", error: null, runBy: store.DEVICE, runAt: Date.now() });
  try {
    const parts = await ingest.mailParts(src);
    const res = await ai.analyse(parts, ctx(), cfg());
    let att = mail.attFiles;
    if (!att || att.length !== src.attachments.length) {
      att = [];
      for (const a of src.attachments) {
        const fid = store.uid("f");
        await store.putBlob(fid, a.blob);
        att.push({ file: { id: fid, name: a.name, mime: a.mime, size: a.size }, thumb: a.thumb || null });
      }
    }
    const lots = settings().lots;
    const mi = res.mail || {};
    const patch = { id: mail.id, analysis: "done", attFiles: att };
    if (mi.summary) patch.summary = mi.summary;
    if (mi.artisan) patch.artisan = mi.artisan;
    if (mi.lot && lots.includes(mi.lot) && !mail.lotManual) patch.lot = mi.lot;
    if (typeof mi.relevant === "boolean" && mail.origin === "gmail") patch.relevant = mi.relevant || !!res.items?.some((x) => x.kind !== "autre");
    await store.put(patch);
    const ids = await applyResult(res, {
      mail: store.get(mail.id),
      files: (i) => (i > 0 && att[i - 1] ? [att[i - 1].file] : []),
      thumbs: (i) => (i > 0 && att[i - 1] ? att[i - 1].thumb : null),
    });
    const m2 = store.get(mail.id);
    const lotFromDocs = ids.map((id) => store.get(id)?.lot).find(Boolean);
    await store.put({ id: mail.id, docIds: [...new Set([...(m2.docIds || []), ...ids])], lot: m2.lot || lotFromDocs || "" });
    if (m2.artisan || m2.fromEmail) await upsertArtisan(m2.artisan || m2.fromName, m2.fromEmail, m2.lot || lotFromDocs, false);
  } catch (e) {
    await store.put({ id: mail.id, analysis: e.message === "NO_KEY" ? "waiting" : "error", error: e.message === "NO_KEY" ? null : e.message });
  }
}

const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
const EMPTY_ITEM = { kind: "autre", supplier: null, supplier_email: null, is_moe: false, lot: "?", number: null, date: null, amount_ht: null, amount_tva: null, amount_ttc: null, tva_rate: null, retenue_garantie: null, due_date: null, paid: "inconnu", order_number: null, tracking_number: null, carrier: null, tracking_url: null, expected_delivery: null, delivered_date: null, online_purchase: false, return_days: null, return_deadline: null, return_info: null, match_id: null, version_of: null, events: [], question: null, question_event: null, doubts: [] };
const time = (t) => (t && /^\d{1,2}:\d{2}$/.test(t) ? t.padStart(5, "0") : null);

function docFromItem(it, base, s) {
  const kind = ["expedition", "livraison"].includes(it.kind) ? "commande" : it.kind;
  const isMoe = !!it.is_moe || (!!s.moeName && sameName(it.supplier, s.moeName));
  let lot = s.lots.includes(it.lot) ? it.lot : "";
  if (isMoe && !lot) lot = s.lots.find((l) => /ma[iî]tre/i.test(l)) || "";
  const d = {
    type: "doc", kind, title: clean(it.title) || "Document", supplier: clean(it.supplier), isMoe, lot,
    number: it.number || null, date: validDate(it.date),
    ht: num(it.amount_ht), tva: num(it.amount_tva), ttc: num(it.amount_ttc), tvaRate: num(it.tva_rate), retenue: num(it.retenue_garantie),
    dueDate: validDate(it.due_date), summary: clean(it.summary), analysis: "done", error: null, ...base,
  };
  if (d.ttc == null && d.ht != null && d.tva != null) d.ttc = Math.round((d.ht + d.tva) * 100) / 100;
  if (["facture", "commande"].includes(kind)) {
    d.status = it.paid === "oui" ? "payee" : it.paid === "non" ? "a_payer" : "inconnu";
    if (d.status === "payee") d.paidDate = d.date || today();
  }
  if (kind === "devis") d.status = "inconnu";
  if (kind === "commande") {
    Object.assign(d, {
      orderNumber: it.order_number || null, trackingNumber: it.tracking_number || null, carrier: it.carrier || null,
      trackingUrl: it.tracking_url || null, expectedDate: validDate(it.expected_delivery),
      deliveredDate: validDate(it.delivered_date) || (it.kind === "livraison" ? today() : null),
      online: !!it.online_purchase, returnDays: it.return_days ?? null, returnDeadline: validDate(it.return_deadline), returnInfo: it.return_info || null,
    });
    d.delivery = d.deliveredDate ? "livre" : "a_livrer";
    if (d.online && d.returnDays == null && !d.returnDeadline) { d.returnDays = 14; d.returnDefault = true; }
  }
  if (it.question) d.ask = { text: clean(it.question), event: clean(it.question_event) || clean(it.question) };
  const dz = doubtsOf(it, s);
  if (dz.length) d.doubts = dz;
  return d;
}

// doutes à faire trancher par oui / non
function doubtsOf(it, s) {
  return (it.doubts || []).filter((x) => x && x.question && x.field).slice(0, 3).map((x, i) => {
    let alt = clean(x.alt) || null;
    if (x.field === "lot" && alt && !s.lots.includes(alt)) alt = null;
    if (x.field === "kind" && alt && !["devis", "facture", "commande", "paiement", "courrier"].includes(alt)) alt = null;
    if (x.field === "amount") alt = num(alt);
    if (x.field === "date") alt = validDate(alt);
    if (x.field === "match" && !it.match_id) return null;
    return { i, field: x.field, q: clean(x.question), alt: alt ?? null, done: false };
  }).filter(Boolean);
}

async function mergeInto(t, it, base) {
  const p = { id: t.id };
  const fill = (k, v) => { if (v != null && v !== "" && (t[k] == null || t[k] === "")) p[k] = v; };
  fill("orderNumber", it.order_number);
  fill("trackingNumber", it.tracking_number);
  fill("carrier", it.carrier);
  fill("trackingUrl", it.tracking_url);
  if (validDate(it.expected_delivery)) p.expectedDate = validDate(it.expected_delivery);
  if (it.kind === "livraison" || validDate(it.delivered_date)) { p.delivery = "livre"; p.deliveredDate = validDate(it.delivered_date) || today(); }
  fill("ht", num(it.amount_ht)); fill("tva", num(it.amount_tva)); fill("ttc", num(it.amount_ttc));
  fill("supplier", clean(it.supplier));
  if (it.return_days != null || validDate(it.return_deadline)) {
    p.returnDays = it.return_days ?? t.returnDays; p.returnDeadline = validDate(it.return_deadline) || t.returnDeadline;
    p.returnInfo = it.return_info || t.returnInfo; p.returnDefault = false;
  }
  if (it.kind === "facture" && t.status === "inconnu") p.status = it.paid === "oui" ? "payee" : it.paid === "non" ? "a_payer" : "inconnu";
  const files = [...(t.files || [])];
  for (const f of base.files || []) if (!files.some((x) => x.id === f.id)) files.push(f);
  p.files = files;
  if (!t.thumb && base.thumb) p.thumb = base.thumb;
  if (base.mailId) p.mailIds = [...new Set([...(t.mailIds || []), base.mailId])];
  await store.put(p);
  await addEvents(it.events, t.id);
}

// complète une ligne saisie à la main ou venue du tableau Excel avec le document reçu
async function fillInto(t, it, base) {
  const p = { id: t.id, analysis: "done" };
  const fill = (k, v) => { if (v != null && v !== "" && (t[k] == null || t[k] === "")) p[k] = v; };
  fill("number", it.number); fill("date", validDate(it.date)); fill("ht", num(it.amount_ht)); fill("tva", num(it.amount_tva));
  fill("ttc", num(it.amount_ttc)); fill("retenue", num(it.retenue_garantie)); fill("dueDate", validDate(it.due_date)); fill("summary", clean(it.summary));
  if (t.title === "Ligne du tableau" || !t.title) p.title = clean(it.title);
  p.files = [...(t.files || []), ...(base.files || []).filter((f) => !(t.files || []).some((x) => x.id === f.id))];
  if (!t.thumb && base.thumb) p.thumb = base.thumb;
  if (base.mailId) p.mailIds = [...new Set([...(t.mailIds || []), base.mailId])];
  if (t.status === "inconnu" && it.paid !== "inconnu") p.status = it.paid === "oui" ? "payee" : "a_payer";
  const dz = doubtsOf(it, settings()).filter((x) => x.field !== "match");
  if (dz.length) p.doubts = [...(t.doubts || []).filter((x) => !x.done), ...dz];
  await store.put(p);
  await addEvents(it.events, t.id);
}

async function applyResult(res, { ph = null, mail = null, files, thumbs }) {
  const s = settings();
  const created = [];
  let usedPh = false;
  const items = res.items || [];
  for (const it of items) {
    const base = { files: files(it.source) || [], thumb: thumbs(it.source) || null };
    if (it._p) base.pages = it._p.length;
    if (mail) base.mailId = mail.id;
    const docs = currentDocs(store.all()).filter((d) => !ph || d.id !== ph.id);
    let target = it.match_id ? store.get(it.match_id) : null;
    if (target && (target.deleted || target.type !== "doc")) target = null;
    if (!target && it.order_number) target = docs.find((d) => d.kind === "commande" && d.orderNumber && norm(d.orderNumber) === norm(it.order_number));
    if (!target && it.tracking_number) target = docs.find((d) => d.trackingNumber && norm(d.trackingNumber) === norm(it.tracking_number));
    if (target && target.kind === "commande" && ["expedition", "livraison", "commande", "facture"].includes(it.kind) && !it.version_of) {
      await mergeInto(target, it, base);
      created.push(target.id);
      continue;
    }
    if (target && !it.version_of && target.kind === it.kind && ["facture", "devis"].includes(it.kind) && !target.files?.length) {
      await fillInto(target, it, base);
      created.push(target.id);
      continue;
    }
    if (target && !it.version_of && target.kind === "paiement" && it.kind === "facture" && !target.files?.length) {
      await fillInto(target, it, base);
      created.push(target.id);
      continue;
    }
    if (it.kind === "autre" && items.length > 1 && !base.files.length) continue;
    const doc = docFromItem(it, base, s);
    if (target && target.kind === "devis" && doc.kind === "facture") doc.devisId = target.id;
    // nouvelle version d'un document existant ?
    let prev = it.version_of ? store.get(it.version_of) : null;
    if (prev && (prev.deleted || prev.type !== "doc" || (ph && prev.id === ph.id))) prev = null;
    if (!prev && doc.number && ["devis", "facture"].includes(doc.kind))
      prev = docs.find((d) => d.kind === doc.kind && d.number && norm(d.number) === norm(doc.number) && sameName(d.supplier, doc.supplier) && (ttcOf(d) !== ttcOf(doc) || d.date !== doc.date));
    if (prev) {
      const g = prev.groupId || prev.id;
      if (!prev.groupId) await store.put({ id: prev.id, groupId: g });
      doc.groupId = g;
      doc.versionSeen = false;
      if (!doc.lot) doc.lot = prev.lot;
      if (!doc.devisId && prev.devisId) doc.devisId = prev.devisId;
    }
    if (ph && !usedPh) {
      usedPh = true;
      doc.id = ph.id; doc.createdAt = ph.createdAt; doc.hash = ph.hash; doc.text = ph.text || null;
      if (ph.groupId && !doc.groupId) doc.groupId = ph.groupId;
      // ré-analyse : on garde ce que l'utilisateur a déjà tranché
      for (const k of ["status", "paidDate", "delivery", "deliveredDate", "notes", "devisId", "lotManual", "returnConfirmed", "returnNone", "returnDone"])
        if (ph[k] != null && ph[k] !== "inconnu" && ph[k] !== "") doc[k] = ph[k];
      if (ph.lotManual) doc.lot = ph.lot;
      if (ph.thumb && !doc.thumb) doc.thumb = ph.thumb;
    } else { doc.id = store.uid("d"); doc.createdAt = Date.now(); }
    await store.put(doc);
    created.push(doc.id);
    await addEvents(it.events, doc.id);
    if (doc.supplier) await upsertArtisan(doc.supplier, it.supplier_email || (mail && sameName(mail.fromName, doc.supplier) ? mail.fromEmail : null), doc.lot, doc.isMoe);
  }
  if (ph && !usedPh) {
    if (created.length) await store.put({ id: ph.id, deleted: true });
    else await store.put({ id: ph.id, analysis: "done", kind: "autre", summary: "Rien de chiffré n'a été trouvé dans ce document." });
  }
  return created;
}

async function addEvents(events, docId) {
  for (const e of events || []) {
    const date = validDate(e.date);
    if (!date || !e.title) continue;
    const exists = store.live("event").some((x) => x.date === date && norm(x.title) === norm(e.title));
    if (exists) continue;
    await store.put({ id: store.uid("e"), type: "event", title: clean(e.title), date, time: time(e.time), docId: docId || null, createdAt: Date.now() });
  }
}

export async function upsertArtisan(name, email, lot, isMoe) {
  name = clean(name);
  if (!name && !email) return;
  const em = (email || "").toLowerCase();
  const list = store.live("artisan");
  let a = list.find((x) => (em && (x.emails || []).includes(em)) || (name && sameName(x.name, name)));
  if (a) {
    const p = { id: a.id };
    if (em && !(a.emails || []).includes(em)) p.emails = [...(a.emails || []), em];
    if (!a.lot && lot) p.lot = lot;
    if (isMoe && !a.isMoe) p.isMoe = true;
    if (Object.keys(p).length > 1) await store.put(p);
    return a.id;
  }
  if (!name) return;
  const id = store.uid("a");
  await store.put({ id, type: "artisan", name, emails: em ? [em] : [], lot: lot || "", isMoe: !!isMoe, createdAt: Date.now() });
  return id;
}

// ---------- ré-analyse / reprise ----------
async function storedBlob(f) { return (await store.getBlob(f.id)) || (await sync.downloadFile(f)); }
export async function fileBlob(f) { return storedBlob(f); }

export async function reanalyse(item) {
  if (!engineOk()) throw new Error("NO_KEY");
  if (item.type === "mail") {
    const f = item.files?.[0];
    if (!f) {
      if (item.gmailId && gmail.connected()) return deepGmail(item);
      throw new Error("Mail introuvable");
    }
    const blob = await storedBlob(f);
    if (!blob) throw new Error("Fichier indisponible sur cet appareil");
    const src = { kind: "eml", blob, ...(await ingest.parseMail(await blob.arrayBuffer())) };
    enqueue(() => runMailAnalysis(item, src));
    return;
  }
  let src;
  if (item.text && !item.files?.length) src = { kind: "text", name: item.title, text: item.text };
  else if ((item.files || []).length > 1 && item.files.every((f) => ingest.typeOf({ name: f.name, type: f.mime }) === "image")) {
    const srcs = [];
    for (const f of item.files) { const blob = await storedBlob(f); if (!blob) throw new Error("Photo indisponible sur cet appareil"); srcs.push({ blob, name: f.name }); }
    src = { kind: "pages", srcs };
  } else {
    const f = item.files?.[0];
    if (!f) throw new Error("Pas de fichier à analyser");
    const blob = await storedBlob(f);
    if (!blob) throw new Error("Fichier indisponible sur cet appareil");
    src = { kind: ingest.typeOf({ name: f.name, type: f.mime }), blob, name: f.name };
  }
  await store.put({ id: item.id, analysis: "pending", runBy: store.DEVICE, runAt: Date.now() });
  enqueue(() => runDocAnalysis(store.get(item.id), src));
}

// Reprend ce qui a été interrompu (app fermée, rechargée ou coupée du réseau).
// Ne touche pas aux analyses en cours sur un autre appareil, sauf si elles sont restées bloquées longtemps.
function orphan(it) {
  if (it.deleted) return false;
  const stuck = ["running", "pending"].includes(it.analysis) || (it.analysis === "error" && isNetErr(it.error));
  if (!stuck) return false;
  if (!it.runBy || it.runBy === store.DEVICE) return true;
  return Date.now() - (it.runAt || it.updatedAt || 0) > 30 * 60 * 1000;
}
export const unfinishedGmail = () => store.all().filter((m) => m.type === "mail" && m.gmailId && !(m.files || []).length && orphan(m));
export async function resumeAll() {
  if (!engineOk() || busy() || gstate.running) return { n: 0, gmailLeft: 0 };
  let n = 0;
  for (const it of store.all()) {
    if (!orphan(it) || (it.type === "mail" && it.gmailId && !(it.files || []).length)) continue;
    try { await reanalyse(it); n++; } catch { /* ignoré */ }
  }
  const left = unfinishedGmail();
  if (left.length && gmail.connected()) finishGmail(left.map((m) => m.id)).catch(() => {});
  return { n, gmailLeft: gmail.connected() ? 0 : left.length };
}
// termine l'analyse des mails Gmail restés en route
export async function finishGmail(ids) {
  if (gstate.running) return;
  gset({ running: true, step: "Analyse des pièces jointes", done: 0, total: ids.length, error: "" });
  let n = 0;
  try {
    for (const id of ids) {
      const m = store.get(id);
      if (m && !m.deleted) {
        try { await deepGmail(m); } catch (e) { if (e.message === "AUTH") throw e; await store.put({ id, analysis: "error", error: isNetErr(e) ? NET_MSG : e.message }); if (isNetErr(e)) throw e; }
      }
      gset({ done: ++n });
    }
    gset({ running: false, step: "" });
  } catch (e) {
    gset({ running: false, step: "", error: e.message === "AUTH" ? "Reconnexion Google nécessaire : touche Relever" : isNetErr(e) ? "Interrompu : ça reprend dès que tu reviens dans l'app" : e.message });
  }
}
export async function retryWaiting() {
  if (!engineOk()) return 0;
  let n = 0;
  for (const it of store.all()) {
    if (it.deleted || !["waiting", "error"].includes(it.analysis)) continue;
    try { await reanalyse(it); n++; } catch { /* ignoré */ }
  }
  return n;
}

// ---------- comparaison de versions ----------
async function partsOfDoc(d) {
  const f = d.files?.[0];
  if (f) {
    const blob = await storedBlob(f);
    if (blob) return ingest.partsFor(ingest.typeOf({ name: f.name, type: f.mime }), blob, f.name);
  }
  if (d.text) return [{ type: "input_text", text: d.text }];
  if (d.mailId) { const m = store.get(d.mailId); if (m?.body) return [{ type: "input_text", text: m.body }]; }
  return [{ type: "input_text", text: `${d.title} · ${d.supplier} · n° ${d.number || "?"} · ${d.date || "?"} · HT ${d.ht ?? "?"} · TTC ${d.ttc ?? "?"}` }];
}
export async function compareDocs(a, b) {
  const res = await ai.compare(await partsOfDoc(a), await partsOfDoc(b), cfg());
  const cmp = { ...(store.get(b.id).compare || {}) };
  cmp[a.id] = { ...res, at: Date.now() };
  await store.put({ id: b.id, compare: cmp });
  return res;
}

// ---------- Gmail ----------
const gsubs = new Set();
let gstate = { running: false, step: "", done: 0, total: 0, error: "" };
export const onGmail = (f) => gsubs.add(f);
export const gmailState = () => gstate;
const gset = (p) => { gstate = { ...gstate, ...p }; gsubs.forEach((f) => f()); };

async function deepGmail(mail) {
  const buf = await gmail.getRaw(mail.gmailId);
  const blob = new Blob([buf], { type: "message/rfc822" });
  const parsed = await ingest.parseMail(buf);
  const src = { kind: "eml", name: "mail.eml", blob, hash: await ingest.sha256(buf), ...parsed };
  const fid = store.uid("f");
  await store.putBlob(fid, blob);
  await store.put({ id: mail.id, files: [{ id: fid, name: (mail.subject || "mail").slice(0, 60) + ".eml", mime: "message/rfc822", size: blob.size }], analysis: "pending" });
  enqueue(() => runMailAnalysis(store.get(mail.id), src));
}

export async function syncGmail() {
  if (gstate.running) return;
  if (!engineOk()) throw new Error("NO_KEY");
  gset({ running: true, step: "Recherche des nouveaux mails…", done: 0, total: 0, error: "", net: false });
  try {
    const s = settings();
    const meta = store.get("gmail-meta") || { id: "gmail-meta", type: "meta" };
    const since = meta.lastSync ? Math.floor(meta.lastSync / 1000) - 2 * 86400 : Math.floor((parseISO(s.gmailSince) || parseISO(addDays(today(), -90))).getTime() / 1000);
    const q = `${s.gmailQuery || DEFAULT_GMAIL_QUERY} after:${since}`.trim();
    const started = Date.now();
    const ids = await gmail.listIds(q, 200);
    const known = new Set(store.all().filter((x) => x.type === "mail" && x.gmailId).map((x) => x.gmailId));
    const fresh = ids.filter((id) => !known.has(id));
    gset({ step: "Lecture des mails", total: fresh.length, done: 0 });
    const lights = [];
    let failed = 0;
    for (let i = 0; i < fresh.length; i += 5) {
      const batch = await Promise.all(fresh.slice(i, i + 5).map((id) => gmail.getLight(id).catch((e) => { if (e.message === "AUTH") throw e; failed++; return null; })));
      lights.push(...batch.filter(Boolean));
      gset({ done: lights.length });
    }
    const artisans = store.live("artisan");
    const knownEmails = new Set(artisans.flatMap((a) => a.emails || []));
    gset({ step: "Tri par ChatGPT", done: 0, total: lights.length });
    const deep = [];
    for (let i = 0; i < lights.length; i += 12) {
      const batch = lights.slice(i, i + 12);
      const res = await ai.triage(batch.map((m) => ({
        ref: m.id, from: `${m.from.name} <${m.from.email}>`, date: m.date, subject: m.subject,
        attachments: m.attachments.map((a) => a.name), text: m.text,
      })), ctx(), cfg());
      const byRef = Object.fromEntries((res.mails || []).map((x) => [x.ref, x]));
      for (const m of batch) {
        const t = byRef[m.id] || { relevant: false };
        const relevant = !!t.relevant || knownEmails.has((m.from.email || "").toLowerCase());
        const id = "m_" + m.id;
        if (!relevant) {
          await store.put({ id, type: "mail", origin: "gmail", gmailId: m.id, relevant: false, subject: m.subject, fromEmail: m.from.email, date: m.date, createdAt: Date.now() }, { silent: true });
          continue;
        }
        const lot = s.lots.includes(t.lot) ? t.lot : (artisans.find((a) => (a.emails || []).includes((m.from.email || "").toLowerCase()))?.lot || "");
        const needDeep = m.attachments.length > 0 || ["devis", "facture", "commande", "expedition", "livraison", "rdv"].includes(t.kind);
        await store.put({
          id, type: "mail", origin: "gmail", gmailId: m.id, threadId: m.threadId, relevant: true, seen: false,
          subject: m.subject, fromName: m.from.name, fromEmail: m.from.email, date: m.date,
          summary: clean(t.summary) || m.subject, artisan: clean(t.artisan) || m.from.name, lot, mailKind: t.kind,
          body: m.text.slice(0, 8000), attachments: m.attachments, analysis: needDeep ? "pending" : "done", createdAt: Date.now(),
        });
        if (!needDeep) await upsertArtisan(clean(t.artisan) || m.from.name, m.from.email, lot, false);
        else deep.push(id);
      }
      gset({ done: Math.min(lights.length, i + 12) });
    }
    // mails restés en route lors d'un relevé précédent
    for (const m of unfinishedGmail()) if (!deep.includes(m.id)) deep.push(m.id);
    gset({ step: "Analyse des pièces jointes", done: 0, total: deep.length });
    let n = 0;
    for (const id of deep) {
      try { await deepGmail(store.get(id)); } catch (e) { if (e.message === "AUTH") throw e; await store.put({ id, analysis: "error", error: isNetErr(e) ? NET_MSG : e.message }); if (isNetErr(e)) throw e; }
      gset({ done: ++n });
    }
    // si des mails n'ont pas pu être lus, on garde l'ancienne date pour les reprendre au prochain relevé
    await store.put({ ...meta, ...(failed ? {} : { lastSync: started }), lastCount: lights.filter((m) => store.get("m_" + m.id)?.relevant).length });
    gset({ running: false, step: "" });
    return { scanned: lights.length, relevant: store.get("gmail-meta").lastCount };
  } catch (e) {
    const msg = e.message === "AUTH" ? "Reconnexion Google nécessaire : touche Relever" : isNetErr(e) ? "Interrompu : ça reprend dès que tu reviens dans l'app" : e.message;
    gset({ running: false, step: "", error: msg, net: isNetErr(e) });
    throw e;
  }
}

// ---------- saisie manuelle ----------
export async function addManual(fields) {
  const id = store.uid("d");
  const d = { id, type: "doc", analysis: "manual", createdAt: Date.now(), files: [], ...fields };
  await store.put(d);
  if (d.supplier) await upsertArtisan(d.supplier, null, d.lot, d.isMoe);
  return id;
}

// ---------- import du tableau Excel ----------
export async function readSheet(file) {
  const text = await ingest.sheetToText(file);
  return ai.readSheet(text, ctx(), cfg());
}
// rapproche chaque ligne d'un document déjà présent (même artisan, même type, montant proche)
export function matchRow(r) {
  const docs = currentDocs(store.all());
  const kind = r.kind === "paiement" ? null : r.kind;
  return docs.find((d) =>
    (kind ? d.kind === kind : SPEND_KINDS.includes(d.kind)) && sameName(d.supplier, r.supplier) &&
    ((r.number && d.number && norm(d.number) === norm(r.number)) ||
      (r.amount_ttc && ttcOf(d) && Math.abs(ttcOf(d) - r.amount_ttc) <= Math.max(2, r.amount_ttc * 0.01)) ||
      (r.amount_ht && d.ht && Math.abs(d.ht - r.amount_ht) <= Math.max(2, r.amount_ht * 0.01))));
}
const SPEND_KINDS = ["facture", "commande", "paiement"];
export async function commitSheet(rows, { budgetTotal = null, funding = [], lots = [], useLots = false, useBudget = true } = {}) {
  if (useLots && lots.length) {
    const L2 = [...new Set(lots.map(clean).filter(Boolean))];
    if (!L2.some((l) => /divers/i.test(l))) L2.push("Divers");
    await store.saveShared({ lots: L2 });
  }
  const s = settings();
  const lotOf = (l) => (s.lots.includes(l) ? l : s.lots.find((x) => norm(x) === norm(l)) || "");
  let created = 0, updated = 0;
  const refMap = {};
  const ordered = [...rows.filter((r) => r.kind === "devis"), ...rows.filter((r) => r.kind !== "devis")];
  for (const r of ordered) {
    const devisId = r.devis_ref ? refMap[r.devis_ref] : null;
    const devis = devisId ? store.get(devisId) : null;
    const lot = lotOf(r.lot) || devis?.lot || "";
    const existing = matchRow(r);
    if (existing) {
      if (r.ref) refMap[r.ref] = existing.id;
      const p = { id: existing.id };
      if (existing.status === "inconnu" && r.status !== "inconnu") p.status = r.status;
      if (!existing.lot && lot) p.lot = lot;
      if (!existing.dueDate && validDate(r.due_date)) p.dueDate = validDate(r.due_date);
      if (!existing.paidDate && validDate(r.paid_date)) p.paidDate = validDate(r.paid_date);
      if (!existing.paidBy && r.paid_by) p.paidBy = clean(r.paid_by);
      if (existing.estimate == null && num(r.estimate) != null) p.estimate = num(r.estimate);
      if (!existing.devisId && devisId && existing.kind !== "devis") p.devisId = devisId;
      if (r.notes && !existing.notes) p.notes = r.notes;
      if (Object.keys(p).length > 1) { await store.put(p); updated++; }
      continue;
    }
    const kind = r.kind === "autre" ? "facture" : r.kind;
    const d = {
      kind, title: clean(r.title) || clean(r.supplier) || "Ligne du tableau", supplier: clean(r.supplier) || devis?.supplier || "", lot,
      number: r.number || null, date: validDate(r.date) || validDate(r.paid_date), ht: num(r.amount_ht), ttc: num(r.amount_ttc) ?? num(r.amount_ht),
      estimate: num(r.estimate), dueDate: validDate(r.due_date), paidDate: validDate(r.paid_date), paidBy: clean(r.paid_by) || null,
      notes: r.notes || null, origin: "excel", devisId: kind !== "devis" ? devisId : null, isMoe: devis?.isMoe || (!!s.moeName && sameName(r.supplier, s.moeName)),
    };
    if (!d.isMoe && /ma[iî]tr/i.test(lot)) d.isMoe = true;
    if (kind === "devis") d.status = ["signe", "en_attente", "refuse"].includes(r.status) ? r.status : "inconnu";
    else d.status = ["payee", "a_payer", "reglee_direct"].includes(r.status) ? r.status : "inconnu";
    if (kind === "commande") d.delivery = "livre";
    const id = await addManual(d);
    if (r.ref) refMap[r.ref] = id;
    created++;
  }
  const patch = {};
  if (useBudget && budgetTotal && !num(store.shared().budget)) patch.budget = budgetTotal;
  if (useBudget && funding?.length) patch.funding = funding.map((f) => ({ name: clean(f.name), amount: num(f.amount) }));
  if (Object.keys(patch).length) await store.saveShared(patch);
  return { created, updated };
}

export async function analyseConversation(files, note) {
  const parts = [];
  for (const f of files) parts.push(...(await ingest.partsFor("image", f, f.name)));
  return ai.analyseConversation(parts, note, { ...ctx(), me: store.local().prenom || "" }, cfg());
}

// ---------- le point du chantier avec ChatGPT ----------
export function coachState(me) {
  const s = settings(), all = store.all();
  const docs = currentDocs(all);
  const B = computeBudget(all, s);
  const lines = [`Aujourd'hui : ${today()}.`, me ? `Prénom : ${me}.` : "", s.moeName ? `Maître d'œuvre : ${s.moeName}.` : "",
    s.receptionDate ? `Réception des travaux : ${s.receptionDate}.` : "Réception des travaux : pas encore fixée.",
    B.budget ? `Budget ${Math.round(B.budget)} € ; engagé ${Math.round(B.engaged)} € ; payé ${Math.round(B.paid)} € ; à payer ${Math.round(B.toPay + B.unknown)} €.` : `Payé ${Math.round(B.paid)} € ; à payer ${Math.round(B.toPay + B.unknown)} €.`];
  lines.push("\nLots (lot | devis signés € | facturé € | payé €) :");
  for (const l of B.lots) lines.push(`- ${l.lot} | ${Math.round(l.devis)} | ${Math.round(l.spent)} | ${Math.round(l.paid)}`);
  const unpaid = docs.filter((d) => ["facture", "commande", "paiement"].includes(d.kind) && (d.status === "a_payer" || d.status === "inconnu")).slice(0, 25);
  if (unpaid.length) { lines.push("\nÀ payer ou à confirmer (fournisseur | montant | échéance | statut) :"); for (const d of unpaid) lines.push(`- ${d.supplier || d.title} | ${Math.round(ttcOf(d))} | ${d.dueDate || "?"} | ${d.status}`); }
  const pend = docs.filter((d) => d.kind === "devis" && d.status !== "signe" && d.status !== "refuse").slice(0, 15);
  if (pend.length) { lines.push("\nDevis non signés (fournisseur | lot | montant | date) :"); for (const d of pend) lines.push(`- ${d.supplier || d.title} | ${d.lot || "?"} | ${Math.round(ttcOf(d))} | ${d.date || "?"}`); }
  const ev = store.live("event").filter((e) => e.date >= addDays(today(), -7)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 15);
  if (ev.length) { lines.push("\nAgenda :"); for (const e of ev) lines.push(`- ${e.date}${e.time ? " " + e.time : ""} · ${e.title}`); }
  const parcels = docs.filter((d) => d.kind === "commande" && d.delivery === "a_livrer").slice(0, 10);
  if (parcels.length) { lines.push("\nColis attendus :"); for (const d of parcels) lines.push(`- ${d.title} · ${d.supplier || ""} · prévu ${d.expectedDate || "?"}`); }
  const todos = store.live("todo").filter((t) => !t.done).slice(0, 20);
  if (todos.length) { lines.push("\nDéjà dans sa liste « À faire » :"); for (const t of todos) lines.push(`- ${t.title}${t.date ? " (" + t.date + ")" : ""}`); }
  const griefs = store.live("grief").filter((g) => g.status !== "regle").slice(0, 10);
  if (griefs.length) { lines.push("\nSoucis notés avec le maître d'œuvre :"); for (const g of griefs) lines.push(`- ${g.text}`); }
  const notes = store.live("note").filter((n) => n.text).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 6);
  if (notes.length) { lines.push("\nDernières notes de chantier :"); for (const n of notes) lines.push(`- ${n.lot || "Chantier"} : ${n.text.slice(0, 200)}`); }
  return lines.filter(Boolean).join("\n").slice(0, 12000);
}
export async function runCoach(me) {
  if (!engineOk()) throw new Error("NO_KEY");
  const result = await ai.coach(coachState(me), cfg());
  await store.put({ id: "coach", type: "coach", result, createdAt: Date.now() });
  return result;
}

// ---------- pense-bêtes administratifs avec ChatGPT ----------
export async function runChecklist(catalog, statusOf) {
  if (!engineOk()) throw new Error("NO_KEY");
  const s = settings(), all = store.all();
  const B = computeBudget(all, s);
  const lines = [`Aujourd'hui : ${today()}.`, s.receptionDate ? `Réception des travaux : ${s.receptionDate}.` : "Réception des travaux : pas encore fixée.",
    s.moeName ? `Maître d'œuvre : ${s.moeName}.` : "", `Lots : ${s.lots.join(", ")}.`,
    B.budget ? `Budget ${Math.round(B.budget)} €, déjà payé ${Math.round(B.paid)} €.` : ""];
  const pend = store.live("todo").filter((t) => !t.done).slice(0, 15);
  if (pend.length) lines.push("Déjà dans sa liste à faire : " + pend.map((t) => t.title).join(" ; ") + ".");
  const notes = store.live("note").filter((n) => n.text).slice(-5);
  if (notes.length) lines.push("Notes récentes : " + notes.map((n) => n.text.slice(0, 120)).join(" | "));
  lines.push("\nDémarches (clé | action | catégorie | état) :");
  for (const c of catalog) lines.push(`- ${c.key} | ${c.short} | ${c.cat} | ${statusOf(c.key) || "pas encore demandé"}`);
  const result = await ai.checklist(lines.filter(Boolean).join("\n"), cfg());
  // garde-fous : clés connues seulement, pas de doublon dans les ajouts
  const keys = new Set(catalog.map((c) => c.key));
  result.items = (result.items || []).filter((x) => keys.has(x.key)).map((x) => ({ ...x, due: validDate(x.due) }));
  result.extra = (result.extra || []).filter((x) => x.key && !keys.has(x.key)).slice(0, 4).map((x) => ({ ...x, key: "x-" + x.key.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 40), steps: (x.steps || []).slice(0, 4) }));
  const old = store.get("checklist-ai")?.result?.extra || [];
  for (const x of old) if (statusOf(x.key) && !result.extra.some((y) => y.key === x.key)) result.extra.push(x);
  await store.put({ id: "checklist-ai", type: "checkai", result, createdAt: Date.now(), recep: s.receptionDate || null });
  return result;
}
