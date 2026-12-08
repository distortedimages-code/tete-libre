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
import { avatar, lotIcon, lotColor, lotVisual, setIconSet, personAvatar } from "./avatar.js";
import { sfx } from "./sound.js";
import * as C from "./coach.js";
import * as audit from "./audit.js";
import * as K from "./checklist.js";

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
// ---------- plier / déplier ----------
const FOLDS_KEY = "tete-libre-folds";
const folds = (() => { try { return JSON.parse(localStorage.getItem(FOLDS_KEY)) || {}; } catch { return {}; } })();
const isOpen = (k, def) => (k && k in folds ? folds[k] : def);
function saveFold(k, o) { if (!k) return; folds[k] = o; try { localStorage.setItem(FOLDS_KEY, JSON.stringify(folds)); } catch { /* ignoré */ } }
const chev = () => `<span class="chev">${ic("chevron-down")}</span>`;
// Section pliable : titre (+ compteur) toujours visible, contenu replié au toucher
function foldSec(k, title, count, body, def = true, extra = "") {
  const o = isOpen(k, def);
  return `<div class="fold ${o ? "open" : ""}" ${k ? `data-fk="${esc(k)}"` : ""}><div class="section fh" data-a="fold" role="button" tabindex="0" aria-expanded="${o}"><h2>${title}</h2>${count != null && count !== "" ? `<span class="count">${count}</span>` : ""}${extra}${chev()}</div><div class="fb">${body}</div></div>`;
}
function syncFoldAll(from) {
  const scope = from?.closest?.(".sb") || $("#view");
  for (const b of scope.querySelectorAll("[data-a=fold-all]")) {
    const items = [...scope.querySelectorAll(b.dataset.scope)].filter((x) => x.classList.contains("fold"));
    const allOpen = items.length && items.every((x) => x.classList.contains("open"));
    b.innerHTML = `${ic(allOpen ? "chevrons-up" : "chevrons-down")}<span>${allOpen ? "Tout fermer" : "Tout ouvrir"}</span>`;
  }
}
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
  $("#toasts").replaceChildren(t);
  setTimeout(() => t.remove(), 2600);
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
  const dc = dailyCheck();
  if (dc) tiles.unshift({ key: "check", kind: "check", d: { id: "chk:" + dc.key, type: "check" }, c: dc });
  const alerts = L.computeAlerts(all, s);
  const docs = L.currentDocs(all);
  const colis = docs.filter((d) => d.kind === "commande" && d.delivery === "a_livrer").length;
  const apayer = docs.filter((d) => L.SPEND.includes(d.kind) && d.status === "a_payer").length;
  const badges = { home: tiles.length + alerts.filter((a) => a.lvl === "red").length, factures: apayer, colis };
  $("#tabs").innerHTML = TABS.map((t) => `<button class="${ui.tab === t.id ? "on" : ""}" data-a="tab" data-tab="${t.id}" aria-label="${t.label}">${ic(t.icon)}<span>${t.label}</span>${badges[t.id] ? `<span class="badge">${badges[t.id]}</span>` : ""}</button>`).join("");
  const views = { home: vHome, devis: vDevis, factures: vFactures, colis: vColis, agenda: vAgenda };
  $("#view").innerHTML = (views[ui.tab] || vHome)({ all, s, tiles, alerts, docs });
  afterRender();
}
document.addEventListener("focusout", () => setTimeout(() => { if (pendingRender) render(); }, 50));

