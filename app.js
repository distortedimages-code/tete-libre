// Interface de Tête libre.
import * as store from "./store.js";
import * as sync from "./sync.js";
import * as gmail from "./gmail.js";
import * as engine from "./engine.js";
import * as ingest from "./ingest.js";
import * as ai from "./ai.js";
import * as L from "./logic.js";
import { ICONS } from "./icons.js";
import { loadDemo, clearDemo, hasDemo } from "./demo.js";
import { avatar, lotIcon, lotColor, lotVisual, setIconSet } from "./avatar.js";

// ---------- petits outils ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ic = (n, cls = "") => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ""}</svg>`;
const pill = (label, color) => `<span class="pill c-${color}">${esc(label)}</span>`;
const kindOf = (d) => L.KINDS[d.kind] || L.KINDS.autre;
const P = (id, patch) => `data-a="patch" data-id="${esc(id)}" data-p="${esc(JSON.stringify(patch))}"`;
const isImg = (s) => typeof s === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s);
const nameOf = (d) => d.supplier || d.title || "Document";
const touch = matchMedia("(pointer: coarse)").matches;
const when = (isoDT) => { if (!isoDT) return ""; const d = new Date(isoDT); return isNaN(d) ? "" : L.shortDate(L.iso(d)); };

function thumbHTML(d, cls = "") {
  if (d.type === "mail") return `<div class="thumb c-gray ${cls}">${ic("mail")}</div>`;
  const k = kindOf(d);
  if (isImg(d.thumb)) return `<div class="thumb ${cls}"><img src="${d.thumb}" alt=""></div>`;
  return `<div class="thumb c-${k.color} ${cls}">${ic(k.icon)}</div>`;
}
// tête de l'artisan d'un document ou d'un mail
function whoAv(d, size = 44) {
  if (d.type === "mail") return avatar(d.artisan || d.fromName || d.fromEmail, d.lot, size);
  if (d.supplier) return avatar(d.supplier, d.lot, size);
  return thumbHTML(d);
}
// bouton de choix coloré selon l'état (plein quand il est actif)
function ch(st, icon, label, attrs, on = false) {
  return `<button class="ch st-${st} ${on ? "on" : ""}" ${attrs}>${ic(on ? "check" : icon)}<span>${esc(label)}</span></button>`;
}
function statusPill(d) {
  if (!d.status || !L.STATUS[d.status]) return "";
  const st = L.STATUS[d.status];
  if (d.kind === "devis" && d.status === "inconnu") return pill("À confirmer", "gray");
  return pill(st.label, st.color);
}
// confirmation dans l'app (les fenêtres « confirm » du navigateur sont bloquées dans certains contextes)
function ask(message, okLabel = "Supprimer") {
  return new Promise((resolve) => {
    openSheet("Confirmer", `<div class="stack"><div style="font-size:16px">${esc(message)}</div><div class="acts"><button class="danger" data-a="ask-yes">${ic("trash")} ${esc(okLabel)}</button><button data-a="close">Annuler</button></div></div>`, null, (ov) => {
      ov.querySelector("[data-a=ask-yes]").addEventListener("click", (e) => { e.stopPropagation(); closeSheet(); resolve(true); }, { once: true });
      const obs = new MutationObserver(() => { if (!ov.isConnected) { obs.disconnect(); resolve(false); } });
      obs.observe(document.body, { childList: true });
    });
  });
}
function toast(msg, icon = "check") {
  const t = document.createElement("div");
  t.className = "toast";
  t.innerHTML = `${ic(icon)}<span>${esc(msg)}</span>`;
  $("#toasts").appendChild(t);
  setTimeout(() => t.remove(), 3200);
}
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

const ui = { tab: (["home", "devis", "factures", "colis", "agenda"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "home"), fFact: "todo", fColis: "todo", cal: L.today().slice(0, 7), calSel: null, sheet: null };
const TABS = [
  { id: "home", label: "Accueil", icon: "home" },
  { id: "devis", label: "Devis", icon: "file-text" },
  { id: "factures", label: "Factures", icon: "receipt" },
  { id: "colis", label: "Colis", icon: "package" },
  { id: "agenda", label: "Agenda", icon: "calendar" },
];

// ---------- rendu principal ----------
let pendingRender = false;
function render() {
  const ae = document.activeElement;
  if (ae && $("#view").contains(ae) && /INPUT|SELECT|TEXTAREA/.test(ae.tagName)) { pendingRender = true; return; }
  pendingRender = false;
  const all = store.all();
  const s = engine.settings();
  const tiles = L.computeTiles(all, s);
  const alerts = L.computeAlerts(all, s);
  const docs = L.currentDocs(all);
  const colis = docs.filter((d) => d.kind === "commande" && d.delivery === "a_livrer").length;
  const apayer = docs.filter((d) => L.SPEND.includes(d.kind) && d.status === "a_payer").length;
  const badges = { home: tiles.length + alerts.filter((a) => a.lvl === "red").length, factures: apayer, colis };
  $("#tabs").innerHTML = TABS.map((t) => `<button class="${ui.tab === t.id ? "on" : ""}" data-a="tab" data-tab="${t.id}" aria-label="${t.label}">${ic(t.icon)}<span>${t.label}</span>${badges[t.id] ? `<span class="badge">${badges[t.id]}</span>` : ""}</button>`).join("");
  const views = { home: vHome, devis: vDevis, factures: vFactures, colis: vColis, agenda: vAgenda };
  $("#view").innerHTML = (views[ui.tab] || vHome)({ all, s, tiles, alerts, docs });
}
document.addEventListener("focusout", () => setTimeout(() => { if (pendingRender) render(); }, 50));

function header(title, sub) {
  const st = sync.status();
  const dot = !st.configured ? "" : `<span class="dot ${st.state === "error" ? "err" : st.state === "off" ? "off" : ""}"></span>`;
  const syncIcon = st.state === "syncing" ? ic("loader-2", "spin") : ic(st.configured ? "cloud" : "cloud-off");
  return `<div class="top"><h1>${esc(title)}${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</h1>
    <button class="iconbtn" data-a="settings" data-sec="sync" aria-label="Synchronisation">${syncIcon}${dot}</button>
    <button class="iconbtn" data-a="settings" aria-label="Réglages">${ic("settings")}</button></div>`;
}

// ---------- accueil ----------
function donut(B) {
  const total = Math.max(B.budget || 0, B.paid + B.toPay + B.unknown + B.remainingDevis) || 1;
  const r = 46, C = 2 * Math.PI * r;
  const segs = [[B.paid, "var(--green)"], [B.toPay + B.unknown, "var(--amber)"], [B.remainingDevis, "var(--violet)"]];
  let off = 0;
  const arcs = segs.map(([v, col]) => {
    const len = (v / total) * C;
    const a = `<circle cx="59" cy="59" r="${r}" fill="none" stroke="${col}" stroke-width="14" stroke-dasharray="${Math.max(0, len - 2)} ${C}" stroke-dashoffset="${-off}" stroke-linecap="butt"/>`;
    off += len;
    return v > 0 ? a : "";
  }).join("");
  const pct = Math.round((B.paid / total) * 100);
  return `<div class="donut"><svg viewBox="0 0 118 118"><circle cx="59" cy="59" r="${r}" fill="none" stroke="var(--soft)" stroke-width="14"/>${arcs}</svg><div class="c"><div><b>${pct} %</b><span>payé</span></div></div></div>`;
}

function vHome({ all, s, tiles, alerts, docs }) {
  const B = L.computeBudget(all, s);
  const loc = store.local();
  const hello = loc.prenom ? `Bonjour ${loc.prenom}` : "Bonjour";
  const proc = all.filter((x) => !x.deleted && ["pending", "running", "waiting"].includes(x.analysis));
  const hasData = docs.length || store.live("mail").length;
  const mailsNew = store.live("mail").filter((m) => m.relevant && !m.seen).length;
  const retours = docs.filter((d) => { const r = L.returnInfo(d); return r && r.deadline && L.daysUntil(r.deadline) >= 0; }).length;
  const agenda = L.computeAgenda(all, s).filter((e) => { const n = L.daysUntil(e.date); return n >= 0 && n <= 7; }).length;
  const apayer = docs.filter((d) => L.SPEND.includes(d.kind) && (d.status === "a_payer" || d.status === "inconnu"));
  const colis = docs.filter((d) => d.kind === "commande" && d.delivery === "a_livrer").length;
  let h = header(hello, L.longDate(L.today()));

  if (!hasData) {
    h += `<div class="card" style="text-align:center;padding:26px 18px">
      <div class="drop big" style="border:0;padding:0;background:none"><div class="big" style="margin-bottom:12px">${ic("sparkles")}</div></div>
      <b style="font-family:var(--round);font-size:20px">Ton chantier, sans la charge mentale</b>
      <p class="muted small" style="margin:8px 0 16px">Dépose devis, factures, mails ou ton tableau Excel : l'app range, calcule et te pose les bonnes questions.</p>
      <div class="acts"><button class="primary" data-a="demo">${ic("eye")} Voir un exemple</button><button data-a="settings">${ic("settings")} Réglages</button></div></div>`;
  } else {
    h += `<div class="card" data-a="tab" data-tab="factures" style="cursor:pointer"><div class="budget">${donut(B)}<div class="legend">
      <div><i style="background:var(--green)"></i><span>Payé</span><b>${L.eur(B.paid, 1)}</b></div>
      <div><i style="background:var(--amber)"></i><span>À payer</span><b>${L.eur(B.toPay + B.unknown, 1)}</b></div>
      <div><i style="background:var(--violet)"></i><span>Reste sur devis</span><b>${L.eur(B.remainingDevis, 1)}</b></div></div></div>
      ${B.budget ? `<div class="budgetline"><span class="muted">Budget ${L.eur(B.budget, 1)}</span><b style="color:var(--${B.margin < 0 ? "red" : "green"})">${B.margin < 0 ? "Dépassé de " + L.eur(-B.margin, 1) : "Marge " + L.eur(B.margin, 1)}</b></div>` : ""}</div>`;
    const stat = (n, label, icon, color, tab, a = "tab") => `<button class="stat c-${color}" data-a="${a}" data-tab="${tab}"><span class="si">${ic(icon)}</span><div><b>${n}</b><span>${label}</span></div></button>`;
    const hasMail = mailsNew || s.gmailClientId || store.live("mail").length;
    h += `<div class="stats">${stat(apayer.length, "à payer", "receipt", "blue", "factures")}${stat(agenda, "cette semaine", "calendar-event", "coral", "agenda")}${hasMail ? stat(mailsNew, "nouveaux mails", "mail", "violet", "", "mails") : stat(docs.filter((d) => d.kind === "devis" && d.status === "en_attente").length, "devis en attente", "hourglass", "violet", "devis")}${stat(colis + retours, retours ? "colis et retours" : "colis attendus", "truck-delivery", "amber", "colis")}</div>`;
  }

  h += `<label class="drop" id="drop" for="fileIn"><div class="big">${ic("file-upload")}</div><b>${touch ? "Ajouter des documents" : "Glisse tes documents ici"}</b><span>Factures, devis, mails, photos, dossiers, tableau Excel</span></label>
    <div class="dropbtns"><label for="fileIn">${ic("photo")} ${touch ? "Photo ou fichier" : "Fichiers"}</label>${touch ? "" : `<label for="dirIn">${ic("folder")} Dossier</label>`}<button data-a="paste">${ic("clipboard-text")} Coller</button><button data-a="add">${ic("plus")} Saisir</button></div>`;

  if (!ai.hasEngine(engine.cfg())) h += keyCard();
  if (s.gmailClientId) {
    const gs = engine.gmailState();
    const meta = store.get("gmail-meta");
    const last = meta?.lastSync ? `relevé ${L.relDays(L.iso(new Date(meta.lastSync)))}` : "jamais relevé";
    h += `<div class="banner c-gray" style="cursor:default">${ic("mail")}<div style="flex:1"><b>Gmail</b><br><span class="small">${gs.running ? esc(gs.step) + (gs.total ? ` · ${gs.done}/${gs.total}` : "") : gs.error ? "Erreur : " + esc(gs.error) : last}</span></div>
      <button class="btn ${gs.running ? "" : "primary"}" style="flex:none" data-a="gmail-sync">${gs.running ? ic("loader-2", "spin") : ic("refresh")} Relever</button></div>`;
  }

  if (proc.length) {
    h += `<div class="section"><h2>En cours</h2><span class="count">${proc.length}</span></div><div class="proc">` + proc.map((x) => {
      const waiting = x.analysis === "waiting";
      return `<div class="p" data-a="${x.type === "mail" ? "open-mail" : "open"}" data-id="${x.id}">${thumbHTML(x)}<div style="min-width:0"><span><b>${esc(x.title || x.subject || "Document")}</b></span><span class="muted">${waiting ? "en attente de ChatGPT" : "lecture…"}</span></div>${waiting ? "" : ic("loader-2", "spin")}</div>`;
    }).join("") + `</div>`;
  }

  if (tiles.length) {
    h += `<div class="section"><h2>À trancher</h2><span class="count">${tiles.length}</span></div><div class="tiles">${tiles.map(tileHTML).join("")}</div>`;
  } else if (hasData) {
    h += `<div class="section"><h2>À trancher</h2></div><div class="card" style="display:flex;gap:12px;align-items:center"><div class="thumb c-green">${ic("circle-check")}</div><div><b>Rien à trancher</b><div class="muted small">Tout est à jour, profite.</div></div></div>`;
  }
  if (alerts.length) h += `<div class="section"><h2>Alertes</h2></div>` + alerts.map(alertHTML).join("");

  const recent = [...docs.filter((d) => d.analysis === "done" || d.analysis === "manual"), ...store.live("mail").filter((m) => m.relevant)]
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 12);
  if (recent.length) {
    h += `<div class="section"><h2>Derniers ajouts</h2></div><div class="recent">` + recent.map((x) => {
      const isMail = x.type === "mail";
      const k = isMail ? { color: "gray", icon: "mail" } : kindOf(x);
      const im = !isMail && isImg(x.thumb) ? `<img src="${x.thumb}" alt="">` : (isMail ? x.artisan || x.fromName : x.supplier) ? avatar(isMail ? x.artisan || x.fromName : x.supplier, x.lot, 56) : ic(k.icon);
      return `<div class="rc" data-a="${isMail ? "open-mail" : "open"}" data-id="${x.id}"><div class="im c-${k.color}">${im}</div><div class="l"><b>${esc(isMail ? x.artisan || x.fromName : nameOf(x))}</b><span class="muted">${isMail ? esc(x.summary || x.subject) : L.ttcOf(x) ? L.eur(L.ttcOf(x)) : esc(kindOf(x).label)}</span></div></div>`;
    }).join("") + `</div>`;
  }
  return h;
}

