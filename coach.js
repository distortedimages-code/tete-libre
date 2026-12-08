// Tête libre · conseils : avancement par grande étape, choses à garder en tête, messages prêts
import {
  today, addDays, addYears, daysUntil, shortDate, longDate, relDays, eur, ttcOf, netOf, isPaid, SPEND,
  currentDocs, computeBudget, sameName, returnInfo,
} from "./logic.js";

// ---------- avancement ----------
export const PHASES = [
  { key: "etudes", label: "Études", long: "Études et permis", icon: "ruler-measure", re: /archi|permis|thermique|bbio|[ée]tude de sol|parasism/i },
  { key: "gros", label: "Gros œuvre", long: "Terrassement et gros œuvre", icon: "wall", re: /terrass|gros|ma[cç]onn|conduit|[ée]chafaud/i },
  { key: "clos", label: "Hors d'eau", long: "Hors d'eau, hors d'air", icon: "home", re: /charpente|couverture|zingu|toit|menuiseries? ext/i },
  { key: "second", label: "Second œuvre", long: "Réseaux et second œuvre", icon: "bolt", re: /[ée]lectri|pl[aâ]tr|sanitaire|plomb|chauff|clim|pac|isolation|chape|branchement|raccord|photovolt|ventil|vmc/i },
  { key: "finitions", label: "Finitions", long: "Finitions", icon: "paint", re: /carrel|parquet|peint|menuiseries? int|enduit|cuisine|escalier|fa[cç]ade/i },
];

export function progress(all, s) {
  const B = computeBudget(all, s);
  const lots = (s.lots || []).concat(B.lots.map((l) => l.lot)).filter((v, i, a) => a.indexOf(v) === i);
  const phases = PHASES.map((p) => {
    const mine = lots.filter((l) => p.re.test(l)).map((l) => {
      const b = B.lots.find((x) => x.lot === l) || { devis: 0, spent: 0, paid: 0 };
      const weight = Math.max(b.devis, b.spent);
      // facture sans devis connu : on sait que c'est commencé, pas où ça en est
      const pct = !weight ? 0 : b.devis ? Math.min(1, b.spent / b.devis) : 0.5;
      return { lot: l, pct, weight, devis: b.devis, spent: b.spent };
    });
    const w = mine.reduce((t, x) => t + x.weight, 0);
    const pct = w ? mine.reduce((t, x) => t + x.pct * x.weight, 0) / w : 0;
    return { ...p, re: undefined, pct, lots: mine, weight: w };
  });
  const recep = s.receptionDate;
  const recepDone = !!recep && daysUntil(recep) <= 0;
  phases.push({ key: "reception", label: "Réception", long: "Réception des travaux", icon: "key", pct: recepDone ? 1 : 0, lots: [], weight: 0 });
  const garantie = recepDone ? Math.min(1, -daysUntil(recep) / 365) : 0;
  phases.push({ key: "garanties", label: "Garanties", long: "Année de parfait achèvement", icon: "shield-check", pct: garantie, lots: [], weight: 0 });
  // étape en cours = la plus avancée qui a commencé ; avant elle, ce qui reste à facturer est « ouvert »
  let last = -1;
  phases.slice(0, 5).forEach((p, i) => { if (p.pct > 0) last = i; });
  let cur = last < 0 ? 0 : phases[last].pct < 0.95 ? last : last + 1;
  if (cur === 5 && !phases.slice(0, 5).some((p) => p.weight)) cur = 0;
  if (recepDone) cur = garantie >= 1 ? -1 : 6;
  phases.forEach((p, i) => {
    if (cur < 0 || p.pct >= 0.95) p.state = "done";
    else if (i === cur) p.state = "current";
    else if (i < cur) p.state = p.weight ? "open" : "done";
    else p.state = p.pct > 0 ? "started" : "todo";
  });
  const tot = phases.slice(0, 5).reduce((t, p) => t + p.weight, 0);
  const overall = tot ? phases.slice(0, 5).reduce((t, p) => t + p.pct * p.weight, 0) / tot : 0;
  return { phases, current: cur >= 0 ? phases[cur] : null, overall, recep, recepDone };
}