function header(title, sub, me) {
  const st = sync.status();
  const dot = !st.configured ? "" : `<span class="dot ${st.state === "error" ? "err" : st.state === "off" ? "off" : ""}"></span>`;
  const syncIcon = st.state === "syncing" ? ic("loader-2", "spin") : ic(st.configured ? "cloud" : "cloud-off");
  return `<div class="top">${me ? `<button class="me" data-a="who" aria-label="Changer de personne">${me}</button>` : ""}<h1>${esc(title)}${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</h1>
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
  const members = membersList();
  const meIdx = members.indexOf(loc.prenom);
  let h = header(hello, L.longDate(L.today()), loc.prenom ? personAvatar(loc.prenom, meIdx, 44) : null);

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

  if (hasData) h += progressCard() + tipsHTML("home", 1);
  h += `<label class="drop" id="drop" for="fileIn"><div class="big">${ic("file-upload")}</div><b>${touch ? "Ajouter des documents" : "Glisse tes documents ici"}</b><span>Factures, devis, mails, photos, dossiers, tableau Excel</span></label>
    ${touch ? `<label class="cambtn" for="camIn"><span class="ci">${ic("camera")}</span><span><b>Photographier une facture</b><small>Je la range tout de suite chez le bon artisan</small></span></label>` : ""}
    <div class="dropbtns"><label for="fileIn">${ic("photo")} ${touch ? "Photo ou fichier" : "Fichiers"}</label>${touch ? "" : `<label for="dirIn">${ic("folder")} Dossier</label>`}<button data-a="paste">${ic("clipboard-text")} Coller</button><button data-a="add">${ic("plus")} Saisir</button></div>`;

  if (!ai.hasEngine(engine.cfg())) h += keyCard();
  if (s.gmailClientId) {
    const gs = engine.gmailState();
    const meta = store.get("gmail-meta");
    const last = meta?.lastSync ? `relevé ${L.relDays(L.iso(new Date(meta.lastSync)))}` : "jamais relevé";
    const left = gs.running ? 0 : engine.unfinishedGmail().length;
    const line = gs.running ? esc(gs.step) + (gs.total ? ` · ${gs.done}/${gs.total}` : "") + `<br><span class="muted">Garde l'app ouverte, l'écran reste allumé</span>` : gs.error ? esc(gs.error) : left ? `${left} mail${left > 1 ? "s" : ""} à terminer : touche Relever` : last;
    h += `<div class="banner c-${!gs.running && (gs.error || left) ? "amber" : "gray"}" style="cursor:default">${ic("mail")}<div style="flex:1;min-width:0"><b>Gmail</b><br><span class="small">${line}</span></div>
      <button class="btn ${gs.running ? "" : "primary"}" style="flex:none" data-a="gmail-sync">${gs.running ? ic("loader-2", "spin") : ic("refresh")} Relever</button></div>`;
  }

  if (proc.length) {
    h += foldSec("home-proc", "En cours", proc.length, `<div class="proc">` + proc.map((x) => {
      const waiting = x.analysis === "waiting";
      return `<div class="p" data-a="${x.type === "mail" ? "open-mail" : "open"}" data-id="${x.id}">${thumbHTML(x)}<div style="min-width:0"><span><b>${esc(x.title || x.subject || "Document")}</b></span><span class="muted">${waiting ? "en attente de ChatGPT" : x.type === "mail" && x.gmailId && !(x.files || []).length && !gmail.connected() && !engine.gmailState().running ? "à finir : touche Relever" : x.analysis === "error" ? "interrompu, ça reprend" : "lecture…"}</span></div>${waiting ? "" : ic("loader-2", "spin")}</div>`;
    }).join("") + `</div>`, proc.length <= 4);
  }

  if (tiles.length) h += `<div class="section"><h2>À trancher</h2><span class="count">${tiles.length}</span></div>` + deckHTML(tiles);
  else if (hasData) h += `<div class="section"><h2>À trancher</h2></div><div class="card done-card ${ui.celebrate ? "party" : ""}"><div class="big c-green">${ic("circle-check")}</div><b>Tout est tranché</b><span>${esc(FUN_DONE[(new Date().getDate()) % FUN_DONE.length])}</span>${ui.celebrate ? confetti() : ""}</div>`;
  if (alerts.length) h += foldSec("home-alerts", "Alertes", alerts.length, alerts.map(alertHTML).join(""), true);

  const recent = [...docs.filter((d) => d.analysis === "done" || d.analysis === "manual"), ...store.live("mail").filter((m) => m.relevant)]
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 12);
  if (recent.length) {
    h += foldSec("home-recent", "Derniers ajouts", "", `<div class="recent">` + recent.map((x) => {
      const isMail = x.type === "mail";
      const k = isMail ? { color: "gray", icon: "mail" } : kindOf(x);
      const im = !isMail && isImg(x.thumb) ? `<img src="${x.thumb}" alt="">` : (isMail ? x.artisan || x.fromName : x.supplier) ? avatar(isMail ? x.artisan || x.fromName : x.supplier, x.lot, 56) : ic(k.icon);
      return `<div class="rc" data-a="${isMail ? "open-mail" : "open"}" data-id="${x.id}"><div class="im c-${k.color}">${im}</div><div class="l"><b>${esc(isMail ? x.artisan || x.fromName : nameOf(x))}</b><span class="muted">${isMail ? esc(x.summary || x.subject) : L.ttcOf(x) ? L.eur(L.ttcOf(x)) : esc(kindOf(x).label)}</span></div></div>`;
    }).join("") + `</div>`, true);
  }
  h += `<div class="version">${esc(versionLabel())}</div>`;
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
  let h = header("Devis", "par lot, avec artisans et mails") + tipsHTML("devis", 2);
  h += `<div class="grid2"><div class="metric"><div class="mi c-green">${ic("signature")}</div><b>${L.eur(B.signedTotal, 1)}</b><span>signés</span></div><div class="metric"><div class="mi c-amber">${ic("hourglass")}</div><b>${L.eur(B.pendingTotal, 1)}</b><span>en attente</span></div></div>`;
  const mails = store.live("mail").filter((m) => m.relevant);
  const artisans = store.live("artisan");
  const lots = [...s.lots, ""];
  let any = false;
  h += `<div class="section"><h2>Par lot</h2><button class="pill c-gray foldall" data-a="fold-all" data-scope=".lotcard">${ic("chevrons-down")}<span>Tout ouvrir</span></button></div>`;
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
    const fk = "devis-lot:" + (lot || "-");
    const pending = dv.filter((d) => d.status === "en_attente").length;
    const op = isOpen(fk, false);
    h += `<div class="lotcard fold ${op ? "open" : ""}" data-fk="${esc(fk)}"><div class="lothd fh" data-a="fold" role="button" tabindex="0" aria-expanded="${op}"><span class="li c-${col}">${lotVisual(lot)}</span><div class="lt"><b>${esc(lot || "Sans lot")}</b><span>${signedSum ? L.eur(signedSum, 1) + " signés" : "pas de devis signé"}${dv.length ? ` · ${dv.length} devis` : ""}${pending ? ` · ${pending} en attente` : ""}${unseen ? ` · ${unseen} mail${unseen > 1 ? "s" : ""} nouv.` : ""}</span></div><span class="faces">${people.map((n) => avatar(n, lot, 30, false)).join("")}</span>${chev()}</div>`;
    if (lb && (lb.devis || lb.spent)) h += `<div class="lotbar bar"><div class="bl"><span class="muted">Payé ${L.eur(lb.paid, 1)}</span><span class="muted">${paidPct} %</span></div><div class="track"><div class="fill" style="width:${paidPct}%;background:var(--green)"></div></div></div>`;
    h += `<div class="fb">`;
    for (const d of dv) {
      const pr = B.devisProgress[d.id] || { ratio: 0, over: 0 };
      const vs = d.groupId ? L.versionsOf(d, all).length : 1;
      const pct = Math.min(100, Math.round(pr.ratio * 100));
      h += `<div class="dv" data-a="open" data-id="${d.id}"><div class="h">${whoAv(d, 40)}<div class="t"><b>${esc(nameOf(d))}</b><span>${esc(d.title)}${vs > 1 ? ` · ${vs} versions` : ""}</span></div><div class="r" style="text-align:right"><div class="amount">${d.ttc != null || d.ht != null ? L.eur(L.ttcOf(d), 1) : "—"}</div>${statusPill(d)}</div></div>
        ${d.status === "signe" && L.ttcOf(d) ? `<div class="bar prog"><div class="bl"><span class="muted">Facturé ${L.eur(pr.invoiced, 1)}</span><span style="color:var(--${pr.over > 1 ? "red" : "muted"});font-weight:${pr.over > 1 ? 700 : 400}">${pr.over > 1 ? signed(pr.over) : pct + " %"}</span></div><div class="track"><div class="fill" style="width:${pct}%;background:var(--${pr.over > 1 ? "red" : "violet"})"></div></div></div>` : ""}</div>`;
    }
    const nNotes = store.live("note").filter((n) => (n.lot || "") === lot).length;
    h += `<button class="lotmore" data-a="lot" data-lot="${esc(lot)}">${ic("layout-list")}<span>Tout le lot${[other.length ? `${other.length} facture${other.length > 1 ? "s" : ""}` : "", ml.length ? `${ml.length} mail${ml.length > 1 ? "s" : ""}` : "", nNotes ? `${nNotes} photo${nNotes > 1 ? "s" : ""}` : ""].filter(Boolean).map((x) => " · " + x).join("")}</span>${ic("chevron-right")}</button></div></div>`;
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
  let h = header("Factures", "et budget") + tipsHTML("factures", 2);
  const m = (icon, color, v, label) => `<div class="metric"><div class="mi c-${color}">${ic(icon)}</div><b>${L.eur(v, 1)}</b><span>${label}</span></div>`;
  h += `<div class="grid2">${m("circle-check", "green", B.paid, "payé")}${m("clock", "amber", B.toPay + B.unknown, "à payer")}${m("percentage", "gray", B.tva, "dont TVA")}${m("cash", "teal", B.direct, "réglé en direct")}${B.retenue ? m("shield-check", "violet", B.retenue, "retenues de garantie") : ""}${B.budget ? m("wallet", B.margin < 0 ? "red" : "blue", B.budget, B.margin < 0 ? `budget · dépassé de ${L.eur(-B.margin, 1)}` : `budget · marge ${L.eur(B.margin, 1)}`) : ""}</div>`;
  if (B.retenue) h += `<div class="small muted" style="margin:8px 4px 0">Les retenues de garantie se versent aux artisans un an après la réception, si les réserves sont levées.</div>`;
  const list = docs.filter((d) => L.SPEND.includes(d.kind));
  const f = ui.fFact;
  const shown = list.filter((d) => f === "all" || (f === "todo" ? !L.isPaid(d) : L.isPaid(d)))
    .sort((a, b) => (f === "todo" ? (a.dueDate || "9999").localeCompare(b.dueDate || "9999") : (b.date || "").localeCompare(a.date || "")));
  const nTodo = list.filter((d) => !L.isPaid(d)).length;
  h += `<div class="section"><h2>Dépenses</h2></div><div class="seg">${[["todo", `À payer · ${nTodo}`], ["paid", "Payées"], ["all", "Tout"]].map(([k, l]) => `<button class="${f === k ? "on" : ""}" data-a="ffact" data-v="${k}">${l}</button>`).join("")}</div>`;
  const factRow = (d) => {
      const due = d.dueDate && !L.isPaid(d) ? `${L.daysUntil(d.dueDate) < 0 ? "en retard · " : ""}avant le ${L.shortDate(d.dueDate)}` : d.paidDate && L.isPaid(d) ? `payée le ${L.shortDate(d.paidDate)}` : L.shortDate(d.date);
      const chk = d.status === "reglee_direct" ? "check direct" : L.isPaid(d) ? "check on" : "check";
      const next = L.isPaid(d) ? { status: "a_payer" } : { status: "payee", paidDate: L.today() };
      return `<div class="row"><button class="${chk}" ${P(d.id, next)} aria-label="${L.isPaid(d) ? "Marquer à payer" : "Marquer payée"}">${ic("check")}</button><span data-a="open" data-id="${d.id}">${whoAv(d, 36)}</span><div class="t" data-a="open" data-id="${d.id}"><b>${esc(nameOf(d))}</b><span>${esc([f === "todo" ? d.lot : d.title || d.lot, due].filter(Boolean).join(" · "))}</span></div><div class="r" data-a="open" data-id="${d.id}"><div class="amount">${L.eur(L.isPaid(d) ? L.ttcOf(d) : L.netOf(d))}</div>${statusPill(d)}</div></div>`;
  };
  if (shown.length && f !== "todo") {
    const groups = new Map();
    for (const d of shown) { const k = d.lot || ""; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); }
    const order = [...engine.settings().lots, ""];
    const keys = [...groups.keys()].sort((a, b) => (order.indexOf(a) < 0 ? 999 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 999 : order.indexOf(b)));
    h += `<div class="foldbar"><button class="pill c-gray foldall" data-a="fold-all" data-scope=".grp">${ic("chevrons-down")}<span>Tout ouvrir</span></button></div>`;
    for (const k of keys) {
      const g = groups.get(k);
      const fk = `fact-${f}:${k || "-"}`;
      const op = isOpen(fk, false);
      const tot = g.reduce((t, d) => t + L.ttcOf(d), 0);
      const todo = g.filter((d) => !L.isPaid(d)).length;
      h += `<div class="grp fold ${op ? "open" : ""}" data-fk="${esc(fk)}"><div class="grph fh" data-a="fold" role="button" tabindex="0" aria-expanded="${op}"><span class="li c-${lotColor(k || "Divers")}">${lotVisual(k)}</span><div class="lt"><b>${esc(k || "Sans lot")}</b><span>${g.length} ${g.length > 1 ? "dépenses" : "dépense"}${todo ? ` · ${todo} à payer` : ""}</span></div><b class="gamt">${L.eur(tot, 1)}</b>${chev()}</div><div class="fb"><div class="list">${g.map(factRow).join("")}</div></div></div>`;
    }
  } else if (shown.length) {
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
    h += foldSec("fact-payers", "Qui a payé", payers.length, `<div class="card"><div class="bars">` + payers.map(([who, v]) => `<div class="bar"><div class="bl"><span>${esc(who)}</span><span class="muted">${L.eur(v, 1)}</span></div><div class="track"><div class="fill" style="width:${(v / pm) * 100}%;background:var(--teal)"></div></div></div>`).join("") + `</div></div>`);
  }
  if (B.funding) h += `<div class="small muted" style="margin:8px 4px 0">Financement : ${(engine.settings().funding || []).map((x) => `${esc(x.name)} ${L.eur(x.amount, 1)}`).join(" · ")}</div>`;
  if (B.lots.length) {
    const max = Math.max(...B.lots.map((l) => Math.max(l.devis, l.spent)), 1);
    h += foldSec("fact-lots", "Budget par lot", B.lots.length, `<div class="card"><div class="legend-mini"><span><i style="background:var(--violet);opacity:.35"></i>Devis signé</span><span><i style="background:var(--blue)"></i>Dépensé</span><span><i style="background:var(--green)"></i>Payé</span></div><div class="bars">` +
      B.lots.map((l) => `<div class="bar" data-a="lot" data-lot="${esc(l.lot)}" style="cursor:pointer"><div class="bl"><span>${esc(l.lot)}</span><span class="muted">${L.eur(l.paid, 1)} / ${L.eur(Math.max(l.devis, l.spent), 1)}</span></div><div class="track">
        <div class="fill" style="width:${(l.devis / max) * 100}%;background:var(--violet);opacity:.35"></div><div class="fill" style="width:${(l.spent / max) * 100}%;background:var(--blue)"></div><div class="fill" style="width:${(l.paid / max) * 100}%;background:var(--green)"></div></div></div>`).join("") + `</div></div>`);
  }
  return h;
}

// ---------- colis ----------
function vColis({ docs }) {
  let h = header("Colis", "livraisons et retours") + tipsHTML("colis", 2);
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
  const ev = agendaEvents(all, s);
  let h = header("Agenda", "rendez-vous, échéances, livraisons") + tipsHTML("agenda", 2) + todoSection();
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
  const list = (ui.calSel ? ev.filter((e) => e.date === ui.calSel) : ev.filter((e) => L.daysUntil(e.date) >= 0)).filter((e) => e.kind !== "todo").slice(0, 40);
  const late = ui.calSel ? [] : ev.filter((e) => e.kind === "pay" && L.daysUntil(e.date) < 0);
  const evRow = (e) => {
    const d = L.parseISO(e.date);
    const act = e.eventId ? `data-a="event" data-id="${e.eventId}"` : e.docId ? `data-a="open" data-id="${e.docId}"` : "";
    return `<div class="ev" ${act}><div class="date"><b>${d.getDate()}</b><span>${d.toLocaleDateString("fr-FR", { month: "short" })}</span></div><div class="thumb c-${e.color}" style="width:38px;height:38px;font-size:19px;border-radius:12px">${ic(e.icon)}</div><div class="t"><b>${esc(e.title)}</b><span>${esc([e.time, e.sub, L.relDays(e.date)].filter(Boolean).join(" · "))}</span></div></div>`;
  };
  if (late.length) h += foldSec("agenda-late", "En retard", late.length, `<div class="list">${late.map(evRow).join("")}</div>`, true).replace('class="count"', 'class="count" style="background:var(--red)"');
  if (!ui.calSel && list.length) {
    const months = new Map();
    for (const e of list) { const k = e.date.slice(0, 7); if (!months.has(k)) months.set(k, []); months.get(k).push(e); }
    let i = 0;
    for (const [k, es] of months) {
      const label = L.parseISO(k + "-01").toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
      h += foldSec("agenda-m:" + (i === 0 ? "first" : i === 1 ? "second" : "later"), i === 0 ? "À venir · " + label : label.charAt(0).toUpperCase() + label.slice(1), es.length, `<div class="list">${es.map(evRow).join("")}</div>`, i < 1);
      i++;
    }
  } else h += `<div class="section"><h2>${ui.calSel ? esc(L.longDate(ui.calSel)) : "À venir"}</h2>${ui.calSel ? `<button class="pill c-gray" data-a="calday" data-v="">Tout voir</button>` : ""}</div>`;
  if (ui.calSel && list.length) {
    h += `<div class="list">` + list.map((e) => {
      const d = L.parseISO(e.date);
      const act = e.eventId ? `data-a="event" data-id="${e.eventId}"` : e.docId ? `data-a="open" data-id="${e.docId}"` : "";
      return `<div class="ev" ${act}><div class="date"><b>${d.getDate()}</b><span>${d.toLocaleDateString("fr-FR", { month: "short" })}</span></div><div class="thumb c-${e.color}" style="width:38px;height:38px;font-size:19px;border-radius:12px">${ic(e.icon)}</div><div class="t"><b>${esc(e.title)}</b><span>${esc([e.time, e.sub, L.relDays(e.date)].filter(Boolean).join(" · "))}</span></div></div>`;
    }).join("") + `</div>`;
  } else if (!list.length) h += empty("calendar", "Rien de prévu", ui.calSel ? "Aucun évènement ce jour-là." : "Les échéances, livraisons et rendez-vous apparaîtront ici.");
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
  syncFoldAll(ov.querySelector(".sb"));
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
  const builders = { doc: docBody, mail: mailBody, lot: lotBody, compare: compareBody, griefs: griefsBody, point: pointBody, history: historyBody, check: checkHelpBody };
  if (!builders[sh.type]) return;
  const item = sh.id ? store.get(sh.id) : null;
  if (sh.id && (!item || item.deleted)) return closeSheet();
  const sb = sh.el.querySelector(".sb");
  sb.innerHTML = builders[sh.type](sh);
  syncFoldAll(sb.firstElementChild);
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
  if ((d.files || []).length > 1) h += foldSec("doc-files", (d.files.every((f) => /^image\//.test(f.mime)) ? "Pages" : "Fichiers"), d.files.length, `<div class="list">${d.files.map((f, i) => `<div class="row" data-a="preview-file" data-id="${d.id}" data-f="${esc(f.id)}"><div class="thumb c-gray">${isImg(d.thumbs?.[i]) ? `<img src="${d.thumbs[i]}" alt="">` : ic(/pdf/.test(f.mime) ? "file-type-pdf" : "photo")}</div><div class="t"><b>${/^image\//.test(f.mime) ? "Page " + (i + 1) : esc(f.name)}</b><span>${esc(f.name)}</span></div>${ic("eye")}</div>`).join("")}</div>`, d.files.length <= 4);
  if (d.type === "doc" && (d.files || []).length && !d.mailId) h += `<label class="btn wide" for="pageIn" style="margin-top:10px">${ic("camera")} Ajouter une page à ce document</label>`;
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
// Mails regroupés par artisan, chaque groupe se plie
function mailGroups(mails, prefix) {
  const groups = new Map();
  for (const m of mails) { const k = m.artisan || m.fromName || "Autres"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); }
  if (groups.size === 1) return `<div class="list">${mails.map(mailRow).join("")}</div>`;
  return [...groups].map(([who, ms]) => {
    const fk = prefix + ":" + who;
    const nNew = ms.filter((m) => !m.seen).length;
    const op = isOpen(fk, nNew > 0);
    return `<div class="grp fold ${op ? "open" : ""}" data-fk="${esc(fk)}"><div class="grph fh" data-a="fold" role="button" tabindex="0" aria-expanded="${op}">${avatar(who, ms[0].lot, 38)}<div class="lt"><b>${esc(who)}</b><span>${ms.length} mail${ms.length > 1 ? "s" : ""}${nNew ? ` · ${nNew} nouveau${nNew > 1 ? "x" : ""}` : ""}${ms[0].date ? " · " + L.shortDate(ms[0].date.slice(0, 10)) : ""}</span></div>${chev()}</div><div class="fb"><div class="list">${ms.map(mailRow).join("")}</div></div></div>`;
  }).join("");
}
function openMails() {
  const list = store.live("mail").filter((m) => m.relevant).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const body = list.length ? mailGroups(list.slice(0, 300), "mails") : empty("mail", "Aucun mail", engine.settings().gmailClientId ? "Touche « Relever » sur l'accueil." : "Connecte Gmail dans les réglages, ou glisse des mails (.eml).");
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
  if (dv.length) h += foldSec("lot-devis", "Devis", dv.length, `<div class="list">${dv.map(docRow).join("")}</div>`, true);
  if (sp.length) h += foldSec("lot-spend", "Factures et achats", sp.length, `<div class="list">${sp.map(docRow).join("")}</div>`, sp.length <= 6);
  if (ot.length) h += foldSec("lot-other", "Courriers", ot.length, `<div class="list">${ot.map(docRow).join("")}</div>`, false);
  const notes = store.live("note").filter((n) => (n.lot || "") === lot).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  h += foldSec("lot-notes", "Photos et notes", notes.length, `${journalHTML(notes)}
    <button class="btn wide" style="margin-top:10px" data-a="flow" data-kind="note" data-lot="${esc(lot)}">${ic("photo")} Ajouter une photo ou une note</button>`, true);
  if (/ma[iî]tr/i.test(lot)) h += `<button class="btn wide c-red" style="margin-top:10px" data-a="griefs">${ic("alert-triangle")} Ce qui ne va pas avec le maître d'œuvre (${store.live("grief").length})</button>`;
  h += foldSec("lot-mails", "Mails", mails.length, mails.length ? mailGroups(mails, "lotmail:" + (lot || "-")) : `<div class="muted small" style="margin:0 4px">Aucun mail rangé dans ce lot.</div>`, true);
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
    <div data-k="facture commande paiement">${FIELD("Payée par", inp("paidBy", d.paidBy, "text", 'list="payersList" placeholder="${esc(payerChoices().slice(0, 3).join(", "))}…"'))}<datalist id="payersList">${payerChoices().map((x) => `<option value="${esc(x)}">`).join("")}</datalist></div>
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
      if (L.SPEND.includes(kind)) { p.dueDate = L.validDate(v.dueDate); p.paidDate = L.validDate(v.paidDate); p.paidBy = L.canonPayer(v.paidBy.trim(), engine.settings()).name; if (L.isPaid(p) && !p.paidDate) p.paidDate = L.today(); }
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
      if (id) { remember("modification", [id]); await store.put({ id, ...p, analysis: d.analysis === "error" || d.analysis === "waiting" ? "manual" : d.analysis, error: null }); if (p.supplier) engine.upsertArtisan(p.supplier, null, p.lot, p.isMoe); openDoc(id); }
      else { const nid = await engine.addManual(p); rememberNew("ajout", nid); openDoc(nid); }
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
  const t = (a, icon, color, label, extra = "") => `<button class="addtile c-${color}" data-a="${a}" ${extra}><span class="si">${ic(icon)}</span><b>${label}</b></button>`;
  openSheet("Ajouter", `<div class="addgrid">
    ${t("flow", "cash-banknote", "teal", "Payer un artisan", 'data-kind="paiement"')}
    ${t("flow", "photo", "coral", "Photo ou note du chantier", 'data-kind="note"')}
    ${t("flow", "message-circle", "blue", "Une conversation à analyser", 'data-kind="conv"')}
    ${t("flow", "alert-triangle", "red", "Un souci avec le maître d'œuvre", 'data-kind="grief"')}
    ${t("flow", "truck-delivery", "amber", "Un colis à suivre", 'data-kind="colis"')}
    ${t("flow", "calendar-plus", "violet", "Un rendez-vous", 'data-kind="rdv"')}
    ${t("flow", "receipt", "blue", "Une facture", 'data-kind="facture"')}
    ${t("flow", "file-text", "violet", "Un devis", 'data-kind="devis"')}
    ${t("pick-sheet", "file-invoice", "green", "Mon tableau Excel")}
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
        const r = await audit.during("Import du tableau Excel", () => engine.commitSheet(keep, { budgetTotal: res.budget_total, funding: fund, lots, useLots: !!f.useLots?.checked, useBudget: !!f.useBudget?.checked }));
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
  // Blocs repliés, sauf celui demandé ou ceux qui attendent quelque chose
  const need = { chantier: !s.budget, ai: !ai.hasEngine(engine.cfg()), sync: st.configured && !st.email };
  const setOpen = (k) => (sec ? k === sec : !!need[k]);
  const body = `<form class="stack" id="setForm">
    <div class="box fold ${setOpen("chantier") ? "open" : ""}"><h4 class="fh" data-a="fold" role="button" tabindex="0">${ic("home")} <span>Le chantier</span>${chev()}</h4><div class="fb">
      <div class="frow">${FIELD("Ton prénom", inp("prenom", l.prenom, "text", 'placeholder="Floriane"'))}${FIELD("Maître d'œuvre", inp("moeName", s.moeName))}</div>
      <div class="frow">${FIELD("Budget total (€)", inp("budget", s.budget, "text", 'inputmode="decimal"'))}${FIELD("Réception des travaux", inp("receptionDate", s.receptionDate, "date"))}</div>
      ${FIELD("Financement (une source par ligne : nom ; montant)", `<textarea name="funding" style="min-height:70px" placeholder="Vente du terrain ; 190000">${esc((s.funding || []).map((x) => `${x.name} ; ${x.amount}`).join("\n"))}</textarea>`)}</div></div>
    <div class="box fold ${setOpen("ai") ? "open" : ""}" id="sec-ai"><h4 class="fh" data-a="fold" role="button" tabindex="0">${ic("sparkles")} <span>ChatGPT</span>${chev()}</h4><div class="fb">
      ${FIELD("Clé OpenAI", inp("openaiKey", l.openaiKey, "password", 'autocomplete="off" placeholder="sk-…"'), sync.isOn() && !l.openaiKey ? "Vide : l'app passe par la fonction « analyse » de Supabase." : "Gardée uniquement sur cet appareil.")}
      <div class="frow">${FIELD("Pour les documents", `<select name="model">${ai.MODELS.map((m) => `<option value="${m.id}" ${m.id === (l.model || ai.DEFAULT_MODEL) ? "selected" : ""}>${m.label}</option>`).join("")}</select>`)}${FIELD("Pour trier les mails", `<select name="fastModel">${ai.MODELS.map((m) => `<option value="${m.id}" ${m.id === (l.fastModel || ai.FAST_MODEL) ? "selected" : ""}>${m.label}</option>`).join("")}</select>`)}</div></div></div>
    <div class="box fold ${setOpen("sync") ? "open" : ""}" id="sec-sync"><h4 class="fh" data-a="fold" role="button" tabindex="0">${ic("cloud")} <span>Partage entre appareils</span>${chev()}</h4><div class="fb">
      <div class="small muted">${st.email ? `Connecté : ${esc(st.email)} · ${st.state === "error" ? "erreur : " + esc(st.lastError) : "synchronisé"}` : st.configured ? "Pas encore connecté." : "Pour retrouver les mêmes données sur tous vos appareils."}</div>
      ${FIELD("Adresse du projet Supabase", inp("sbUrl", l.sbUrl, "url", 'placeholder="https://xxxx.supabase.co"'))}
      ${FIELD("Clé publique (publishable ou anon)", inp("sbKey", l.sbKey, "password", 'autocomplete="off"'), "Supabase → Settings → API Keys. Jamais la clé secrète.")}
      ${l.sbUrl && l.sbKey ? `<button type="button" class="btn" data-a="config-link">${ic("link")} Lien pour un autre appareil</button>` : ""}
      ${st.email ? `<div class="acts"><button type="button" data-a="sync-now">${ic("refresh")} Synchroniser</button><button type="button" data-a="logout">${ic("logout")} Déconnexion</button></div>` :
        `<div class="frow">${FIELD("E-mail", inp("sbEmail", l.sbEmail, "email", 'autocomplete="username"'))}${FIELD("Mot de passe", `<input name="sbPass" type="password" autocomplete="current-password">`)}</div><button type="button" class="btn primary" data-a="login">${ic("lock")} Se connecter</button>`}</div></div>
    <div class="box fold ${setOpen("gmail") ? "open" : ""}" id="sec-gmail"><h4 class="fh" data-a="fold" role="button" tabindex="0">${ic("mail")} <span>Gmail</span>${chev()}</h4><div class="fb">
      <div class="small muted">${gmail.connected() ? "Connecté." : gmail.everConnected() ? "Déjà autorisé : « Relever » reconnecte en un geste." : "Lecture seule : l'app ne peut ni envoyer, ni supprimer."}${gmeta?.lastSync ? ` Dernier relevé : ${new Date(gmeta.lastSync).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}.` : ""}</div>
      ${FIELD("ID client Google", inp("gmailClientId", s.gmailClientId, "text", 'autocomplete="off" placeholder="…apps.googleusercontent.com"'), "Voir le guide d'installation (5 étapes).")}
      <div class="frow">${FIELD("Adresse Gmail", inp("gmailEmail", l.gmailEmail, "email"))}${FIELD("Relever depuis le", inp("gmailSince", s.gmailSince || L.addDays(L.today(), -90), "date"))}</div>
      ${FIELD("Filtre Gmail", inp("gmailQuery", s.gmailQuery || engine.DEFAULT_GMAIL_QUERY), "Exclut déjà les promotions et réseaux sociaux.")}
      <div class="acts"><button type="button" data-a="gmail-sync">${ic("refresh")} Relever maintenant</button>${gmail.everConnected() ? `<button type="button" data-a="gmail-off">${ic("logout")} Déconnecter</button>` : ""}</div></div></div>
    <div class="box fold ${setOpen("foyer") ? "open" : ""}"><h4 class="fh" data-a="fold" role="button" tabindex="0">${ic("user")} <span>Le foyer</span>${chev()}</h4><div class="fb">${FIELD("Les personnes (une par ligne)", `<textarea name="members" style="min-height:70px">${esc(membersList().join("\n"))}</textarea>`)}${FIELD("Qui paie", `<textarea name="payers" style="min-height:90px">${esc(typeof s.payers === "string" ? s.payers : L.DEFAULT_PAYERS)}</textarea>`, "Un par ligne. Après « : », les autres noms déjà utilisés pour la même personne, séparés par des virgules.")}
      <label class="toggle"><input type="checkbox" name="sound" ${l.sound === false ? "" : "checked"}> Petits sons de l'interface</label></div></div>
    <div class="box fold ${setOpen("lots") ? "open" : ""}"><h4 class="fh" data-a="fold" role="button" tabindex="0">${ic("hammer")} <span>Lots</span>${chev()}</h4><div class="fb">${FIELD("Un lot par ligne", `<textarea name="lots" style="min-height:220px">${esc(s.lots.join("\n"))}</textarea>`)}</div></div>
    <button class="btn primary" type="submit" style="padding:14px">${ic("check")} Enregistrer</button>
    <div class="box fold ${setOpen("data") ? "open" : ""}"><h4 class="fh" data-a="fold" role="button" tabindex="0">${ic("folder")} <span>Données</span>${chev()}</h4><div class="fb">
      <button type="button" class="btn" data-a="setup">${ic("sparkles")} Relancer la mise en route</button>
      <button type="button" class="btn" data-a="tour">${ic("presentation")} Revoir la présentation</button>
      <div class="acts"><button type="button" data-a="pick-sheet">${ic("file-invoice")} Importer Excel</button><button type="button" data-a="export">${ic("download")} Sauvegarde</button><button type="button" data-a="import">${ic("upload")} Restaurer</button></div>
      <div class="acts">${hasDemo() ? `<button type="button" data-a="demo-off">${ic("trash")} Retirer l'exemple</button>` : `<button type="button" data-a="demo">${ic("eye")} Charger l'exemple</button>`}<button type="button" class="danger" data-a="reset">${ic("trash")} Tout effacer ici</button></div></div></div>
    <div class="box fold ${setOpen("history") ? "open" : ""}"><h4 class="fh" data-a="fold" role="button" tabindex="0">${ic("history")} <span>Historique d'activité</span>${chev()}</h4><div class="fb">
      <div class="small muted">Qui a changé quoi, et quand. ${sync.isOn() ? "Partagé entre vos appareils." : "Sans partage entre appareils, il ne montre que cet appareil."}</div>
      ${historyRows(logList().slice(0, 4), { compact: true }) || `<div class="small muted">Rien pour l'instant.</div>`}
      <button type="button" class="btn" data-a="history">${ic("history")} Voir tout l'historique</button></div></div>
    <div class="version">${esc(versionLabel())}</div>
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
  store.saveLocal({ sound: !!v.sound, prenom: v.prenom.trim(), openaiKey: v.openaiKey.trim(), model: v.model, fastModel: v.fastModel, sbUrl: v.sbUrl.trim(), sbKey: v.sbKey.trim(), gmailEmail: v.gmailEmail.trim(), ...(v.sbEmail ? { sbEmail: v.sbEmail.trim() } : {}) });
  const lots = v.lots.split("\n").map((x) => x.trim()).filter(Boolean);
  const funding = v.funding.split("\n").map((l) => { const [n, a] = l.split(";"); return { name: (n || "").trim(), amount: L.num(a) }; }).filter((x) => x.name && x.amount != null);
  const members = v.members.split("\n").map((x) => x.trim()).filter(Boolean);
  await store.saveShared({ members: members.length ? members : DEFAULT_MEMBERS, payers: (v.payers || "").trim() || L.DEFAULT_PAYERS, funding, moeName: v.moeName.trim(), budget: L.num(v.budget), receptionDate: L.validDate(v.receptionDate), gmailClientId: v.gmailClientId.replace(/\s+/g, ""), gmailSince: L.validDate(v.gmailSince), gmailQuery: v.gmailQuery.trim(), lots: lots.length ? lots : L.DEFAULT_LOTS });
  if (v.sbUrl.trim() !== (prev.sbUrl || "") || v.sbKey.trim() !== (prev.sbKey || "")) await sync.init(store.local()).catch((e) => toast(e.message, "alert-triangle"));
  const gid = v.gmailClientId.replace(/\s+/g, "");
  if (gid && !/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(gid)) toast(/^GOCSPX/i.test(gid) ? "Ça, c'est le code secret : il faut l'ID client (…apps.googleusercontent.com)" : "ID client Google incomplet : il doit finir par .apps.googleusercontent.com", "alert-triangle");
  if (gid) gmail.preload(gid);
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
  "pile-rm": (el) => { ui.pile.splice(Number(el.dataset.i), 1); if (!ui.pile.length) return closeSheet(); openPile(); },
  "pile-go": () => { const f = ui.pile; ui.pile = []; sendPhotos(f, "groups", [f]); },
  "pile-split": () => { const f = ui.pile; ui.pile = []; sendPhotos(f, "groups", f.map((x) => [x])); },
  "pg-mode": (el) => { ui.pg.mode = el.dataset.v; ui.sheet.el.querySelector(".sb").innerHTML = photoGroupBody(); },
  "pg-link": (el) => { const i = Number(el.dataset.i); ui.pg.links[i] = !ui.pg.links[i]; ui.sheet.el.querySelector(".sb").innerHTML = photoGroupBody(); },
  "pg-go": () => { const { files, mode } = ui.pg; mode === "auto" ? sendPhotos(files, "auto") : sendPhotos(files, "groups", pgGroups()); },
  point: () => openPoint(),
  "check-help": (el) => openCheckHelp(el.dataset.k),
  "check-set": async (el) => { await answerCheck(el.dataset.k, el.dataset.v); },
  "check-ai": async (el) => { el.disabled = true; el.innerHTML = `${ic("loader-2", "spin")} ChatGPT revoit la liste…`; await runChecklistAI(false); if (ui.sheet?.type === "point") refreshSheet(); },
  history: () => openHistory(),
  "hist-who": (el) => { ui.histWho = el.dataset.v; refreshSheet(); },
  "tip-off": (el) => { tipsOff[el.dataset.k] = Date.now(); try { localStorage.setItem(TIPS_KEY, JSON.stringify(tipsOff)); } catch { /* ignoré */ } sfx("swish"); const c = el.closest(".tip"); c.classList.add("gone"); setTimeout(() => (ui.sheet?.type === "point" ? refreshSheet() : render()), 220); },
  "tip-go": (el) => { const g = JSON.parse(el.dataset.spec); closeSheet(); if (g.tab) { ui.tab = g.tab; render(); window.scrollTo(0, 0); } else if (g.a === "settings") openSettings(g.sec); else if (g.a === "griefs") openGriefs(); },
  "todo-from": (el) => addTodo(JSON.parse(el.dataset.spec)),
  "todo-all": async () => { const res = store.get("coach")?.result; for (const t of res?.todos || []) if (!store.live("todo").some((x) => L.norm(x.title) === L.norm(t.title))) await addTodo({ ...t, source: "chatgpt" }); },
  "todo-add": () => { const t = $("#todoTitle"), d = $("#todoDate"); if (!t.value.trim()) return t.focus(); addTodo({ title: t.value, date: d.value, source: "main" }); },
  "todo-del": async (el) => { remember("suppression", [el.dataset.id]); await store.remove(el.dataset.id); sfx("no"); toast("Retiré de la liste", "trash"); },
  "todo-done": async (el) => {
    const t = store.get(el.dataset.id);
    remember("à faire", [t.id, ...(t.checkKey ? ["chk:" + t.checkKey] : [])]);
    await store.put({ id: t.id, done: !t.done, doneAt: t.done ? null : Date.now() });
    if (t.checkKey) await store.put({ id: "chk:" + t.checkKey, type: "check", key: t.checkKey, status: t.done ? "a_faire" : "fait", at: Date.now(), by: me(), title: t.title });
    sfx(t.done ? "back" : "yes");
  },
  "todo-ics": () => {
    const open = store.live("todo").filter((t) => !t.done);
    if (!open.length) return toast("Rien à faire", "checkbox");
    const tomorrow = L.addDays(L.today(), 1);
    const ev = open.map((t) => ({ date: t.date && L.daysUntil(t.date) >= 0 ? t.date : tomorrow, time: t.time || "09:00", title: "À faire : " + t.title, todoId: t.id, alarm: "PT0M" }));
    download("a-faire.ics", L.toICS(ev), "text/calendar");
    toast(`${ev.length} rappel${ev.length > 1 ? "s" : ""} : ouvre le fichier pour les ajouter`, "device-mobile");
  },
  "msg-open": (el) => openMsg(JSON.parse(el.dataset.spec)),
  "msg-copy": async () => { const m = msgVal(); try { await navigator.clipboard.writeText(m.body); toast("Message copié", "copy"); } catch { toast("Copie impossible ici", "alert-triangle"); } },
  "msg-mail": () => { const m = msgVal(); location.href = `mailto:${encodeURIComponent(m.to)}?subject=${encodeURIComponent(m.sub)}&body=${encodeURIComponent(m.body)}`; },
  "msg-sms": () => { const m = msgVal(); location.href = `sms:&body=${encodeURIComponent(m.body)}`; },
  "coach-run": async (el) => {
    if (!ai.hasEngine(engine.cfg())) { toast("Branche d'abord ChatGPT", "sparkles"); return openSetup("ai"); }
    el.disabled = true; el.innerHTML = `${ic("loader-2", "spin")} ChatGPT fait le point…`;
    try { await engine.runCoach(me()); sfx("done"); toast("Le point est fait", "sparkles"); }
    catch (e) { sfx("error"); toast(e.message === "NO_KEY" ? "Branche d'abord ChatGPT" : e.message, "alert-triangle"); }
    if (ui.sheet?.type === "point") refreshSheet(); else el.disabled = false;
  },
  fold: (el) => {
    const f = el.closest(".fold");
    if (!f) return;
    const o = f.classList.toggle("open");
    el.setAttribute("aria-expanded", o);
    saveFold(f.dataset.fk, o);
    syncFoldAll(f);
  },
  "fold-all": (el) => {
    const root = el.closest(".sb") || $("#view");
    const items = [...root.querySelectorAll(el.dataset.scope)].filter((x) => x.classList.contains("fold"));
    const open = items.some((x) => !x.classList.contains("open"));
    for (const x of items) { x.classList.toggle("open", open); x.querySelector(".fh")?.setAttribute("aria-expanded", open); saveFold(x.dataset.fk, open); }
    syncFoldAll(el);
  },
  patch: async (el) => {
    const patch = JSON.parse(el.dataset.p);
    const tile = el.closest(".tile");
    if (tile) tile.classList.add("done");
    remember((el.textContent || "modification").trim().slice(0, 28), [el.dataset.id]);
    sfx(patch.status === "payee" || patch.status === "reglee_direct" ? "cash" : patch.status === "refuse" ? "no" : "yes");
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
    remember("suppression", [it.id]);
    sfx("no");
    await store.remove(it.id);
    closeSheet();
    toast("Supprimé", "trash");
  },
  "make-current": async (el) => { remember("version en cours", [el.dataset.id]); await store.put({ id: el.dataset.id, forcedLatestAt: Date.now() }); toast("Version en cours mise à jour", "refresh"); },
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
    const ev = agendaEvents(store.all(), engine.settings()).filter((e) => L.daysUntil(e.date) >= 0 && e.kind !== "todo");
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
  "hide-mail": async (el) => { remember("mail retiré", [el.dataset.id]); await store.put({ id: el.dataset.id, relevant: false }); closeSheet(); toast("Mail retiré du chantier", "x"); },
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
// documents déposés à suivre : on annonce où ils ont été rangés
const watched = new Set();
window.addEventListener("tl:filed", (e) => {
  const { ph, ids } = e.detail;
  if (!watched.has(ph)) return;
  watched.delete(ph);
  const d = ids.map((id) => store.get(id)).find((x) => x && !x.deleted);
  if (!d) return toast("Lu, mais rien de chiffré trouvé", "info-circle");
  const doubts = (d.doubts || []).filter((x) => !x.done).length;
  const where = [d.supplier || kindOf(d).label, d.lot || "secteur à choisir", L.ttcOf(d) ? L.eur(L.ttcOf(d)) : ""].filter(Boolean).join(" · ");
  sfx(doubts ? "pop" : "yes");
  toast(doubts ? `${where} · ${doubts} question${doubts > 1 ? "s" : ""}` : `Rangée : ${where}`, doubts ? "help-circle" : "circle-check");
});
const isPhoto = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name);
async function handleFiles(files, { camera = false, grouped = false } = {}) {
  files = [...files];
  if (!files.length) return;
  if (camera && !grouped) return addToPile(files);
  const photos = files.filter(isPhoto);
  if (!grouped && photos.length > 1) {
    const rest = files.filter((f) => !isPhoto(f));
    if (rest.length) handleFiles(rest, { grouped: true });
    return openPhotoGroup(photos);
  }
  toast(camera ? "Je lis la photo…" : `${files.length} fichier${files.length > 1 ? "s" : ""} reçu${files.length > 1 ? "s" : ""}`, camera ? "camera" : "file-upload");
  const r = await engine.ingestFiles(files);
  for (const id of r.ids || []) watched.add(id);
  if (r.dup) toast(`${r.dup} déjà présent${r.dup > 1 ? "s" : ""}, ignoré${r.dup > 1 ? "s" : ""}`, "copy");
  for (const err of r.errs.slice(0, 3)) toast(err, "alert-triangle");
  if (r.added && !ai.hasEngine(engine.cfg())) toast("Rangé en attente : branche ChatGPT pour l'analyse", "sparkles");
  if (r.sheets?.length) importSheet(r.sheets[0]);
  if (ui.tab !== "home") { ui.tab = "home"; render(); }
}
$("#fileIn").addEventListener("change", (e) => { handleFiles(e.target.files); e.target.value = ""; });
$("#camIn").addEventListener("change", (e) => { handleFiles(e.target.files, { camera: true }); e.target.value = ""; });
$("#pageIn").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  const id = ui.sheet?.id;
  if (!f || !id) return;
  if (!ai.hasEngine(engine.cfg())) return toast("Branche d'abord ChatGPT", "sparkles");
  remember("page ajoutée", [id]);
  toast("Page ajoutée, je relis le document…", "camera");
  try { watched.add(id); await engine.addPage(id, f); } catch (err) { toast(err.message, "alert-triangle"); }
});

