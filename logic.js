// Calculs purs : dates, montants, versions, budget, tuiles, alertes, agenda, transporteurs.

export const DEFAULT_LOTS = [
  "Maître d'œuvre", "Terrassement / VRD", "Gros œuvre", "Charpente / couverture",
  "Menuiseries extérieures", "Électricité", "Plomberie / chauffage", "Isolation / plâtrerie",
  "Menuiseries intérieures", "Carrelage / sols", "Peinture", "Cuisine", "Salle de bain",
  "Photovoltaïque", "Extérieurs", "Équipement / mobilier", "Taxes et frais", "Divers",
];

export const KINDS = {
  devis:    { label: "Devis",           icon: "file-text",     color: "violet" },
  facture:  { label: "Facture",         icon: "receipt",       color: "blue" },
  commande: { label: "Commande",        icon: "package",       color: "amber" },
  paiement: { label: "Paiement direct", icon: "cash-banknote", color: "teal" },
  courrier: { label: "Courrier",        icon: "mail",          color: "gray" },
  autre:    { label: "Document",        icon: "file-description", color: "gray" },
};

export const STATUS = {
  inconnu:       { label: "À confirmer",   color: "gray" },
  a_payer:       { label: "À payer",       color: "amber" },
  payee:         { label: "Payée",         color: "green" },
  reglee_direct: { label: "Réglée direct", color: "teal" },
  en_attente:    { label: "En attente",    color: "amber" },
  signe:         { label: "Signé",         color: "green" },
  refuse:        { label: "Refusé",        color: "red" },
};

// ---------- dates ----------
const z = (n) => String(n).padStart(2, "0");
export const iso = (d) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
export const today = () => iso(new Date());
export function parseISO(s) {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
export function addDays(s, n) {
  const d = parseISO(s);
  if (!d) return null;
  d.setDate(d.getDate() + n);
  return iso(d);
}
export function addYears(s, n) {
  const d = parseISO(s);
  if (!d) return null;
  d.setFullYear(d.getFullYear() + n);
  return iso(d);
}
export const daysUntil = (s) => (s ? Math.round((parseISO(s) - parseISO(today())) / 86400000) : null);
export const validDate = (s) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && parseISO(s) ? s : null);
export function shortDate(s) {
  const d = parseISO(s);
  return d ? d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "";
}
export function longDate(s) {
  const d = parseISO(s);
  return d ? d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }) : "";
}
export function relDays(s) {
  const n = daysUntil(s);
  if (n == null) return "";
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "demain";
  if (n === -1) return "hier";
  if (n > 0) return `dans ${n} j`;
  return `il y a ${-n} j`;
}

// ---------- montants ----------
export const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/\s/g, "").replace(",", "."));
  return isFinite(n) ? Math.round(n * 100) / 100 : null;
};
export function eur(n, compact) {
  if (n == null || isNaN(n)) return "—";
  const r = Math.round(n * 100) / 100;
  const whole = Math.abs(r % 1) < 0.005;
  return new Intl.NumberFormat("fr-FR", {
    style: "currency", currency: "EUR",
    minimumFractionDigits: whole || compact ? 0 : 2,
    maximumFractionDigits: whole || compact ? 0 : 2,
  }).format(r);
}
export const signedEur = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + eur(Math.abs(n));
export function ttcOf(d) {
  if (d.ttc != null) return +d.ttc;
  if (d.ht != null) return +d.ht + (+d.tva || 0);
  return 0;
}
export function tvaOf(d) {
  if (d.tva != null) return +d.tva;
  if (d.ttc != null && d.ht != null) return Math.round((+d.ttc - +d.ht) * 100) / 100;
  return 0;
}
export const netOf = (d) => Math.max(0, ttcOf(d) - (+d.retenue || 0)); // ce qui se paie maintenant
export const isPaid = (d) => d.status === "payee" || d.status === "reglee_direct";
export const SPEND = ["facture", "commande", "paiement"];