// ---------- dates clés après la réception ----------
export function keyDates(s, all) {
  const r = s.receptionDate;
  if (!r) return [];
  const parasism = (s.lots || []).some((l) => /parasism/i.test(l));
  return [
    { date: addDays(r, 14), title: "Déposer la DAACT en mairie", sub: `Avec l'attestation RE2020${parasism ? " et l'attestation parasismique" : ""}`, icon: "building-community", key: "daact" },
    { date: addDays(r, 75), title: "Déclarer la maison aux impôts", sub: "impots.gouv · Biens immobiliers · avant 90 jours", icon: "receipt-tax", key: "impots" },
    { date: addDays(addYears(r, 1), -30), title: "Tour des défauts avant la fin du parfait achèvement", sub: `Garantie jusqu'au ${shortDate(addYears(r, 1))}`, icon: "shield-check", key: "gpa" },
  ];
}

// ---------- messages prêts ----------
const sign = (me) => `\n\nMerci d'avance,\n${me || ""}`.trimEnd();
export function emailOf(name, all) {
  const a = all.find((x) => x.type === "artisan" && !x.deleted && sameName(x.name, name));
  return a?.emails?.[0] || "";
}
export const MSG = {
  facture: (d, me) => ({ subject: `Facture ${d.title || ""}`.trim(), body: `Bonjour,\n\nPour mon dossier de construction, pourriez-vous m'envoyer la facture correspondant à « ${d.title} »${ttcOf(d) ? ` (${eur(ttcOf(d))})` : ""}${d.paidDate ? `, réglée le ${shortDate(d.paidDate)}` : ""} ?${sign(me)}` }),
  depassement: (d, me, x) => ({ subject: `Facture ${d.number || d.title} et devis`, body: `Bonjour,\n\nVotre facture${d.number ? " n° " + d.number : ""} (${eur(ttcOf(d))}) porte le total facturé à ${eur(x.invoiced)}, alors que le devis signé était de ${eur(x.devis)}, soit ${eur(x.over)} de plus.\nPourriez-vous m'expliquer cette différence et m'envoyer l'avenant ou le détail des travaux supplémentaires ?${sign(me)}` }),
  date: (d, me) => ({ subject: `Date d'intervention · ${d.lot || d.title}`, body: `Bonjour,\n\nPouvez-vous me donner la date prévue de votre intervention pour « ${d.title} »${d.date ? ` (devis du ${shortDate(d.date)})` : ""} ?${sign(me)}` }),
  decennale: (d, me) => ({ subject: "Attestation d'assurance décennale", body: `Bonjour,\n\nPour notre dossier de construction, pourriez-vous m'envoyer votre attestation d'assurance décennale valable à la date d'ouverture du chantier ?${sign(me)}` }),
  colis: (d, me) => ({ subject: `Commande ${d.orderNumber || d.title}`, body: `Bonjour,\n\nMa commande${d.orderNumber ? " n° " + d.orderNumber : ""}${d.date ? ` du ${shortDate(d.date)}` : ""} devait arriver${d.expectedDate ? ` le ${shortDate(d.expectedDate)}` : ""} et je ne l'ai pas reçue. Pouvez-vous me dire où elle en est ?${sign(me)}` }),
  reserve: (d, me, x) => ({ subject: "Garantie de parfait achèvement", body: `Bonjour,\n\nDepuis la réception des travaux du ${shortDate(x.recep)}, j'ai constaté le défaut suivant : … (photo jointe).\nDans le cadre de la garantie de parfait achèvement, pourriez-vous intervenir pour le reprendre ? Merci de me proposer une date.${sign(me)}` }),
  compteRendu: (d, me) => ({ subject: "Compte rendu de chantier", body: `Bonjour,\n\nPourriez-vous m'envoyer le compte rendu de la dernière réunion de chantier, avec le planning à jour des prochaines interventions ?${sign(me)}` }),
};