// ---------- photos : pages d'un même document ----------
ui.pile = [];
function addToPile(files) {
  ui.pile.push(...files);
  sfx("pop");
  openPile();
}
function pileBody() {
  const n = ui.pile.length;
  return `<div class="pg-intro">${n === 1 ? "Ce document a d'autres pages ?" : `${n} pages pour ce document. D'autres\u00a0?`}</div>
    <div class="pgstrip">${ui.pile.map((f, i) => `<div class="pgph"><img src="${objUrl(f)}" alt=""><b>${i + 1}</b><button data-a="pile-rm" data-i="${i}" aria-label="Retirer">${ic("x")}</button></div>`).join("")}
      <label class="pgph pgadd" for="camIn">${ic("camera")}<span>Page suivante</span></label></div>
    <button class="btn primary wide big" data-a="pile-go">${ic("check")} C'est tout, range ${n > 1 ? `ce document de ${n} pages` : "ce document"}</button>
    ${n > 1 ? `<button class="btn wide" style="margin-top:8px" data-a="pile-split">${ic("files")} Non, ce sont ${n} documents différents</button>` : ""}`;
}
function openPile() {
  if (ui.sheet?.type === "pile" && ui.sheet.el?.isConnected) { ui.sheet.el.querySelector(".sb").innerHTML = pileBody(); return; }
  openSheet("Photo d'un document", pileBody(), { type: "pile" });
}
const urls = new WeakMap();
function objUrl(f) { if (!urls.has(f)) urls.set(f, URL.createObjectURL(f)); return urls.get(f); }
async function sendPhotos(files, mode, groups) {
  closeSheet();
  toast(files.length > 1 ? "Je lis les photos…" : "Je lis la photo…", "camera");
  const r = await engine.ingestPhotos(files, { mode, groups });
  for (const id of r.ids || []) watched.add(id);
  if (r.dup) toast(`${r.dup} déjà présente${r.dup > 1 ? "s" : ""}, ignorée${r.dup > 1 ? "s" : ""}`, "copy");
  for (const err of r.errs.slice(0, 2)) toast(err, "alert-triangle");
  if (r.added && !ai.hasEngine(engine.cfg())) toast("Rangé en attente : branche ChatGPT pour l'analyse", "sparkles");
  for (const id of r.ids || []) rememberNew("photos", id);
  if (ui.tab !== "home") { ui.tab = "home"; render(); }
}
// plusieurs photos choisies d'un coup : proposer de les lier
function openPhotoGroup(files) {
  ui.pg = { files, mode: "auto", links: files.map(() => false).slice(1) };
  openSheet(`${files.length} photos`, photoGroupBody(), { type: "pgroup" });
}
function pgGroups() {
  const { files, mode, links } = ui.pg;
  if (mode === "one") return [files];
  if (mode === "each") return files.map((f) => [f]);
  const out = [[files[0]]];
  for (let i = 1; i < files.length; i++) links[i - 1] ? out.at(-1).push(files[i]) : out.push([files[i]]);
  return out;
}
function photoGroupBody() {
  const { files, mode, links } = ui.pg;
  const M = [["auto", "sparkles", "ChatGPT regroupe"], ["one", "file", "Un seul document"], ["each", "files", "Une photo = un doc"], ["pick", "link", "Je choisis"]];
  const help = { auto: "ChatGPT repère les pages qui vont ensemble (une facture sur 2 photos…) et en fait un seul document.", one: `Les ${files.length} photos sont les pages d'un même document.`, each: "Chaque photo est un document à part.", pick: "Touche les maillons entre les photos pour les lier ou les séparer." }[mode];
  const n = mode === "auto" ? null : pgGroups().length;
  let strip = "";
  files.forEach((f, i) => {
    strip += `<div class="pgph"><img src="${objUrl(f)}" alt=""><b>${i + 1}</b></div>`;
    if (i < files.length - 1 && mode === "pick") strip += `<button class="pglink ${links[i] ? "on" : ""}" data-a="pg-link" data-i="${i}" aria-label="${links[i] ? "Séparer" : "Lier"}">${ic(links[i] ? "link" : "unlink")}</button>`;
  });
  return `<div class="pick2 pgmodes">${M.map(([k, icon, label]) => `<button class="pk ${mode === k ? "on" : ""}" data-a="pg-mode" data-v="${k}"><span class="pki c-${mode === k ? "violet" : "gray"}">${ic(icon)}</span><span>${label}</span></button>`).join("")}</div>
    <div class="small muted" style="margin:10px 4px">${help}</div>
    <div class="pgstrip ${mode === "pick" ? "picking" : ""}">${strip}</div>
    <button class="btn primary wide big" data-a="pg-go">${ic("check")} Ranger${n ? ` · ${n} document${n > 1 ? "s" : ""}` : ""}</button>`;
}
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
      await audit.during(`Import du fichier du chantier · ${data.items.length} éléments`, () => store.putMany(data.items));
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