// ---------- noms ----------
export const norm = (s) =>
  (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/\b(sarl|sas|sasu|eurl|sa|ets|entreprise|societe|ste)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export function sameName(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  return x === y || (x.length > 3 && y.includes(x)) || (y.length > 3 && x.includes(y));
}

// ---------- versions ----------
const vkey = (d) => [d.forcedLatestAt || 0, d.date || "", d.createdAt || 0];
function cmpV(a, b) {
  const A = vkey(a), B = vkey(b);
  for (let i = 0; i < 3; i++) { if (A[i] < B[i]) return -1; if (A[i] > B[i]) return 1; }
  return 0;
}
export function versionsOf(d, docs) {
  if (!d.groupId) return [d];
  return docs.filter((x) => x.type === "doc" && !x.deleted && x.groupId === d.groupId).sort(cmpV);
}
export function currentDocs(all) {
  const docs = all.filter((x) => x.type === "doc" && !x.deleted);
  const latest = {};
  for (const d of docs) {
    if (!d.groupId) continue;
    if (!latest[d.groupId] || cmpV(latest[d.groupId], d) < 0) latest[d.groupId] = d;
  }
  return docs.filter((d) => !d.groupId || latest[d.groupId].id === d.id);
}
export const isCurrent = (d, all) => !d.groupId || versionsOf(d, all).at(-1).id === d.id;

// ---------- transporteurs ----------
const CARRIERS = {
  colissimo: { name: "Colissimo", url: (n) => `https://www.laposte.fr/outils/suivre-vos-envois?code=${n}` },
  laposte: { name: "La Poste", url: (n) => `https://www.laposte.fr/outils/suivre-vos-envois?code=${n}` },
  chronopost: { name: "Chronopost", url: (n) => `https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=${n}` },
  ups: { name: "UPS", url: (n) => `https://www.ups.com/track?loc=fr_FR&tracknum=${n}` },
  dhl: { name: "DHL", url: (n) => `https://www.dhl.com/fr-fr/home/tracking.html?tracking-id=${n}` },
  dpd: { name: "DPD", url: (n) => `https://trace.dpd.fr/fr/trace/${n}` },
  gls: { name: "GLS", url: (n) => `https://gls-group.com/FR/fr/suivi-colis?match=${n}` },
  fedex: { name: "FedEx", url: (n) => `https://www.fedex.com/fedextrack/?trknbr=${n}` },
  mondialrelay: { name: "Mondial Relay", url: (n) => `https://www.mondialrelay.fr/suivi-de-colis/?numeroExpedition=${n}` },
  geodis: { name: "Geodis", url: (n) => `https://geodis.com/fr/suivi?tracking=${n}` },
  tnt: { name: "TNT", url: (n) => `https://www.tnt.com/express/fr_fr/site/outils-expedition/suivi.html?searchType=con&cons=${n}` },
};
export function carrierOf(number, hint) {
  const n = (number || "").replace(/\s/g, "").toUpperCase();
  const h = norm(hint);
  let key = Object.keys(CARRIERS).find((k) => h && (h.includes(k) || h.includes(norm(CARRIERS[k].name))));
  if (!key && n) {
    if (/^1Z[0-9A-Z]{16}$/.test(n)) key = "ups";
    else if (/^(JJD|JVGL)\w+$/.test(n) || /^\d{10}$/.test(n)) key = "dhl";
    else if (/^\d[A-Z]\d{11}$/.test(n) || /^[A-Z]{2}\d{9}FR$/.test(n)) key = "colissimo";
    else if (/^\d{14}$/.test(n)) key = "dpd";
    else if (/^\d{12}$/.test(n)) key = "fedex";
  }
  const c = key ? CARRIERS[key] : null;
  return {
    name: c ? c.name : hint || "Transporteur",
    url: n ? (c ? c.url(encodeURIComponent(n)) : `https://parcelsapp.com/fr/tracking/${encodeURIComponent(n)}`) : null,
  };
}
export function trackingUrl(d) {
  if (d.trackingUrl && /^https:\/\//i.test(d.trackingUrl)) return d.trackingUrl;
  return carrierOf(d.trackingNumber, d.carrier).url;
}

// ---------- retours ----------
export function returnInfo(d) {
  if (d.kind !== "commande" || d.returnNone || d.returnDone) return null;
  if (d.returnDeadline) return { deadline: d.returnDeadline, exact: true, days: d.returnDays };
  if (d.returnDays == null) return null;
  if (d.deliveredDate) return { deadline: addDays(d.deliveredDate, d.returnDays), exact: true, days: d.returnDays, isDefault: d.returnDefault };
  return { deadline: d.expectedDate ? addDays(d.expectedDate, d.returnDays) : null, exact: false, days: d.returnDays, isDefault: d.returnDefault };
}

// ---------- budget ----------
export function computeBudget(all, settings) {
  const docs = currentDocs(all);
  const byGroup = {};
  for (const d of all) if (d.type === "doc" && !d.deleted) byGroup[d.id] = d.groupId || d.id;
  const devis = docs.filter((d) => d.kind === "devis");
  const signed = devis.filter((d) => d.status === "signe");
  const spend = docs.filter((d) => SPEND.includes(d.kind));
  let paid = 0, toPay = 0, unknown = 0, tva = 0, retenue = 0, direct = 0, spent = 0;
  for (const d of spend) {
    const t = ttcOf(d), r = +d.retenue || 0;
    spent += t;
    tva += tvaOf(d);
    if (d.status === "payee" || d.status === "reglee_direct") {
      paid += t - (r && !d.retenueVersee ? r : 0);
      if (d.status === "reglee_direct") direct += t;
      if (r && !d.retenueVersee) retenue += r;
    } else if (d.status === "a_payer") { toPay += t - r; retenue += r; }
    else { unknown += t - r; retenue += r; }
  }
  const linked = {};
  for (const d of spend) if (d.devisId) { const g = byGroup[d.devisId] || d.devisId; linked[g] = (linked[g] || 0) + ttcOf(d); }
  let remainingDevis = 0;
  const devisProgress = {};
  for (const q of devis) {
    const g = q.groupId || q.id;
    const inv = linked[g] || 0;
    devisProgress[q.id] = { invoiced: inv, ratio: ttcOf(q) ? inv / ttcOf(q) : 0, over: inv - ttcOf(q) };
    if (q.status === "signe") remainingDevis += Math.max(0, ttcOf(q) - inv);
  }
  const lots = {};
  const L = (n) => lots[n] || (lots[n] = { lot: n, devis: 0, spent: 0, paid: 0 });
  for (const q of signed) L(q.lot || "Divers").devis += ttcOf(q);
  for (const d of spend) { const o = L(d.lot || "Divers"); o.spent += ttcOf(d); if (isPaid(d)) o.paid += ttcOf(d); }
  const funding = (settings.funding || []).reduce((t, f) => t + (num(f.amount) || 0), 0);
  const budget = num(settings.budget) || funding || 0;
  const engaged = spent + remainingDevis;
  const byPayer = {};
  for (const d of spend) if (isPaid(d)) { const k = canonPayer(d.paidBy, settings).name || "Non précisé"; byPayer[k] = (byPayer[k] || 0) + ttcOf(d); }
  return {
    paid, toPay, unknown, tva, retenue, direct, spent, remainingDevis, engaged, budget, funding, byPayer,
    margin: budget ? budget - engaged : null,
    signedTotal: signed.reduce((s, d) => s + ttcOf(d), 0),
    pendingTotal: devis.filter((d) => d.status !== "signe" && d.status !== "refuse").reduce((s, d) => s + ttcOf(d), 0),
    devisProgress,
    lots: Object.values(lots).sort((a, b) => Math.max(b.devis, b.spent) - Math.max(a.devis, a.spent)),
  };
}

// ---------- tuiles « à trancher » ----------
// ---------- qui paie ----------
// « Payeurs » des réglages : un par ligne, ses autres noms après « : »  (ex. « Parents : Elisabeth »)
export const DEFAULT_PAYERS = "Floriane : Flo\nYoann\nParents : Elisabeth";
export function payerGroups(settings) {
  const txt = typeof settings?.payers === "string" ? settings.payers : DEFAULT_PAYERS;
  return txt.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [name, rest = ""] = l.split(/\s*:\s*/);
    return { name: name.trim(), aliases: [name, ...rest.split(/[,;]/)].map((x) => norm(x)).filter(Boolean) };
  }).filter((g) => g.name);
}
// « C/C » (compte courant) est retiré du nom sans deviner le moyen de paiement
const PAY_MODES = [[/esp[eè]ces?/i, "especes"], [/ch[eè]que/i, "cheque"], [/\b(cb|carte)\b/i, "carte"], [/virement|\bvir\b/i, "virement"], [/\bc\s*\/\s*c\b/i, null]];
// « Espèces Flo + Elisabeth » → { name: "Floriane + Parents", how: "especes" }
export function canonPayer(raw, settings) {
  if (!raw) return { name: null, how: null };
  let t = String(raw), how = null;
  for (const [re, m] of PAY_MODES) if (re.test(t)) { how = how || m; t = t.replace(re, " "); }
  const groups = payerGroups(settings);
  const names = t.split(/\+|&|,|\bet\b/i).map((x) => x.trim()).filter(Boolean).map((part) => {
    const n = norm(part);
    const g = groups.find((x) => x.aliases.includes(n)) || (n.length >= 3 && groups.find((x) => x.aliases.some((a) => a.startsWith(n) || n.startsWith(a + " "))));
    return g ? g.name : part.charAt(0).toUpperCase() + part.slice(1);
  });
  const uniq = [...new Set(names)];
  return { name: uniq.join(" + ") || null, how };
}
export function payersOf(all, settings) {
  const n = {};
  for (const g of payerGroups(settings)) n[g.name] = 0;
  for (const d of all) if (d.type === "doc" && !d.deleted && d.paidBy) { const k = canonPayer(d.paidBy, settings).name; if (k) n[k] = (n[k] || 0) + 1; }
  return Object.keys(n).sort((a, b) => n[b] - n[a]);
}
export function computeTiles(all, settings) {
  const docs = currentDocs(all);
  const tiles = [];
  const payers = payersOf(all, settings);
  const snoozed = (d, k) => d.snooze && d.snooze[k] && d.snooze[k] > today();
  const lots = settings.lots || DEFAULT_LOTS;
  const direct = docs.filter((d) => d.status === "reglee_direct" && !d.isMoe);
  for (const d of docs) {
    if (d.analysis === "pending" || d.analysis === "running" || d.demoHidden) continue;
    if (d.analysis === "error") { tiles.push({ key: "err", d, kind: "error" }); continue; }
    const doubt = (d.doubts || []).find((x) => !x.done);
    if (doubt) { tiles.unshift({ key: "doubt", d, kind: "doubt", doubt }); continue; }
    if (["facture", "commande"].includes(d.kind) && d.status === "inconnu" && ttcOf(d)) tiles.push({ key: "paid", d, kind: "paid" });
    if (d.kind === "devis" && d.status === "inconnu") tiles.push({ key: "signed", d, kind: "signed" });
    if (!d.lot && ["devis", "facture", "commande", "paiement"].includes(d.kind)) tiles.push({ key: "lot", d, kind: "lot", lots });
    if (d.kind === "facture" && d.status === "a_payer" && !d.dueDate && !snoozed(d, "due")) tiles.push({ key: "due", d, kind: "due" });
    if (d.kind === "commande" && d.delivery === "a_livrer" && !snoozed(d, "deliv")) {
      const late = d.expectedDate ? daysUntil(d.expectedDate) <= 0 : d.date && daysUntil(addDays(d.date, 7)) <= 0;
      if (late) tiles.push({ key: "deliv", d, kind: "deliv" });
    }
    if (d.kind === "commande" && d.returnDefault && !d.returnConfirmed && !d.returnNone) tiles.push({ key: "ret", d, kind: "ret" });
    if (d.ask && d.ask.text && !d.ask.done) tiles.push({ key: "ask", d, kind: "ask" });
    if (["facture", "paiement"].includes(d.kind) && isPaid(d) && !d.paidBy && !d.payerAsked && payers.length) tiles.push({ key: "payer", d, kind: "payer", payers: payers.slice(0, 4) });
    if (d.kind === "facture" && d.isMoe && direct.length && !d.moeChecked) {
      const sum = direct.reduce((s, x) => s + ttcOf(x), 0);
      tiles.push({ key: "moe", d, kind: "moe", sum, count: direct.length });
    }
    if (d.kind === "facture" && !d.devisId && !d.noDevisLink) {
      const q = docs.find((x) => x.kind === "devis" && x.status !== "refuse" && sameName(x.supplier, d.supplier));
      if (q) tiles.push({ key: "link", d, kind: "link", devis: q });
    }
  }
  for (const m of all) {
    if (m.type !== "mail" || m.deleted || !m.relevant || m.lot || m.lotAsked) continue;
    tiles.push({ key: "mlot", d: m, kind: "mlot", lots });
  }
  return tiles;
}