function tileHTML(t) {
  const d = t.d;
  const today = L.today();
  const head = (sub, amount) => `<div class="head" data-a="${d.type === "mail" ? "open-mail" : "open"}" data-id="${d.id}">${whoAv(d)}<div class="t"><b>${esc(d.type === "mail" ? d.artisan || d.fromName || "Mail" : nameOf(d))}</b><span>${esc(sub)}</span></div>${amount ? `<div class="amount">${L.eur(amount)}</div>` : ""}</div>`;
  const sub = [kindOf(d).label, d.lot].filter(Boolean).join(" · ");
  const lotSelect = (attr) => `<select ${attr} aria-label="Lot"><option value="">Choisir le lot…</option>${t.lots.map((l) => `<option>${esc(l)}</option>`).join("")}</select>`;
  switch (t.kind) {
    case "paid": return `<div class="tile">${head(d.title, L.ttcOf(d))}<div class="q">Payée ?</div><div class="choices">
      ${ch("payee", "circle-check", "Payée", P(d.id, { status: "payee", paidDate: today }))}
      ${ch("a_payer", "clock", "À payer", P(d.id, { status: "a_payer" }))}
      ${d.kind === "facture" ? ch("reglee_direct", "cash", "En direct", P(d.id, { status: "reglee_direct", paidDate: today })) : ""}</div></div>`;
    case "signed": {
      const nv = d.groupId ? " · nouvelle version" : "";
      return `<div class="tile">${head(d.title + nv, L.ttcOf(d))}<div class="q">Devis signé ?</div><div class="choices">
      ${ch("signe", "signature", "Signé", P(d.id, { status: "signe" }))}${ch("en_attente", "hourglass", "En attente", P(d.id, { status: "en_attente" }))}${ch("refuse", "x", "Refusé", P(d.id, { status: "refuse" }))}</div></div>`;
    }
    case "lot": return `<div class="tile">${head(d.title, L.ttcOf(d))}<div class="q">Quel lot ?</div><div class="acts">${lotSelect(`data-c="lot" data-id="${d.id}"`)}</div></div>`;
    case "mlot": return `<div class="tile">${head(d.summary || d.subject)}<div class="q">Ce mail concerne quel lot ?</div><div class="acts">${lotSelect(`data-c="mlot" data-id="${d.id}"`)}<button ${P(d.id, { lotAsked: true })}>Aucun</button></div></div>`;
    case "due": return `<div class="tile">${head(d.title, L.netOf(d))}<div class="q">À payer avant quand ?</div><div class="acts">
      <button ${P(d.id, { dueDate: today })}>Dès réception</button><button ${P(d.id, { dueDate: L.addDays(d.date || today, 30) })}>30 jours</button>
      <input type="date" data-c="due" data-id="${d.id}" aria-label="Date limite"></div></div>`;
    case "deliv": return `<div class="tile">${head(d.title + (d.expectedDate ? " · prévu " + L.shortDate(d.expectedDate) : ""))}<div class="q">Colis reçu ?</div><div class="choices">
      ${ch("payee", "package", "Reçu", P(d.id, { delivery: "livre", deliveredDate: today }))}${ch("a_payer", "clock", "Pas encore", `data-a="snooze" data-id="${d.id}" data-k="deliv" data-n="3"`)}</div></div>`;
    case "ret": return `<div class="tile">${head(d.title)}<div class="q">${ic("arrow-back-up")} Retour possible 14 j après réception ?</div><div class="small muted" style="margin-top:-6px">Délai légal pour un achat en ligne, rien d'autre n'était indiqué.</div><div class="choices">
      ${ch("payee", "check", "Oui", P(d.id, { returnConfirmed: true }))}${ch("refuse", "x", "Pas de retour", P(d.id, { returnNone: true, returnConfirmed: true }))}${ch("neutral", "pencil", "Autre délai", `data-a="edit" data-id="${d.id}"`)}</div></div>`;
    case "ask": return `<div class="tile">${head(d.title)}<div class="q">${ic("calendar-event")} ${esc(d.ask.text)}</div><div class="acts">
      <input type="date" id="ask_${d.id}" aria-label="Date"><button class="primary" data-a="askok" data-id="${d.id}">OK</button><button data-a="patch-ask" data-id="${d.id}">Ignorer</button></div></div>`;
    case "moe": return `<div class="tile">${head(d.title, L.ttcOf(d))}<div class="q">${ic("building-community")} Elle tient compte des ${L.eur(t.sum)} réglés en direct ?</div><div class="choices">
      ${ch("payee", "check", "Oui", P(d.id, { moeChecked: true }))}${ch("refuse", "x", "Non", P(d.id, { moeChecked: true, moeConflict: true }))}${ch("neutral", "minus", "Pas concerné", P(d.id, { moeChecked: true }))}</div></div>`;
    case "link": return `<div class="tile">${head(d.title, L.ttcOf(d))}<div class="q">${ic("link")} C'est pour ce devis ?</div><div class="small muted" style="margin-top:-6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.devis.title)} · ${L.eur(L.ttcOf(t.devis), 1)}</div><div class="choices">
      ${ch("violet", "link", "Oui", P(d.id, { devisId: t.devis.id }))}${ch("neutral", "x", "Non", P(d.id, { noDevisLink: true }))}</div></div>`;
    case "payer": return `<div class="tile">${head(d.title + (d.paidDate ? " · payée le " + L.shortDate(d.paidDate) : ""), L.ttcOf(d))}<div class="q">Payée par qui ?</div><div class="people" style="margin-top:0">
      ${t.payers.map((p) => `<button class="person" style="border:2px solid var(--line)" ${P(d.id, { paidBy: p })}>${avatar(p, "", 40, false)}<b>${esc(p)}</b></button>`).join("")}<button class="person" style="border:2px dashed var(--line)" data-a="edit" data-id="${d.id}"><span class="av" style="--s:40px"><span class="av-shop c-gray">${ic("plus")}</span></span><b>Autre</b></button></div></div>`;
    case "error": return `<div class="tile">${head(d.error || "Erreur")}<div class="q">${ic("alert-triangle")} Lecture impossible</div><div class="choices">
      ${ch("neutral", "refresh", "Réessayer", `data-a="retry" data-id="${d.id}"`)}${d.type === "doc" ? ch("violet", "pencil", "Saisir", `data-a="edit" data-id="${d.id}"`) : ""}${ch("refuse", "trash", "Supprimer", `data-a="del" data-id="${d.id}"`)}</div></div>`;
  }
  return "";
}

function alertHTML(a) {
  const target = a.compare ? `data-a="compare" data-id="${a.id}"` : a.id ? `data-a="open" data-id="${a.id}"` : `data-a="tab" data-tab="${a.tab || "home"}"`;
  return `<div class="alert c-${a.lvl}" ${target}><span class="ai">${ic(a.icon)}</span><div class="at">${esc(a.t)}<small>${esc(a.s)}</small></div>${ic("chevron-right")}</div>`;
}

// ---------- devis (par lot) ----------
function vDevis({ all, s, docs }) {
  const B = L.computeBudget(all, s);
  let h = header("Devis", "par lot, avec artisans et mails");
  h += `<div class="grid2"><div class="metric"><div class="mi c-green">${ic("signature")}</div><b>${L.eur(B.signedTotal, 1)}</b><span>signés</span></div><div class="metric"><div class="mi c-amber">${ic("hourglass")}</div><b>${L.eur(B.pendingTotal, 1)}</b><span>en attente</span></div></div>`;
  const mails = store.live("mail").filter((m) => m.relevant);
  const artisans = store.live("artisan");
  const lots = [...s.lots, ""];
  let any = false;
  for (const lot of lots) {
    const dv = docs.filter((d) => d.kind === "devis" && (d.lot || "") === lot);
    const ml = mails.filter((m) => (m.lot || "") === lot);
    const ar = artisans.filter((a) => (a.lot || "") === lot);
    const other = docs.filter((d) => d.kind !== "devis" && (d.lot || "") === lot && d.analysis !== "pending");
    if (!dv.length && !ml.length && !(lot && (ar.length || other.length))) continue;
    any = true;
    const unseen = ml.filter((m) => !m.seen).length;
    const lb = B.lots.find((x) => x.lot === (lot || "Divers"));
    const people = [...new Set([...dv.map((d) => d.supplier), ...ar.map((x) => x.name)].filter(Boolean))].slice(0, 3);
    const signedSum = dv.filter((d) => d.status === "signe").reduce((t, d) => t + L.ttcOf(d), 0);
    const paidPct = lb && Math.max(lb.devis, lb.spent) ? Math.min(100, Math.round((lb.paid / Math.max(lb.devis, lb.spent)) * 100)) : 0;
    const col = lotColor(lot || "Divers");
    h += `<div class="lotcard"><div class="lothd" data-a="lot" data-lot="${esc(lot)}"><span class="li c-${col}">${lotVisual(lot)}</span><div class="lt"><b>${esc(lot || "Sans lot")}</b><span>${signedSum ? L.eur(signedSum, 1) + " signés" : "pas de devis signé"}${ml.length ? ` · ${ml.length} mail${ml.length > 1 ? "s" : ""}${unseen ? ` (${unseen} nouv.)` : ""}` : ""}</span></div><span class="faces">${people.map((n) => avatar(n, lot, 30, false)).join("")}</span>${ic("chevron-right")}</div>`;
    if (lb && (lb.devis || lb.spent)) h += `<div class="lotbar bar"><div class="bl"><span class="muted">Payé ${L.eur(lb.paid, 1)}</span><span class="muted">${paidPct} %</span></div><div class="track"><div class="fill" style="width:${paidPct}%;background:var(--green)"></div></div></div>`;
    for (const d of dv) {
      const pr = B.devisProgress[d.id] || { ratio: 0, over: 0 };
      const vs = d.groupId ? L.versionsOf(d, all).length : 1;
      const pct = Math.min(100, Math.round(pr.ratio * 100));
      h += `<div class="dv" data-a="open" data-id="${d.id}"><div class="h">${whoAv(d, 40)}<div class="t"><b>${esc(nameOf(d))}</b><span>${esc(d.title)}${vs > 1 ? ` · ${vs} versions` : ""}</span></div><div class="r" style="text-align:right"><div class="amount">${d.ttc != null || d.ht != null ? L.eur(L.ttcOf(d), 1) : "—"}</div>${statusPill(d)}</div></div>
        ${d.status === "signe" && L.ttcOf(d) ? `<div class="bar prog"><div class="bl"><span class="muted">Facturé ${L.eur(pr.invoiced, 1)}</span><span style="color:var(--${pr.over > 1 ? "red" : "muted"});font-weight:${pr.over > 1 ? 700 : 400}">${pr.over > 1 ? signed(pr.over) : pct + " %"}</span></div><div class="track"><div class="fill" style="width:${pct}%;background:var(--${pr.over > 1 ? "red" : "violet"})"></div></div></div>` : ""}</div>`;
    }
    h += `</div>`;
  }
  if (!any) h += empty("file-text", "Pas encore de devis", "Dépose un devis sur l'accueil, il apparaîtra ici dans son lot.");
  h += `<div class="addrow"><button class="btn" data-a="new" data-kind="devis">${ic("plus")} Devis à la main</button></div>`;
  return h;
}
const signed = (n) => L.signedEur(n);
const empty = (icon, t, s) => `<div class="empty"><div class="ei">${ic(icon)}</div><b>${esc(t)}</b>${esc(s)}</div>`;