// ---------- foyer, petites touches ----------
const DEFAULT_MEMBERS = ["Floriane", "Yoann"];
const membersList = () => { const m = engine.settings().members; return Array.isArray(m) && m.length ? m : DEFAULT_MEMBERS; };
// payeurs proposés : ceux des réglages d'abord, puis les autres déjà vus (noms ramenés à leur forme simple)
const payerChoices = () => [...new Set([...L.payerGroups(engine.settings()).map((g) => g.name), ...L.payersOf(store.all(), engine.settings())])].filter((x) => !x.includes(" + "));
// remet au propre les payeurs déjà saisis (« Flo » → Floriane, « Elisabeth C/C » → Parents + virement)
async function tidyPayers() {
  const s = engine.settings();
  const fix = [];
  for (const d of store.all()) {
    if (d.type !== "doc" || d.deleted || !d.paidBy) continue;
    const c = L.canonPayer(d.paidBy, s);
    if (c.name && (c.name !== d.paidBy || (c.how && !d.paidHow))) fix.push({ id: d.id, paidBy: c.name, ...(c.how && !d.paidHow ? { paidHow: c.how } : {}) });
  }
  if (fix.length) await audit.during("Noms des payeurs remis au propre", () => store.putMany(fix));
  return fix.length;
}
const ICON_APP = () => `<img src="img/app.webp" alt="" style="width:100%;height:100%;border-radius:22px;object-fit:cover" onerror="this.replaceWith(document.createTextNode(''))">`;
const FUN_DONE = ["Tête libre, mission accomplie.", "Plus rien sur la pile. Café ?", "Le chantier peut attendre, toi tu souffles.", "Rien à trancher : c'est rare, savoure.", "Tout est rangé, même les miettes."];
const FUN_SWIPE = ["Et hop, un de moins !", "Rangé.", "Tu gères.", "Chantier sous contrôle.", "Un pas de plus vers la crémaillère.", "Hop, classé."];
const confetti = () => `<div class="confetti">${Array.from({ length: 28 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${(i % 7) * 0.08}s;--c:var(--${["green", "amber", "coral", "violet", "blue", "teal"][i % 6]})"></i>`).join("")}</div>`;

// ---------- annuler ----------
const undoStack = [];
function remember(label, ids) {
  const snap = ids.map((id) => { const it = store.get(id); return it ? JSON.parse(JSON.stringify(it)) : { id, __new: true }; });
  undoStack.push({ label, snap });
  if (undoStack.length > 40) undoStack.shift();
  showUndo();
}
function rememberNew(label, id) { undoStack.push({ label, snap: [{ id, __new: true }] }); showUndo(); }
let undoTimer = null;
function showUndo() {
  const u = undoStack.at(-1);
  const el = $("#undo");
  if (!u) { el.hidden = true; return; }
  el.innerHTML = `${ic("arrow-back-up")}<span>Annuler</span>`;
  el.title = "Annuler : " + u.label;
  el.hidden = false;
  el.classList.remove("pulse"); void el.offsetWidth; el.classList.add("pulse");
}
async function undo() {
  const u = undoStack.pop();
  if (!u) return;
  await audit.during(`Annulé : ${u.label}`, async () => {
    for (const s0 of u.snap) {
      if (s0.__new) { if (store.get(s0.id)) await store.put({ id: s0.id, deleted: true }); }
      else { const { dirty, updatedAt, ...rest } = s0; await store.replace(rest); }
    }
  });
  ui.deckSkip.clear();
  sfx("back");
  toast(`Annulé : ${u.label}`, "arrow-back-up");
  showUndo();
}

// ---------- cartes à faire glisser ----------
ui.deckSkip = new Set();
const tileKey = (t) => `${t.kind}:${t.d.id}`;
function deckSpec(t) {
  const d = t.d, today = L.today();
  const S = (p, snd) => ({ p, s: snd });
  switch (t.kind) {
    case "paid": return { q: "Payée ?", yes: ["Payée", S({ status: "payee", paidDate: today }, "cash")], no: ["À payer", S({ status: "a_payer" })],
      extra: d.kind === "facture" ? [["reglee_direct", "cash", "Payée en direct", S({ status: "reglee_direct", paidDate: today }, "cash"), 1]] : [] };
    case "signed": return { q: "Devis signé ?", yes: ["Signé", S({ status: "signe" })], no: ["En attente", S({ status: "en_attente" })], extra: [["refuse", "x", "Refusé", S({ status: "refuse" }), -1]] };
    case "deliv": return { q: "Colis reçu ?", yes: ["Reçu", S({ delivery: "livre", deliveredDate: today })], no: ["Pas encore", { a: "snooze", k: "deliv", n: 3 }] };
    case "ret": return { q: "Retour possible 14 jours après réception ?", sub: "Délai légal pour un achat en ligne, rien d'autre n'était indiqué.", yes: ["Oui", S({ returnConfirmed: true })], no: ["Pas de retour", S({ returnNone: true, returnConfirmed: true })], extra: [["neutral", "pencil", "Autre délai", { a: "edit" }, 1]] };
    case "moe": return { q: `Elle tient compte des ${L.eur(t.sum)} réglés en direct ?`, yes: ["Oui", S({ moeChecked: true })], no: ["Non", S({ moeChecked: true, moeConflict: true })], extra: [["neutral", "minus", "Pas concerné", S({ moeChecked: true }), 1]] };
    case "link": return { q: "C'est pour ce devis ?", sub: `${t.devis.title} · ${L.eur(L.ttcOf(t.devis), 1)}`, yes: ["Oui", S({ devisId: t.devis.id })], no: ["Non", S({ noDevisLink: true })] };
    case "payer": return { q: "Payée par qui ?", no: ["Plus tard", S({ payerAsked: true })], body: "payer" };
    case "lot": return { q: "Quel secteur ?", no: ["Plus tard", { a: "skip" }], body: "lot" };
    case "mlot": return { q: "Ce mail concerne quel secteur ?", no: ["Aucun", S({ lotAsked: true })], body: "lot" };
    case "due": return { q: "À payer avant quand ?", yes: ["Sous 30 jours", S({ dueDate: L.addDays(d.date || today, 30) })], no: ["Dès réception", S({ dueDate: today })], body: "date" };
    case "ask": return { q: d.ask.text, no: ["Ignorer", S({ ask: { ...d.ask, done: true } })], body: "date" };
    case "doubt": return doubtSpec(d, t.doubt);
    case "check": return { q: t.c.q, sub: t.c.aiWhy || t.c.why, yes: ["C'est fait", { a: "check", k: t.c.key, v: "fait", s: "yes" }], no: ["Pas encore", { a: "check", k: t.c.key, v: "a_faire" }],
      extra: [["neutral", "circle-off", "Pas concerné", { a: "check", k: t.c.key, v: "na" }, -1]] };
    case "error": return { q: "Lecture impossible", sub: d.error || "", yes: ["Réessayer", { a: "retry" }], no: ["Plus tard", { a: "skip" }], extra: [["violet", "pencil", "Saisir à la main", { a: "edit" }, 1]] };
  }
  return { q: "", no: ["Plus tard", { a: "skip" }] };
}
// Doute de ChatGPT : Oui confirme, Non corrige (2e hypothèse, sinon une question simple ou la fiche)
const KIND_ART = { devis: "un devis", facture: "une facture", commande: "une commande", paiement: "un paiement", courrier: "un courrier" };
function doubtSpec(d, z) {
  const S = (p, snd) => ({ p, s: snd });
  const all = d.doubts || [];
  const mark = (extra = {}) => all.map((x) => (x.i === z.i ? { ...x, done: true, ...extra } : x));
  const follow = (q) => all.map((x) => (x.i === z.i ? { i: z.i + 10, field: z.field, q, alt: null, done: false } : x));
  const subOf = { supplier: d.supplier, lot: d.lot, kind: kindOf(d).label, amount: L.ttcOf(d) ? L.eur(L.ttcOf(d)) + " TTC" : "", date: d.date ? L.longDate(d.date) : "", paid: "", match: "" };
  const base = { q: z.q, sub: subOf[z.field] && !z.q.includes(subOf[z.field]) ? subOf[z.field] : "", yes: ["Oui", S({ doubts: mark({ answer: "oui" }) }, "yes")] };
  const fix = (p = {}) => ({ a: "fix", p: { doubts: mark({ answer: "non" }), ...p } });
  const a = z.alt;
  switch (z.field) {
    case "supplier": return { ...base, yes: ["Oui", S({ doubts: mark({ answer: "oui" }) }, "yes")], no: ["Non", a ? S({ supplier: a, doubts: follow(`Alors c'est ${a} ?`) }) : fix()] };
    case "lot": return { ...base, yes: ["Oui", S({ doubts: mark({ answer: "oui" }), lotManual: true }, "yes")], no: ["Non", a ? S({ lot: a, lotManual: true, doubts: follow(`Alors c'est pour ${a} ?`) }) : S({ lot: "", doubts: mark({ answer: "non" }) })] };
    case "kind": return { ...base, no: ["Non", a ? S({ kind: a, status: "inconnu", doubts: follow(`Alors c'est ${KIND_ART[a] || a} ?`) }) : fix()] };
    case "amount": return { ...base, no: ["Non", a != null ? S({ ttc: a, doubts: follow(`Alors c'est ${L.eur(a)} TTC ?`) }) : fix()] };
    case "date": return { ...base, no: ["Non", a ? S({ date: a, doubts: follow(`Alors c'est daté du ${L.shortDate(a)} ?`) }) : fix()] };
    case "paid": return { ...base, yes: ["Oui", S({ status: "payee", paidDate: d.paidDate || L.today(), doubts: mark({ answer: "oui" }) }, "cash")], no: ["Non", S({ status: "a_payer", paidDate: null, doubts: mark({ answer: "non" }) })] };
    case "match": return { ...base, no: ["Non", S({ devisId: null, noDevisLink: true, doubts: mark({ answer: "non" }) })] };
  }
  return { ...base, no: ["Non", fix()] };
}
function deckHTML(tiles) {
  const list = [...tiles.filter((t) => !ui.deckSkip.has(tileKey(t))), ...tiles.filter((t) => ui.deckSkip.has(tileKey(t)))];
  const t = list[0], d = t.d, sp = deckSpec(t);
  if (t.kind === "check") return checkDeckHTML(t, sp, list);
  const name = d.type === "mail" ? d.artisan || d.fromName || "Mail" : nameOf(d);
  const sub = d.type === "mail" ? d.summary || d.subject : [kindOf(d).label, d.lot].filter(Boolean).join(" · ");
  const amount = d.type === "doc" && L.ttcOf(d) ? (t.kind === "paid" || t.kind === "due" ? L.netOf(d) : L.ttcOf(d)) : null;
  const j = (x) => esc(JSON.stringify(x));
  let body = "";
  if (sp.body === "payer") {
    const who = payerChoices().slice(0, 6);
    body = `<div class="people sw-people">${who.map((p) => `<button class="person" data-a="deck-do" data-dir="1" data-spec="${j({ p: { paidBy: p }, s: "yes" })}">${membersList().includes(p) ? personAvatar(p, membersList().indexOf(p), 44) : avatar(p, "", 44, false)}<b>${esc(p)}</b></button>`).join("")}</div>`;
  } else if (sp.body === "lot") {
    body = `<select class="sw-select" data-c="deck-lot" aria-label="Secteur"><option value="">Choisir le secteur…</option>${engine.settings().lots.map((l) => `<option>${esc(l)}</option>`).join("")}</select>`;
  } else if (sp.body === "date") {
    body = `<div class="acts"><input type="date" id="deckDate" aria-label="Date"><button class="primary" data-a="deck-date" data-kind="${t.kind}">${ic("check")} OK</button></div>`;
  }
  const extra = (sp.extra || []).map(([st, icon, label, spec, dir]) => `<button class="ch st-${st}" data-a="deck-do" data-dir="${dir}" data-spec="${j(spec)}">${ic(icon)}<span>${esc(label)}</span></button>`).join("");
  const peek = (g) => {
    const gd = g.d, gs = deckSpec(g);
    if (g.kind === "check") return `<div class="sw-ill">${checkArt(g.c)}</div><div class="sw-q">${esc(gs.q)}</div>`;
    const gn = gd.type === "mail" ? gd.artisan || gd.fromName || "Mail" : nameOf(gd);
    const ga = gd.type === "doc" && L.ttcOf(gd) ? L.ttcOf(gd) : null;
    return `<div class="sw-head">${whoAv(gd, 76)}</div><div class="sw-name">${esc(gn)}</div>${ga ? `<div class="sw-amount">${L.eur(ga)}</div>` : ""}<div class="sw-q">${esc(gs.q)}</div>`;
  };
  const ghosts = list.slice(1, 3).map((g, i) => `<div class="swipe ghost g${i + 1}" aria-hidden="true">${i === 0 ? peek(g) : ""}</div>`).reverse().join("");
  return `<div class="deck"><div class="stack">${ghosts}
    <div class="swipe top" data-id="${d.id}" data-key="${esc(tileKey(t))}" data-n="${list.length}" ${sp.yes ? `data-yes="${j(sp.yes[1])}"` : ""} data-no="${j(sp.no[1])}">
      ${sp.yes ? `<div class="stamp yes">${esc(sp.yes[0])}</div>` : ""}<div class="stamp no">${esc(sp.no[0])}</div>
      ${t.kind === "doubt" && isImg(d.thumb) ? `<button class="sw-doc" data-a="open" data-id="${d.id}" aria-label="Voir le document"><img src="${d.thumb}" alt=""><span class="sw-doc-av">${whoAv(d, 40)}</span></button>` : `<div class="sw-head" data-a="${d.type === "mail" ? "open-mail" : "open"}" data-id="${d.id}">${whoAv(d, 76)}</div>`}
      <div class="sw-name">${esc(name)}</div><div class="sw-sub">${esc(sub)}</div>
      ${amount ? `<div class="sw-amount">${L.eur(amount)}</div>` : ""}
      ${d.type === "doc" && d.title && d.title !== name ? `<div class="sw-title">${esc(d.title)}</div>` : ""}
      <div class="sw-q">${esc(sp.q)}</div>${sp.sub ? `<div class="sw-subq">${esc(sp.sub)}</div>` : ""}
      ${body}${extra ? `<div class="choices">${extra}</div>` : ""}
    </div></div>
    <div class="sw-btns">
      <button class="rb no" data-a="deck-swipe" data-dir="-1" aria-label="${esc(sp.no[0])}">${ic(sp.no[1].a === "skip" || sp.no[1].a === "snooze" ? "clock" : "x")}<span>${esc(sp.no[0])}</span></button>
      <span class="sw-count">${list.length}<small>à trancher</small></span>
      ${sp.yes ? `<button class="rb yes" data-a="deck-swipe" data-dir="1" aria-label="${esc(sp.yes[0])}">${ic("check")}<span>${esc(sp.yes[0])}</span></button>` : `<span class="rb ghostbtn"></span>`}
    </div>
    <div class="sw-hint">${ic("arrow-back-up")} Glisse la carte${sp.yes ? " : à droite pour « " + esc(sp.yes[0]) + " », à gauche pour « " + esc(sp.no[0]) + " »" : " à gauche pour « " + esc(sp.no[0]) + " »"}</div></div>`;
}
function afterRender() {
  mountDeck();
  syncFoldAll($("#view").firstElementChild);
  if (ui.celebrate) { ui.celebrate = false; sfx("done"); }
}
function mountDeck() {
  const card = document.querySelector(".swipe.top");
  if (!card || card.dataset.mounted) return;
  card.dataset.mounted = "1";
  card.querySelectorAll("img").forEach((i) => { i.draggable = false; });
  card.addEventListener("dragstart", (e) => e.preventDefault());
  let x0 = 0, y0 = 0, dx = 0, dy = 0, drag = false, decided = false, pid = null;
  const set = () => {
    card.style.transform = `translate(${dx}px, ${dy * 0.25}px) rotate(${dx / 16}deg)`;
    card.style.setProperty("--yes", Math.max(0, Math.min(1, dx / 110)).toFixed(2));
    card.style.setProperty("--no", Math.max(0, Math.min(1, -dx / 110)).toFixed(2));
  };
  const move = (e) => {
    if (!drag || e.pointerId !== pid) return;
    dx = e.clientX - x0; dy = e.clientY - y0;
    if (!decided) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { stop(); return; }
      if (Math.abs(dx) > 8) { decided = true; card.classList.add("dragging"); try { card.setPointerCapture(pid); } catch { /* ignoré */ } }
    }
    if (decided) { if (e.cancelable) e.preventDefault(); set(); }
  };
  const stop = () => {
    drag = false; pid = null;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
  };
  const end = () => {
    if (!drag) return;
    const wasDecided = decided;
    stop();
    card.classList.remove("dragging");
    card.style.transition = "";
    if (wasDecided && dx > 100 && card.dataset.yes) return deckFly(1);
    if (wasDecided && dx < -100 && card.dataset.no) return deckFly(-1);
    dx = dy = 0; card.style.transform = ""; card.style.setProperty("--yes", 0); card.style.setProperty("--no", 0);
  };
  card.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || card.dataset.busy) return;
    if (e.target.closest("button,select,input,textarea,a,summary,label")) return;
    drag = true; decided = false; pid = e.pointerId; x0 = e.clientX; y0 = e.clientY; dx = dy = 0;
    card.style.transition = "none";
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  });
  // un clic qui suit un glissé ne doit pas déclencher un bouton de la carte
  card.addEventListener("click", (e) => { if (Math.abs(dx) > 8) { e.stopPropagation(); e.preventDefault(); } }, true);
}
function deckFly(dir, spec) {
  const card = document.querySelector(".swipe.top");
  if (!card || card.dataset.busy) return;
  spec = spec || JSON.parse(card.dataset[dir > 0 ? "yes" : "no"] || "null");
  if (!spec) return;
  card.dataset.busy = "1";
  card.style.setProperty(dir > 0 ? "--yes" : "--no", 1);
  card.style.transition = "transform .34s cubic-bezier(.25,.8,.35,1), opacity .34s";
  card.style.transform = `translate(${dir * (window.innerWidth + 160)}px, -30px) rotate(${dir * 26}deg)`;
  card.style.opacity = "0";
  sfx(spec.s || (dir > 0 ? "yes" : "no"));
  const id = card.dataset.id, key = card.dataset.key, n = Number(card.dataset.n);
  setTimeout(() => deckApply(id, key, spec, n), 240);
}
async function deckApply(id, key, spec, n) {
  if (spec.a === "skip") { ui.deckSkip.add(key); render(); return; }
  if (spec.a === "check") { await answerCheck(spec.k, spec.v); return; }
  if (spec.a === "edit") { render(); openEdit(id); return; }
  if (spec.a === "fix") { remember("correction", [id]); await store.put({ id, ...spec.p }); render(); openEdit(id); toast("Corrige ce qui ne va pas", "pencil"); return; }
  if (spec.a === "retry") { ui.deckSkip.add(key); try { await engine.reanalyse(store.get(id)); } catch (e) { toast(e.message === "NO_KEY" ? "Branche d'abord ChatGPT" : e.message, "alert-triangle"); } render(); return; }
  remember(spec.label || "choix", [id]);
  if (n <= 1) ui.celebrate = true;
  if (spec.a === "snooze") { const d = store.get(id); await store.put({ id, snooze: { ...(d.snooze || {}), [spec.k]: L.addDays(L.today(), spec.n) } }); }
  else if (spec.a === "ask") {
    const d = store.get(id);
    const eid = store.uid("e");
    await store.put({ id: eid, type: "event", title: d.ask.event, date: spec.v, docId: id, createdAt: Date.now() });
    undoStack.at(-1).snap.push({ id: eid, __new: true });
    await store.put({ id, ask: { ...d.ask, done: true, value: spec.v } });
  } else if (spec.p) {
    await store.put({ id, ...spec.p });
    if (spec.p.lot) await artisanFollowsLot(id, spec.p.lot);
  }
  if (Math.random() < 0.2 && n > 1) toast(FUN_SWIPE[Math.floor(Math.random() * FUN_SWIPE.length)], "sparkles");
}

// quand on corrige le secteur d'un document, l'artisan suit s'il n'a rien d'autre ailleurs
async function artisanFollowsLot(id, lot) {
  const d = store.get(id);
  if (!d?.supplier) return;
  const a = store.live("artisan").find((x) => L.sameName(x.name, d.supplier));
  if (!a || a.lot === lot) return;
  const elsewhere = L.currentDocs(store.all()).some((x) => x.id !== id && L.sameName(x.supplier, d.supplier) && x.lot && x.lot === a.lot);
  if (!elsewhere) { undoStack.at(-1)?.snap.push(JSON.parse(JSON.stringify(a))); await store.put({ id: a.id, lot }); }
}