// ---------- alertes ----------
export function computeAlerts(all, settings) {
  const docs = currentDocs(all);
  const B = computeBudget(all, settings);
  const out = [];
  for (const d of docs) {
    if (SPEND.includes(d.kind) && d.status === "a_payer" && d.dueDate) {
      const n = daysUntil(d.dueDate);
      if (n < 0) out.push({ lvl: "red", icon: "alert-triangle", t: `En retard : ${eur(netOf(d))}`, s: `${d.supplier || d.title} · échéance ${shortDate(d.dueDate)}`, id: d.id });
      else if (n <= 7) out.push({ lvl: "amber", icon: "clock", t: `À payer ${relDays(d.dueDate)} : ${eur(netOf(d))}`, s: d.supplier || d.title, id: d.id });
    }
    const r = returnInfo(d);
    if (r && r.deadline) {
      const n = daysUntil(r.deadline);
      if (n >= 0 && n <= 3) out.push({ lvl: "amber", icon: "arrow-back-up", t: `Retour possible jusqu'au ${shortDate(r.deadline)}`, s: d.title, id: d.id });
    }
    if (d.kind === "commande" && d.delivery === "a_livrer" && d.expectedDate && daysUntil(d.expectedDate) < -2)
      out.push({ lvl: "amber", icon: "truck-delivery", t: "Colis en retard", s: `${d.title} · prévu ${shortDate(d.expectedDate)}`, id: d.id });
    if (d.kind === "devis" && B.devisProgress[d.id] && B.devisProgress[d.id].over > 1 && ttcOf(d))
      out.push({ lvl: "red", icon: "alert-triangle", t: `Dépassement de devis ${signedEur(B.devisProgress[d.id].over)}`, s: d.supplier || d.title, id: d.id });
    if (d.moeConflict)
      out.push({ lvl: "red", icon: "building-community", t: "À vérifier avec le maître d'œuvre", s: "Facture qui ignore un paiement fait en direct", id: d.id });
    if (d.groupId && d.versionSeen === false) {
      const vs = versionsOf(d, all);
      const prev = vs.at(-2);
      if (prev) out.push({ lvl: "violet", icon: "refresh", t: `Nouvelle version · ${d.supplier || d.title}`, s: ttcOf(d) && ttcOf(prev) ? `${signedEur(ttcOf(d) - ttcOf(prev))} par rapport à la précédente` : "Touchez pour comparer", id: d.id, compare: true });
    }
  }
  // doublons
  const seen = {};
  for (const d of docs) {
    if (!["facture", "devis"].includes(d.kind) || !d.number) continue;
    const k = d.kind + "|" + norm(d.supplier) + "|" + norm(d.number);
    if (seen[k]) out.push({ lvl: "amber", icon: "copy", t: "Doublon possible", s: `${d.supplier} · n° ${d.number}`, id: d.id });
    seen[k] = true;
  }
  if (B.budget && B.engaged > B.budget)
    out.push({ lvl: "red", icon: "wallet", t: `Budget dépassé de ${eur(B.engaged - B.budget)}`, s: "Devis signés et dépenses comprises", tab: "factures" });
  if (settings.receptionDate && B.retenue > 0) {
    const rel = addYears(settings.receptionDate, 1);
    const n = daysUntil(rel);
    if (n <= 30) out.push({ lvl: "gray", icon: "shield-check", t: `Retenues de garantie : ${eur(B.retenue)}`, s: `À verser aux artisans à partir du ${shortDate(rel)}, si les réserves sont levées`, tab: "factures" });
  }
  const order = { red: 0, amber: 1, violet: 2, gray: 3 };
  return out.sort((a, b) => order[a.lvl] - order[b.lvl]);
}