// ---------- factures & budget ----------
function vFactures({ all, s, docs }) {
  const B = L.computeBudget(all, s);
  let h = header("Factures", "et budget");
  const m = (icon, color, v, label) => `<div class="metric"><div class="mi c-${color}">${ic(icon)}</div><b>${L.eur(v, 1)}</b><span>${label}</span></div>`;
  h += `<div class="grid2">${m("circle-check", "green", B.paid, "payé")}${m("clock", "amber", B.toPay + B.unknown, "à payer")}${m("percentage", "gray", B.tva, "dont TVA")}${m("cash", "teal", B.direct, "réglé en direct")}${B.retenue ? m("shield-check", "violet", B.retenue, "retenues de garantie") : ""}${B.budget ? m("wallet", B.margin < 0 ? "red" : "blue", B.budget, B.margin < 0 ? `budget · dépassé de ${L.eur(-B.margin, 1)}` : `budget · marge ${L.eur(B.margin, 1)}`) : ""}</div>`;
  if (B.retenue) h += `<div class="small muted" style="margin:8px 4px 0">Les retenues de garantie se versent aux artisans un an après la réception, si les réserves sont levées.</div>`;
  const list = docs.filter((d) => L.SPEND.includes(d.kind));
  const f = ui.fFact;
  const shown = list.filter((d) => f === "all" || (f === "todo" ? !L.isPaid(d) : L.isPaid(d)))
    .sort((a, b) => (f === "todo" ? (a.dueDate || "9999").localeCompare(b.dueDate || "9999") : (b.date || "").localeCompare(a.date || "")));
  const nTodo = list.filter((d) => !L.isPaid(d)).length;
  h += `<div class="section"><h2>Dépenses</h2></div><div class="seg">${[["todo", `À payer · ${nTodo}`], ["paid", "Payées"], ["all", "Tout"]].map(([k, l]) => `<button class="${f === k ? "on" : ""}" data-a="ffact" data-v="${k}">${l}</button>`).join("")}</div>`;
  if (shown.length) {
    h += `<div class="list">` + shown.map((d) => {
      const due = d.dueDate && !L.isPaid(d) ? `${L.daysUntil(d.dueDate) < 0 ? "en retard · " : ""}avant le ${L.shortDate(d.dueDate)}` : d.paidDate && L.isPaid(d) ? `payée le ${L.shortDate(d.paidDate)}` : L.shortDate(d.date);
      const chk = d.status === "reglee_direct" ? "check direct" : L.isPaid(d) ? "check on" : "check";
      const next = L.isPaid(d) ? { status: "a_payer" } : { status: "payee", paidDate: L.today() };
      return `<div class="row"><button class="${chk}" ${P(d.id, next)} aria-label="${L.isPaid(d) ? "Marquer à payer" : "Marquer payée"}">${ic("check")}</button><span data-a="open" data-id="${d.id}">${whoAv(d, 36)}</span><div class="t" data-a="open" data-id="${d.id}"><b>${esc(nameOf(d))}</b><span>${esc([d.lot, due].filter(Boolean).join(" · "))}</span></div><div class="r" data-a="open" data-id="${d.id}"><div class="amount">${L.eur(L.isPaid(d) ? L.ttcOf(d) : L.netOf(d))}</div>${statusPill(d)}</div></div>`;
    }).join("") + `</div>`;
  } else h += empty("receipt", f === "todo" ? "Rien à payer" : "Aucune facture", f === "todo" ? "Tout est réglé." : "Dépose tes factures sur l'accueil.");
  h += `<div class="addrow"><button class="btn" data-a="new" data-kind="paiement">${ic("cash")} Paiement direct</button><button class="btn" data-a="new" data-kind="facture">${ic("plus")} Facture</button></div>`;
  const payers = Object.entries(B.byPayer).sort((a, b) => b[1] - a[1]);
  if (payers.length > 1 || (payers.length === 1 && payers[0][0] !== "Non précisé")) {
    const pm = Math.max(...payers.map((x) => x[1]), 1);
    h += `<div class="section"><h2>Qui a payé</h2></div><div class="card"><div class="bars">` + payers.map(([who, v]) => `<div class="bar"><div class="bl"><span>${esc(who)}</span><span class="muted">${L.eur(v, 1)}</span></div><div class="track"><div class="fill" style="width:${(v / pm) * 100}%;background:var(--teal)"></div></div></div>`).join("") + `</div></div>`;
  }
  if (B.funding) h += `<div class="small muted" style="margin:8px 4px 0">Financement : ${(engine.settings().funding || []).map((x) => `${esc(x.name)} ${L.eur(x.amount, 1)}`).join(" · ")}</div>`;
  if (B.lots.length) {
    const max = Math.max(...B.lots.map((l) => Math.max(l.devis, l.spent)), 1);
    h += `<div class="section"><h2>Par lot</h2></div><div class="card"><div class="legend-mini"><span><i style="background:var(--violet);opacity:.35"></i>Devis signé</span><span><i style="background:var(--blue)"></i>Dépensé</span><span><i style="background:var(--green)"></i>Payé</span></div><div class="bars">` +
      B.lots.map((l) => `<div class="bar" data-a="lot" data-lot="${esc(l.lot)}" style="cursor:pointer"><div class="bl"><span>${esc(l.lot)}</span><span class="muted">${L.eur(l.paid, 1)} / ${L.eur(Math.max(l.devis, l.spent), 1)}</span></div><div class="track">
        <div class="fill" style="width:${(l.devis / max) * 100}%;background:var(--violet);opacity:.35"></div><div class="fill" style="width:${(l.spent / max) * 100}%;background:var(--blue)"></div><div class="fill" style="width:${(l.paid / max) * 100}%;background:var(--green)"></div></div></div>`).join("") + `</div></div>`;
  }
  return h;
}

