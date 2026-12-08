// Tête libre · pense-bêtes administratifs de fin de chantier (maison neuve, France, Alsace)
// Une base vérifiée (liens officiels) que ChatGPT trie et complète selon le chantier.
import { addDays, addYears, daysUntil, today } from "./logic.js";

const SP = "https://www.service-public.gouv.fr/particuliers/vosdroits/";
const L_DAACT = { label: "La DAACT sur Service Public", url: SP + "F1997" };
const L_GARANTIES = { label: "Les garanties après la réception", url: SP + "F2958" };
const L_IMPOTS = { label: "Je fais construire : que déclarer ? (impots.gouv)", url: "https://www.impots.gouv.fr/particulier/questions/je-fais-construire-un-logement-que-dois-je-declarer-et-sur-quel-formulaire" };

export const CATS = {
  mairie: { label: "Mairie", icon: "building-community", color: "blue" },
  impots: { label: "Impôts", icon: "receipt-tax", color: "violet" },
  garanties: { label: "Réception et garanties", icon: "shield-check", color: "green" },
  energie: { label: "Énergie et réseaux", icon: "bolt", color: "amber" },
  demarches: { label: "Démarches", icon: "id", color: "teal" },
  maison: { label: "La maison", icon: "home", color: "coral" },
};

// recep : jours après la réception pour l'échéance conseillée (null = pas de date)
export const CHECKS = [
  { key: "daact", cat: "mairie", prio: 5, recep: 30, q: "As-tu déposé la DAACT en mairie ?", short: "Déposer la DAACT en mairie",
    why: "C'est la déclaration de fin de travaux : elle dit à la mairie que la maison est finie et conforme au permis.",
    steps: ["Remplir le formulaire Cerfa 13408 (en ligne ou papier).", "Joindre l'attestation RE2020 de fin de travaux et, si ton permis en demandait une, l'attestation parasismique.", "Le déposer en mairie (ou en ligne) et garder le récépissé.", "La mairie a 3 mois pour contester la conformité."],
    links: [L_DAACT] },
  { key: "re2020", cat: "mairie", prio: 5, recep: 21, q: "As-tu l'attestation RE2020 de fin de travaux ?", short: "Obtenir l'attestation RE2020 de fin de travaux",
    why: "Obligatoire pour une maison neuve : elle se joint à la DAACT. Elle reprend le test d'étanchéité à l'air et la vérification de la ventilation.",
    steps: ["La demander au thermicien ou au diagnostiqueur qui a fait le test d'étanchéité.", "Vérifier qu'elle porte bien le nom et l'adresse du chantier.", "La garder avec la DAACT."], links: [L_DAACT] },
  { key: "parasismique", cat: "mairie", prio: 4, recep: 21, q: "Ton permis demandait-il une attestation parasismique ? L'as-tu pour la fin des travaux ?", short: "Récupérer l'attestation parasismique de fin de travaux",
    why: "Dans les zones sismiques 3 et 4 (une grande partie de l'Alsace), une maison neuve demande souvent une attestation au permis et une autre à la fin.",
    steps: ["Regarder si une attestation parasismique a été jointe au permis de construire.", "Si oui, demander celle de fin de travaux au contrôleur technique ou au maître d'œuvre.", "La joindre à la DAACT."],
    links: [{ label: "Construction et risque sismique (ministère)", url: "https://www.ecologie.gouv.fr/politiques-publiques/construction-risques-sismiques" }, L_DAACT] },
  { key: "numero", cat: "mairie", prio: 2, recep: null, q: "La maison a-t-elle son numéro de rue officiel ?", short: "Demander le numéro de rue en mairie",
    why: "La Poste, Enedis, la fibre et les GPS en ont besoin pour trouver la maison.",
    steps: ["Demander le certificat de numérotage à la mairie de Pfaffenheim.", "Poser le numéro bien visible depuis la rue.", "Le communiquer aux fournisseurs (électricité, eau, internet)."], links: [] },
  { key: "assainissement", cat: "mairie", prio: 3, recep: 30, q: "Le branchement aux égouts a-t-il été contrôlé ?", short: "Faire contrôler le branchement aux égouts",
    why: "Beaucoup de communes demandent un contrôle de conformité du raccordement. En Alsace, c'est souvent le SDEA qui s'en occupe.",
    steps: ["Demander en mairie qui gère l'assainissement à Pfaffenheim.", "Prendre rendez-vous pour le contrôle de conformité.", "Garder le certificat : il sera demandé en cas de vente."], links: [] },
  { key: "impots", cat: "impots", prio: 5, recep: 75, q: "As-tu déclaré la maison aux impôts (Gérer mes biens immobiliers) ?", short: "Déclarer la maison sur impots.gouv (90 jours)",
    why: "À faire dans les 90 jours après l'achèvement : c'est ce qui ouvre l'exonération de taxe foncière pendant 2 ans.",
    steps: ["Se connecter à son espace sur impots.gouv.fr.", "Aller dans « Biens immobiliers ».", "Remplir la déclaration de construction nouvelle (elle sert aussi pour la taxe d'aménagement).", "Garder l'accusé de réception."],
    links: [L_IMPOTS, { label: "Obligations déclaratives (impots.gouv)", url: "https://www.impots.gouv.fr/particulier/obligations-declaratives-0" }] },
  { key: "taxe-amenagement", cat: "impots", prio: 4, recep: 90, q: "As-tu prévu le paiement de la taxe d'aménagement ?", short: "Prévoir la taxe d'aménagement",
    why: "Elle est calculée avec la déclaration aux impôts et se paie environ 90 jours après l'achèvement, en deux fois si elle dépasse 1 500 €.",
    steps: ["Faire la déclaration de construction sur impots.gouv (elle sert de base).", "Guetter l'avis de paiement.", "Mettre l'argent de côté : le montant dépend surtout de la surface."], links: [L_IMPOTS] },
  { key: "occupation", cat: "impots", prio: 3, recep: null, q: "As-tu déclaré la maison comme résidence principale aux impôts ?", short: "Faire la déclaration d'occupation",
    why: "Depuis 2023, les propriétaires déclarent comment leurs logements sont occupés. Un changement se déclare avant le 1er juillet de l'année suivante.",
    steps: ["Dans « Biens immobiliers » sur impots.gouv, choisir « Déclaration d'occupation ».", "Indiquer la maison comme résidence principale.", "Signaler aussi l'ancien logement s'il change de situation."],
    links: [{ label: "La déclaration d'occupation (impots.gouv)", url: "https://www.impots.gouv.fr/particulier/la-declaration-doccupation" }] },
  { key: "pv", cat: "garanties", prio: 5, recep: 0, q: "Le PV de réception est-il signé, avec chaque défaut écrit en réserve ?", short: "Signer le PV de réception avec les réserves",
    why: "La réception fait démarrer toutes les garanties. Un défaut visible non écrit sur le PV est ensuite difficile à faire reprendre.",
    steps: ["Faire le tour pièce par pièce avec le maître d'œuvre et chaque entreprise.", "Écrire chaque défaut, même petit, avec des photos.", "Garder un exemplaire signé par entreprise."], links: [L_GARANTIES] },
  { key: "reserves", cat: "garanties", prio: 4, recep: 60, q: "Les réserves de la réception sont-elles toutes levées ?", short: "Suivre la levée des réserves",
    why: "Chaque réserve doit être reprise dans le délai convenu. Sans réponse, une lettre recommandée met l'entreprise en demeure.",
    steps: ["Lister les réserves par entreprise avec une date limite.", "Relancer par écrit à l'échéance.", "Faire constater la levée par écrit (date et signature)."], links: [L_GARANTIES] },
  { key: "gpa", cat: "garanties", prio: 4, recep: 330, q: "As-tu noté les défauts apparus depuis la réception ?", short: "Signaler les défauts avant la fin de l'année de parfait achèvement",
    why: "Pendant un an après la réception, l'entreprise doit réparer tout défaut signalé par écrit (lettre recommandée).",
    steps: ["Noter chaque défaut avec une photo datée.", "L'envoyer par lettre recommandée à l'entreprise concernée.", "Faire un dernier tour complet un mois avant l'anniversaire de la réception."], links: [L_GARANTIES] },
  { key: "retenue", cat: "garanties", prio: 3, recep: 365, q: "As-tu prévu la retenue de garantie pour les artisans ?", short: "Gérer la retenue de garantie",
    why: "Les 5 % retenus (au plus) reviennent à l'artisan un an après la réception, sauf réserve non levée et opposition motivée.",
    steps: ["Lister les retenues par artisan.", "Vérifier à un an que les réserves sont levées.", "Verser ou débloquer la retenue, ou écrire pourquoi tu t'y opposes."], links: [L_GARANTIES] },
  { key: "decennale", cat: "garanties", prio: 4, recep: null, q: "As-tu l'attestation décennale de chaque entreprise ?", short: "Rassembler les attestations décennales",
    why: "C'est elle qui te protège 10 ans pour les gros défauts. Elle doit être valable à la date d'ouverture du chantier.",
    steps: ["Demander l'attestation à chaque artisan (l'app a un message prêt).", "Vérifier la date de validité et les activités couvertes.", "Les garder 10 ans avec les factures."],
    links: [{ label: "Garantie décennale (Service Public)", url: SP + "F2034" }] },
  { key: "do", cat: "garanties", prio: 3, recep: 30, q: "As-tu une assurance dommages-ouvrage, et lui as-tu envoyé le PV de réception ?", short: "Envoyer le PV à l'assureur dommages-ouvrage",
    why: "La dommages-ouvrage avance les réparations en cas de gros défaut, sans attendre de savoir qui est responsable. Elle compte aussi si la maison est vendue dans les 10 ans.",
    steps: ["Retrouver le contrat (souscrit avant le début du chantier).", "Envoyer une copie du PV de réception à l'assureur.", "Garder le contrat 10 ans."],
    links: [{ label: "Assurance dommages-ouvrage (Service Public)", url: SP + "F2032" }] },
  { key: "doe", cat: "maison", prio: 3, recep: 30, q: "As-tu récupéré les plans à jour, notices et garanties des équipements ?", short: "Récupérer le dossier de la maison (plans, notices, garanties)",
    why: "Plans tels que construits, schéma électrique, notices de la pompe à chaleur ou de la VMC : indispensables pour l'entretien et les dépannages.",
    steps: ["Demander au maître d'œuvre le dossier des ouvrages exécutés.", "Récupérer les notices et bons de garantie de chaque équipement.", "Les déposer dans l'app pour tout avoir au même endroit."], links: [] },
  { key: "assurance", cat: "maison", prio: 5, recep: 0, q: "La maison est-elle assurée en habitation depuis la remise des clés ?", short: "Assurer la maison en habitation",
    why: "À la réception, c'est toi qui deviens responsable de la maison : elle doit être assurée dès ce jour-là.",
    steps: ["Demander un devis d'assurance habitation avec la surface et les équipements.", "Faire démarrer le contrat au jour de la réception.", "Prévenir l'assureur de l'ancien logement."], links: [] },
  { key: "banque", cat: "maison", prio: 3, recep: 7, q: "As-tu prévenu la banque de la fin des travaux ?", short: "Prévenir la banque (dernier déblocage du prêt)",
    why: "La banque débloque souvent le dernier versement sur justificatif de fin de travaux, et le remboursement complet démarre ensuite.",
    steps: ["Envoyer le PV de réception ou la dernière facture.", "Demander le déblocage du solde.", "Vérifier la date de début du remboursement complet."], links: [] },
  { key: "consuel", cat: "energie", prio: 4, recep: null, q: "As-tu l'attestation Consuel pour l'électricité ?", short: "Obtenir l'attestation Consuel",
    why: "Pour une maison neuve, l'électricité définitive n'est pas mise en service sans cette attestation de conformité.",
    steps: ["Demander à l'électricien s'il l'a envoyée (au moins 20 jours avant la mise en service).", "Garder l'attestation visée.", "Choisir son fournisseur d'électricité pour la mise en service."], links: [{ label: "Consuel", url: "https://www.consuel.com" }] },
  { key: "contrats", cat: "energie", prio: 3, recep: 0, q: "Les contrats d'électricité et d'eau sont-ils à ton nom, et le compteur de chantier résilié ?", short: "Mettre les contrats d'électricité et d'eau à ton nom",
    why: "Le branchement provisoire de chantier continue à facturer tant qu'il n'est pas résilié.",
    steps: ["Relever les index des compteurs le jour de la réception.", "Ouvrir les contrats définitifs à ton nom.", "Résilier le compteur de chantier."], links: [] },
  { key: "dpe", cat: "energie", prio: 2, recep: 30, q: "As-tu récupéré le DPE de la maison neuve ?", short: "Récupérer le DPE",
    why: "Le diagnostic de performance énergétique est fait à la fin des travaux. Il sera demandé pour vendre ou louer.",
    steps: ["Le demander au diagnostiqueur du test d'étanchéité.", "Vérifier l'étiquette énergie.", "Le ranger avec les papiers de la maison."], links: [] },
  { key: "fibre", cat: "maison", prio: 2, recep: null, q: "As-tu demandé le raccordement à internet (fibre) ?", short: "Demander le raccordement internet",
    why: "Le raccordement de la fibre jusqu'à la maison peut prendre plusieurs semaines : mieux vaut s'y prendre tôt.",
    steps: ["Tester l'éligibilité avec l'adresse définitive.", "Choisir un fournisseur et prendre rendez-vous.", "Vérifier que la gaine est prête jusqu'à la prise."], links: [] },
  { key: "adresse", cat: "demarches", prio: 3, recep: 14, q: "As-tu signalé ta nouvelle adresse aux organismes ?", short: "Signaler la nouvelle adresse",
    why: "Un seul service en ligne prévient en même temps impôts, Assurance maladie, Caf, fournisseurs d'énergie… (sauf la liste électorale).",
    steps: ["Utiliser le service « Je change de coordonnées » sur Service Public.", "Prévenir à part la banque, l'employeur et les assurances.", "Prévoir un suivi du courrier chez La Poste si besoin."],
    links: [{ label: "Changement d'adresse en ligne", url: SP + "F11199" }, { label: "Je déménage en France", url: SP + "F14128" }] },
  { key: "carte-grise", cat: "demarches", prio: 3, recep: 30, q: "As-tu changé l'adresse de ta carte grise ?", short: "Changer l'adresse de la carte grise (1 mois)",
    why: "C'est obligatoire dans le mois qui suit le déménagement, et gratuit (une étiquette à coller).",
    steps: ["Aller sur le site de l'ANTS.", "Choisir « Modifier l'adresse sur ma carte grise ».", "Coller l'étiquette reçue par la poste."],
    links: [{ label: "Changer l'adresse de sa carte grise", url: SP + "F12118" }] },
  { key: "electorale", cat: "demarches", prio: 2, recep: null, q: "Es-tu inscrite sur la liste électorale de Pfaffenheim ?", short: "S'inscrire sur la liste électorale",
    why: "Le changement d'adresse en ligne ne s'en occupe pas : il faut une démarche à part.",
    steps: ["Faire la demande en ligne ou en mairie.", "Fournir une pièce d'identité et un justificatif de domicile récent."],
    links: [{ label: "Inscription en ligne sur les listes électorales", url: SP + "R16396" }] },
  { key: "dechets", cat: "maison", prio: 2, recep: null, q: "As-tu tes poubelles et l'accès à la déchetterie ?", short: "Demander les bacs et l'accès à la déchetterie",
    why: "Les bacs et les badges de déchetterie se demandent auprès de la communauté de communes.",
    steps: ["Demander en mairie qui gère les déchets.", "Réserver les bacs (ordures, tri) et le badge de déchetterie."], links: [] },
  { key: "archives", cat: "maison", prio: 1, recep: null, q: "Tous les papiers du chantier sont-ils rangés pour 10 ans ?", short: "Ranger les papiers du chantier pour 10 ans",
    why: "Devis, factures, PV, attestations et contrats servent pour les garanties et en cas de vente.",
    steps: ["Tout déposer dans l'app (photos ou PDF).", "Faire une sauvegarde depuis Réglages → Données.", "Garder les originaux papier importants dans un classeur."], links: [] },
];