// ---------- présentation (cartes à faire glisser) ----------
const TOUR_V = 1;
const TOUR = [
  { key: "welcome", color: "violet", icon: "home-heart", title: (n) => (n ? `Salut ${n} !` : "Bienvenue !"), text: "Tête libre s'occupe des papiers du chantier. Tu déposes, l'app lit, range et te pose des questions simples." },
  { key: "drop", color: "blue", icon: "file-upload", title: () => "Tu déposes tout ici", text: "Factures, devis, photos, captures d'écran, mails, dossiers entiers, ton tableau Excel… Un seul endroit, l'app trie.", chips: [["file-type-pdf", "PDF"], ["photo", "Photos"], ["device-mobile", "Captures"], ["mail", "Mails"], ["folder", "Dossiers"], ["table", "Excel"]] },
  { key: "photo", color: "amber", icon: "camera", title: () => "Une facture ? Une photo.", text: "Photographie-la. ChatGPT reconnaît l'artisan, le montant et le lot, et la range au bon endroit. Plusieurs pages ? Elles deviennent un seul document." },
  { key: "sms", color: "teal", icon: "message-circle", title: () => "Un SMS, un WhatsApp ?", text: "Glisse la capture d'écran. L'app résume, crée les rappels dans l'agenda et te propose une réponse prête à envoyer." },
  { key: "swipe", color: "green", icon: "hand-move", title: () => "Tu tranches d'un geste", text: "Les cartes arrivent sur l'accueil : à droite c'est oui ou payé, à gauche c'est plus tard. Comme ces cartes-ci." },
  { key: "question", color: "coral", icon: "help-circle", title: () => "Un doute ? Oui ou non.", text: "Quand l'app hésite, elle te montre le document et demande : « C'est bien une facture de Prestige Elec ? »." },
  { key: "progress", color: "violet", icon: "checklist", title: () => "Tu vois où on en est", text: "L'avancement par étape, les conseils du moment, ta liste à faire avec des rappels sur ton téléphone et des messages déjà écrits." },
  { key: "moe", color: "red", icon: "file-search", title: () => "Le maître d'œuvre", text: "Note ce qui ne va pas : l'app le compare à son contrat et te dit ce qui est prévu, avec un courrier prêt." },
  { key: "together", color: "blue", icon: "cloud", title: () => "Partagé, et sans risque", text: "Tout est synchronisé avec Yoann. Une erreur ? Le bouton Annuler en bas. Et l'historique garde la trace de tout." },
  { key: "go", color: "green", icon: "rocket", title: () => "À toi de jouer", text: "Commence par une facture ou un dossier. Le reste vient tout seul.", last: true },
];
let tourImgs = {};
function tourArt(t) {
  if (tourImgs[t.key]) return `<img src="img/tour/${t.key}.webp" alt="" draggable="false">`;
  // en attendant les illustrations : composition d'icônes
  return `<div class="tour-fallback c-${t.color}"><span class="tf-big">${ic(t.icon)}</span>${(t.chips || [["sparkles"], ["check"], ["heart"]]).slice(0, 3).map(([i], k) => `<span class="tf-s tf-s${k}">${ic(i)}</span>`).join("")}</div>`;
}
function tourCard(t, i, n) {
  const name = store.local().prenom || "";
  return `<div class="tour-card c-${t.color}" data-i="${i}">
    <div class="tour-art">${tourArt(t)}</div>
    <div class="tour-txt"><b>${esc(t.title(name))}</b><p>${esc(t.text)}</p>
      ${t.chips ? `<div class="tour-chips">${t.chips.map(([icn, l]) => `<span>${ic(icn)}${esc(l)}</span>`).join("")}</div>` : ""}
      ${t.last ? `<div class="tour-go"><button class="btn primary wide" data-a="tour-cam">${ic("camera")} Photographier une facture</button><button class="btn wide" data-a="tour-files">${ic("file-upload")} Déposer des documents</button></div>` : ""}
    </div></div>`;
}
function openTour() {
  if (document.querySelector(".tour")) return;
  ui.tourI = 0;
  const el = document.createElement("div");
  el.className = "tour";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Présentation de l'app");
  document.body.appendChild(el);
  renderTour();
  sfx("pop");
}
function renderTour() {
  const el = document.querySelector(".tour");
  if (!el) return;
  const i = ui.tourI, n = TOUR.length;
  el.innerHTML = `<div class="tour-in">
    <div class="tour-top"><span class="tour-count">${i + 1} / ${n}</span><button class="tour-skip" data-a="tour-end">Passer</button></div>
    <div class="tour-stack">${i + 1 < n ? `<div class="tour-card ghost c-${TOUR[i + 1].color}" aria-hidden="true"><div class="tour-art">${tourArt(TOUR[i + 1])}</div></div>` : ""}${tourCard(TOUR[i], i, n)}</div>
    <div class="tour-dots">${TOUR.map((_, k) => `<i class="${k === i ? "on" : k < i ? "past" : ""}"></i>`).join("")}</div>
    <div class="tour-nav"><button class="btn" data-a="tour-prev" ${i ? "" : "disabled"} aria-label="Précédent">${ic("arrow-left")}</button><button class="btn primary" data-a="tour-next">${i + 1 < n ? `Suivant ${ic("arrow-right")}` : `C'est parti ${ic("check")}`}</button></div>
  </div>`;
  mountTourSwipe(el.querySelector(".tour-card:not(.ghost)"));
}
function mountTourSwipe(card) {
  if (!card) return;
  let x0 = 0, y0 = 0, dx = 0, on = false, decided = false;
  card.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    on = true; decided = false; x0 = e.clientX; y0 = e.clientY; dx = 0; card.style.transition = "none";
  });
  window.addEventListener("pointermove", (e) => {
    if (!on) return;
    dx = e.clientX - x0;
    if (!decided) { if (Math.abs(e.clientY - y0) > 14 && Math.abs(e.clientY - y0) > Math.abs(dx)) { on = false; return; } if (Math.abs(dx) > 8) decided = true; }
    if (decided) card.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
  });
  const end = () => {
    if (!on) return;
    on = false; card.style.transition = "";
    if (decided && Math.abs(dx) > 80) return tourFly(dx > 0 ? 1 : -1, dx < 0 ? 1 : -1);
    card.style.transform = "";
  };
  window.addEventListener("pointerup", end, { once: false });
  window.addEventListener("pointercancel", end, { once: false });
  card.addEventListener("dragstart", (e) => e.preventDefault());
}
// dir : sens de l'envol ; step : +1 carte suivante, -1 précédente (glisser à droite = revenir)
function tourFly(dir, step) {
  const card = document.querySelector(".tour-card:not(.ghost)");
  if (step < 0 && ui.tourI === 0) { if (card) card.style.transform = ""; return; }
  sfx("swish");
  if (card) { card.style.transition = "transform .32s ease, opacity .32s"; card.style.transform = `translateX(${dir * 520}px) rotate(${dir * 24}deg)`; card.style.opacity = "0"; }
  setTimeout(() => {
    if (step > 0 && ui.tourI + 1 >= TOUR.length) return endTour(true);
    ui.tourI = Math.max(0, ui.tourI + step);
    renderTour();
  }, 260);
}
function endTour(party) {
  store.saveLocal({ tourSeen: TOUR_V });
  const el = document.querySelector(".tour");
  if (!el) return;
  if (party) { sfx("done"); el.insertAdjacentHTML("beforeend", confetti()); }
  el.classList.add("out");
  setTimeout(() => el.remove(), party ? 900 : 260);
}

// ---------- pense-bêtes administratifs (une carte par jour) ----------
let checkImgs = {};
const checkAI = () => { const x = store.get("checklist-ai"); return x && !x.deleted ? x.result : null; };
const checkList = () => K.allChecks(checkAI());
const checkStatus = (key) => { const x = store.get("chk:" + key); return x && !x.deleted ? x.status : null; };
const CHECK_LABEL = { fait: ["Fait", "green"], a_faire: ["À faire", "amber"], na: ["Pas concerné", "gray"] };
function checkArt(c, big) {
  const cat = K.CATS[c.cat] || K.CATS.maison;
  if (checkImgs[c.key]) return `<img src="img/check/${c.key}.webp" alt="" draggable="false">`;
  if (checkImgs["_" + c.cat]) return `<img src="img/check/_${c.cat}.webp" alt="" draggable="false">`;
  return `<span class="ck-ico c-${cat.color}${big ? " big" : ""}">${ic(cat.icon)}</span>`;
}
// la carte du jour : choisie une fois par jour et par appareil, montrée tant qu'on n'y a pas répondu
function ensureDailyCheck() {
  const l = store.local();
  if (l.checkDay?.date === L.today()) return;
  const c = K.pick(checkList(), checkStatus, engine.settings(), checkAI(), l.checkDay?.key);
  store.saveLocal({ checkDay: { date: L.today(), key: c ? c.key : null } });
}
function dailyCheck() {
  const cd = store.local().checkDay;
  if (!cd?.key || cd.date !== L.today() || checkStatus(cd.key)) return null;
  return checkList().find((c) => c.key === cd.key) || null;
}
function checkDeckHTML(t, sp, list) {
  const c = t.c, cat = K.CATS[c.cat] || K.CATS.maison;
  const due = K.dueOf(c, engine.settings(), checkAI());
  const j = (x) => esc(JSON.stringify(x));
  return `<div class="deck"><div class="stack">${list.length > 1 ? `<div class="swipe ghost g1" aria-hidden="true"></div>` : ""}
    <div class="swipe top chk" data-id="chk:${esc(c.key)}" data-key="${esc(tileKey(t))}" data-n="${list.length}" data-yes="${j(sp.yes[1])}" data-no="${j(sp.no[1])}">
      <div class="stamp yes">${esc(sp.yes[0])}</div><div class="stamp no">${esc(sp.no[0])}</div>
      <div class="ck-tag c-${cat.color}">${ic("bulb")} Pense-bête du jour · ${esc(cat.label)}</div>
      <div class="sw-ill">${checkArt(c, true)}</div>
      <div class="sw-q">${esc(c.q)}</div>
      <div class="sw-subq">${esc(c.aiWhy || c.why)}</div>
      ${due ? `<div class="ck-due">${ic("calendar")} À faire de préférence avant le ${esc(L.shortDate(due))}</div>` : ""}
      <div class="choices"><button class="ch st-neutral" data-a="check-help" data-k="${esc(c.key)}">${ic("help-circle")}<span>Comment faire ?</span></button><button class="ch st-neutral" data-a="deck-do" data-dir="-1" data-spec="${j(sp.extra[0][3])}">${ic("circle-off")}<span>Pas concerné</span></button></div>
    </div></div>
    <div class="sw-btns">
      <button class="rb no" data-a="deck-swipe" data-dir="-1" aria-label="Pas encore">${ic("clock")}<span>Pas encore</span></button>
      <span class="sw-count">${list.length}<small>à trancher</small></span>
      <button class="rb yes" data-a="deck-swipe" data-dir="1" aria-label="C'est fait">${ic("check")}<span>C'est fait</span></button>
    </div>
    <div class="sw-hint">${ic("arrow-back-up")} À droite si c'est fait, à gauche pour l'ajouter à ta liste avec le mode d'emploi</div></div>`;
}
async function answerCheck(key, v) {
  const c = checkList().find((x) => x.key === key);
  if (!c) return;
  const id = "chk:" + key;
  remember("pense-bête", [id]);
  await store.put({ id, type: "check", key, status: v, at: Date.now(), by: me(), title: c.short });
  if (v === "a_faire" && !store.live("todo").some((t) => t.checkKey === key && !t.done)) {
    const tid = store.uid("t");
    await store.put({ id: tid, type: "todo", title: c.short, date: K.dueOf(c, engine.settings(), checkAI()), time: null, checkKey: key, source: "pense-bête", done: false, author: me(), createdAt: Date.now() });
    undoStack.at(-1)?.snap.push({ id: tid, __new: true });
  }
  if (v === "fait") for (const t of store.live("todo").filter((x) => x.checkKey === key && !x.done)) { undoStack.at(-1)?.snap.push(JSON.parse(JSON.stringify(t))); await store.put({ id: t.id, done: true, doneAt: Date.now() }); }
  sfx(v === "fait" ? "done" : v === "a_faire" ? "pop" : "swish");
  toast(v === "fait" ? "Bravo, une de moins !" : v === "a_faire" ? "Ajouté à ta liste, avec le mode d'emploi" : "Noté, je n'en reparlerai plus", v === "fait" ? "confetti" : v === "a_faire" ? "checkbox" : "check");
  if (ui.sheet?.type === "check") refreshSheet();
}
function openCheckHelp(key) { openSheet("Mode d'emploi", checkHelpBody({ key }), { type: "check", key }); }
function checkHelpBody(sh) {
  const c = checkList().find((x) => x.key === sh.key);
  if (!c) return empty("help-circle", "Introuvable", "");
  const cat = K.CATS[c.cat] || K.CATS.maison;
  const st = checkStatus(c.key);
  const due = K.dueOf(c, engine.settings(), checkAI());
  let h = `<div class="ck-help"><div class="ck-art">${checkArt(c, true)}</div>
    <div class="ck-tag c-${cat.color}">${ic(cat.icon)} ${esc(cat.label)}${st ? ` · ${CHECK_LABEL[st][0]}` : ""}</div>
    <h3>${esc(c.short)}</h3><p>${esc(c.aiWhy || c.why)}</p>${c.aiWhy && c.why && c.aiWhy !== c.why ? `<p class="muted small">${esc(c.why)}</p>` : ""}
    ${due ? `<div class="ck-due">${ic("calendar")} De préférence avant le ${esc(L.longDate(due))}</div>` : ""}</div>`;
  if (c.steps?.length) h += `<div class="section"><h2>Comment faire</h2></div><div class="howto">${c.steps.map((x, i) => `<div><b class="n">${i + 1}</b><span>${esc(x)}</span></div>`).join("")}</div>`;
  if (c.links?.length) h += `<div class="section"><h2>Liens utiles</h2></div><div class="list">${c.links.map((l) => `<a class="row" href="${esc(l.url)}" target="_blank" rel="noopener"><span class="thumb c-blue" style="width:36px;height:36px;font-size:18px;border-radius:11px">${ic("external-link")}</span><div class="t"><b style="white-space:normal">${esc(l.label)}</b><span>${esc(new URL(l.url).hostname.replace(/^www\./, ""))}</span></div>${ic("chevron-right")}</a>`).join("")}</div>`;
  if (c.extra) h += `<div class="small muted" style="margin:10px 4px">Ajouté par ChatGPT pour ton chantier : à vérifier si besoin.</div>`;
  h += `<div class="small muted" style="margin:10px 4px">Repères pratiques, pas un avis juridique.</div>
    <div class="choices" style="margin-top:12px">${ch("payee", "check", "C'est fait", `data-a="check-set" data-k="${esc(c.key)}" data-v="fait"`, st === "fait")}${ch("a_payer", "checkbox", "À faire", `data-a="check-set" data-k="${esc(c.key)}" data-v="a_faire"`, st === "a_faire")}${ch("neutral", "circle-off", "Pas concerné", `data-a="check-set" data-k="${esc(c.key)}" data-v="na"`, st === "na")}</div>`;
  return h;
}
function checksSection() {
  const list = checkList().filter((c) => c.relevant !== "non");
  const done = list.filter((c) => checkStatus(c.key) === "fait").length;
  const ai2 = store.get("checklist-ai");
  const order = { a_faire: 0, null: 1, fait: 2, na: 3 };
  const rows = [...list].sort((a, b) => (order[checkStatus(a.key)] ?? 1) - (order[checkStatus(b.key)] ?? 1) || (b.prio || 3) - (a.prio || 3)).map((c) => {
    const st = checkStatus(c.key);
    return `<div class="row" data-a="check-help" data-k="${esc(c.key)}"><span class="ck-mini">${checkArt(c)}</span><div class="t"><b style="white-space:normal">${esc(c.short)}</b><span>${esc((K.CATS[c.cat] || K.CATS.maison).label)}</span></div>${st ? pill(CHECK_LABEL[st][0], CHECK_LABEL[st][1]) : pill("À vérifier", "violet")}</div>`;
  }).join("");
  const body = `<div class="small muted" style="margin:0 4px 10px">${done} sur ${list.length} faits. Une carte « pense-bête » arrive chaque jour sur l'accueil ; ici, tu peux tout voir d'un coup.${ai2 ? ` Liste revue par ChatGPT ${esc(L.relDays(L.iso(new Date(ai2.createdAt))))}.` : ""}</div><div class="list">${rows}</div>
    <button class="btn wide" style="margin-top:10px" data-a="check-ai">${ic("sparkles")} ${ai2 ? "Faire revoir la liste par ChatGPT" : "Faire adapter la liste par ChatGPT"}</button>`;
  return foldSec("pt-checks", "Pense-bêtes administratifs", `${done}/${list.length}`, body, false);
}
async function runChecklistAI(silent) {
  try { await engine.runChecklist(K.CHECKS, checkStatus); if (!silent) { sfx("done"); toast("Liste adaptée à ton chantier", "sparkles"); } }
  catch (e) { if (!silent) toast(e.message === "NO_KEY" ? "Branche d'abord ChatGPT" : e.message, "alert-triangle"); }
}
// ChatGPT revoit la liste une fois par semaine, ou quand la date de réception change
function maybeChecklistAI() {
  if (!ai.hasEngine(engine.cfg())) return;
  const x = store.get("checklist-ai");
  const recep = engine.settings().receptionDate || null;
  if (!x || Date.now() - (x.createdAt || 0) > 7 * 86400000 || (x.recep || null) !== recep) runChecklistAI(true);
}

// ---------- historique d'activité ----------
const logList = () => store.all().filter((x) => x.type === "log" && !x.deleted).sort((a, b) => b.at - a.at);
function whoAvatar(who, size) {
  if (who === "ChatGPT") return `<span class="av" style="--s:${size}px"><span class="av-shop c-violet">${ic("sparkles")}</span></span>`;
  if (who === "Gmail") return `<span class="av" style="--s:${size}px"><span class="av-shop c-red">${ic("mail")}</span></span>`;
  const i = membersList().indexOf(who);
  return i >= 0 ? personAvatar(who, i, size) : `<span class="av" style="--s:${size}px"><span class="av-shop c-gray">${ic("user")}</span></span>`;
}
const hhmm = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
function historyRows(list, { compact = false } = {}) {
  if (!list.length) return "";
  return `<div class="list hist">${list.map((e) => {
    const more = (e.lines || []).length > 1 || (e.lines?.[0] && e.lines[0].text !== e.title);
    const meta = [e.who, e.device, compact ? L.relDays(L.iso(new Date(e.at))) + " " + hhmm(e.at) : hhmm(e.at)].filter(Boolean).join(" · ");
    const head = `${whoAvatar(e.who, 34)}<div class="t"><b>${esc(e.title)}</b><span>${esc(meta)}${e.count > (e.lines || []).length ? ` · ${e.count} changements` : ""}</span></div>`;
    if (compact || !more) { const ref = e.lines?.length === 1 && e.lines[0].ref && store.get(e.lines[0].ref) && !store.get(e.lines[0].ref).deleted ? e.lines[0].ref : null; return `<div class="row" ${ref ? `data-a="${store.get(ref).type === "mail" ? "open-mail" : "open"}" data-id="${ref}"` : ""}>${head}</div>`; }
    const op = isOpen("hist:" + e.id, false);
    return `<div class="fold hrow ${op ? "open" : ""}" data-fk="hist:${e.id}"><div class="row fh" data-a="fold" role="button" tabindex="0">${head}${chev()}</div><div class="fb"><div class="hlines">${e.lines.map((l) => { const ok = l.ref && store.get(l.ref) && !store.get(l.ref).deleted; return `<div class="hl" ${ok ? `data-a="${store.get(l.ref).type === "mail" ? "open-mail" : "open"}" data-id="${l.ref}"` : ""}>${ic(l.icon || "point")}<span>${esc(l.text)}</span>${ok ? ic("chevron-right") : ""}</div>`; }).join("")}</div></div></div>`;
  }).join("")}</div>`;
}
function openHistory() { ui.histWho = ui.histWho || ""; openSheet("Historique d'activité", historyBody(), { type: "history" }); }
function historyBody() {
  const all = logList();
  const whos = [...new Set(all.map((e) => e.who))];
  const list = (ui.histWho ? all.filter((e) => e.who === ui.histWho) : all).slice(0, 300);
  const st = sync.status();
  let h = `<div class="hist-sync">${ic(sync.isOn() ? "cloud" : "cloud-off")}<span>${sync.isOn() ? `En ligne${st.lastOk ? ` · synchronisé à ${hhmm(st.lastOk)}` : ""} · les changements faits sur les autres appareils arrivent à la synchro` : "Partage entre appareils non branché : cet historique ne montre que ce qui a été fait ici"}</span></div>`;
  if (whos.length > 1) h += `<div class="seg" style="margin:12px 0">${[["", "Tout"], ...whos.map((w) => [w, w])].map(([k, l]) => `<button class="${ui.histWho === k ? "on" : ""}" data-a="hist-who" data-v="${esc(k)}">${esc(l)}</button>`).join("")}</div>`;
  if (!list.length) return h + empty("history", "Rien pour l'instant", "Chaque changement (paiement coché, document ajouté, réglage modifié…) apparaîtra ici.");
  const days = new Map();
  for (const e of list) { const k = L.iso(new Date(e.at)); if (!days.has(k)) days.set(k, []); days.get(k).push(e); }
  for (const [d, es] of days) {
    const n = L.daysUntil(d);
    h += `<div class="lothead"><span>${n === 0 ? "Aujourd'hui" : n === -1 ? "Hier" : esc(L.longDate(d))}</span><span>${es.length}</span></div>` + historyRows(es);
  }
  if (all.length > 300) h += `<div class="small muted" style="margin:10px 4px">Les 300 derniers gestes sont affichés.</div>`;
  return h;
}