// ---------- colis ----------
function vColis({ docs }) {
  let h = header("Colis", "livraisons et retours");
  const list = docs.filter((d) => d.kind === "commande");
  const f = ui.fColis;
  const shown = list.filter((d) => f === "all" || (f === "todo" ? d.delivery !== "livre" : d.delivery === "livre"))
    .sort((a, b) => (a.expectedDate || a.date || "").localeCompare(b.expectedDate || b.date || ""));
  const nTodo = list.filter((d) => d.delivery !== "livre").length;
  h += `<div class="seg">${[["todo", `À recevoir · ${nTodo}`], ["done", "Reçus"], ["all", "Tout"]].map(([k, l]) => `<button class="${f === k ? "on" : ""}" data-a="fcolis" data-v="${k}">${l}</button>`).join("")}</div>`;
  if (!shown.length) h += empty("package", f === "todo" ? "Aucun colis attendu" : "Aucun colis", "Dépose un mail de commande ou ajoute un numéro de suivi.");
  for (const d of shown) {
    const c = L.carrierOf(d.trackingNumber, d.carrier);
    const url = L.trackingUrl(d);
    const r = L.returnInfo(d);
    const shipped = !!d.trackingNumber || d.delivery === "livre";
    const step = d.delivery === "livre" ? 3 : shipped ? 2 : 1;
    let ret = "";
    if (d.returnNone) ret = pill("Pas de retour", "gray");
    else if (d.returnDone) ret = pill("Retourné", "gray");
    else if (r) {
      if (r.deadline) { const n = L.daysUntil(r.deadline); ret = n < 0 ? pill("Retour expiré", "gray") : pill(`Retour : ${n} j${r.exact ? "" : " (estimé)"}`, n <= 3 ? "red" : "amber"); }
      else ret = pill(`Retour ${r.days} j après réception`, "amber");
    }
    h += `<div class="parcel"><div class="h" data-a="open" data-id="${d.id}">${thumbHTML(d)}<div class="t"><b>${esc(d.title)}</b><span>${esc([d.supplier, d.delivery === "livre" ? "reçu " + L.shortDate(d.deliveredDate) : d.expectedDate ? "prévu " + L.shortDate(d.expectedDate) + " (" + L.relDays(d.expectedDate) + ")" : d.date ? "commandé " + L.shortDate(d.date) : ""].filter(Boolean).join(" · "))}</span></div>${L.ttcOf(d) ? `<div class="amount">${L.eur(L.ttcOf(d))}</div>` : ""}</div>
      <div class="steps" title="Commandé, expédié, reçu"><div class="s ${step >= 1 ? (step === 3 ? "ok" : "on") : ""}"></div><div class="s ${step >= 2 ? (step === 3 ? "ok" : "on") : ""}"></div><div class="s ${step >= 3 ? "ok" : ""}"></div></div>
      ${d.trackingNumber ? `<div class="track-line">${ic("truck-delivery")}<b>${esc(c.name)}</b><code>${esc(d.trackingNumber)}</code><button data-a="copy" data-v="${esc(d.trackingNumber)}" aria-label="Copier le numéro">${ic("copy")}</button>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener" aria-label="Suivre le colis" style="font-size:17px">${ic("external-link")}</a>` : ""}</div>` : ""}
      <div style="display:flex;gap:8px;align-items:center;margin-top:12px;flex-wrap:wrap">${ret}${d.lot ? pill(d.lot, "gray") : ""}<span style="flex:1"></span>${d.delivery !== "livre" ? `<button class="btn" style="flex:none;background:var(--green-bg);color:var(--green-ink)" ${P(d.id, { delivery: "livre", deliveredDate: L.today() })}>${ic("check")} Reçu</button>` : ""}</div></div>`;
  }
  h += `<div class="addrow"><button class="btn" data-a="new" data-kind="commande">${ic("plus")} N° de suivi ou commande</button></div>`;
  return h;
}

// ---------- agenda ----------
function vAgenda({ all, s }) {
  const ev = L.computeAgenda(all, s);
  let h = header("Agenda", "rendez-vous, échéances, livraisons");
  const [y, mo] = ui.cal.split("-").map(Number);
  const first = new Date(y, mo - 1, 1);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const byDay = {};
  for (const e of ev) (byDay[e.date] = byDay[e.date] || []).push(e);
  let cells = "";
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const k = L.iso(d);
    if (i >= 35 && d.getMonth() !== mo - 1) break;
    const dots = (byDay[k] || []).slice(0, 4).map((e) => `<i style="background:var(--${e.color})"></i>`).join("");
    cells += `<div class="d ${d.getMonth() !== mo - 1 ? "out" : ""} ${k === L.today() ? "today" : ""} ${k === ui.calSel ? "sel" : ""}" data-a="calday" data-v="${k}">${d.getDate()}<span class="dots">${dots}</span></div>`;
  }
  h += `<div class="cal"><div class="calh"><button data-a="calnav" data-v="-1" aria-label="Mois précédent">${ic("chevron-left")}</button><b>${first.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</b><button data-a="calnav" data-v="1" aria-label="Mois suivant">${ic("chevron-right")}</button></div>
    <div class="calg">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<div class="wd">${x}</div>`).join("")}${cells}</div></div>`;
  const list = ui.calSel ? ev.filter((e) => e.date === ui.calSel) : ev.filter((e) => L.daysUntil(e.date) >= 0).slice(0, 40);
  const late = ui.calSel ? [] : ev.filter((e) => e.kind === "pay" && L.daysUntil(e.date) < 0);
  const evRow = (e) => {
    const d = L.parseISO(e.date);
    const act = e.eventId ? `data-a="event" data-id="${e.eventId}"` : e.docId ? `data-a="open" data-id="${e.docId}"` : "";
    return `<div class="ev" ${act}><div class="date"><b>${d.getDate()}</b><span>${d.toLocaleDateString("fr-FR", { month: "short" })}</span></div><div class="thumb c-${e.color}" style="width:38px;height:38px;font-size:19px;border-radius:12px">${ic(e.icon)}</div><div class="t"><b>${esc(e.title)}</b><span>${esc([e.time, e.sub, L.relDays(e.date)].filter(Boolean).join(" · "))}</span></div></div>`;
  };
  if (late.length) h += `<div class="section"><h2>En retard</h2><span class="count" style="background:var(--red)">${late.length}</span></div><div class="list">${late.map(evRow).join("")}</div>`;
  h += `<div class="section"><h2>${ui.calSel ? esc(L.longDate(ui.calSel)) : "À venir"}</h2>${ui.calSel ? `<button class="pill c-gray" data-a="calday" data-v="">Tout voir</button>` : ""}</div>`;
  if (list.length) {
    h += `<div class="list">` + list.map((e) => {
      const d = L.parseISO(e.date);
      const act = e.eventId ? `data-a="event" data-id="${e.eventId}"` : e.docId ? `data-a="open" data-id="${e.docId}"` : "";
      return `<div class="ev" ${act}><div class="date"><b>${d.getDate()}</b><span>${d.toLocaleDateString("fr-FR", { month: "short" })}</span></div><div class="thumb c-${e.color}" style="width:38px;height:38px;font-size:19px;border-radius:12px">${ic(e.icon)}</div><div class="t"><b>${esc(e.title)}</b><span>${esc([e.time, e.sub, L.relDays(e.date)].filter(Boolean).join(" · "))}</span></div></div>`;
    }).join("") + `</div>`;
  } else h += empty("calendar", "Rien de prévu", ui.calSel ? "Aucun évènement ce jour-là." : "Les échéances, livraisons et rendez-vous apparaîtront ici.");
  h += `<div class="addrow"><button class="btn" data-a="new-event">${ic("calendar-plus")} Rendez-vous</button><button class="btn" data-a="ics">${ic("download")} Vers mon calendrier</button></div>
    <div class="small muted" style="margin:10px 4px">« Vers mon calendrier » ajoute tout au calendrier du téléphone, avec un rappel la veille.</div>`;
  return h;
}

// ---------- feuilles (modales) ----------
function openSheet(title, body, sheet = null, onMount) {
  closeSheet(true);
  const ov = document.createElement("div");
  ov.className = "overlay";
  ov.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="grab"></div><div class="sh"><h3>${esc(title)}</h3><button class="close" data-a="close" aria-label="Fermer">${ic("x")}</button></div><div class="sb">${body}</div></div>`;
  ov.addEventListener("click", (e) => { if (e.target === ov) closeSheet(); });
  document.body.appendChild(ov);
  document.body.style.overflow = "hidden";
  ui.sheet = sheet ? { ...sheet, el: ov } : { el: ov };
  if (onMount) onMount(ov);
}
function closeSheet(silent) {
  if (ui.sheet?.el) ui.sheet.el.remove();
  ui.sheet = null;
  document.body.style.overflow = "";
}
function refreshSheet() {
  const sh = ui.sheet;
  if (!sh || !sh.type || !sh.el?.isConnected) return;
  const ae = document.activeElement;
  if (ae && sh.el.contains(ae) && /INPUT|SELECT|TEXTAREA/.test(ae.tagName)) return;
  const builders = { doc: docBody, mail: mailBody, lot: lotBody, compare: compareBody };
  if (!builders[sh.type]) return;
  const item = sh.id ? store.get(sh.id) : null;
  if (sh.id && (!item || item.deleted)) return closeSheet();
  const sb = sh.el.querySelector(".sb");
  sb.innerHTML = builders[sh.type](sh);
}

// --- fiche document ---
function openDoc(id) {
  const d = store.get(id);
  if (!d) return;
  if (d.groupId && d.versionSeen === false && L.isCurrent(d, store.all())) store.put({ id, versionSeen: true }, { silent: true });
  openSheet(kindOf(d).label, docBody({ id }), { type: "doc", id });
}
function fact(icon, label, value) { return value == null || value === "" ? "" : `<div class="fact"><span class="fi">${ic(icon)}</span><div><small>${esc(label)}</small><b>${esc(value)}</b></div></div>`; }
function docBody({ id }) {
  const all = store.all();
  const d = store.get(id);
  const k = kindOf(d);
  const vs = L.versionsOf(d, all);
  const cur = vs.at(-1);
  const B = L.computeBudget(all, engine.settings());
  const thumb = isImg(d.thumb) ? `<img src="${d.thumb}" alt="Aperçu">` : ic(k.icon);
  let h = `<div class="hero"><div class="thumb c-${k.color}" ${d.files?.length || d.text || d.mailId ? `data-a="preview" data-id="${d.id}"` : ""}>${thumb}</div><div class="ht"><div style="display:flex;gap:6px;flex-wrap:wrap">${pill(k.label, k.color)}${statusPill(d)}${d.origin === "excel" ? pill("tableau Excel", "gray") : ""}</div>
    ${L.ttcOf(d) ? `<span class="amount">${L.eur(L.ttcOf(d))}</span>` : ""}${d.supplier ? `<div class="who">${avatar(d.supplier, d.lot, 28, false)}<b>${esc(d.supplier)}</b></div>` : ""}<div class="muted small">${esc(d.title || "")}</div></div></div>`;
  if (d.analysis === "pending" || d.analysis === "running") h += `<div class="banner c-violet">${ic("loader-2", "spin")} ChatGPT lit le document…</div>`;
  if (d.analysis === "waiting") h += `<div class="banner c-amber" data-a="settings" data-sec="ai">${ic("sparkles")} En attente : branche ChatGPT dans les réglages.</div>`;
  if (vs.length > 1) {
    h += `<div class="section"><h2>Versions</h2><button class="btn" style="flex:none;background:var(--violet-bg);color:var(--violet-ink)" data-a="compare" data-id="${d.id}">${ic("copy")} Comparer</button></div><div class="vchips">` +
      vs.map((v, i) => `<button class="chip ${v.id === d.id ? "cur" : ""}" data-a="open" data-id="${v.id}"><b>v${i + 1}${v.id === cur.id ? " · en cours" : ""}</b><small>${esc(L.shortDate(v.date) || "sans date")}</small><small>${L.eur(L.ttcOf(v), 1)}</small></button>`).join("") + `</div>`;
    if (d.id !== cur.id) h += `<div class="banner c-amber" style="cursor:default">${ic("info-circle")}<div style="flex:1">Ancienne version, elle ne compte pas dans le budget.</div><button class="btn" style="flex:none" data-a="make-current" data-id="${d.id}">En faire la version en cours</button></div>`;
  }
  const on = (v) => d.status === v;
  if (L.SPEND.includes(d.kind)) h += `<div class="choices" style="margin-top:14px">${ch("payee", "circle-check", "Payée", P(d.id, { status: "payee", paidDate: d.paidDate || L.today() }), on("payee"))}${ch("a_payer", "clock", "À payer", P(d.id, { status: "a_payer" }), on("a_payer") || on("inconnu"))}${ch("reglee_direct", "cash", "En direct", P(d.id, { status: "reglee_direct", paidDate: d.paidDate || L.today() }), on("reglee_direct"))}</div>`;
  if (d.kind === "devis") h += `<div class="choices" style="margin-top:14px">${ch("signe", "signature", "Signé", P(d.id, { status: "signe" }), on("signe"))}${ch("en_attente", "hourglass", "En attente", P(d.id, { status: "en_attente" }), on("en_attente"))}${ch("refuse", "x", "Refusé", P(d.id, { status: "refuse" }), on("refuse"))}</div>`;
  if (d.kind === "commande") {
    const url = L.trackingUrl(d);
    h += `<div class="choices" style="margin-top:8px">${ch("payee", "package", "Reçu", P(d.id, { delivery: "livre", deliveredDate: d.deliveredDate || L.today() }), d.delivery === "livre")}${ch("a_payer", "truck-delivery", "En route", P(d.id, { delivery: "a_livrer", deliveredDate: null }), d.delivery !== "livre")}${url && d.trackingNumber ? `<a class="ch st-neutral" href="${esc(url)}" target="_blank" rel="noopener">${ic("external-link")}<span>Suivre</span></a>` : ""}</div>`;
  }
  const r = L.returnInfo(d);
  const lotPct = B.devisProgress[d.id];
  const devis = d.devisId ? store.get(d.devisId) : null;
  h += `<div class="facts">` +
    fact("hammer", "Lot", d.lot || "à choisir") + fact("file-description", "N°", d.number) + fact("calendar", "Date", L.shortDate(d.date)) +
    fact("calendar-due", "À payer avant", !L.isPaid(d) ? L.shortDate(d.dueDate) : "") + fact("circle-check", "Payée le", L.isPaid(d) ? L.shortDate(d.paidDate) : "") + fact("user", "Payée par", L.isPaid(d) ? d.paidBy : "") +
    fact("chart-bar", d.estimate != null && L.ttcOf(d) && Math.abs(L.ttcOf(d) - d.estimate) > 1 ? `Estimatif (${L.signedEur(L.ttcOf(d) - d.estimate)})` : "Estimatif", d.estimate != null ? L.eur(d.estimate, 1) : "") +
    fact("coin-euro", "HT", d.ht != null ? L.eur(d.ht) : "") + fact("percentage", "TVA", L.tvaOf(d) ? L.eur(L.tvaOf(d)) : "") + fact("shield-check", "Retenue de garantie", d.retenue ? L.eur(d.retenue) : "") +
    fact("link", "Devis lié", devis && !devis.deleted ? devis.title : "") + fact("receipt", "Facturé sur ce devis", d.kind === "devis" && lotPct ? `${L.eur(lotPct.invoiced, 1)} (${Math.round(lotPct.ratio * 100)} %)` : "") +
    fact("package", "Commande n°", d.orderNumber) + fact("truck-delivery", "Suivi", d.trackingNumber ? `${L.carrierOf(d.trackingNumber, d.carrier).name} ${d.trackingNumber}` : "") +
    fact("calendar-event", "Livraison prévue", d.delivery !== "livre" ? L.shortDate(d.expectedDate) : "") + fact("circle-check", "Reçu le", d.delivery === "livre" ? L.shortDate(d.deliveredDate) : "") +
    fact("arrow-back-up", "Retour jusqu'au", r ? (r.deadline ? L.shortDate(r.deadline) + (r.exact ? "" : " (estimé)") : `${r.days} j après réception`) : d.returnNone ? "pas de retour" : "") +
    `</div>`;
  if (d.returnInfo) h += `<div class="summary">${ic("arrow-back-up")}<span>${esc(d.returnInfo)}</span></div>`;
  if (d.summary) h += `<div class="summary">${ic("sparkles")}<span>${esc(d.summary)}</span></div>`;
  if (d.notes) h += `<div class="summary">${ic("pencil")}<span>${esc(d.notes)}</span></div>`;
  const mailIds = [...new Set([d.mailId, ...(d.mailIds || [])].filter(Boolean))];
  const mails = mailIds.map((m) => store.get(m)).filter((m) => m && !m.deleted);
  if (mails.length) h += `<div class="section"><h2>Mails liés</h2></div><div class="list">${mails.map(mailRow).join("")}</div>`;
  if ((d.files || []).length > 1) h += `<div class="section"><h2>Fichiers</h2></div><div class="list">${d.files.map((f) => `<div class="row" data-a="preview-file" data-id="${d.id}" data-f="${esc(f.id)}"><div class="thumb c-gray">${ic(/pdf/.test(f.mime) ? "file-type-pdf" : "photo")}</div><div class="t"><b>${esc(f.name)}</b></div>${ic("eye")}</div>`).join("")}</div>`;
  h += `<div class="acts" style="margin-top:18px"><button data-a="edit" data-id="${d.id}">${ic("pencil")} Modifier</button>${d.files?.length || d.text ? `<button data-a="retry" data-id="${d.id}">${ic("refresh")} Relire</button>` : ""}<button class="danger" data-a="del" data-id="${d.id}">${ic("trash")}</button></div>`;
  return h;
}

// --- aperçu de fichier ---
async function openPreview(item, fileId) {
  openSheet("Aperçu", `<div class="pv" id="pv"><div class="empty">${ic("loader-2", "spin")}</div></div>`);
  const pv = $("#pv");
  try {
    if (item.type === "mail" || (!item.files?.length && item.mailId)) {
      const m = item.type === "mail" ? item : store.get(item.mailId);
      pv.innerHTML = `<pre>${esc(`De : ${m.fromName || ""} <${m.fromEmail || ""}>\nObjet : ${m.subject || ""}\n\n${m.body || ""}`)}</pre>`;
      return;
    }
    if (!item.files?.length && item.text) { pv.innerHTML = `<pre>${esc(item.text)}</pre>`; return; }
    const f = (item.files || []).find((x) => x.id === fileId) || item.files[0];
    const blob = await engine.fileBlob(f);
    if (!blob) { pv.innerHTML = empty("cloud-off", "Fichier pas encore disponible", "Il est sur un autre appareil : active la synchronisation."); return; }
    const url = URL.createObjectURL(blob);
    pv.innerHTML = `<a class="btn" href="${url}" target="_blank" rel="noopener">${ic("external-link")} Ouvrir ${esc(f.name)}</a>`;
    const kind = ingest.typeOf({ name: f.name, type: f.mime });
    if (kind === "image") { const img = new Image(); img.src = url; img.alt = f.name; pv.appendChild(img); }
    else if (kind === "pdf") await ingest.renderPdfPages(blob, pv);
    else if (kind === "eml") { const m = await ingest.parseMail(await blob.arrayBuffer()); const pre = document.createElement("pre"); pre.textContent = `${m.mail.subject}\n\n${m.text}`; pv.appendChild(pre); }
  } catch (e) { pv.innerHTML = empty("alert-triangle", "Aperçu impossible", e.message); }
}

// --- comparaison de versions ---
function openCompare(id) {
  const d = store.get(id);
  const vs = L.versionsOf(d, store.all());
  if (vs.length < 2) return openDoc(id);
  const bi = vs.findIndex((v) => v.id === id);
  const b = bi > 0 ? vs[bi] : vs.at(-1);
  const a = vs[vs.indexOf(b) - 1];
  for (const v of vs) if (v.versionSeen === false) store.put({ id: v.id, versionSeen: true }, { silent: true });
  openSheet("Comparer les versions", compareBody({ id: b.id, a: a.id, b: b.id }), { type: "compare", id: b.id, a: a.id, b: b.id });
}
function compareBody(sh) {
  const all = store.all();
  const A = store.get(sh.a), Bd = store.get(sh.b);
  const vs = L.versionsOf(Bd, all);
  const idx = (x) => vs.findIndex((v) => v.id === x.id) + 1;
  const pick = (side, cur) => `<div class="chips" style="margin:0 0 8px">${vs.map((v, i) => `<button class="chip" style="padding:6px 10px;${v.id === cur ? "outline:2px solid var(--ink)" : ""}" data-a="cmp-pick" data-side="${side}" data-id="${v.id}">v${i + 1}</button>`).join("")}</div>`;
  const col = (x, side) => `<div style="min-width:0">${pick(side, x.id)}<div class="thumb c-violet" style="width:100%;height:150px;border-radius:14px;font-size:40px" data-a="preview" data-id="${x.id}">${isImg(x.thumb) ? `<img src="${x.thumb}" alt="">` : ic("file-text")}</div>
    <div style="margin-top:8px"><b>v${idx(x)}</b> <span class="muted small">${esc(L.shortDate(x.date) || "")}</span><div class="amount">${L.eur(L.ttcOf(x))}</div><div class="small muted">${esc(x.number || "")}</div></div></div>`;
  let h = `<div class="grid2">${col(A, "a")}${col(Bd, "b")}</div>`;
  const dT = L.ttcOf(Bd) - L.ttcOf(A);
  h += `<div class="banner c-${dT > 0 ? "red" : dT < 0 ? "green" : "gray"}" style="cursor:default">${ic(dT > 0 ? "alert-triangle" : "coin-euro")}<div><b>${dT ? L.signedEur(dT) + " TTC" : "Même montant"}</b><br><span class="small">de v${idx(A)} à v${idx(Bd)}</span></div></div>`;
  const rows = [["Date", L.shortDate(A.date), L.shortDate(Bd.date)], ["Total HT", L.eur(A.ht), L.eur(Bd.ht)], ["Total TTC", L.eur(L.ttcOf(A)), L.eur(L.ttcOf(Bd))], ["Statut", L.STATUS[A.status]?.label || "—", L.STATUS[Bd.status]?.label || "—"], ["Échéance", L.shortDate(A.dueDate), L.shortDate(Bd.dueDate)]]
    .filter((r) => r[1] || r[2]);
  h += `<div class="list" style="margin-top:12px">` + rows.map(([l, x, y]) => `<div class="row" style="cursor:default"><div class="t"><span>${esc(l)}</span></div><div style="flex:1;text-align:right;color:var(--muted)">${esc(x || "—")}</div><div style="width:18px;text-align:center" class="muted">${ic("arrow-right")}</div><div style="flex:1;text-align:right;font-weight:${x !== y ? 700 : 400};color:${x !== y ? "var(--ink)" : "var(--muted)"}">${esc(y || "—")}</div></div>`).join("") + `</div>`;
  const cached = Bd.compare?.[A.id] || A.compare?.[Bd.id];
  h += `<div class="section"><h2>Ce qui change</h2></div>`;
  if (cached) {
    h += `<div class="summary" style="color:var(--ink);font-weight:600">${ic("sparkles")}<span>${esc(cached.summary)}</span></div><div class="list" style="margin-top:10px">` +
      (cached.changes || []).map((c) => {
        const col = c.change === "ajout" ? "green" : c.change === "suppression" ? "red" : "amber";
        const sym = c.change === "ajout" ? "plus" : c.change === "suppression" ? "x" : "refresh";
        return `<div class="row" style="cursor:default"><div class="thumb c-${col}" style="width:34px;height:34px;font-size:17px;border-radius:10px">${ic(sym)}</div><div class="t"><b style="white-space:normal">${esc(c.label)}</b><span style="white-space:normal">${esc([c.before, c.after].filter(Boolean).join(" → "))}</span></div>${c.delta_ht ? `<div class="amount" style="font-size:14px;color:var(--${c.delta_ht > 0 ? "red" : "green"}-ink)">${L.signedEur(c.delta_ht)} HT</div>` : ""}</div>`;
      }).join("") + `</div><button class="btn" style="margin-top:10px;width:100%" data-a="cmp-run">${ic("refresh")} Refaire l'analyse</button>`;
  } else {
    h += `<button class="btn primary" style="width:100%" data-a="cmp-run">${ic("sparkles")} Trouver les différences avec ChatGPT</button><div class="small muted" style="margin:8px 4px">ChatGPT lit les deux versions et liste les lignes ajoutées, retirées ou modifiées.</div>`;
  }
  if (Bd.id !== vs.at(-1).id) h += `<button class="btn" style="margin-top:10px;width:100%" data-a="make-current" data-id="${Bd.id}">Faire de v${idx(Bd)} la version en cours</button>`;
  return h;
}

// --- mails ---
function mailRow(m) {
  return `<div class="row" data-a="open-mail" data-id="${m.id}">${avatar(m.artisan || m.fromName || m.fromEmail, m.lot, 40, false)}<div class="t"><b style="${m.seen ? "font-weight:500" : ""}">${esc(m.summary || m.subject)}</b><span>${esc([m.artisan || m.fromName, when(m.date)].filter(Boolean).join(" · "))}</span></div>${ic("chevron-right")}</div>`;
}
function openMail(id) {
  const m = store.get(id);
  if (!m) return;
  if (!m.seen) store.put({ id, seen: true }, { silent: true });
  openSheet("Mail", mailBody({ id }), { type: "mail", id });
}
function mailBody({ id }) {
  const m = store.get(id);
  const lots = engine.settings().lots;
  let h = `<div class="hero">${avatar(m.artisan || m.fromName || m.fromEmail, m.lot, 64)}<div class="ht" style="min-width:0"><b>${esc(m.artisan || m.fromName || m.fromEmail || "")}</b><div class="muted small">${esc(m.fromEmail || "")} · ${esc(when(m.date))}</div></div></div>`;
  h += `<div style="font-family:var(--round);font-size:21px;font-weight:700;margin:16px 0 6px">${esc(m.summary || m.subject)}</div><div class="muted small">${esc(m.subject || "")}</div>`;
  if (m.analysis === "pending" || m.analysis === "running") h += `<div class="banner c-violet">${ic("loader-2", "spin")} ChatGPT lit le mail et ses pièces jointes…</div>`;
  if (m.analysis === "error") h += `<div class="banner c-red" data-a="retry" data-id="${m.id}">${ic("alert-triangle")} ${esc(m.error || "Erreur")} · toucher pour réessayer</div>`;
  h += `<div class="field" style="margin-top:14px"><label>Lot</label><select data-c="mlot" data-id="${m.id}"><option value="">Sans lot</option>${lots.map((l) => `<option ${l === m.lot ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`;
  const docs = (m.docIds || []).map((x) => store.get(x)).filter((x) => x && !x.deleted);
  if (docs.length) h += `<div class="section"><h2>Documents trouvés</h2></div><div class="list">${docs.map(docRow).join("")}</div>`;
  else if (m.attachments?.length) h += `<div class="small muted" style="margin-top:12px">${ic("file-description")} ${m.attachments.map((a) => esc(a.name)).join(", ")}</div>`;
  h += `<details style="margin-top:14px"><summary class="btn" style="width:100%;list-style:none">${ic("eye")} Voir le mail</summary><div class="pv" style="margin-top:10px"><pre>${esc(m.body || "")}</pre></div></details>`;
  h += `<div class="acts" style="margin-top:14px">${m.threadId ? `<a class="btn" href="${esc(gmail.webLink(m.threadId))}" target="_blank" rel="noopener">${ic("external-link")} Ouvrir dans Gmail</a>` : ""}<button data-a="hide-mail" data-id="${m.id}">${ic("x")} Pas le chantier</button></div>`;
  return h;
}
function docRow(d) {
  return `<div class="row" data-a="open" data-id="${d.id}">${whoAv(d, 40)}<div class="t"><b>${esc(nameOf(d))}</b><span>${esc([kindOf(d).label, d.title].filter(Boolean).join(" · "))}</span></div><div class="r">${L.ttcOf(d) ? `<div class="amount" style="font-size:15px">${L.eur(L.ttcOf(d))}</div>` : ""}${statusPill(d)}</div></div>`;
}
function openMails() {
  const list = store.live("mail").filter((m) => m.relevant).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const body = list.length ? `<div class="list">${list.slice(0, 200).map(mailRow).join("")}</div>` : empty("mail", "Aucun mail", engine.settings().gmailClientId ? "Touche « Relever » sur l'accueil." : "Connecte Gmail dans les réglages, ou glisse des mails (.eml).");
  openSheet("Mails du chantier", body);
}

// --- lot ---
function openLot(lot) { openSheet(lot || "Sans lot", lotBody({ lot }), { type: "lot", lot }); }
function lotBody({ lot }) {
  const all = store.all();
  const docs = L.currentDocs(all).filter((d) => (d.lot || "") === lot);
  const mails = store.live("mail").filter((m) => m.relevant && (m.lot || "") === lot).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const artisans = store.live("artisan").filter((a) => (a.lot || "") === lot);
  const B = L.computeBudget(all, engine.settings());
  const lb = B.lots.find((x) => x.lot === (lot || "Divers"));
  let h = "";
  if (lb) h += `<div class="grid2"><div class="metric"><div class="mi c-violet">${ic("signature")}</div><b>${L.eur(lb.devis, 1)}</b><span>devis signés</span></div><div class="metric"><div class="mi c-green">${ic("circle-check")}</div><b>${L.eur(lb.paid, 1)}</b><span>payé sur ${L.eur(lb.spent, 1)}</span></div></div>`;
  if (artisans.length) h += `<div class="people">${artisans.map((a) => `<div class="person">${avatar(a.name, lot, 48)}<b>${esc(a.name)}</b>${a.emails?.length ? `<span>${a.emails.length} adresse${a.emails.length > 1 ? "s" : ""}</span>` : ""}</div>`).join("")}</div>`;
  const dv = docs.filter((d) => d.kind === "devis"), sp = docs.filter((d) => L.SPEND.includes(d.kind)), ot = docs.filter((d) => !L.SPEND.includes(d.kind) && d.kind !== "devis");
  if (dv.length) h += `<div class="section"><h2>Devis</h2></div><div class="list">${dv.map(docRow).join("")}</div>`;
  if (sp.length) h += `<div class="section"><h2>Factures et achats</h2></div><div class="list">${sp.map(docRow).join("")}</div>`;
  if (ot.length) h += `<div class="section"><h2>Courriers</h2></div><div class="list">${ot.map(docRow).join("")}</div>`;
  h += `<div class="section"><h2>Mails</h2><span class="count">${mails.length}</span></div>`;
  if (mails.length) {
    const groups = {};
    for (const m of mails) (groups[m.artisan || m.fromName || "Autres"] = groups[m.artisan || m.fromName || "Autres"] || []).push(m);
    for (const [who, ms] of Object.entries(groups)) h += `<div class="lothead"><span>${esc(who)}</span><span>${ms.length}</span></div><div class="list">${ms.map(mailRow).join("")}</div>`;
  } else h += `<div class="muted small" style="margin:0 4px">Aucun mail rangé dans ce lot.</div>`;
  return h;
}

// --- formulaire de saisie / modification ---
const FIELD = (label, input, hint = "") => `<div class="field"><label>${esc(label)}</label>${input}${hint ? `<div class="hint">${esc(hint)}</div>` : ""}</div>`;
const inp = (name, v, type = "text", extra = "") => `<input name="${name}" type="${type}" value="${esc(v ?? "")}" ${extra}>`;
function openEdit(id, preset = {}) {
  const d = id ? store.get(id) : { kind: "facture", status: "a_payer", ...preset };
  const s = engine.settings();
  const devisList = L.currentDocs(store.all()).filter((x) => x.kind === "devis" && x.id !== d.id);
  const k = d.kind;
  const statusOpts = (kind) => (kind === "devis" ? ["inconnu", "en_attente", "signe", "refuse"] : ["inconnu", "a_payer", "payee", "reglee_direct"]);
  const body = `<form class="form" id="editForm">
    ${FIELD("Type", `<select name="kind">${Object.entries(L.KINDS).map(([key, v]) => `<option value="${key}" ${key === k ? "selected" : ""}>${v.label}</option>`).join("")}</select>`)}
    ${FIELD("Artisan / fournisseur", inp("supplier", d.supplier, "text", 'autocomplete="off" list="artisansList"'))}
    <datalist id="artisansList">${store.live("artisan").map((a) => `<option value="${esc(a.name)}">`).join("")}</datalist>
    ${FIELD("Titre", inp("title", d.title, "text", 'placeholder="Facture carrelage étage"'))}
    ${FIELD("Lot", `<select name="lot"><option value="">—</option>${s.lots.map((l) => `<option ${l === d.lot ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`)}
    <div class="frow">${FIELD("N° du document", inp("number", d.number))}${FIELD("Date", inp("date", d.date, "date"))}</div>
    <div class="frow3">${FIELD("HT", inp("ht", d.ht, "text", 'inputmode="decimal"'))}${FIELD("TVA", inp("tva", d.tva, "text", 'inputmode="decimal"'))}${FIELD("TTC", inp("ttc", d.ttc, "text", 'inputmode="decimal"'))}</div>
    <div data-k="devis facture commande paiement">${FIELD("Statut", `<select name="status">${[...new Set([...statusOpts("devis"), ...statusOpts("x")])].map((v) => `<option value="${v}" data-for="${statusOpts("devis").includes(v) && v !== "inconnu" ? "devis" : v === "inconnu" ? "all" : "spend"}" ${v === d.status ? "selected" : ""}>${L.STATUS[v].label}</option>`).join("")}</select>`)}</div>
    <div class="frow" data-k="facture commande paiement">${FIELD("À payer avant", inp("dueDate", d.dueDate, "date"))}${FIELD("Payée le", inp("paidDate", d.paidDate, "date"))}</div>
    <div data-k="facture commande paiement">${FIELD("Payée par", inp("paidBy", d.paidBy, "text", 'list="payersList" placeholder="Flo, Elisabeth, espèces…"'))}<datalist id="payersList">${L.payersOf(store.all()).map((x) => `<option value="${esc(x)}">`).join("")}</datalist></div>
    <div data-k="devis">${FIELD("Estimatif (€)", inp("estimate", d.estimate, "text", 'inputmode="decimal"'), "Le montant prévu au départ, pour comparer.")}</div>
    <div data-k="facture">${FIELD("Retenue de garantie (€)", inp("retenue", d.retenue, "text", 'inputmode="decimal"'))}
      ${FIELD("Devis correspondant", `<select name="devisId"><option value="">—</option>${devisList.map((x) => `<option value="${x.id}" ${x.id === d.devisId ? "selected" : ""}>${esc(nameOf(x) + " · " + L.eur(L.ttcOf(x)))}</option>`).join("")}</select>`)}
      <label class="toggle"><input type="checkbox" name="isMoe" ${d.isMoe ? "checked" : ""}> Facture du maître d'œuvre</label></div>
    <div data-k="commande" class="stack">
      <div class="frow">${FIELD("N° de commande", inp("orderNumber", d.orderNumber))}${FIELD("Transporteur", inp("carrier", d.carrier, "text", 'placeholder="Colissimo, UPS…"'))}</div>
      ${FIELD("N° de suivi", inp("trackingNumber", d.trackingNumber, "text", 'autocapitalize="characters"'))}
      <div class="frow">${FIELD("Livraison prévue", inp("expectedDate", d.expectedDate, "date"))}${FIELD("Reçu le", inp("deliveredDate", d.deliveredDate, "date"))}</div>
      <div class="frow">${FIELD("Retour possible (jours)", inp("returnDays", d.returnDays, "number", 'min="0"'))}${FIELD("ou jusqu'au", inp("returnDeadline", d.returnDeadline, "date"))}</div>
      <label class="toggle"><input type="checkbox" name="online" ${d.online ? "checked" : ""}> Acheté en ligne</label>
      <label class="toggle"><input type="checkbox" name="returnNone" ${d.returnNone ? "checked" : ""}> Pas de retour possible</label>
      <label class="toggle"><input type="checkbox" name="returnDone" ${d.returnDone ? "checked" : ""}> Retour déjà fait</label></div>
    ${FIELD("Notes", `<textarea name="notes">${esc(d.notes || "")}</textarea>`)}
    <button class="btn primary" type="submit" style="padding:14px">${ic("check")} Enregistrer</button>
    ${id ? `<button class="btn" type="button" data-a="del" data-id="${id}" style="color:var(--red)">${ic("trash")} Supprimer</button>` : ""}
  </form>`;
  openSheet(id ? "Modifier" : L.KINDS[k]?.label || "Ajouter", body, null, (ov) => {
    const f = $("#editForm", ov);
    const sync = () => {
      const kind = f.kind.value;
      f.querySelectorAll("[data-k]").forEach((el) => { el.style.display = el.dataset.k.split(" ").includes(kind) ? "" : "none"; });
      [...f.status.options].forEach((o) => { o.hidden = !(o.dataset.for === "all" || (kind === "devis" ? o.dataset.for === "devis" : o.dataset.for === "spend")); });
      if (f.status.selectedOptions[0]?.hidden) f.status.value = kind === "devis" ? "inconnu" : "a_payer";
    };
    f.kind.addEventListener("change", sync);
    sync();
    const calc = () => { const ht = L.num(f.ht.value), tva = L.num(f.tva.value); if (!f.ttc.value && ht != null && tva != null) f.ttc.value = String(Math.round((ht + tva) * 100) / 100).replace(".", ","); };
    f.tva.addEventListener("blur", calc);
    if (preset.focus && f[preset.focus]) setTimeout(() => f[preset.focus].focus(), 250);
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f));
      const kind = v.kind;
      const p = {
        kind, supplier: v.supplier.trim(), title: v.title.trim() || v.supplier.trim() || L.KINDS[kind].label, lot: v.lot, lotManual: !!v.lot,
        number: v.number.trim() || null, date: L.validDate(v.date), ht: L.num(v.ht), tva: L.num(v.tva), ttc: L.num(v.ttc), notes: v.notes.trim() || null,
      };
      if (p.ttc == null && p.ht != null) p.ttc = p.ht + (p.tva || 0);
      if (["devis", "facture", "commande", "paiement"].includes(kind)) p.status = v.status;
      if (L.SPEND.includes(kind)) { p.dueDate = L.validDate(v.dueDate); p.paidDate = L.validDate(v.paidDate); p.paidBy = v.paidBy.trim() || null; if (L.isPaid(p) && !p.paidDate) p.paidDate = L.today(); }
      if (kind === "devis") p.estimate = L.num(v.estimate);
      if (kind === "facture") { p.retenue = L.num(v.retenue); p.devisId = v.devisId || null; p.isMoe = !!v.isMoe; }
      if (kind === "commande") {
        Object.assign(p, { orderNumber: v.orderNumber.trim() || null, carrier: v.carrier.trim() || null, trackingNumber: v.trackingNumber.replace(/\s/g, "") || null,
          expectedDate: L.validDate(v.expectedDate), deliveredDate: L.validDate(v.deliveredDate), returnDays: v.returnDays === "" ? null : Number(v.returnDays),
          returnDeadline: L.validDate(v.returnDeadline), online: !!v.online, returnNone: !!v.returnNone, returnDone: !!v.returnDone, returnConfirmed: true, returnDefault: false });
        p.delivery = p.deliveredDate ? "livre" : "a_livrer";
        if (p.online && p.returnDays == null && !p.returnDeadline && !p.returnNone) { p.returnDays = 14; p.returnDefault = true; p.returnConfirmed = false; }
        if (p.trackingUrl === undefined && d.trackingNumber !== p.trackingNumber) p.trackingUrl = null;
      }
      if (id) { await store.put({ id, ...p, analysis: d.analysis === "error" || d.analysis === "waiting" ? "manual" : d.analysis, error: null }); if (p.supplier) engine.upsertArtisan(p.supplier, null, p.lot, p.isMoe); openDoc(id); }
      else { const nid = await engine.addManual(p); openDoc(nid); }
      toast("Enregistré");
    });
  });
}

// --- rendez-vous ---
function openEvent(id) {
  const e = id ? store.get(id) : { date: ui.calSel || L.today() };
  openSheet(id ? "Rendez-vous" : "Nouveau rendez-vous", `<form class="form" id="evForm">${FIELD("Quoi", inp("title", e.title, "text", 'required placeholder="Réunion de chantier"'))}<div class="frow">${FIELD("Date", inp("date", e.date, "date", "required"))}${FIELD("Heure", inp("time", e.time, "time"))}</div>${FIELD("Note", `<textarea name="note">${esc(e.note || "")}</textarea>`)}
    <button class="btn primary" type="submit" style="padding:14px">${ic("check")} Enregistrer</button>${id ? `<button class="btn" type="button" data-a="ics-one" data-id="${id}">${ic("download")} Ajouter à mon calendrier</button><button class="btn" type="button" data-a="del" data-id="${id}" style="color:var(--red)">${ic("trash")} Supprimer</button>` : ""}</form>`, null, (ov) => {
    $("#evForm", ov).addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const v = Object.fromEntries(new FormData(ev.target));
      await store.put({ id: id || store.uid("e"), type: "event", title: v.title.trim(), date: L.validDate(v.date), time: v.time || null, note: v.note.trim() || null, createdAt: e.createdAt || Date.now() });
      closeSheet();
      toast("Rendez-vous enregistré", "calendar-event");
    });
  });
}