// ---------- agenda ----------
export function computeAgenda(all, settings) {
  const docs = currentDocs(all);
  const ev = [];
  for (const e of all) if (e.type === "event" && !e.deleted && e.date) ev.push({ date: e.date, time: e.time, title: e.title, kind: "rdv", color: "coral", icon: "calendar-event", eventId: e.id, docId: e.docId });
  for (const d of docs) {
    if (SPEND.includes(d.kind) && (d.status === "a_payer" || d.status === "inconnu") && d.dueDate)
      ev.push({ date: d.dueDate, title: `Payer ${d.supplier || d.title}`, sub: eur(netOf(d)) + (d.status === "inconnu" ? " · à confirmer" : ""), kind: "pay", color: "blue", icon: "receipt", docId: d.id });
    if (d.kind === "commande" && d.delivery === "a_livrer" && d.expectedDate)
      ev.push({ date: d.expectedDate, title: `Livraison · ${d.title}`, kind: "deliv", color: "amber", icon: "truck-delivery", docId: d.id });
    const r = returnInfo(d);
    if (r && r.deadline) ev.push({ date: r.deadline, title: `Fin des retours · ${d.title}`, sub: r.exact ? "" : "date estimée", kind: "ret", color: "amber", icon: "arrow-back-up", docId: d.id });
  }
  if (settings.receptionDate) {
    ev.push({ date: settings.receptionDate, title: "Réception des travaux", kind: "rdv", color: "coral", icon: "building-community" });
    const B = computeBudget(all, settings);
    if (B.retenue > 0) ev.push({ date: addYears(settings.receptionDate, 1), title: "Retenues de garantie à verser", sub: eur(B.retenue), kind: "pay", color: "blue", icon: "shield-check" });
  }
  return ev.sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
}

// ---------- export calendrier (.ics) ----------
export function toICS(events) {
  const esc = (s) => String(s || "").replace(/[\\;,]/g, (m) => "\\" + m).replace(/\n/g, "\\n");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Tete libre//Chantier//FR", "CALSCALE:GREGORIAN"];
  events.forEach((e, i) => {
    const d = e.date.replace(/-/g, "");
    const uid = `${d}-${i}-${(e.docId || e.eventId || e.todoId || "x")}@tete-libre`;
    lines.push("BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${stamp}`);
    if (e.time && /^\d{2}:\d{2}$/.test(e.time)) {
      const t = e.time.replace(":", "") + "00";
      lines.push(`DTSTART:${d}T${t}`, "DURATION:PT1H");
    } else {
      const next = addDays(e.date, 1).replace(/-/g, "");
      lines.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`);
    }
    lines.push(`SUMMARY:${esc(e.title)}`);
    if (e.sub) lines.push(`DESCRIPTION:${esc(e.sub)}`);
    lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(e.title)}`, `TRIGGER:${e.alarm || "-P1D"}`, "END:VALARM", "END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}