// ---------- conseils ----------
const TIPS_KEY = "tete-libre-tips";
const tipsOff = (() => { try { return JSON.parse(localStorage.getItem(TIPS_KEY)) || {}; } catch { return {}; } })();
const me = () => store.local().prenom || "";
const allTips = () => C.tips(store.all(), engine.settings(), { me: me(), dismissed: tipsOff });
function tipCard(t, { off = true } = {}) {
  const j = (x) => esc(JSON.stringify(x));
  const acts = [
    t.todo ? `<button data-a="todo-from" data-spec="${j(t.todo)}">${ic("checkbox")}<span>À faire</span></button>` : "",
    t.msg ? `<button data-a="msg-open" data-spec="${j(t.msg)}">${ic("mail")}<span>Message</span></button>` : "",
    t.go ? `<button data-a="tip-go" data-spec="${j(t.go)}">${ic("arrow-right")}<span>Voir</span></button>` : "",
  ].join("");
  return `<div class="tip c-${t.color}"><div class="tip-h"><span class="tip-i">${ic(t.icon)}</span><div class="tip-t"><b>${esc(t.title)}</b><span>${esc(t.text)}</span></div>${off ? `<button class="tip-x" data-a="tip-off" data-k="${esc(t.key)}" aria-label="Vu">${ic("x")}</button>` : ""}</div>${acts ? `<div class="tip-acts">${acts}</div>` : ""}</div>`;
}
function tipsHTML(page, max) {
  const list = allTips().filter((t) => t.page.includes(page)).slice(0, max);
  return list.length ? `<div class="tips">${list.map((t) => tipCard(t)).join("")}</div>` : "";
}

// ---------- avancement ----------
function progressCard() {
  const P = C.progress(store.all(), engine.settings());
  const nTodo = store.live("todo").filter((t) => !t.done).length;
  const cur = P.current;
  const title = cur ? (cur.key === "garanties" ? "Année de parfait achèvement" : cur.key === "reception" ? "Prochaine étape : la réception" : cur.long + " en cours") : "Chantier terminé";
  return `<div class="card prog" data-a="point" role="button">
    <div class="prog-h"><div class="prog-t"><span>Où on en est</span><b>${esc(title)}</b></div><div class="prog-pct"><b>${Math.round(P.overall * 100)} %</b><span>facturé</span></div></div>
    <div class="steps7">${P.phases.map((p) => `<div class="st7 ${p.state}"><div class="st7-bar"><i style="width:${Math.round(p.pct * 100)}%"></i></div><span class="st7-i">${ic(p.icon)}</span><span class="st7-l">${esc(p.label)}</span></div>`).join("")}</div>
    <div class="prog-f"><span>${ic("checkbox")} ${nTodo ? `${nTodo} chose${nTodo > 1 ? "s" : ""} à faire` : "Rien à faire"}</span><b>Le point du chantier ${ic("chevron-right")}</b></div></div>`;
}
function openPoint() { openSheet("Le point du chantier", pointBody(), { type: "point" }); }
function pointBody() {
  const P = C.progress(store.all(), engine.settings());
  const tips = allTips();
  const co = store.get("coach");
  const res = co && !co.deleted ? co.result : null;
  const j = (x) => esc(JSON.stringify(x));
  let h = `<div class="pt-head"><div class="pt-ring" style="--p:${Math.round(P.overall * 100)}"><b>${Math.round(P.overall * 100)} %</b><span>facturé</span></div><div><b>${esc(P.current ? P.current.long : "Chantier terminé")}</b><span class="muted small">Calculé avec les devis signés et les factures de chaque lot.</span></div></div>`;
  h += foldSec("pt-phases2", "Les étapes", "", `<div class="list">${P.phases.map((p) => `<div class="ph ${p.state}" ${p.state === "open" ? 'title="Pas tout facturé"' : ""}><span class="ph-i">${p.state === "done" ? ic("check") : ic(p.icon)}</span><div class="t"><b>${esc(p.long)}</b><span>${p.lots.length ? p.lots.filter((l) => l.weight).map((l) => `${l.lot} ${Math.round(l.pct * 100)} %`).join(" · ") || "pas encore commencé" : p.key === "reception" ? (P.recep ? L.longDate(P.recep) : "date à fixer") : P.recepDone ? `jusqu'au ${L.shortDate(L.addYears(P.recep, 1))}` : "après la réception"}</span><div class="ph-bar"><i style="width:${Math.round(p.pct * 100)}%"></i></div></div><b class="ph-p">${Math.round(p.pct * 100)} %</b></div>`).join("")}</div><div class="small muted" style="margin:8px 4px 0">Le pourcentage suit ce qui est facturé par rapport aux devis signés. Une étape passée qui n'est pas à 100 % a encore des factures à venir ou à retrouver.</div>`, true);
  h += checksSection();
  h += foldSec("pt-tips", "À garder en tête", tips.length, tips.length ? `<div class="tips">${tips.map((t) => tipCard(t)).join("")}</div>` : `<div class="muted small" style="margin:0 4px">Rien de particulier pour l'instant.</div>`, true);
  // ChatGPT
  let ai2 = "";
  if (res) {
    ai2 += `<div class="summary" style="color:var(--ink)">${ic("sparkles")}<span>${esc(res.summary)}</span></div>`;
    if (res.keep_in_mind?.length) ai2 += `<div class="howto">${res.keep_in_mind.map((x, i) => `<div><b class="n">${i + 1}</b><span>${esc(x)}</span></div>`).join("")}</div>`;
    if (res.advice?.length) ai2 += `<div class="tips" style="margin-top:12px">${res.advice.map((a) => `<div class="tip c-violet"><div class="tip-h"><span class="tip-i">${ic("bulb")}</span><div class="tip-t"><b>${esc(a.title)}</b><span>${esc(a.text)}</span></div></div></div>`).join("")}</div>`;
    if (res.todos?.length) {
      const have = new Set(store.live("todo").map((t) => L.norm(t.title)));
      ai2 += `<div class="lothead"><span>Proposé pour ta liste</span><button class="pill c-violet" data-a="todo-all">${ic("plus")} Tout ajouter</button></div><div class="list">${res.todos.map((t) => `<div class="row"><span class="thumb c-violet" style="width:36px;height:36px;font-size:18px;border-radius:11px">${ic("checkbox")}</span><div class="t"><b style="white-space:normal">${esc(t.title)}</b><span>${t.date ? esc(L.longDate(t.date)) + (t.time ? " · " + esc(t.time) : "") : "sans date"}</span></div>${have.has(L.norm(t.title)) ? `<span class="pill c-green">Ajouté</span>` : `<button class="pill c-violet" data-a="todo-from" data-spec="${j({ title: t.title, date: t.date, time: t.time, source: "chatgpt" })}">${ic("plus")}</button>`}</div>`).join("")}</div>`;
    }
    if (res.messages?.length) ai2 += `<div class="lothead"><span>Messages proposés</span></div><div class="list">${res.messages.map((m) => `<div class="row" data-a="msg-open" data-spec="${j({ to: m.to, subject: m.subject, body: m.body })}"><span class="thumb c-blue" style="width:36px;height:36px;font-size:18px;border-radius:11px">${ic("mail")}</span><div class="t"><b>${esc(m.to)}</b><span>${esc(m.subject)}</span></div>${ic("chevron-right")}</div>`).join("")}</div>`;
    ai2 += `<div class="small muted" style="margin:10px 4px">Point fait ${esc(L.relDays(L.iso(new Date(co.createdAt))))}. Conseils indicatifs, pas un avis juridique.</div>`;
  } else ai2 += `<div class="small muted" style="margin:0 4px 10px">ChatGPT lit l'état du chantier (lots, paiements, agenda, notes, soucis) et te propose un résumé, des conseils, une liste à faire et des messages prêts.</div>`;
  ai2 += `<button class="btn primary wide" data-a="coach-run">${ic("sparkles")} ${res ? "Refaire le point" : "Faire le point avec ChatGPT"}</button>`;
  h += foldSec("pt-ai", "Avec ChatGPT", "", ai2, true);
  // messages prêts
  const msgs = msgList(tips);
  if (msgs.length) h += foldSec("pt-msgs", "Messages prêts", msgs.length, `<div class="list">${msgs.map((m) => `<div class="row" data-a="msg-open" data-spec="${j(m.spec)}"><span class="thumb c-blue" style="width:36px;height:36px;font-size:18px;border-radius:11px">${ic(m.icon)}</span><div class="t"><b>${esc(m.label)}</b><span>${esc(m.to || "")}</span></div>${ic("chevron-right")}</div>`).join("")}</div>`, false);
  h += `<button class="btn wide" style="margin-top:12px" data-a="tab" data-tab="agenda">${ic("checkbox")} Ma liste à faire</button>`;
  return h;
}
const MSG_LABEL = { facture: "Demander une facture", depassement: "Expliquer un dépassement", date: "Demander une date d'intervention", decennale: "Demander l'attestation décennale", colis: "Relancer un colis", reserve: "Signaler un défaut (parfait achèvement)", compteRendu: "Demander le compte rendu de chantier" };
const MSG_ICON = { facture: "receipt", depassement: "trending-up", date: "calendar-question", decennale: "shield-check", colis: "truck-delivery", reserve: "tool", compteRendu: "notes" };
function msgList(tips) {
  const s = engine.settings();
  const seen = new Set(), out = [];
  const push = (spec) => { const k = spec.key + ":" + (spec.to || ""); if (seen.has(k)) return; seen.add(k); out.push({ spec, label: MSG_LABEL[spec.key], icon: MSG_ICON[spec.key] || "mail", to: spec.to }); };
  for (const t of tips) if (t.msg) push(t.msg);
  if (s.moeName) push({ key: "compteRendu", to: s.moeName });
  return out;
}
// ---------- messages ----------
function openMsg(spec) {
  let m = spec.body != null ? { subject: spec.subject || "", body: spec.body } : null;
  if (!m) {
    const d = spec.id ? store.get(spec.id) || {} : {};
    const f = C.MSG[spec.key];
    m = f ? f(d, me(), spec.x || {}) : { subject: "", body: "" };
  }
  const email = spec.email || (spec.to ? C.emailOf(spec.to, store.all()) : "");
  const body = `${spec.to ? `<div class="msg-to">${avatar(spec.to, "", 40)}<div><b>${esc(spec.to)}</b><span class="muted small">${email ? esc(email) : "adresse inconnue : tu pourras la choisir dans Mail"}</span></div></div>` : ""}
    ${FIELD("Adresse", `<input id="msgTo" type="email" value="${esc(email)}" placeholder="adresse@exemple.fr">`)}
    ${FIELD("Objet", `<input id="msgSub" value="${esc(m.subject)}">`)}
    ${FIELD("Message", `<textarea id="msgBody" style="min-height:220px">${esc(m.body)}</textarea>`, "Tu peux le modifier avant de l'envoyer.")}
    <div class="acts"><button data-a="msg-copy">${ic("copy")} Copier</button><button class="primary" data-a="msg-mail">${ic("mail")} Mail</button><button data-a="msg-sms">${ic("message-circle")} SMS</button></div>`;
  openSheet(spec.to ? `Message pour ${spec.to}` : "Message", body, { type: "msg" });
}
const msgVal = () => ({ to: $("#msgTo")?.value.trim() || "", sub: $("#msgSub")?.value || "", body: $("#msgBody")?.value || "" });

// ---------- à faire ----------
function todoSection() {
  const todos = store.live("todo");
  const open = todos.filter((t) => !t.done).sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
  const done = todos.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 15);
  const row = (t) => {
    const n = t.date ? L.daysUntil(t.date) : null;
    return `<div class="row todo ${t.done ? "done" : ""}"><button class="check ${t.done ? "on" : ""}" data-a="todo-done" data-id="${t.id}" aria-label="${t.done ? "Remettre à faire" : "C'est fait"}">${ic("check")}</button><div class="t"><b style="white-space:normal">${esc(t.title)}</b><span ${n != null && n < 0 && !t.done ? 'style="color:var(--red)"' : ""}>${t.date ? esc(L.longDate(t.date)) + (t.time ? " · " + esc(t.time) : "") + (t.done ? "" : " · " + esc(L.relDays(t.date))) : "sans date"}</span></div>${t.checkKey ? `<button class="icon-btn" data-a="check-help" data-k="${esc(t.checkKey)}" aria-label="Mode d'emploi">${ic("help-circle")}</button>` : ""}<button class="icon-btn" data-a="todo-del" data-id="${t.id}" aria-label="Supprimer">${ic("trash")}</button></div>`;
  };
  let body = open.length ? `<div class="list">${open.map(row).join("")}</div>` : `<div class="muted small" style="margin:0 4px 8px">Rien à faire. Les conseils et ChatGPT peuvent remplir cette liste.</div>`;
  body += `<div class="todo-add"><input id="todoTitle" placeholder="Ajouter une chose à faire…" autocomplete="off"><div class="todo-add2"><label>${ic("calendar")}<input id="todoDate" type="date" aria-label="Date (facultative)"></label><button class="primary" data-a="todo-add">${ic("plus")} Ajouter</button></div></div>`;
  if (open.length) body += `<button class="btn wide" style="margin-top:10px" data-a="todo-ics">${ic("device-mobile")} Rappels sur mon téléphone</button><div class="small muted" style="margin:6px 4px 0">Ajoute chaque chose au calendrier du téléphone, avec une alerte le jour même (9 h si pas d'heure).</div>`;
  if (done.length) body += foldSec("todo-done", "Déjà fait", done.length, `<div class="list">${done.map(row).join("")}</div>`, false);
  return foldSec("agenda-todo", "À faire", open.length, body, true);
}
async function addTodo(spec) {
  const title = (spec.title || "").trim();
  if (!title) return;
  const dup = store.live("todo").find((t) => !t.done && L.norm(t.title) === L.norm(title));
  if (dup) return toast("Déjà dans ta liste", "checkbox");
  const id = store.uid("t");
  await store.put({ id, type: "todo", title, date: L.validDate(spec.date) || null, time: /^\d{2}:\d{2}$/.test(spec.time || "") ? spec.time : null, source: spec.source || "conseil", done: false, author: me(), createdAt: Date.now() });
  rememberNew("à faire", id);
  sfx("pop");
  toast("Ajouté à ta liste", "checkbox");
}
// tout ce qui va dans l'agenda : échéances, dates clés après la réception, choses à faire datées
function agendaEvents(all, s) {
  const ev = L.computeAgenda(all, s);
  for (const k of C.keyDates(s, all)) ev.push({ date: k.date, title: k.title, sub: k.sub, kind: "key", color: "violet", icon: k.icon });
  for (const t of all) if (t.type === "todo" && !t.deleted && !t.done && t.date) ev.push({ date: t.date, time: t.time, title: t.title, kind: "todo", color: "violet", icon: "checkbox", todoId: t.id, alarm: "PT0M" });
  return ev.sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
}

// ---------- journal : photos et notes ----------
function journalHTML(notes) {
  if (!notes.length) return `<div class="muted small" style="margin:0 4px">Aucune photo ni note pour l'instant.</div>`;
  return `<div class="journal">${notes.map((n) => {
    const thumbs = (n.thumbs || []).filter(isImg);
    return `<div class="jn">${thumbs.length ? `<div class="jn-ph">${thumbs.slice(0, 4).map((t, i) => `<button data-a="preview-file" data-id="${n.id}" data-f="${esc(n.files?.[i]?.id || "")}"><img src="${t}" alt=""></button>`).join("")}</div>` : ""}
      ${n.text ? `<div class="jn-t">${esc(n.text)}</div>` : ""}<div class="jn-m">${esc([n.author, L.shortDate(n.date)].filter(Boolean).join(" · "))}<button data-a="del" data-id="${n.id}" aria-label="Supprimer">${ic("trash")}</button></div></div>`;
  }).join("")}</div>`;
}