// --- ajouter ---
function openAdd() {
  const opt = (a, icon, color, t, s, extra = "") => `<div class="row" data-a="${a}" ${extra}><div class="thumb c-${color}">${ic(icon)}</div><div class="t"><b>${t}</b><span>${s}</span></div>${ic("chevron-right")}</div>`;
  openSheet("Ajouter", `<div class="list">
    ${opt("new", "cash-banknote", "teal", "Paiement fait à l'artisan", "Chèque, virement, espèces réglés en direct", 'data-kind="paiement"')}
    ${opt("new", "truck-delivery", "amber", "Numéro de suivi", "Un colis à surveiller", 'data-kind="commande" data-focus="trackingNumber"')}
    ${opt("new-event", "calendar-plus", "coral", "Rendez-vous", "Réunion, passage d'un artisan")}
    ${opt("new", "receipt", "blue", "Facture", "Saisie à la main", 'data-kind="facture"')}
    ${opt("new", "file-text", "violet", "Devis", "Saisie à la main", 'data-kind="devis"')}
    ${opt("pick-sheet", "file-invoice", "green", "Importer le tableau Excel", "Ton ancien suivi (.xlsx, .csv)")}
  </div>`);
}
function openPaste() {
  openSheet("Coller un texte", `<form class="form" id="pasteForm">${FIELD("Texte d'un mail, d'un SMS, d'une page de commande…", `<textarea name="t" style="min-height:200px" placeholder="Colle ici"></textarea>`)}<button class="btn primary" type="submit" style="padding:14px">${ic("sparkles")} Analyser</button></form>`, null, (ov) => {
    $("#pasteForm", ov).addEventListener("submit", async (e) => {
      e.preventDefault();
      const ok = await engine.addText(e.target.t.value);
      closeSheet();
      toast(ok === false ? "Déjà ajouté" : "Texte ajouté, analyse en cours", ok === false ? "info-circle" : "sparkles");
    });
  });
}

