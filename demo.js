// Données d'exemple pour découvrir l'app sans rien brancher. Toutes marquées demo:true.
import * as store from "./store.js";
import { today, addDays } from "./logic.js";

export async function loadDemo() {
  const t = today();
  const D = (n) => addDays(t, n);
  const items = [
    { id: "demo_a1", type: "artisan", name: "Élec Ried", emails: ["contact@elec-ried.example"], lot: "Électricité" },
    { id: "demo_a2", type: "artisan", name: "Plomberie Vogel", emails: ["vogel@plomberie.example"], lot: "Plomberie / chauffage" },
    { id: "demo_a3", type: "artisan", name: "Menuiserie Kessler", emails: ["atelier@kessler.example"], lot: "Menuiseries intérieures" },
    { id: "demo_a4", type: "artisan", name: "Cabinet Maîtrise d'œuvre", emails: ["suivi@moe.example"], lot: "Maître d'œuvre", isMoe: true },

    { id: "demo_d1", type: "doc", kind: "devis", title: "Devis électricité", supplier: "Élec Ried", lot: "Électricité", number: "D-2026-041", date: D(-120), ht: 15500, tva: 3100, ttc: 18600, status: "signe", groupId: "demo_d1", analysis: "done", summary: "Installation complète, tableau, 62 points lumineux et prises." },
    { id: "demo_d1b", type: "doc", kind: "devis", title: "Devis électricité révisé", supplier: "Élec Ried", lot: "Électricité", number: "D-2026-041-B", date: D(-6), ht: 16033.33, tva: 3206.67, ttc: 19240, status: "inconnu", groupId: "demo_d1", versionSeen: false, analysis: "done", summary: "Ajout de 4 prises extérieures et d'un radiateur sèche-serviettes.",
      compare: { demo_d1: { summary: "+4 prises extérieures et sèche-serviettes, +640 € TTC", delta_ht: 533.33, delta_ttc: 640, changes: [
        { change: "ajout", label: "Prises extérieures étanches", before: null, after: "4 × 62 € HT", delta_ht: 248 },
        { change: "ajout", label: "Alimentation sèche-serviettes salle de bain", before: null, after: "1 × 185 € HT", delta_ht: 185 },
        { change: "modification", label: "Points lumineux", before: "62", after: "64", delta_ht: 100.33 },
      ] } } },
    { id: "demo_d2", type: "doc", kind: "devis", title: "Devis plomberie et chauffage", supplier: "Plomberie Vogel", lot: "Plomberie / chauffage", number: "PV-1187", date: D(-140), ht: 20000, tva: 4000, ttc: 24000, status: "signe", analysis: "done" },
    { id: "demo_d3", type: "doc", kind: "devis", title: "Devis portes intérieures", supplier: "Menuiserie Kessler", lot: "Menuiseries intérieures", number: "K-552", date: D(-30), ht: 6416.67, tva: 1283.33, ttc: 7700, status: "en_attente", analysis: "done" },

    { id: "demo_f1", type: "doc", kind: "facture", title: "Facture acompte électricité", supplier: "Élec Ried", lot: "Électricité", number: "F-0312", date: D(-60), ht: 9300, tva: 1860, ttc: 11160, status: "payee", paidDate: D(-50), devisId: "demo_d1", analysis: "done" },
    { id: "demo_f2", type: "doc", kind: "facture", title: "Situation n°2 électricité", supplier: "Élec Ried", lot: "Électricité", number: "F-0377", date: D(-8), ht: 4320, tva: 864, ttc: 5184, status: "inconnu", devisId: "demo_d1", analysis: "done", summary: "Deuxième situation de travaux, 80 % du chantier électrique." },
    { id: "demo_f3", type: "doc", kind: "facture", title: "Facture plomberie", supplier: "Plomberie Vogel", lot: "Plomberie / chauffage", number: "PV-F-220", date: D(-20), ht: 20316.67, tva: 4063.33, ttc: 24380, retenue: 1219, status: "a_payer", dueDate: D(4), devisId: "demo_d2", analysis: "done", summary: "Facture finale, retenue de garantie de 5 % appliquée." },
    { id: "demo_f4", type: "doc", kind: "facture", title: "Honoraires maîtrise d'œuvre", supplier: "Cabinet Maîtrise d'œuvre", isMoe: true, lot: "Maître d'œuvre", number: "MO-9", date: D(-3), ht: 2500, tva: 500, ttc: 3000, status: "a_payer", dueDate: D(12), analysis: "done" },
    { id: "demo_p1", type: "doc", kind: "paiement", title: "Chèque pose escalier", supplier: "Menuiserie Kessler", lot: "Menuiseries intérieures", date: D(-15), ttc: 1200, status: "reglee_direct", paidDate: D(-15), analysis: "manual" },

    { id: "demo_c1", type: "doc", kind: "commande", title: "Mitigeur douche thermostatique", supplier: "Sanitaire Direct", lot: "Salle de bain", orderNumber: "SD-88213", date: D(-9), ttc: 289, status: "payee", online: true, trackingNumber: "6A12345678901", carrier: "Colissimo", delivery: "livre", deliveredDate: D(-12 + 1), returnDays: 14, returnDefault: true, analysis: "done" },
    { id: "demo_c2", type: "doc", kind: "commande", title: "Suspensions salon ×3", supplier: "LumiDéco", lot: "Équipement / mobilier", orderNumber: "LD-4410", date: D(-5), ttc: 437, status: "payee", online: true, trackingNumber: "1Z999AA10123456784", carrier: "UPS", delivery: "a_livrer", expectedDate: D(2), returnDays: 30, returnInfo: "30 jours pour changer d'avis", analysis: "done" },
    { id: "demo_c3", type: "doc", kind: "commande", title: "Plan de travail cuisine", supplier: "Cuisines & Bois", lot: "Cuisine", orderNumber: "CB-1022", date: D(-25), ttc: 1340, status: "payee", delivery: "a_livrer", expectedDate: D(-1), analysis: "done" },

    { id: "demo_e1", type: "event", title: "Réunion de chantier", date: D(3), time: "09:00" },
    { id: "demo_e2", type: "event", title: "Passage du carreleur (métré)", date: D(9), time: "14:00" },

    { id: "demo_m1", type: "mail", origin: "gmail", relevant: true, seen: false, artisan: "Élec Ried", fromName: "Élec Ried", fromEmail: "contact@elec-ried.example", lot: "Électricité", subject: "Devis révisé suite à votre visite", summary: "Devis révisé : prises extérieures ajoutées", date: new Date(Date.now() - 6 * 864e5).toISOString(), body: "Bonjour,\n\nSuite à votre passage, voici le devis révisé avec les 4 prises extérieures et l'alimentation du sèche-serviettes.\n\nCordialement", docIds: ["demo_d1b"], analysis: "done" },
    { id: "demo_m2", type: "mail", origin: "gmail", relevant: true, seen: true, artisan: "Élec Ried", fromName: "Élec Ried", fromEmail: "contact@elec-ried.example", lot: "Électricité", subject: "Passage jeudi pour les gaines", summary: "Passage jeudi matin, gaines étage", date: new Date(Date.now() - 18 * 864e5).toISOString(), body: "Nous passerons jeudi matin pour tirer les gaines de l'étage.", analysis: "done" },
    { id: "demo_m3", type: "mail", origin: "gmail", relevant: true, seen: false, artisan: "Plomberie Vogel", fromName: "Plomberie Vogel", fromEmail: "vogel@plomberie.example", lot: "Plomberie / chauffage", subject: "Facture finale", summary: "Facture finale, paiement sous 30 jours", date: new Date(Date.now() - 20 * 864e5).toISOString(), body: "Veuillez trouver ci-joint notre facture finale.", docIds: ["demo_f3"], analysis: "done" },
    { id: "demo_m4", type: "mail", origin: "gmail", relevant: true, seen: false, artisan: "Cabinet Maîtrise d'œuvre", fromName: "Cabinet Maîtrise d'œuvre", fromEmail: "suivi@moe.example", lot: "Maître d'œuvre", subject: "Compte rendu de chantier n°14", summary: "CR n°14 : réunion mardi 9h", date: new Date(Date.now() - 2 * 864e5).toISOString(), body: "Prochaine réunion de chantier mardi à 9h. Points : finitions placo étage, reprise seuil porte-fenêtre.", analysis: "done" },
  ].map((x) => ({ ...x, demo: true, createdAt: x.createdAt || Date.now() - Math.random() * 1e8 }));
  await store.putMany(items);
}

export async function clearDemo() {
  const ids = store.all().filter((x) => x.demo && !x.deleted).map((x) => x.id);
  await store.putMany(ids.map((id) => ({ id, deleted: true })));
}
export const hasDemo = () => store.all().some((x) => x.demo && !x.deleted);