export const checkById = (key) => CHECKS.find((c) => c.key === key);

// date conseillée : selon la réception, sinon celle donnée par ChatGPT
export function dueOf(c, settings, ai) {
  const a = ai?.items?.find((x) => x.key === c.key);
  if (a?.due) return a.due;
  const r = settings?.receptionDate;
  if (r && c.recep != null) return addDays(r, c.recep);
  return null;
}

// liste complète : base + ajouts de ChatGPT, avec ce que ChatGPT en pense
export function allChecks(ai) {
  const extra = (ai?.extra || []).map((x) => ({ ...x, extra: true, prio: x.priority || 3, links: [] }));
  return [...CHECKS, ...extra].map((c) => {
    const a = ai?.items?.find((x) => x.key === c.key);
    return a ? { ...c, prio: a.priority || c.prio, relevant: a.relevant, aiWhy: a.why } : c;
  });
}

// une question au hasard, en privilégiant ce qui est important ou proche
export function pick(list, statusOf, settings, ai, avoid) {
  const cand = list.filter((c) => !statusOf(c.key) && c.relevant !== "non");
  if (!cand.length) return null;
  const w = cand.map((c) => {
    const due = dueOf(c, settings, ai);
    const n = due ? daysUntil(due) : null;
    const soon = n == null ? 1 : n < 0 ? 3 : n < 30 ? 2.5 : n < 90 ? 1.5 : 0.7;
    return Math.max(0.2, (c.prio || 3) * soon * (c.key === avoid ? 0.1 : 1));
  });
  let r = Math.random() * w.reduce((t, x) => t + x, 0);
  for (let i = 0; i < cand.length; i++) { r -= w[i]; if (r <= 0) return cand[i]; }
  return cand[0];
}
export { today, addYears };