// --- import Excel ---
async function importSheet(file) {
  if (!ai.hasEngine(engine.cfg())) { toast("Branche d'abord ChatGPT dans les réglages", "sparkles"); return openSettings("ai"); }
  openSheet("Import du tableau", `<div class="empty">${ic("loader-2", "spin")}<b>ChatGPT lit ${esc(file.name)}…</b>Ça peut prendre une minute pour un grand tableau.</div>`);
  try {
    const res = await engine.readSheet(file);
    const rows = res.rows || [];
    const lines = rows.map((r, i) => {
      const ex = engine.matchRow(r);
      const k = L.KINDS[r.kind] || L.KINDS.autre;
      return `<label class="row" style="cursor:pointer"><input type="checkbox" name="r${i}" checked style="width:20px;height:20px;accent-color:var(--ink)"><div class="thumb c-${k.color}" style="width:38px;height:38px;font-size:18px;border-radius:12px">${ic(k.icon)}</div><div class="t"><b>${esc(r.supplier || r.title)}</b><span>${esc([k.label, r.lot !== "?" ? r.lot : "", L.STATUS[r.status]?.label].filter(Boolean).join(" · "))}${ex ? " · déjà présent, sera complété" : ""}</span></div><div class="amount" style="font-size:14px">${L.eur(r.amount_ttc ?? r.amount_ht)}</div></label>`;
    }).join("");
    const fund = res.funding || [];
    const lots = res.lots || [];
    openSheet("Import du tableau", `<div class="summary" style="margin-top:0">${ic("sparkles")}<span>${esc(res.remarks || "")}</span></div>
      <form id="sheetForm">
      ${lots.length ? `<label class="toggle" style="margin-top:10px"><input type="checkbox" name="useLots" checked> Utiliser les ${lots.length} lots du tableau</label>` : ""}
      ${res.budget_total || fund.length ? `<label class="toggle"><input type="checkbox" name="useBudget" checked> Reprendre le budget${res.budget_total ? ` (${L.eur(res.budget_total, 1)})` : ""}${fund.length ? ` et le financement : ${fund.map((x) => esc(x.name)).join(", ")}` : ""}</label>` : ""}
      <div class="list" style="margin-top:12px">${lines || empty("file-invoice", "Aucune ligne utile trouvée", "")}</div>
      ${rows.length ? `<button class="btn primary" type="submit" style="padding:14px;width:100%;margin-top:14px">${ic("check")} Importer ${rows.length} lignes</button>` : ""}</form>`, null, (ov) => {
      const f = $("#sheetForm", ov);
      f.addEventListener("change", () => { const n = f.querySelectorAll("input[name^=r]:checked").length; const b = f.querySelector("[type=submit]"); if (b) b.lastChild.textContent = ` Importer ${n} lignes`; });
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        const keep = rows.filter((_, i) => f[`r${i}`]?.checked);
        const r = await engine.commitSheet(keep, { budgetTotal: res.budget_total, funding: fund, lots, useLots: !!f.useLots?.checked, useBudget: !!f.useBudget?.checked });
        closeSheet();
        toast(`${r.created} ajoutées, ${r.updated} complétées`, "file-invoice");
      });
    });
  } catch (e) {
    openSheet("Import du tableau", empty("alert-triangle", "Lecture impossible", e.message === "NO_KEY" ? "Branche ChatGPT dans les réglages." : e.message));
  }
}

// --- réglages ---
function openSettings(sec) {
  const s = engine.settings(), l = store.local(), st = sync.status();
  const gmeta = store.get("gmail-meta");
  const body = `<form class="stack" id="setForm">
    <div class="box"><h4>${ic("home")} Le chantier</h4>
      <div class="frow">${FIELD("Ton prénom", inp("prenom", l.prenom, "text", 'placeholder="Floriane"'))}${FIELD("Maître d'œuvre", inp("moeName", s.moeName))}</div>
      <div class="frow">${FIELD("Budget total (€)", inp("budget", s.budget, "text", 'inputmode="decimal"'))}${FIELD("Réception des travaux", inp("receptionDate", s.receptionDate, "date"))}</div>
      ${FIELD("Financement (une source par ligne : nom ; montant)", `<textarea name="funding" style="min-height:70px" placeholder="Vente du terrain ; 190000">${esc((s.funding || []).map((x) => `${x.name} ; ${x.amount}`).join("\n"))}</textarea>`)}</div>
    <div class="box" id="sec-ai"><h4>${ic("sparkles")} ChatGPT</h4>
      ${FIELD("Clé OpenAI", inp("openaiKey", l.openaiKey, "password", 'autocomplete="off" placeholder="sk-…"'), sync.isOn() && !l.openaiKey ? "Vide : l'app passe par la fonction « analyse » de Supabase." : "Gardée uniquement sur cet appareil.")}
      <div class="frow">${FIELD("Pour les documents", `<select name="model">${ai.MODELS.map((m) => `<option value="${m.id}" ${m.id === (l.model || ai.DEFAULT_MODEL) ? "selected" : ""}>${m.label}</option>`).join("")}</select>`)}${FIELD("Pour trier les mails", `<select name="fastModel">${ai.MODELS.map((m) => `<option value="${m.id}" ${m.id === (l.fastModel || ai.FAST_MODEL) ? "selected" : ""}>${m.label}</option>`).join("")}</select>`)}</div></div>
    <div class="box" id="sec-sync"><h4>${ic("cloud")} Partage entre appareils</h4>
      <div class="small muted">${st.email ? `Connecté : ${esc(st.email)} · ${st.state === "error" ? "erreur : " + esc(st.lastError) : "synchronisé"}` : st.configured ? "Pas encore connecté." : "Pour retrouver les mêmes données sur tous vos appareils."}</div>
      ${FIELD("Adresse du projet Supabase", inp("sbUrl", l.sbUrl, "url", 'placeholder="https://xxxx.supabase.co"'))}
      ${FIELD("Clé publique (anon)", inp("sbKey", l.sbKey, "password", 'autocomplete="off"'))}
      ${l.sbUrl && l.sbKey ? `<button type="button" class="btn" data-a="config-link">${ic("link")} Lien pour un autre appareil</button>` : ""}
      ${st.email ? `<div class="acts"><button type="button" data-a="sync-now">${ic("refresh")} Synchroniser</button><button type="button" data-a="logout">${ic("logout")} Déconnexion</button></div>` :
        `<div class="frow">${FIELD("E-mail", inp("sbEmail", l.sbEmail, "email", 'autocomplete="username"'))}${FIELD("Mot de passe", `<input name="sbPass" type="password" autocomplete="current-password">`)}</div><button type="button" class="btn primary" data-a="login">${ic("lock")} Se connecter</button>`}</div>
    <div class="box" id="sec-gmail"><h4>${ic("mail")} Gmail</h4>
      <div class="small muted">${gmail.connected() ? "Connecté." : gmail.everConnected() ? "Déjà autorisé : « Relever » reconnecte en un geste." : "Lecture seule : l'app ne peut ni envoyer, ni supprimer."}${gmeta?.lastSync ? ` Dernier relevé : ${new Date(gmeta.lastSync).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}.` : ""}</div>
      ${FIELD("ID client Google", inp("gmailClientId", s.gmailClientId, "text", 'autocomplete="off" placeholder="…apps.googleusercontent.com"'), "Voir le guide d'installation (5 étapes).")}
      <div class="frow">${FIELD("Adresse Gmail", inp("gmailEmail", l.gmailEmail, "email"))}${FIELD("Relever depuis le", inp("gmailSince", s.gmailSince || L.addDays(L.today(), -90), "date"))}</div>
      ${FIELD("Filtre Gmail", inp("gmailQuery", s.gmailQuery || engine.DEFAULT_GMAIL_QUERY), "Exclut déjà les promotions et réseaux sociaux.")}
      <div class="acts"><button type="button" data-a="gmail-sync">${ic("refresh")} Relever maintenant</button>${gmail.everConnected() ? `<button type="button" data-a="gmail-off">${ic("logout")} Déconnecter</button>` : ""}</div></div>
    <div class="box"><h4>${ic("hammer")} Lots</h4>${FIELD("Un lot par ligne", `<textarea name="lots" style="min-height:220px">${esc(s.lots.join("\n"))}</textarea>`)}</div>
    <button class="btn primary" type="submit" style="padding:14px">${ic("check")} Enregistrer</button>
    <div class="box"><h4>${ic("folder")} Données</h4>
      <button type="button" class="btn" data-a="setup">${ic("sparkles")} Relancer la mise en route</button>
      <div class="acts"><button type="button" data-a="pick-sheet">${ic("file-invoice")} Importer Excel</button><button type="button" data-a="export">${ic("download")} Sauvegarde</button><button type="button" data-a="import">${ic("upload")} Restaurer</button></div>
      <div class="acts">${hasDemo() ? `<button type="button" data-a="demo-off">${ic("trash")} Retirer l'exemple</button>` : `<button type="button" data-a="demo">${ic("eye")} Charger l'exemple</button>`}<button type="button" class="danger" data-a="reset">${ic("trash")} Tout effacer ici</button></div></div>
  </form>`;
  openSheet("Réglages", body, null, (ov) => {
    if (sec) setTimeout(() => $(`#sec-${sec}`, ov)?.scrollIntoView({ behavior: "smooth", block: "start" }), 200);
    $("#setForm", ov).addEventListener("submit", async (e) => {
      e.preventDefault();
      await saveSettingsForm(e.target);
      closeSheet();
      toast("Réglages enregistrés", "settings");
    });
  });
}
async function saveSettingsForm(f) {
  const v = Object.fromEntries(new FormData(f));
  const prev = store.local();
  store.saveLocal({ prenom: v.prenom.trim(), openaiKey: v.openaiKey.trim(), model: v.model, fastModel: v.fastModel, sbUrl: v.sbUrl.trim(), sbKey: v.sbKey.trim(), gmailEmail: v.gmailEmail.trim(), ...(v.sbEmail ? { sbEmail: v.sbEmail.trim() } : {}) });
  const lots = v.lots.split("\n").map((x) => x.trim()).filter(Boolean);
  const funding = v.funding.split("\n").map((l) => { const [n, a] = l.split(";"); return { name: (n || "").trim(), amount: L.num(a) }; }).filter((x) => x.name && x.amount != null);
  await store.saveShared({ funding, moeName: v.moeName.trim(), budget: L.num(v.budget), receptionDate: L.validDate(v.receptionDate), gmailClientId: v.gmailClientId.trim(), gmailSince: L.validDate(v.gmailSince), gmailQuery: v.gmailQuery.trim(), lots: lots.length ? lots : L.DEFAULT_LOTS });
  if (v.sbUrl.trim() !== (prev.sbUrl || "") || v.sbKey.trim() !== (prev.sbKey || "")) await sync.init(store.local()).catch((e) => toast(e.message, "alert-triangle"));
  if (v.gmailClientId.trim()) gmail.preload(v.gmailClientId.trim());
  if (v.openaiKey.trim() && !prev.openaiKey) { const n = await engine.retryWaiting(); if (n) toast(`${n} document${n > 1 ? "s" : ""} en cours d'analyse`, "sparkles"); }
}