// ---------- saisie guidée par tuiles ----------
const MODES = [["virement", "arrow-right", "Virement"], ["cheque", "signature", "Chèque"], ["especes", "cash-banknote", "Espèces"], ["carte", "wallet", "Carte"]];
const FLOW_TITLE = { conv: "Une conversation", paiement: "Payer un artisan", facture: "Une facture", devis: "Un devis", colis: "Un colis", rdv: "Un rendez-vous", note: "Photo ou note", grief: "Un souci avec le maître d'œuvre" };
const unpaidFor = (sup) => sup ? L.currentDocs(store.all()).filter((d) => L.SPEND.includes(d.kind) && !L.isPaid(d) && L.sameName(d.supplier, sup)) : [];
function flowSteps(f) {
  const d = f.d;
  switch (f.kind) {
    case "paiement": return ["lot", "artisan", ...(unpaidFor(d.supplier).length ? ["facture"] : []), ...(d.invoiceId ? [] : ["montant"]), "date", "payer", "mode", "recap"];
    case "facture": return ["lot", "artisan", "montant", "date", "paye", "recap"];
    case "devis": return ["lot", "artisan", "montant", "date", "recap"];
    case "colis": return ["suivi", "magasin", "recap"];
    case "rdv": return ["quoi", "date", "heure", "recap"];
    case "note": return [...(d.lotFixed ? [] : ["lot"]), "photos", "recap"];
    case "grief": return ["texte", "recap"];
    case "conv": return ["shots", "convres"];
  }
  return ["recap"];
}
function openFlow(kind, preset = {}) {
  ui.flow = { kind, i: 0, d: { date: L.today(), photos: [], ...preset } };
  if (preset.lot !== undefined && kind === "note") ui.flow.d.lotFixed = true;
  renderFlow();
}
function renderFlow() {
  const f = ui.flow;
  const steps = flowSteps(f);
  f.i = Math.min(f.i, steps.length - 1);
  const step = steps[f.i];
  const dots = steps.map((_, k) => `<i class="${k === f.i ? "on" : k < f.i ? "ok" : ""}"></i>`).join("");
  const top = `<div class="fl-top">${f.i ? `<button class="iconbtn sm" data-a="fl-back" aria-label="Retour">${ic("chevron-left")}</button>` : `<span></span>`}<div class="sdots" style="margin:0">${dots}</div><span></span></div>`;
  const body = flowBody(step, f);
  if (ui.sheet?.type === "flow" && ui.sheet.el?.isConnected) {
    ui.sheet.el.querySelector(".sb").innerHTML = top + `<div class="fl">${body}</div>`;
    ui.sheet.el.querySelector(".sheet").scrollTo(0, 0);
  } else openSheet(FLOW_TITLE[f.kind] || "Ajouter", top + `<div class="fl">${body}</div>`, { type: "flow" });
  if (step === "montant") setTimeout(() => updAmount(), 0);
}
const flowNext = () => { sfx("step"); ui.flow.i++; renderFlow(); };
function flowBody(step, f) {
  const d = f.d;
  const H = (t, s = "") => `<h4 class="fl-q">${esc(t)}</h4>${s ? `<p class="fl-s">${esc(s)}</p>` : ""}`;
  const contBtn = (label = "Continuer") => `<button class="btn primary wide" data-a="fl-cont">${esc(label)} ${ic("arrow-right")}</button>`;
  switch (step) {
    case "lot": {
      const lots = engine.settings().lots;
      const used = new Set(store.live("artisan").map((a) => a.lot));
      const ordered = [...lots.filter((l) => used.has(l)), ...lots.filter((l) => !used.has(l))];
      return H("Quel secteur ?") + `<div class="pick3">${f.kind === "note" ? `<button class="pk" data-a="fl-set" data-k="lot" data-v=""><span class="pki c-gray">${ic("home")}</span><span>Tout le chantier</span></button>` : ""}${ordered.map((l) => `<button class="pk ${d.lot === l ? "on" : ""}" data-a="fl-set" data-k="lot" data-v="${esc(l)}"><span class="pki c-${lotColor(l)}">${lotVisual(l)}</span><span>${esc(l)}</span></button>`).join("")}</div>`;
    }
    case "artisan": {
      const all = store.live("artisan");
      const here = all.filter((a) => a.lot === d.lot), others = all.filter((a) => a.lot !== d.lot).sort((a, b) => a.name.localeCompare(b.name));
      const tile = (a) => `<button class="person ${d.supplier === a.name ? "on" : ""}" data-a="fl-set" data-k="supplier" data-v="${esc(a.name)}">${avatar(a.name, a.lot, 54)}<b>${esc(a.name)}</b></button>`;
      return H("Quel artisan ?", d.lot ? d.lot : "") + `<div class="people">${here.map(tile).join("")}<button class="person newp" data-a="fl-new">${`<span class="av" style="--s:54px"><span class="av-shop c-gray">${ic("plus")}</span></span>`}<b>Nouveau</b></button></div>
        <div class="fl-new" hidden><div class="acts"><input id="flNew" placeholder="Nom de l'artisan ou de l'entreprise" autocomplete="off"><button class="primary" data-a="fl-newok">OK</button></div></div>
        ${others.length ? `<details class="fl-more"><summary>${ic("users")} Autres artisans (${others.length})</summary><div class="people">${others.map(tile).join("")}</div></details>` : ""}`;
    }
    case "facture": {
      const list = unpaidFor(d.supplier);
      return H("C'est pour quelle facture ?", d.supplier) + `<div class="list">${list.map((x) => `<div class="row" data-a="fl-set" data-k="invoiceId" data-v="${x.id}"><div class="t"><b>${esc(x.title)}</b><span>${esc([x.number, L.shortDate(x.date)].filter(Boolean).join(" · "))}</span></div><div class="amount">${L.eur(L.netOf(x))}</div></div>`).join("")}</div>
        <button class="btn wide" style="margin-top:12px" data-a="fl-set" data-k="invoiceId" data-v="">Un autre paiement (acompte, espèces…)</button>`;
    }
    case "montant": {
      const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0", "del"];
      return H(f.kind === "paiement" ? "Combien ?" : "Quel montant TTC ?", d.supplier || "") + `<div class="amount-big" id="amtBig">0 €</div>
        <div class="keypad">${keys.map((k) => `<button data-a="fl-key" data-v="${k}">${k === "del" ? ic("arrow-back-up") : k}</button>`).join("")}</div>${contBtn()}`;
    }
    case "date": {
      const t = L.today(), y = L.addDays(t, -1), dm = L.addDays(t, 1);
      const opts = f.kind === "rdv" ? [["Demain", dm], ["Après-demain", L.addDays(t, 2)], ["Dans une semaine", L.addDays(t, 7)]] : [["Aujourd'hui", t], ["Hier", y], ["Avant-hier", L.addDays(t, -2)]];
      return H(f.kind === "rdv" ? "Quel jour ?" : "Quand ?") + `<div class="choices">${opts.map(([l, v]) => `<button class="ch st-${d.date === v ? "neutral on" : "neutral"}" data-a="fl-set" data-k="date" data-v="${v}">${ic("calendar")}<span>${l}</span></button>`).join("")}</div>
        <div class="acts" style="margin-top:12px"><input type="date" id="flDate" value="${esc(d.date || "")}" aria-label="Autre date"><button class="primary" data-a="fl-date">OK</button></div>`;
    }
    case "payer": {
      const ppl = payerChoices().slice(0, 8);
      return H("Qui a payé ?") + `<div class="people">${ppl.map((p) => `<button class="person ${d.paidBy === p ? "on" : ""}" data-a="fl-set" data-k="paidBy" data-v="${esc(p)}">${membersList().includes(p) ? personAvatar(p, membersList().indexOf(p), 54) : avatar(p, "", 54, false)}<b>${esc(p)}</b></button>`).join("")}</div>
        <div class="acts" style="margin-top:12px"><input id="flPayer" placeholder="Quelqu'un d'autre"><button class="primary" data-a="fl-payer">OK</button></div>`;
    }
    case "mode":
      return H("Comment ?") + `<div class="pick2">${MODES.map(([k, icon, l]) => `<button class="ch st-neutral ${d.paidHow === k ? "on" : ""}" data-a="fl-set" data-k="paidHow" data-v="${k}">${ic(icon)}<span>${l}</span></button>`).join("")}</div>`;
    case "paye":
      return H("Elle est déjà payée ?") + `<div class="choices">${ch("payee", "circle-check", "Oui, payée", `data-a="fl-set" data-k="status" data-v="payee"`)}${ch("a_payer", "clock", "À payer", `data-a="fl-set" data-k="status" data-v="a_payer"`)}${ch("reglee_direct", "cash", "En direct", `data-a="fl-set" data-k="status" data-v="reglee_direct"`)}</div>`;
    case "suivi":
      return H("Le numéro de suivi", "Copie-le depuis le mail ou le SMS d'expédition.") + `<div class="field"><input id="flTrack" value="${esc(d.trackingNumber || "")}" placeholder="6A12345678901" autocapitalize="characters" autocomplete="off"></div>
        <div class="acts"><button data-a="fl-paste">${ic("clipboard-text")} Coller</button></div>${contBtn()}`;
    case "magasin": {
      const shops = [...new Set(L.currentDocs(store.all()).filter((x) => x.kind === "commande" && x.supplier).map((x) => x.supplier))].slice(0, 6);
      return H("Où as-tu commandé ?") + `${shops.length ? `<div class="pick2">${shops.map((x) => `<button class="ch st-neutral" data-a="fl-set" data-k="shop" data-v="${esc(x)}">${ic("building-store")}<span>${esc(x)}</span></button>`).join("")}</div>` : ""}
        <div class="field" style="margin-top:12px"><input id="flShop" value="${esc(d.shop || "")}" placeholder="Leroy Merlin, Amazon…"></div>
        <div class="field"><input id="flWhat" value="${esc(d.what || "")}" placeholder="Ce qui est commandé (facultatif)"></div>${contBtn()}`;
    }
    case "quoi": {
      const sugg = ["Réunion de chantier", "Passage d'un artisan", "Livraison", "Visite du maître d'œuvre", "Réception des travaux", "Rendez-vous banque"];
      return H("C'est quoi ?") + `<div class="pick2">${sugg.map((x) => `<button class="ch st-neutral" data-a="fl-set" data-k="title" data-v="${esc(x)}">${ic("calendar-event")}<span>${esc(x)}</span></button>`).join("")}</div>
        <div class="acts" style="margin-top:12px"><input id="flTitle" placeholder="Autre chose…"><button class="primary" data-a="fl-title">OK</button></div>`;
    }
    case "heure": {
      const hrs = ["08:00", "09:00", "10:00", "11:00", "14:00", "15:00", "16:00", "17:00"];
      return H("À quelle heure ?") + `<div class="pick4">${hrs.map((x) => `<button class="ch st-neutral" data-a="fl-set" data-k="time" data-v="${x}"><span>${x.replace(":00", " h")}</span></button>`).join("")}</div>
        <button class="btn wide" style="margin-top:12px" data-a="fl-set" data-k="time" data-v="">Sans heure précise</button>`;
    }
    case "photos":
      return H("Photos et note", d.lot || "Tout le chantier") + `<label class="btn primary wide" for="photoIn">${ic("photo")} Prendre ou choisir des photos</label>
        ${d.photos.length ? `<div class="jn-ph big">${d.photos.map((p, i) => `<button data-a="fl-rmphoto" data-v="${i}" aria-label="Retirer"><img src="${p.thumb}" alt=""><span>${ic("x")}</span></button>`).join("")}</div>` : ""}
        <div class="field" style="margin-top:12px"><textarea id="flText" placeholder="Une note : ce qui est fait, ce qui ne va pas, une question pour l'artisan…">${esc(d.text || "")}</textarea></div>${contBtn()}`;
    case "texte":
      return H("Qu'est-ce qui ne va pas ?", "Un point par souci. Tu pourras en ajouter d'autres ensuite.") + `<div class="field"><select id="flLot"><option value="">Secteur concerné (facultatif)</option>${engine.settings().lots.map((l) => `<option ${d.lot === l ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
        <div class="field"><textarea id="flText" style="min-height:140px" placeholder="Il ne vient jamais vérifier les finitions…">${esc(d.text || "")}</textarea></div>${contBtn()}`;
    case "shots":
      return H("Les captures d'écran", "SMS, WhatsApp, mail : ChatGPT lit l'échange, résume la situation et te propose quoi faire.") + `<label class="btn primary wide" for="photoIn">${ic("photo")} Choisir les captures</label>
        ${d.photos.length ? `<div class="jn-ph big">${d.photos.map((p, i) => `<button data-a="fl-rmphoto" data-v="${i}" aria-label="Retirer"><img src="${p.thumb}" alt=""><span>${ic("x")}</span></button>`).join("")}</div>` : ""}
        <div class="field" style="margin-top:12px"><textarea id="flText" placeholder="Une précision (facultatif) : ce qui te tracasse, ce que tu attends…">${esc(d.text || "")}</textarea></div>
        <button class="btn primary wide" data-a="conv-run">${ic("sparkles")} Analyser</button>`;
    case "convres": return convResult(f);
    case "recap": return flowRecap(f);
  }
  return "";
}
function convResult(f) {
  const r = f.d.result;
  if (!r) return `<div class="empty">${ic("loader-2", "spin")}<b>ChatGPT lit la conversation…</b>Quelques secondes.</div>`;
  const tone = { calme: ["Calme", "green"], tendu: ["Tendu", "amber"], urgent: ["Urgent", "red"] }[r.tone] || ["", "gray"];
  const KIND = { rappel: ["bell-ringing", "violet"], "rendez-vous": ["calendar-event", "coral"], paiement: ["cash", "teal"], a_faire: ["check", "blue"] };
  return `<div class="recap"><div class="rc-who">${r.who ? avatar(r.who, r.lot, 56) : `<span class="av" style="--s:56px"><span class="av-shop c-blue">${ic("message-circle")}</span></span>`}<div><b>${esc(r.who || "Conversation")}</b><span>${esc(r.lot && r.lot !== "?" ? r.lot : "")}</span></div>${pill(tone[0], tone[1])}</div>
      <div class="rc-text">${esc(r.summary)}</div></div>
    <div class="summary" style="color:var(--ink)">${ic("sparkles")}<span>${esc(r.advice)}</span></div>
    ${r.actions.length ? `<div class="section"><h2>À ne pas oublier</h2></div><div class="list">${r.actions.map((a, i) => { const k = KIND[a.kind] || KIND.a_faire; return `<label class="row" style="cursor:pointer"><input type="checkbox" class="cv-act" data-i="${i}" checked style="width:22px;height:22px;accent-color:var(--violet)"><span class="thumb c-${k[1]}" style="width:38px;height:38px;font-size:19px;border-radius:12px">${ic(k[0])}</span><div class="t"><b style="white-space:normal">${esc(a.title)}</b><span>${esc(a.date ? L.longDate(a.date) + (a.time ? " · " + a.time : "") : "dans 3 jours (à ajuster)")}</span></div></label>`; }).join("")}</div>
      <button class="btn primary wide" style="margin-top:10px" data-a="conv-add">${ic("calendar-plus")} Ajouter à l'agenda</button>` : ""}
    ${r.reply ? `<div class="section"><h2>Réponse proposée${r.reply_to ? " à " + esc(r.reply_to) : ""}</h2></div><div class="pv"><pre>${esc(r.reply)}</pre></div>
      <div class="choices" style="margin-top:10px">${ch("violet", "copy", "Copier", `data-a="copy" data-v="${esc(r.reply)}"`)}${ch("neutral", "refresh", "Autre version", `data-a="conv-run"`)}</div>` : ""}
    <button class="btn wide" style="margin-top:12px" data-a="conv-keep">${ic("photo")} Garder dans le journal du chantier</button>`;
}
function flowRecap(f) {
  const d = f.d;
  const inv = d.invoiceId ? store.get(d.invoiceId) : null;
  const row = (icon, label, v) => v ? `<div class="rc-row">${ic(icon)}<span>${esc(label)}</span><b>${esc(v)}</b></div>` : "";
  let who = d.supplier ? `<div class="rc-who">${avatar(d.supplier, d.lot, 64)}<div><b>${esc(d.supplier)}</b><span>${esc(d.lot || "")}</span></div></div>` : "";
  let rows = "", label = "Enregistrer";
  if (f.kind === "paiement") {
    rows = row("receipt", "Facture", inv ? inv.title : "") + row("coin-euro", "Montant", L.eur(inv ? L.netOf(inv) : L.num(d.amount))) + row("calendar", "Date", L.longDate(d.date)) + row("user", "Payé par", d.paidBy) + row("wallet", "Comment", (MODES.find((m) => m[0] === d.paidHow) || [])[2]);
    label = "Enregistrer le paiement";
  } else if (f.kind === "facture" || f.kind === "devis") {
    rows = row("coin-euro", "Montant TTC", L.eur(L.num(d.amount))) + row("calendar", "Date", L.longDate(d.date)) + (f.kind === "facture" ? row("circle-check", "Statut", L.STATUS[d.status || "a_payer"].label) : "");
  } else if (f.kind === "colis") {
    who = `<div class="rc-who"><span class="av" style="--s:64px"><span class="av-shop c-amber">${ic("truck-delivery")}</span></span><div><b>${esc(d.shop || "Colis")}</b><span>${esc(d.what || "")}</span></div></div>`;
    rows = row("truck-delivery", L.carrierOf(d.trackingNumber, "").name, d.trackingNumber) + row("arrow-back-up", "Retour", "14 jours après réception (à confirmer)");
  } else if (f.kind === "rdv") {
    who = `<div class="rc-who"><span class="av" style="--s:64px"><span class="av-shop c-violet">${ic("calendar-event")}</span></span><div><b>${esc(d.title || "Rendez-vous")}</b></div></div>`;
    rows = row("calendar", "Jour", L.longDate(d.date)) + row("clock", "Heure", d.time ? d.time.replace(":", " h ") : "");
  } else if (f.kind === "note") {
    who = `<div class="rc-who"><span class="av" style="--s:64px"><span class="av-shop c-coral">${ic("photo")}</span></span><div><b>${esc(d.lot || "Tout le chantier")}</b><span>${d.photos.length} photo${d.photos.length > 1 ? "s" : ""}</span></div></div>`;
    rows = d.text ? `<div class="rc-text">${esc(d.text)}</div>` : "";
  } else if (f.kind === "grief") {
    who = `<div class="rc-who"><span class="av" style="--s:64px"><span class="av-shop c-red">${ic("alert-triangle")}</span></span><div><b>Maître d'œuvre</b><span>${esc(d.lot || "")}</span></div></div>`;
    rows = `<div class="rc-text">${esc(d.text || "")}</div>`;
    label = "Ajouter à la liste";
  }
  return `<h4 class="fl-q">On enregistre ?</h4><div class="recap">${who}${rows}</div><button class="btn primary wide" data-a="fl-save">${ic("check")} ${esc(label)}</button>`;
}
function updAmount() {
  const el = $("#amtBig");
  if (!el) return;
  const v = ui.flow.d.amount || "";
  el.textContent = v ? `${v.replace(/\B(?=(\d{3})+(?!\d))/g, " ")} €` : "0 €";
  el.classList.toggle("empty", !v);
}
async function flowSave() {
  const f = ui.flow, d = f.d, me = store.local().prenom || "";
  if (f.kind === "paiement") {
    if (d.invoiceId) {
      remember("paiement", [d.invoiceId]);
      await store.put({ id: d.invoiceId, status: d.paidHow === "especes" ? "reglee_direct" : "payee", paidDate: d.date, paidBy: d.paidBy || null, paidHow: d.paidHow || null });
    } else {
      const id = await engine.addManual({ kind: "paiement", status: "reglee_direct", supplier: d.supplier, lot: d.lot, ttc: L.num(d.amount), date: d.date, paidDate: d.date, paidBy: d.paidBy || null, paidHow: d.paidHow || null, title: `Paiement ${(MODES.find((m) => m[0] === d.paidHow) || [, , "direct"])[2].toLowerCase()}` });
      rememberNew("paiement", id);
    }
    sfx("cash");
  } else if (f.kind === "facture" || f.kind === "devis") {
    const id = await engine.addManual({ kind: f.kind, supplier: d.supplier, lot: d.lot, ttc: L.num(d.amount), date: d.date, status: f.kind === "devis" ? "en_attente" : d.status || "a_payer", paidDate: d.status === "payee" || d.status === "reglee_direct" ? d.date : null, title: f.kind === "devis" ? `Devis ${d.lot || ""}`.trim() : `Facture ${d.lot || ""}`.trim() });
    rememberNew(f.kind, id); sfx("yes");
  } else if (f.kind === "colis") {
    const c = L.carrierOf(d.trackingNumber, "");
    const id = await engine.addManual({ kind: "commande", title: d.what || `Colis ${d.shop || ""}`.trim(), supplier: d.shop || "", trackingNumber: (d.trackingNumber || "").replace(/\s/g, "") || null, carrier: c.name, delivery: "a_livrer", online: true, returnDays: 14, returnDefault: true, status: "payee", date: L.today() });
    rememberNew("colis", id); sfx("yes");
  } else if (f.kind === "rdv") {
    const id = store.uid("e");
    await store.put({ id, type: "event", title: d.title || "Rendez-vous", date: d.date, time: d.time || null, createdAt: Date.now() });
    rememberNew("rendez-vous", id); sfx("yes");
  } else if (f.kind === "note") {
    const files = [], thumbs = [];
    for (const p of d.photos) { const fid = store.uid("f"); await store.putBlob(fid, p.file); files.push({ id: fid, name: p.file.name || "photo.jpg", mime: p.file.type || "image/jpeg", size: p.file.size }); thumbs.push(p.thumb); }
    const id = store.uid("n");
    await store.put({ id, type: "note", lot: d.lot || "", text: (d.text || "").trim(), files, thumbs, date: L.today(), author: me, createdAt: Date.now() });
    rememberNew("photo ou note", id); sfx("pop");
  } else if (f.kind === "grief") {
    const id = store.uid("g");
    await store.put({ id, type: "grief", lot: d.lot || "", text: (d.text || "").trim(), date: L.today(), author: me, status: "ouvert", createdAt: Date.now() });
    rememberNew("souci ajouté", id); sfx("pop");
    closeSheet(); openGriefs(); return;
  }
  const back = ui.flow.back;
  closeSheet();
  toast("C'est noté", "check");
  if (back) back();
}

// ---------- ce qui ne va pas avec le maître d'œuvre ----------
function openGriefs() { openSheet("Maître d'œuvre : ce qui ne va pas", griefsBody(), { type: "griefs" }); }
function griefsBody() {
  const gs = store.live("grief").sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const an = store.get("moe-analysis");
  const contract = store.live("contract")[0];
  const res = an && !an.deleted ? an.result : null;
  const byRef = Object.fromEntries((res?.items || []).map((x) => [x.ref, x]));
  const AS = { fonde: ["Fondé", "red"], a_verifier: ["À vérifier", "amber"], hors_contrat: ["Hors contrat", "gray"] };
  let h = `<div class="card moe-c">${contract ? `<div class="rc-row">${ic("file-text")}<span>Contrat</span><b>${esc(contract.name)}</b></div>` : `<div class="small muted">Ajoute le contrat du maître d'œuvre (PDF ou photos) : ChatGPT comparera chaque souci avec ce qu'il a signé.</div>`}
    <label class="btn wide" for="contractIn" style="margin-top:10px">${ic("upload")} ${contract ? "Remplacer le contrat" : "Ajouter le contrat"}</label></div>`;
  if (res) h += `<div class="summary" style="color:var(--ink)">${ic("sparkles")}<span>${esc(res.summary)}</span></div>`;
  h += `<div class="section"><h2>Les soucis</h2><span class="count">${gs.length}</span>${gs.length > 1 ? `<button class="pill c-gray foldall" data-a="fold-all" data-scope=".grief">${ic("chevrons-down")}<span>Tout ouvrir</span></button>` : ""}</div>`;
  h += gs.length ? gs.map((g, i) => {
    const r = byRef[g.id];
    const a = r ? AS[r.assessment] : null;
    const fk = "grief:" + g.id;
    const op = isOpen(fk, !r);
    return `<div class="grief fold ${op ? "open" : ""} ${g.status === "regle" ? "solved" : ""}" data-fk="${esc(fk)}"><div class="gh fh" data-a="fold" role="button" tabindex="0" aria-expanded="${op}"><b class="gn">${i + 1}</b><div class="gt">${esc(g.text)}<small>${esc([g.lot, L.shortDate(g.date)].filter(Boolean).join(" · "))}</small>${r ? `<div class="ga">${pill(a[0], a[1])}${r.priority === "haute" ? pill("Priorité haute", "red") : ""}${g.status === "regle" ? pill("Réglé", "green") : ""}</div>` : ""}</div>${chev()}</div>
      <div class="fb">${r ? `${r.clause ? `<div class="small muted" style="margin-top:8px">${esc(r.clause)}</div>` : ""}
        ${r.contract_says ? `<div class="gs">${ic("file-text")}<span>${esc(r.contract_says)}</span></div>` : ""}<div class="gs adv">${ic("sparkles")}<span>${esc(r.advice)}</span></div>${r.evidence ? `<div class="gs">${ic("photo")}<span>${esc(r.evidence)}</span></div>` : ""}` : ""}
      <div class="choices" style="margin-top:10px">${ch("payee", "check", g.status === "regle" ? "Réglé" : "C'est réglé", P(g.id, { status: g.status === "regle" ? "ouvert" : "regle" }), g.status === "regle")}${ch("refuse", "trash", "Retirer", `data-a="del" data-id="${g.id}"`)}</div></div></div>`;
  }).join("") : `<div class="muted small" style="margin:0 4px">Rien pour l'instant. Ajoute les points un par un.</div>`;
  h += `<button class="btn wide" style="margin-top:12px" data-a="flow" data-kind="grief">${ic("plus")} Ajouter un souci</button>`;
  if (gs.length) h += `<button class="btn primary wide" style="margin-top:10px" data-a="grief-run">${ic("sparkles")} ${res ? "Refaire l'analyse" : "Analyser avec ChatGPT"}</button>`;
  if (res?.next_steps?.length) h += foldSec("moe-steps", "Les étapes conseillées", res.next_steps.length, `<div class="howto">${res.next_steps.map((x, i) => `<div><b class="n">${i + 1}</b><span>${esc(x)}</span></div>`).join("")}</div>`, true);
  if (res?.letter) h += foldSec("moe-letter", "Courrier proposé", "", `<div class="pv"><pre>${esc(res.letter)}</pre></div><button class="btn wide" style="margin-top:10px" data-a="copy" data-v="${esc(res.letter)}">${ic("copy")} Copier le courrier</button>`, false);
  h += `<div class="small muted" style="margin:14px 4px">Ces conseils aident à préparer l'échange : ce n'est pas un avis d'avocat.</div>`;
  return h;
}
async function runGriefs(btn) {
  const gs = store.live("grief").filter((g) => g.status !== "regle");
  if (!gs.length) return toast("Aucun souci ouvert à analyser", "info-circle");
  if (!ai.hasEngine(engine.cfg())) { toast("Branche d'abord ChatGPT", "sparkles"); return openSetup("ai"); }
  btn.innerHTML = `${ic("loader-2", "spin")} ChatGPT lit le contrat…`;
  btn.disabled = true;
  try {
    const c = store.live("contract")[0];
    let parts = [];
    if (c?.files?.[0]) {
      const f = c.files[0];
      const blob = await engine.fileBlob(f);
      if (blob) parts = await ingest.partsFor(ingest.typeOf({ name: f.name, type: f.mime }), blob, f.name);
    }
    const res = await ai.analyseGriefs(parts, gs, engine.cfg());
    await store.put({ id: "moe-analysis", type: "meta", result: res, at: Date.now() });
    sfx("done");
  } catch (e) { sfx("error"); toast(e.message === "NO_KEY" ? "Branche d'abord ChatGPT" : e.message, "alert-triangle"); }
  if (ui.sheet?.type === "griefs") ui.sheet.el.querySelector(".sb").innerHTML = griefsBody();
}

Object.assign(actions, {
  undo: () => undo(),
  who: () => openSetup("hello"),
  "setup-me": (el) => { store.saveLocal({ prenom: el.dataset.v }); sfx("yes"); openSetup(el.dataset.next); },
  "deck-swipe": (el) => deckFly(Number(el.dataset.dir)),
  "deck-do": (el) => deckFly(Number(el.dataset.dir), JSON.parse(el.dataset.spec)),
  "deck-date": (el) => {
    const v = L.validDate($("#deckDate")?.value);
    if (!v) { sfx("error"); return toast("Choisis une date", "calendar"); }
    deckFly(1, el.dataset.kind === "ask" ? { a: "ask", v } : { p: { dueDate: v } });
  },
  flow: (el) => openFlow(el.dataset.kind, el.dataset.lot !== undefined ? { lot: el.dataset.lot } : {}),
  "fl-back": () => { sfx("back"); ui.flow.i = Math.max(0, ui.flow.i - 1); renderFlow(); },
  "fl-set": (el) => {
    const d = ui.flow.d, k = el.dataset.k, v = el.dataset.v;
    d[k] = v;
    if (k === "lot" && ui.flow.kind !== "note") delete d.supplier;
    if (k === "supplier") delete d.invoiceId;
    if (k === "invoiceId" && v) { const inv = store.get(v); d.amount = String(L.netOf(inv)).replace(".", ","); }
    if (k === "shop") { const i2 = $("#flShop"); if (i2) i2.value = v; return; }
    flowNext();
  },
  "fl-new": () => { const b = $(".fl-new"); b.hidden = false; $("#flNew").focus(); },
  "fl-newok": async () => {
    const v = ($("#flNew")?.value || "").trim();
    if (!v) return;
    await engine.upsertArtisan(v, null, ui.flow.d.lot, false);
    ui.flow.d.supplier = v; delete ui.flow.d.invoiceId;
    flowNext();
  },
  "fl-key": (el) => {
    const d = ui.flow.d, k = el.dataset.v;
    let v = d.amount || "";
    if (k === "del") v = v.slice(0, -1);
    else if (k === ",") { if (!v.includes(",")) v = (v || "0") + ","; }
    else if (!(v.includes(",") && v.split(",")[1].length >= 2) && v.length < 9) v = v === "0" ? k : v + k;
    d.amount = v;
    sfx("key");
    updAmount();
  },
  "fl-cont": () => {
    const f = ui.flow, step = flowSteps(f)[f.i], d = f.d;
    if (step === "montant" && !(L.num(d.amount) > 0)) { sfx("error"); return toast("Indique un montant", "coin-euro"); }
    if (step === "suivi") { d.trackingNumber = ($("#flTrack")?.value || "").trim(); if (!d.trackingNumber) { sfx("error"); return toast("Indique le numéro de suivi", "truck-delivery"); } }
    if (step === "magasin") { d.shop = ($("#flShop")?.value || "").trim(); d.what = ($("#flWhat")?.value || "").trim(); }
    if (step === "photos") { d.text = $("#flText")?.value || ""; if (!d.photos.length && !d.text.trim()) { sfx("error"); return toast("Ajoute une photo ou une note", "photo"); } }
    if (step === "texte") { d.text = $("#flText")?.value || ""; d.lot = $("#flLot")?.value || ""; if (!d.text.trim()) { sfx("error"); return toast("Décris le souci en quelques mots", "pencil"); } }
    flowNext();
  },
  "fl-date": () => { const v = L.validDate($("#flDate")?.value); if (!v) return toast("Choisis une date", "calendar"); ui.flow.d.date = v; flowNext(); },
  "fl-payer": () => { const v = ($("#flPayer")?.value || "").trim(); if (!v) return; ui.flow.d.paidBy = L.canonPayer(v, engine.settings()).name; flowNext(); },
  "fl-title": () => { const v = ($("#flTitle")?.value || "").trim(); if (!v) return; ui.flow.d.title = v; flowNext(); },
  "fl-paste": async () => { try { const t = await navigator.clipboard.readText(); $("#flTrack").value = t.trim(); } catch { toast("Colle le numéro avec un appui long dans la case", "clipboard-text"); } },
  "fl-rmphoto": (el) => { ui.flow.d.text = $("#flText")?.value || ""; ui.flow.d.photos.splice(Number(el.dataset.v), 1); renderFlow(); },
  "fl-save": () => flowSave(),
  griefs: () => openGriefs(),
  "conv-run": async () => {
    const f = ui.flow, d = f.d;
    d.text = $("#flText")?.value ?? d.text ?? "";
    if (!d.photos.length) { sfx("error"); return toast("Ajoute au moins une capture", "photo"); }
    if (!ai.hasEngine(engine.cfg())) { toast("Branche d'abord ChatGPT", "sparkles"); return openSetup("ai"); }
    d.result = null; f.i = 1; renderFlow();
    try { d.result = await engine.analyseConversation(d.photos.map((p) => p.file), d.text); sfx("done"); }
    catch (e) { sfx("error"); toast(e.message === "NO_KEY" ? "Branche d'abord ChatGPT" : e.message, "alert-triangle"); f.i = 0; }
    if (ui.flow === f) renderFlow();
  },
  "conv-add": async () => {
    const r = ui.flow.d.result;
    const picked = [...document.querySelectorAll(".cv-act:checked")].map((x) => r.actions[Number(x.dataset.i)]);
    if (!picked.length) return toast("Coche au moins une action", "check");
    const ids = [];
    for (const a of picked) {
      const id = store.uid("e");
      await store.put({ id, type: "event", title: a.title, date: L.validDate(a.date) || L.addDays(L.today(), 3), time: a.time && /^\d{1,2}:\d{2}$/.test(a.time) ? a.time.padStart(5, "0") : null, createdAt: Date.now() });
      ids.push(id);
    }
    undoStack.push({ label: "rappels", snap: ids.map((id) => ({ id, __new: true })) }); showUndo();
    sfx("yes");
    toast(`${picked.length} rappel${picked.length > 1 ? "s" : ""} dans l'agenda`, "calendar-plus");
  },
  "conv-keep": async () => {
    const d = ui.flow.d, r = d.result;
    const files = [], thumbs = [];
    for (const p of d.photos) { const fid = store.uid("f"); await store.putBlob(fid, p.file); files.push({ id: fid, name: p.file.name || "capture.png", mime: p.file.type || "image/png", size: p.file.size }); thumbs.push(p.thumb); }
    const lots = engine.settings().lots;
    const id = store.uid("n");
    await store.put({ id, type: "note", lot: lots.includes(r?.lot) ? r.lot : "", text: [r?.who ? "Conversation avec " + r.who : "Conversation", r?.summary].filter(Boolean).join(" : "), files, thumbs, date: L.today(), author: store.local().prenom || "", createdAt: Date.now() });
    rememberNew("conversation gardée", id);
    sfx("pop");
    toast("Gardée dans le journal", "photo");
  },
  "grief-run": (el) => runGriefs(el),
});

$("#photoIn").addEventListener("change", async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  if (!ui.flow) return;
  ui.flow.d.text = $("#flText")?.value || ui.flow.d.text || "";
  for (const f of files) {
    try { ui.flow.d.photos.push({ file: f, thumb: await ingest.imageThumb(f, 420) }); }
    catch { toast(`${f.name} : photo illisible`, "alert-triangle"); }
  }
  sfx("pop");
  renderFlow();
});
$("#contractIn").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  const fid = store.uid("f");
  await store.putBlob(fid, f);
  for (const c of store.live("contract")) await store.put({ id: c.id, deleted: true });
  await store.put({ id: store.uid("c"), type: "contract", name: f.name, files: [{ id: fid, name: f.name, mime: f.type || "application/pdf", size: f.size }], createdAt: Date.now() });
  sfx("pop");
  toast("Contrat ajouté", "file-text");
  if (ui.sheet?.type === "griefs") ui.sheet.el.querySelector(".sb").innerHTML = griefsBody();
});
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-a]");
  if (!el) return;
  const a = el.dataset.a;
  if (/^(deck-|fl-key|fl-set|fl-back|fl-cont|fl-save|patch|undo|del|setup-me)/.test(a)) return;
  sfx("tap");
}, true);
document.addEventListener("change", (e) => {
  const el = e.target.closest("[data-c=deck-lot]");
  if (!el || !el.value) return;
  const card = el.closest(".swipe.top");
  const isMail = card && store.get(card.dataset.id)?.type === "mail";
  deckFly(1, { p: isMail ? { lot: el.value, lotManual: true, lotAsked: true } : { lot: el.value, lotManual: true } });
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
      return `<div class="big c-violet">${ICON_APP()}</div><h4>Bienvenue dans Tête libre</h4>
        <p>Je vais t'aider à tout mettre en place, étape par étape. D'abord : qui es-tu ?</p>
        <div class="people" style="grid-template-columns:repeat(2,minmax(0,1fr));width:100%">${membersList().map((m, i) => `<button class="person big-person" data-a="setup-me" data-v="${esc(m)}" data-next="${next}">${personAvatar(m, i, 72)}<b>${esc(m)}</b></button>`).join("")}</div>
        <details style="width:100%"><summary class="skip" style="list-style:none;text-align:center">Quelqu'un d'autre</summary>
        <div class="field" style="margin-top:8px"><input id="setName" placeholder="Ton prénom" autocomplete="given-name"></div>
        <button class="btn primary wide" data-a="setup-name" data-enter data-next="${next}">C'est moi ${ic("arrow-right")}</button></details>`;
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
  "setup-finish": () => { store.saveLocal({ setupDone: true }); closeSheet(); if ((store.local().tourSeen || 0) < TOUR_V) setTimeout(openTour, 350); else toast("Bonne route sur le chantier", "sparkles"); },
  tour: () => { closeSheet(); openTour(); },
  "tour-next": () => tourFly(-1, 1),
  "tour-prev": () => tourFly(1, -1),
  "tour-end": () => endTour(false),
  "tour-cam": () => { endTour(true); setTimeout(() => $("#camIn").click(), 50); },
  "tour-files": () => { endTour(true); setTimeout(() => $("#fileIn").click(), 50); },
  "home-key": async (el) => { if (await checkKey($("#homeKey")?.value, el)) { toast("ChatGPT est branché", "sparkles"); render(); } },
  "config-link": async () => {
    const link = configLink();
    openSheet("Lien pour un autre appareil", `<div class="stack"><div class="small muted">Ouvre ce lien sur l'autre téléphone ou ordinateur : l'app y sera déjà réglée pour le partage, il ne restera qu'à se connecter. Il ne contient ni mot de passe ni clé ChatGPT.</div>
      <div class="pv"><pre style="word-break:break-all">${esc(link)}</pre></div><button class="btn primary" data-a="copy" data-v="${esc(link)}">${ic("copy")} Copier le lien</button></div>`);
  },
});