// ---------- conseils ----------
// renvoie [{ key, page[], prio, icon, color, title, text, todo?, msg?, go? }]
export function tips(all, s, { me = "", dismissed = {} } = {}) {
  const out = [];
  const docs = currentDocs(all);
  const B = computeBudget(all, s);
  const P = progress(all, s);
  const T = today();
  const add = (t) => { if (!dismissed[t.key]) out.push(t); };
  const spend = docs.filter((d) => SPEND.includes(d.kind));

  // paiements
  const late = spend.filter((d) => d.status === "a_payer" && d.dueDate && daysUntil(d.dueDate) < 0);
  if (late.length) add({ key: "late:" + late.length, page: ["factures", "home"], prio: 9, icon: "alert-triangle", color: "red", title: `${late.length} facture${late.length > 1 ? "s" : ""} en retard`, text: `${eur(late.reduce((t, d) => t + netOf(d), 0))} à régler. Si une est déjà payée, coche-la pour garder des comptes justes.`, go: { tab: "factures" }, todo: { title: `Régler ${late[0].supplier || late[0].title} (${eur(netOf(late[0]))})`, date: T } });
  const soon = spend.filter((d) => d.status === "a_payer" && d.dueDate && daysUntil(d.dueDate) >= 0 && daysUntil(d.dueDate) <= 7);
  if (soon.length) add({ key: "soon:" + soon.map((d) => d.id).join(), page: ["factures", "agenda"], prio: 7, icon: "clock", color: "amber", title: `${soon.length} paiement${soon.length > 1 ? "s" : ""} cette semaine`, text: `${eur(soon.reduce((t, d) => t + netOf(d), 0))} au total. Prévois le virement un ou deux jours avant.`, todo: { title: `Virement ${soon[0].supplier || soon[0].title} (${eur(netOf(soon[0]))})`, date: addDays(soon[0].dueDate, -1) } });
  const unknown = spend.filter((d) => d.status === "inconnu" && ttcOf(d));
  if (unknown.length > 2) add({ key: "unk", page: ["factures"], prio: 5, icon: "help-circle", color: "violet", title: `${unknown.length} factures à confirmer`, text: "Payées ou pas ? Un geste par carte sur l'accueil, et le budget devient juste.", go: { tab: "home" } });
  const noDoc = spend.filter((d) => isPaid(d) && !(d.files || []).length && !d.mailId && ttcOf(d) > 300 && !d.noDocOk);
  if (noDoc.length) {
    const d0 = noDoc.sort((a, b) => ttcOf(b) - ttcOf(a))[0];
    add({ key: "nodoc", page: ["factures", "home"], prio: 6, icon: "file-alert", color: "amber", title: `${noDoc.length} paiement${noDoc.length > 1 ? "s" : ""} sans facture`, text: `Garde chaque facture : elles servent pour les garanties et la revente. La plus grosse : ${d0.supplier || d0.title} (${eur(ttcOf(d0))}).`, msg: { key: "facture", id: d0.id, to: d0.supplier }, todo: { title: "Demander les factures manquantes", date: addDays(T, 2) } });
  }
  // budget
  if (B.budget) {
    if (B.margin < 0) add({ key: "budget-over", page: ["factures", "home"], prio: 8, icon: "wallet", color: "red", title: `Budget dépassé de ${eur(-B.margin, 1)}`, text: "Avant de signer un nouveau devis, regarde ce qui peut attendre ou être fait plus tard.", go: { tab: "factures" } });
    else if (B.margin < B.budget * 0.03) add({ key: "budget-tight", page: ["factures", "home"], prio: 6, icon: "wallet", color: "amber", title: `Marge serrée : ${eur(B.margin, 1)}`, text: "Garde une réserve pour les imprévus de fin de chantier (reprises, raccordements, petites fournitures)." });
  }
  // devis
  for (const q of docs.filter((d) => d.kind === "devis" && B.devisProgress[d.id]?.over > 1 && ttcOf(d))) {
    const pr = B.devisProgress[q.id];
    const inv = spend.filter((d) => d.devisId === q.id || d.devisId === q.groupId).sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0] || q;
    add({ key: "over:" + q.id + ":" + Math.round(pr.over), page: ["devis"], prio: 7, icon: "trending-up", color: "red", title: `${q.supplier || q.title} : ${eur(pr.over)} de plus que le devis`, text: "Un dépassement se justifie par un avenant signé. Demande le détail avant de payer le solde.", msg: { key: "depassement", id: inv.id, to: q.supplier, x: { invoiced: pr.invoiced, devis: ttcOf(q), over: pr.over } } });
  }
  const waiting = docs.filter((d) => d.kind === "devis" && d.status === "en_attente" && daysUntil(d.date || T) <= -21);
  if (waiting.length) add({ key: "wait:" + waiting.length, page: ["devis"], prio: 4, icon: "hourglass", color: "amber", title: `${waiting.length} devis en attente depuis plus de 3 semaines`, text: "Beaucoup de devis ne sont valables que 1 à 3 mois : décide, ou demande s'ils tiennent toujours.", todo: { title: `Décider : devis ${waiting[0].supplier || waiting[0].title}`, date: addDays(T, 3) } });
  const lotsStarted = new Set(spend.map((d) => d.lot));
  const toStart = docs.filter((d) => d.kind === "devis" && d.status === "signe" && d.lot && !lotsStarted.has(d.lot) && !all.some((e) => e.type === "event" && !e.deleted && e.docId === d.id));
  if (toStart.length) add({ key: "start:" + toStart[0].id, page: ["devis", "agenda"], prio: 4, icon: "calendar-question", color: "blue", title: `${toStart[0].supplier || toStart[0].lot} : pas encore de date`, text: "Devis signé mais aucune intervention prévue. Demande une date pour caler le planning.", msg: { key: "date", id: toStart[0].id, to: toStart[0].supplier } });
  const pros = [...new Set(docs.filter((d) => d.kind === "devis" && d.status === "signe" && d.supplier && !d.isMoe).map((d) => d.supplier))];
  if (pros.length) add({ key: "decennale", page: ["devis", "home"], prio: 3, icon: "shield-check", color: "teal", title: "Les attestations décennales", text: `Garde l'attestation d'assurance décennale de chaque artisan (${pros.length} avec un devis signé) : c'est elle qui te protège 10 ans après la réception.`, msg: { key: "decennale", to: pros[0] }, todo: { title: "Rassembler les attestations décennales", date: addDays(T, 7) } });

  // agenda
  const evs = all.filter((e) => e.type === "event" && !e.deleted && e.date && daysUntil(e.date) >= 0 && daysUntil(e.date) <= 3);
  if (evs.length) {
    const e = evs.sort((a, b) => a.date.localeCompare(b.date))[0];
    add({ key: "rdv:" + e.id, page: ["agenda", "home"], prio: 6, icon: "calendar-event", color: "coral", title: `${e.title} ${relDays(e.date)}`, text: "Note tes questions avant, prends des photos datées et demande un compte rendu écrit après.", todo: { title: `Préparer : ${e.title}`, date: daysUntil(e.date) > 0 ? addDays(e.date, -1) : T } });
  }
  if (/ma[iî]tr/i.test((s.lots || []).join(" ")) && s.moeName) add({ key: "cr", page: ["agenda"], prio: 2, icon: "notes", color: "gray", title: "Après chaque réunion de chantier", text: "Demande le compte rendu et le planning à jour : c'est la trace écrite qui compte en cas de souci.", msg: { key: "compteRendu", to: s.moeName } });
  const recep = s.receptionDate;
  if (!recep && P.overall >= 0.8) add({ key: "recep-set", page: ["agenda", "home"], prio: 6, icon: "key", color: "violet", title: "La réception approche", text: "Fixe la date avec le maître d'œuvre et note-la dans les réglages : l'app calculera les délais qui suivent.", go: { a: "settings", sec: "chantier" }, todo: { title: "Fixer la date de réception", date: addDays(T, 7) } });
  if (recep && daysUntil(recep) > 0 && daysUntil(recep) <= 45) add({ key: "recep-prep", page: ["agenda", "home"], prio: 8, icon: "checklist", color: "violet", title: `Réception ${relDays(recep)}`, text: "Fais le tour pièce par pièce avec ta liste de défauts et des photos. Au procès-verbal, chaque défaut doit être écrit comme réserve.", todo: { title: "Préparer la liste des réserves", date: addDays(recep, -3) } });
  if (recep && daysUntil(recep) <= 0) {
    for (const k of keyDates(s, all)) {
      const n = daysUntil(k.date);
      if (n < -10 || n > 60) continue;
      add({ key: "kd:" + k.key, page: ["agenda", "home"], prio: n <= 14 ? 8 : 5, icon: k.icon, color: "violet", title: k.title, text: k.key === "impots" ? "À faire dans les 90 jours après l'achèvement : c'est ce qui ouvre l'exonération de taxe foncière de 2 ans." : k.key === "daact" ? `Elle signale à la mairie la fin des travaux. ${k.sub}.` : "Pendant un an après la réception, signale par écrit chaque défaut à l'artisan concerné.", todo: { title: k.title, date: k.date }, msg: k.key === "gpa" ? { key: "reserve", x: { recep } } : null });
    }
  }
  // colis
  for (const d of docs.filter((x) => x.kind === "commande")) {
    const r = returnInfo(d);
    if (r?.deadline && daysUntil(r.deadline) >= 0 && daysUntil(r.deadline) <= 5) add({ key: "ret:" + d.id, page: ["colis", "home"], prio: 7, icon: "arrow-back-up", color: "amber", title: `Retour possible jusqu'au ${shortDate(r.deadline)}`, text: `${d.title} : si tu hésites, c'est le moment de décider.`, todo: { title: `Décider du retour : ${d.title}`, date: addDays(r.deadline, -1) } });
    if (d.delivery === "a_livrer" && d.expectedDate && daysUntil(d.expectedDate) < -2) add({ key: "lateparcel:" + d.id, page: ["colis"], prio: 6, icon: "truck-delivery", color: "amber", title: `${d.title} : en retard`, text: `Prévu le ${shortDate(d.expectedDate)}. Un petit mail suffit souvent à débloquer.`, msg: { key: "colis", id: d.id, to: d.supplier } });
  }
  if (docs.some((d) => d.kind === "commande" && d.delivery === "a_livrer")) add({ key: "parcel-check", page: ["colis"], prio: 1, icon: "package", color: "gray", title: "À la livraison", text: "Ouvre le colis devant le livreur. S'il y a un dégât, écris-le sur le bon avant de signer et prends une photo." });
  // maître d'œuvre
  const gs = all.filter((g) => g.type === "grief" && !g.deleted && g.status !== "regle");
  const an = all.find((x) => x.id === "moe-analysis" && !x.deleted);
  if (gs.length && (!an || (an.createdAt || 0) < Math.max(...gs.map((g) => g.createdAt || 0)))) add({ key: "griefs:" + gs.length, page: ["home"], prio: 4, icon: "alert-triangle", color: "red", title: `${gs.length} souci${gs.length > 1 ? "s" : ""} avec le maître d'œuvre`, text: "Fais-les analyser avec son contrat avant d'en parler : tu sauras ce qui est prévu noir sur blanc.", go: { a: "griefs" } });
  return out.sort((a, b) => b.prio - a.prio);
}