// ---------- actions ----------
async function doGmailSync() {
  const s = engine.settings();
  if (!s.gmailClientId) { toast("Renseigne l'ID client Google", "mail"); return openSettings("gmail"); }
  if (!ai.hasEngine(engine.cfg())) { toast("Branche d'abord ChatGPT", "sparkles"); return openSettings("ai"); }
  try {
    if (!gmail.connected()) {
      if (!gmail.ready()) { await gmail.preload(s.gmailClientId); toast("Google est prêt, touche encore « Relever »", "mail"); return; }
      await gmail.connect(store.local().gmailEmail);
    }
    const r = await engine.syncGmail();
    toast(`${r.scanned} mails lus, ${r.relevant} pour le chantier`, "mail");
  } catch (e) {
    if (e.message === "AUTH") toast("Session Google expirée : touche encore « Relever »", "lock");
    else toast(e.message, "alert-triangle");
  }
}

const actions = {
  tab: (el) => { if (!el.dataset.tab) return; ui.tab = el.dataset.tab; ui.calSel = null; history.replaceState(null, "", "#" + ui.tab); window.scrollTo(0, 0); render(); },
  close: () => closeSheet(),
  open: (el) => openDoc(el.dataset.id),
  "open-mail": (el) => openMail(el.dataset.id),
  mails: () => openMails(),
  lot: (el) => openLot(el.dataset.lot),
  patch: async (el) => {
    const patch = JSON.parse(el.dataset.p);
    const tile = el.closest(".tile");
    if (tile) tile.classList.add("done");
    await store.put({ id: el.dataset.id, ...patch });
  },
  snooze: async (el) => { const d = store.get(el.dataset.id); await store.put({ id: d.id, snooze: { ...(d.snooze || {}), [el.dataset.k]: L.addDays(L.today(), +el.dataset.n) } }); toast("Je te redemande dans quelques jours", "clock"); },
  askok: async (el) => {
    const d = store.get(el.dataset.id);
    const v = L.validDate($(`#ask_${d.id}`)?.value);
    if (!v) return toast("Choisis une date", "calendar");
    await store.put({ id: store.uid("e"), type: "event", title: d.ask.event, date: v, docId: d.id, createdAt: Date.now() });
    await store.put({ id: d.id, ask: { ...d.ask, done: true, value: v } });
    toast("Ajouté à l'agenda", "calendar-event");
  },
  "patch-ask": async (el) => { const d = store.get(el.dataset.id); await store.put({ id: d.id, ask: { ...d.ask, done: true } }); },
  retry: async (el) => { try { await engine.reanalyse(store.get(el.dataset.id)); toast("Nouvelle lecture en cours", "sparkles"); } catch (e) { e.message === "NO_KEY" ? openSettings("ai") : toast(e.message, "alert-triangle"); } },
  edit: (el) => openEdit(el.dataset.id),
  new: (el) => openEdit(null, { kind: el.dataset.kind, status: el.dataset.kind === "paiement" ? "reglee_direct" : el.dataset.kind === "devis" ? "en_attente" : el.dataset.kind === "commande" ? "payee" : "a_payer", focus: el.dataset.focus, date: L.today(), online: el.dataset.kind === "commande" }),
  del: async (el) => {
    const it = store.get(el.dataset.id);
    if (!(await ask(`Supprimer « ${it.title || it.subject || "cet élément"} » ?`))) return;
    await store.remove(it.id);
    closeSheet();
    toast("Supprimé", "trash");
  },
  "make-current": async (el) => { await store.put({ id: el.dataset.id, forcedLatestAt: Date.now() }); toast("Version en cours mise à jour", "refresh"); },
  compare: (el) => openCompare(el.dataset.id),
  "cmp-pick": (el) => { const sh = ui.sheet; sh[el.dataset.side] = el.dataset.id; if (sh.a === sh.b) return; const vs = L.versionsOf(store.get(sh.b), store.all()); const ia = vs.findIndex((v) => v.id === sh.a), ib = vs.findIndex((v) => v.id === sh.b); if (ia > ib) [sh.a, sh.b] = [sh.b, sh.a]; sh.id = sh.b; refreshSheet(); },
  "cmp-run": async (el) => {
    const sh = ui.sheet;
    el.innerHTML = `${ic("loader-2", "spin")} ChatGPT compare…`;
    el.disabled = true;
    try { await engine.compareDocs(store.get(sh.a), store.get(sh.b)); refreshSheet(); }
    catch (e) { toast(e.message === "NO_KEY" ? "Branche ChatGPT dans les réglages" : e.message, "alert-triangle"); refreshSheet(); }
  },
  preview: (el) => { const d = store.get(el.dataset.id); if (d) openPreview(d); },
  "preview-file": (el) => openPreview(store.get(el.dataset.id), el.dataset.f),
  copy: async (el) => { try { await navigator.clipboard.writeText(el.dataset.v); toast("Numéro copié", "copy"); } catch { toast(el.dataset.v, "copy"); } },
  ffact: (el) => { ui.fFact = el.dataset.v; render(); },
  fcolis: (el) => { ui.fColis = el.dataset.v; render(); },
  calnav: (el) => { const [y, m] = ui.cal.split("-").map(Number); const d = new Date(y, m - 1 + Number(el.dataset.v), 1); ui.cal = L.iso(d).slice(0, 7); ui.calSel = null; render(); },
  calday: (el) => { ui.calSel = el.dataset.v || null; render(); },
  event: (el) => openEvent(el.dataset.id),
  "new-event": () => openEvent(null),
  ics: () => {
    const ev = L.computeAgenda(store.all(), engine.settings()).filter((e) => L.daysUntil(e.date) >= 0);
    if (!ev.length) return toast("Rien à venir pour l'instant", "calendar");
    download("chantier.ics", L.toICS(ev), "text/calendar");
  },
  "ics-one": (el) => { const e = store.get(el.dataset.id); download("rendez-vous.ics", L.toICS([e]), "text/calendar"); },
  paste: () => openPaste(),
  add: () => openAdd(),
  "pick-sheet": () => $("#sheetIn").click(),
  settings: (el) => openSettings(el.dataset.sec),
  login: async () => {
    const f = $("#setForm");
    await saveSettingsForm(f);
    try {
      await sync.login(f.sbEmail.value.trim(), f.sbPass.value);
      toast("Connecté, synchronisation…", "cloud");
      await sync.syncNow();
      await engine.retryWaiting();
      openSettings("sync");
    } catch (e) { toast(e.message, "alert-triangle"); }
  },
  logout: async () => { await sync.logout(); openSettings("sync"); },
  "sync-now": async () => { const ok = await sync.syncNow(); toast(ok ? "Synchronisé" : "Synchronisation impossible : " + sync.status().lastError, ok ? "cloud" : "cloud-off"); },
  "gmail-sync": () => doGmailSync(),
  "gmail-off": () => { gmail.disconnect(); toast("Gmail déconnecté", "logout"); openSettings("gmail"); },
  "hide-mail": async (el) => { await store.put({ id: el.dataset.id, relevant: false }); closeSheet(); toast("Mail retiré du chantier", "x"); },
  demo: async () => { await loadDemo(); closeSheet(); toast("Exemple chargé : explore les onglets", "eye"); },
  "demo-off": async () => { await clearDemo(); closeSheet(); toast("Exemple retiré", "trash"); },
  export: () => {
    const data = { app: "tete-libre", version: 1, exportedAt: new Date().toISOString(), items: store.all().map(({ dirty, ...x }) => x) };
    download(`tete-libre-${L.today()}.json`, JSON.stringify(data), "application/json");
  },
  import: () => $("#jsonIn").click(),
  reset: async () => {
    if (!(await ask("Effacer toutes les données de cet appareil ? Ce qui est synchronisé reste sur Supabase.", "Tout effacer"))) return;
    await store.hardClear();
    await store.setMeta("lastPull", null);
    closeSheet();
    toast("Données effacées", "trash");
  },
};

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-a]");
  if (!el) return;
  const fn = actions[el.dataset.a];
  if (!fn) return;
  if (el.tagName !== "A") e.preventDefault();
  fn(el, e);
});
document.addEventListener("change", async (e) => {
  const el = e.target.closest("[data-c]");
  if (!el) return;
  const id = el.dataset.id;
  if (el.dataset.c === "lot" && el.value) { el.closest(".tile")?.classList.add("done"); await store.put({ id, lot: el.value, lotManual: true }); const d = store.get(id); if (d.supplier) engine.upsertArtisan(d.supplier, null, el.value); }
  if (el.dataset.c === "mlot") { el.closest(".tile")?.classList.add("done"); await store.put({ id, lot: el.value, lotManual: true, lotAsked: true }); const m = store.get(id); if (el.value && (m.artisan || m.fromName)) engine.upsertArtisan(m.artisan || m.fromName, m.fromEmail, el.value); }
  if (el.dataset.c === "due" && L.validDate(el.value)) { el.closest(".tile")?.classList.add("done"); await store.put({ id, dueDate: el.value }); }
});

// ---------- dépôt de fichiers ----------
async function handleFiles(files) {
  files = [...files];
  if (!files.length) return;
  toast(`${files.length} fichier${files.length > 1 ? "s" : ""} reçu${files.length > 1 ? "s" : ""}`, "file-upload");
  const r = await engine.ingestFiles(files);
  if (r.dup) toast(`${r.dup} déjà présent${r.dup > 1 ? "s" : ""}, ignoré${r.dup > 1 ? "s" : ""}`, "copy");
  for (const err of r.errs.slice(0, 3)) toast(err, "alert-triangle");
  if (r.added && !ai.hasEngine(engine.cfg())) toast("Rangé en attente : branche ChatGPT pour l'analyse", "sparkles");
  if (r.sheets?.length) importSheet(r.sheets[0]);
  if (ui.tab !== "home") { ui.tab = "home"; render(); }
}
$("#fileIn").addEventListener("change", (e) => { handleFiles(e.target.files); e.target.value = ""; });
$("#dirIn").addEventListener("change", (e) => { handleFiles(e.target.files); e.target.value = ""; });
$("#sheetIn").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) importSheet(f); });
$("#jsonIn").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    let data;
    if (/\.zip$/i.test(f.name)) {
      toast("Lecture du paquet…", "upload");
      const { unzipSync, strFromU8 } = await import("./vendor/fflate.js");
      const files = unzipSync(new Uint8Array(await f.arrayBuffer()));
      if (!files["data.json"]) throw new Error("Paquet incomplet : data.json manquant");
      data = JSON.parse(strFromU8(files["data.json"]));
      if (data.app !== "tete-libre" || !Array.isArray(data.items)) throw new Error("Ce n'est pas un paquet Tête libre");
      let n = 0;
      for (const it of data.items) for (const fm of it.files || []) {
        const key = Object.keys(files).find((k) => k.startsWith("files/" + fm.id));
        if (key) { await store.putBlob(fm.id, new Blob([files[key]], { type: fm.mime || "" })); n++; }
      }
      await store.putMany(data.items);
      closeSheet();
      toast(`${data.items.length} éléments et ${n} fichiers importés`, "upload");
      afterImport();
      return;
    }
    data = JSON.parse(await f.text());
    if (data.app !== "tete-libre" || !Array.isArray(data.items)) throw new Error("Ce n'est pas une sauvegarde Tête libre");
    await store.putMany(data.items);
    closeSheet();
    toast(`${data.items.length} éléments restaurés`, "upload");
    afterImport();
  } catch (err) { toast(err.message, "alert-triangle"); }
});
let dragDepth = 0;
window.addEventListener("dragenter", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { dragDepth++; $("#droplayer").classList.add("on"); } });
window.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $("#droplayer").classList.remove("on"); });
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", async (e) => {
  e.preventDefault();
  dragDepth = 0;
  $("#droplayer").classList.remove("on");
  if (!e.dataTransfer) return;
  const files = await ingest.collectFromDrop(e.dataTransfer);
  handleFiles(files);
});
window.addEventListener("paste", (e) => {
  if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) handleFiles(files);
});

// ---------- mise en route pas à pas ----------
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const KEY_HOWTO = `<div class="howto">
  <div><b class="n">1</b><span>Ouvre <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">platform.openai.com/api-keys</a> et connecte-toi (ou crée un compte).</span></div>
  <div><b class="n">2</b><span>Touche « Create new secret key », puis copie la clé (elle commence par sk-).</span></div>
  <div><b class="n">3</b><span>Dans « Billing », ajoute quelques euros de crédit : chaque document coûte environ 1 centime.</span></div></div>`;

function keyCard() {
  return `<div class="card keycard" style="margin-top:12px"><div class="q">${ic("sparkles")} Branche ChatGPT</div>
    <div class="small muted" style="margin:6px 0 10px">Colle ta clé ici : l'app pourra lire et ranger tes documents toute seule.</div>
    <div class="acts"><input type="password" id="homeKey" placeholder="sk-…" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Clé OpenAI"><button class="primary" data-a="home-key">Valider</button></div>
    <div class="msg" id="homeKeyMsg"></div>
    <details><summary class="small" style="cursor:pointer;font-weight:600">Où trouver ma clé ?</summary>${KEY_HOWTO}</details></div>`;
}