// ---------- démarrage ----------
let pushTimer = null;
// ---------- mise à jour automatique ----------
// BUILD est remplacé à la publication ; version.json donne la dernière version en ligne.
const BUILD = "__BUILD__";
const BUILT = "__BUILT__";
const versionLabel = () => (BUILD.startsWith("__") ? "Version de développement" : `Version du ${BUILT} · ${BUILD}`);
let updateTo = null;
async function checkUpdate() {
  if (BUILD.startsWith("__") || !navigator.onLine) return;
  try {
    const r = await fetch("version.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) return;
    const { v } = await r.json();
    if (v && v !== BUILD) { updateTo = v; applyUpdate(); }
  } catch { /* hors ligne : on réessaiera */ }
}
// on recharge seulement quand rien n'est en cours (fiche ouverte, saisie, analyse)
function applyUpdate() {
  if (!updateTo) return;
  const busy = ui.sheet || document.activeElement?.matches?.("input,textarea,select") || engine.busy() > 0 || engine.gmailState().running || document.querySelector(".swipe.dragging, .tour");
  if (busy) return void setTimeout(applyUpdate, 4000);
  location.replace(location.pathname + "?v=" + updateTo + location.hash);
}
// ---------- reprise après coupure, écran allumé pendant le travail ----------
async function resumeNow() {
  try {
    const r = await engine.resumeAll();
    if (r.n) toast(`Je reprends ${r.n} analyse${r.n > 1 ? "s" : ""} interrompue${r.n > 1 ? "s" : ""}`, "refresh");
  } catch { /* ignoré */ }
}
function onBackToApp() {
  ensureDailyCheck();
  const gs = engine.gmailState();
  if (engine.busy() || gs.running) return updWake();
  if (gs.net && gmail.connected()) engine.syncGmail().catch(() => {});
  else resumeNow();
}
let wake = null;
async function updWake() {
  const on = engine.busy() > 0 || engine.gmailState().running;
  try {
    if (on && !wake && navigator.wakeLock && document.visibilityState === "visible") { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => { wake = null; }); }
    else if (!on && wake) { await wake.release(); wake = null; }
  } catch { wake = null; }
}
async function start() {
  engine.onBusy(updWake);
  engine.onGmail(updWake);
  store.setAuditor((prev, next) => { audit.setMe(store.local().prenom); audit.record(prev, next); });
  // juste après une mise à jour : on le dit, et on nettoie l'adresse
  if (/[?&]v=/.test(location.search)) { history.replaceState(null, "", location.pathname + location.hash); setTimeout(() => toast("App mise à jour", "sparkles"), 1200); }
  await store.open();
  let tidyT = null;
  store.onChange(() => {
    clearTimeout(tidyT); tidyT = setTimeout(tidyPayers, 2500);
    render();
    refreshSheet();
    if (sync.isOn() && store.dirtyItems().length) { clearTimeout(pushTimer); pushTimer = setTimeout(() => sync.syncNow(), 2500); }
  });
  sync.onStatus(render);
  engine.onBusy(render);
  engine.onGmail(render);
  const fromLink = readConfigLink();
  try { const r = await fetch("img/icons.json", { cache: "no-cache" }); if (r.ok) { const set = await r.json(); setIconSet(set); tourImgs = set.tour || {}; checkImgs = set.check || {}; } } catch { /* pas encore d'icônes */ }
  render();
  try {
    if (await sync.init(store.local())) { await sync.syncNow(); engine.retryWaiting(); }
  } catch (e) { console.warn(e); }
  const cid = engine.settings().gmailClientId;
  if (cid) gmail.preload(cid);
  if (fromLink && !sync.isOn()) openSetup("sync");
  else if (!store.local().setupDone && !ui.sheet) openSetup(null);
  else if ((store.local().tourSeen || 0) < TOUR_V && !ui.sheet) setTimeout(openTour, 700);
  setInterval(() => { if (document.visibilityState === "visible") sync.syncNow(); }, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { sync.syncNow(); checkUpdate(); setTimeout(onBackToApp, 800); } });
  setTimeout(resumeNow, 2500);
  setTimeout(() => { ensureDailyCheck(); maybeChecklistAI(); }, 1200);
  window.addEventListener("pageshow", (e) => { if (e.persisted) checkUpdate(); });
  setInterval(checkUpdate, 30 * 60 * 1000);
  setTimeout(checkUpdate, 1500);
}
start();