function setupSteps() {
  const l = store.local(), s = engine.settings();
  const steps = ["hello"];
  if (l.sbUrl && l.sbKey) steps.push("sync");
  steps.push("data", "ai");
  if (s.gmailClientId) steps.push("gmail");
  if (isIOS && !standalone()) steps.push("homescreen");
  steps.push("done");
  return steps;
}
function stepDone(step) {
  const l = store.local();
  if ((l.setupSkipped || []).includes(step)) return true;
  if (step === "hello") return !!l.prenom;
  if (step === "sync") return sync.isOn();
  if (step === "data") return L.currentDocs(store.all()).length > 0;
  if (step === "ai") return ai.hasEngine(engine.cfg());
  if (step === "gmail") return gmail.everConnected();
  if (step === "homescreen") return standalone();
  return false;
}
const firstStep = () => setupSteps().find((x) => !stepDone(x)) || "done";

function openSetup(step) {
  const steps = setupSteps();
  if (!step || !steps.includes(step)) step = firstStep();
  const i = steps.indexOf(step);
  const next = steps.slice(i + 1).find((x) => !stepDone(x) || x === "done") || "done";
  const dots = `<div class="sdots" aria-label="Étape ${i + 1} sur ${steps.length}">${steps.map((x, k) => `<i class="${k === i ? "on" : k < i || stepDone(x) ? "ok" : ""}"></i>`).join("")}</div>`;
  const skip = step !== "hello" && step !== "done" ? `<button class="skip" data-a="setup-skip" data-step="${step}" data-next="${next}">Passer cette étape</button>` : "";
  openSheet("Mise en route", `${dots}<div class="step">${setupBody(step, next)}${skip}</div>`, { type: "setup", step, next }, (ov) => {
    const inp = ov.querySelector(".step input");
    if (inp && !touch) setTimeout(() => inp.focus(), 250);
    ov.querySelectorAll(".step input").forEach((x) => x.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); ov.querySelector(".step [data-enter]")?.click(); } }));
  });
}

function setupBody(step, next) {
  const l = store.local(), s = engine.settings();
  const big = (icon, color) => `<div class="big c-${color}">${ic(icon)}</div>`;
  const cont = (label = "Continuer") => `<button class="btn primary wide" data-a="setup-go" data-step="${next}">${esc(label)} ${ic("arrow-right")}</button>`;
  switch (step) {
    case "hello":
      return `${big("sparkles", "violet")}<h4>Bienvenue dans Tête libre</h4>
        <p>Je vais t'aider à tout mettre en place, étape par étape. Tu peux passer ce que tu veux et y revenir dans les réglages.</p>
        <div class="field"><label>Ton prénom</label><input id="setName" value="${esc(l.prenom || "")}" placeholder="Floriane" autocomplete="given-name"></div>
        <button class="btn primary wide" data-a="setup-name" data-enter data-next="${next}">C'est parti ${ic("arrow-right")}</button>`;
    case "sync":
      if (sync.isOn()) return `${big("cloud", "teal")}<h4>Tu es connectée</h4><p>${esc(sync.status().email || "")} : tes données sont les mêmes sur tous tes appareils.</p>${cont()}`;
      return `${big("cloud", "teal")}<h4>Retrouver tes données partout</h4>
        <p>Connecte-toi avec le compte créé pour toi : le chantier sera le même sur ton téléphone et ton ordinateur.</p>
        <div class="field"><label>E-mail</label><input id="setEmail" type="email" value="${esc(l.sbEmail || "")}" autocomplete="username" autocapitalize="off"></div>
        <div class="field"><label>Mot de passe</label><input id="setPass" type="password" autocomplete="current-password"></div>
        <div class="msg" id="setMsg"></div>
        <button class="btn primary wide" data-a="setup-login" data-enter data-next="${next}">${ic("lock")} Se connecter</button>`;
    case "data": {
      const n = L.currentDocs(store.all()).length;
      if (n) return `${big("folder", "blue")}<h4>Ton chantier est là</h4><p>${n} documents sont déjà rangés par lot.</p>${cont()}`;
      return `${big("folder", "blue")}<h4>Ton chantier</h4>
        <p>Si on t'a préparé le fichier « Tete libre - donnees du chantier.zip », charge-le : tous tes devis, factures et paiements arrivent d'un coup.</p>
        <button class="btn primary wide" data-a="setup-pkg" data-next="${next}">${ic("upload")} Charger le fichier du chantier</button>
        <div class="acts" style="width:100%"><button data-a="setup-demo" data-next="${next}">${ic("eye")} Voir un exemple</button><button data-a="setup-go" data-step="${next}">Commencer vide</button></div>`;
    }
    case "ai":
      if (ai.hasEngine(engine.cfg()) && !ui.setupKeyEdit) return `${big("sparkles", "green")}<h4>ChatGPT est branché</h4><p>Il lira tes documents et tes mails pour les ranger.</p>${cont()}`;
      return `${big("sparkles", "amber")}<h4>Brancher ChatGPT</h4>
        <p>C'est lui qui lit tes documents. Il lui faut une clé : un long code qui commence par sk-.</p>
        ${KEY_HOWTO}
        <div class="field"><label>Ta clé</label><input id="setKey" type="password" placeholder="sk-…" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <div class="msg" id="setMsg"></div>
        <button class="btn primary wide" data-a="setup-key" data-enter data-next="${next}">${ic("check")} Vérifier et enregistrer</button>
        ${sync.isOn() ? `<button class="btn wide" data-a="setup-key-server" data-next="${next}">Utiliser la clé enregistrée sur le serveur</button>` : ""}`;
    case "gmail":
      if (gmail.connected()) return `${big("mail", "green")}<h4>Gmail est connecté</h4><p>L'app peut maintenant relever les mails du chantier, les ranger par artisan et les résumer.</p>
        <button class="btn primary wide" data-a="setup-gmail-sync" data-next="${next}">${ic("refresh")} Relever mes mails maintenant</button>${cont("Plus tard")}`;
      return `${big("mail", "blue")}<h4>Connecter ta boîte Gmail</h4>
        <p>L'app lira les mails du chantier, sans pouvoir en envoyer ni en supprimer. Google va te demander ton accord : s'il indique « application non validée », touche « Continuer ».</p>
        <div class="msg" id="setMsg"></div>
        <button class="btn primary wide" data-a="setup-gmail" data-next="${next}">${ic("mail")} Connecter Gmail</button>`;
    case "homescreen":
      return `${big("home", "coral")}<h4>Mettre l'app sur ton écran d'accueil</h4>
        <p>Elle s'ouvrira comme une vraie application, en plein écran.</p>
        <div class="howto">
          <div><b class="n">1</b><span>Touche le bouton Partager ${ic("upload")} en bas de Safari.</span></div>
          <div><b class="n">2</b><span>Fais défiler et choisis « Sur l'écran d'accueil ».</span></div>
          <div><b class="n">3</b><span>Ensuite, ouvre Tête libre depuis sa nouvelle icône.</span></div></div>${cont("C'est fait")}`;
    default: {
      const row = (ok, label, todo) => `<div><b class="n" style="background:var(--${ok ? "green" : "line"})">${ok ? ic("check") : ""}</b><span>${esc(ok ? label : todo)}</span></div>`;
      return `${big("circle-check", "green")}<h4>Tout est prêt${l.prenom ? ", " + esc(l.prenom) : ""}</h4>
        <p>Dépose tes documents dans la boîte : l'app range tout et te pose ses questions en tuiles sur l'accueil.</p>
        <div class="howto">${row(ai.hasEngine(engine.cfg()), "ChatGPT branché", "ChatGPT pas encore branché")}${s.gmailClientId ? row(gmail.everConnected(), "Gmail connecté", "Gmail pas encore connecté") : ""}${l.sbUrl ? row(sync.isOn(), "Données partagées entre appareils", "Partage pas encore activé") : ""}${row(L.currentDocs(store.all()).length > 0, "Chantier chargé", "Chantier vide pour l'instant")}</div>
        <button class="btn primary wide" data-a="setup-finish">${ic("check")} C'est parti</button>`;
    }
  }
}
function setMsg(text, ok) {
  const m = document.getElementById("setMsg") || document.getElementById("homeKeyMsg");
  if (m) { m.textContent = text; m.className = "msg " + (ok ? "ok" : "err"); }
}
function afterImport() {
  if (ui.setupAfterImport) { const n = ui.setupAfterImport; ui.setupAfterImport = null; openSetup(n); }
}
async function checkKey(key, btn) {
  key = (key || "").replace(/\s+/g, "");
  if (!key) { setMsg("Colle d'abord ta clé.", false); return false; }
  if (!/^sk-/.test(key)) { setMsg("Une clé OpenAI commence par sk-. Vérifie que tu as copié toute la clé.", false); return false; }
  const label = btn.innerHTML;
  btn.innerHTML = `${ic("loader-2", "spin")} Vérification…`;
  btn.disabled = true;
  try {
    await ai.testKey({ key });
    store.saveLocal({ openaiKey: key });
    setMsg("Clé valide, ChatGPT est branché.", true);
    engine.retryWaiting().then((n) => { if (n) toast(`${n} document${n > 1 ? "s" : ""} en cours de lecture`, "sparkles"); });
    return true;
  } catch (e) {
    setMsg(e.message === "NO_KEY" ? "Clé manquante." : e.message, false);
    return false;
  } finally { btn.innerHTML = label; btn.disabled = false; }
}
function configLink() {
  const l = store.local();
  const raw = btoa(unescape(encodeURIComponent(JSON.stringify({ u: l.sbUrl, k: l.sbKey })))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${location.origin}${location.pathname}#config=${raw}`;
}
function readConfigLink() {
  const m = /^#config=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (!m) return false;
  try {
    let b = m[1].replace(/-/g, "+").replace(/_/g, "/");
    while (b.length % 4) b += "=";
    const c = JSON.parse(decodeURIComponent(escape(atob(b))));
    if (c.u && c.k && /^https:\/\//.test(c.u)) store.saveLocal({ sbUrl: c.u, sbKey: c.k });
  } catch { /* lien abîmé : ignoré */ }
  history.replaceState(null, "", location.pathname + location.search);
  return true;
}
Object.assign(actions, {
  setup: () => openSetup(null),
  "setup-go": (el) => openSetup(el.dataset.step),
  "setup-skip": (el) => { const l = store.local(); store.saveLocal({ setupSkipped: [...new Set([...(l.setupSkipped || []), el.dataset.step])] }); openSetup(el.dataset.next); },
  "setup-name": (el) => { const v = ($("#setName")?.value || "").trim(); if (v) store.saveLocal({ prenom: v }); else { const l = store.local(); store.saveLocal({ setupSkipped: [...new Set([...(l.setupSkipped || []), "hello"])] }); } openSetup(el.dataset.next); },
  "setup-login": async (el) => {
    const email = ($("#setEmail")?.value || "").trim(), pass = $("#setPass")?.value || "";
    if (!email || !pass) return setMsg("Renseigne ton e-mail et ton mot de passe.", false);
    el.disabled = true;
    try {
      if (!sync.status().configured) await sync.init(store.local());
      await sync.login(email, pass);
      store.saveLocal({ sbEmail: email });
      setMsg("Connectée, récupération de tes données…", true);
      await sync.syncNow();
      engine.retryWaiting();
      openSetup(el.dataset.next);
    } catch (e) { setMsg(e.message, false); } finally { el.disabled = false; }
  },
  "setup-pkg": (el) => { ui.setupAfterImport = el.dataset.next; $("#jsonIn").click(); },
  "setup-demo": async (el) => { await loadDemo(); openSetup(el.dataset.next); },
  "setup-key": async (el) => { ui.setupKeyEdit = false; if (await checkKey($("#setKey")?.value, el)) setTimeout(() => openSetup(el.dataset.next), 700); },
  "setup-key-server": async (el) => {
    el.disabled = true;
    try { await ai.testKey({ key: "" }); setMsg("La clé du serveur fonctionne.", true); setTimeout(() => openSetup(el.dataset.next), 700); }
    catch (e) { setMsg(e.message === "NO_KEY" ? "Pas de clé sur le serveur." : e.message, false); }
    finally { el.disabled = false; }
  },
  "setup-gmail": (el) => {
    if (!gmail.ready()) { gmail.preload(engine.settings().gmailClientId); return setMsg("Google se prépare, touche encore le bouton dans 2 secondes.", false); }
    gmail.connect(store.local().gmailEmail).then(() => openSetup("gmail")).catch((e) => setMsg(e.message, false));
  },
  "setup-gmail-sync": (el) => { doGmailSync(); openSetup(el.dataset.next); },
  "setup-finish": () => { store.saveLocal({ setupDone: true }); closeSheet(); toast("Bonne route sur le chantier", "sparkles"); },
  "home-key": async (el) => { if (await checkKey($("#homeKey")?.value, el)) { toast("ChatGPT est branché", "sparkles"); render(); } },
  "config-link": async () => {
    const link = configLink();
    openSheet("Lien pour un autre appareil", `<div class="stack"><div class="small muted">Ouvre ce lien sur l'autre téléphone ou ordinateur : l'app y sera déjà réglée pour le partage, il ne restera qu'à se connecter. Il ne contient ni mot de passe ni clé ChatGPT.</div>
      <div class="pv"><pre style="word-break:break-all">${esc(link)}</pre></div><button class="btn primary" data-a="copy" data-v="${esc(link)}">${ic("copy")} Copier le lien</button></div>`);
  },
});

// ---------- démarrage ----------
let pushTimer = null;
async function start() {
  await store.open();
  store.onChange(() => {
    render();
    refreshSheet();
    if (sync.isOn() && store.dirtyItems().length) { clearTimeout(pushTimer); pushTimer = setTimeout(() => sync.syncNow(), 2500); }
  });
  sync.onStatus(render);
  engine.onBusy(render);
  engine.onGmail(render);
  const fromLink = readConfigLink();
  try { const r = await fetch("img/icons.json", { cache: "no-cache" }); if (r.ok) setIconSet(await r.json()); } catch { /* pas encore d'icônes */ }
  render();
  try {
    if (await sync.init(store.local())) { await sync.syncNow(); engine.retryWaiting(); }
  } catch (e) { console.warn(e); }
  const cid = engine.settings().gmailClientId;
  if (cid) gmail.preload(cid);
  if (fromLink && !sync.isOn()) openSetup("sync");
  else if (!store.local().setupDone && !ui.sheet) openSetup(null);
  setInterval(() => { if (document.visibilityState === "visible") sync.syncNow(); }, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sync.syncNow(); });
}
start();
