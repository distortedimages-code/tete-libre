// Appels à ChatGPT (API Responses d'OpenAI) : analyse de documents, tri des mails, comparaison de versions.
import * as sync from "./sync.js";
import { fetchRetry } from "./net.js";

export const MODELS = [
  { id: "gpt-6.1-terra", label: "GPT-6.1 Terra · précis (conseillé)" },
  { id: "gpt-6-luna", label: "GPT-6 Luna · très économique" },
  { id: "gpt-6.2-sol", label: "GPT-6.2 Sol · le plus fin" },
];
export const DEFAULT_MODEL = "gpt-6.1-terra";
export const FAST_MODEL = "gpt-6-luna";

const S = (t) => ({ type: [t, "null"] });
const DATE = { type: ["string", "null"], description: "AAAA-MM-JJ" };

const ITEM = {
  type: "object", additionalProperties: false,
  properties: {
    source: { type: "integer", description: "0 = document principal ou corps du mail ; n = pièce jointe n" },
    kind: { type: "string", enum: ["devis", "facture", "commande", "expedition", "livraison", "courrier", "autre"] },
    title: { type: "string", description: "Titre court et parlant, 2 à 5 mots, ex. « Devis électricité RDC »" },
    supplier: S("string"),
    supplier_email: S("string"),
    is_moe: { type: "boolean" },
    lot: { type: "string" },
    number: S("string"),
    date: DATE,
    amount_ht: S("number"), amount_tva: S("number"), amount_ttc: S("number"), tva_rate: S("number"),
    retenue_garantie: S("number"),
    due_date: DATE,
    paid: { type: "string", enum: ["oui", "non", "inconnu"] },
    order_number: S("string"),
    tracking_number: S("string"), carrier: S("string"), tracking_url: S("string"),
    expected_delivery: DATE, delivered_date: DATE,
    online_purchase: { type: "boolean" },
    return_days: S("integer"), return_deadline: DATE, return_info: S("string"),
    match_id: S("string"),
    version_of: S("string"),
    events: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: { date: { type: "string" }, time: S("string"), title: { type: "string" } },
        required: ["date", "time", "title"],
      },
    },
    question: S("string"),
    question_event: S("string"),
    doubts: {
      type: "array",
      description: "Points dont tu n'es pas sûr, à faire confirmer par oui ou non (0 à 3).",
      items: {
        type: "object", additionalProperties: false,
        properties: {
          field: { type: "string", enum: ["supplier", "lot", "kind", "amount", "paid", "date", "match"] },
          question: { type: "string", description: "Question fermée, très courte, à laquelle on répond par oui ou non." },
          alt: S("string"),
        },
        required: ["field", "question", "alt"],
      },
    },
    summary: { type: "string" },
  },
};
ITEM.required = Object.keys(ITEM.properties);

const ANALYSE_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    mail: {
      anyOf: [
        {
          type: "object", additionalProperties: false,
          properties: {
            summary: { type: "string" }, artisan: S("string"), lot: { type: "string" }, relevant: { type: "boolean" },
          },
          required: ["summary", "artisan", "lot", "relevant"],
        },
        { type: "null" },
      ],
    },
    items: { type: "array", items: ITEM },
  },
  required: ["mail", "items"],
};

const TRIAGE_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    mails: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: {
          ref: { type: "string" },
          relevant: { type: "boolean" },
          artisan: S("string"),
          lot: { type: "string" },
          summary: { type: "string" },
          kind: { type: "string", enum: ["devis", "facture", "commande", "expedition", "livraison", "rdv", "info", "question", "autre"] },
        },
        required: ["ref", "relevant", "artisan", "lot", "summary", "kind"],
      },
    },
  },
  required: ["mails"],
};

const COMPARE_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    summary: { type: "string" },
    delta_ht: S("number"), delta_ttc: S("number"),
    changes: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: {
          change: { type: "string", enum: ["ajout", "suppression", "modification"] },
          label: { type: "string" }, before: S("string"), after: S("string"), delta_ht: S("number"),
        },
        required: ["change", "label", "before", "after", "delta_ht"],
      },
    },
  },
  required: ["summary", "delta_ht", "delta_ttc", "changes"],
};

const SHEET_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    budget_total: S("number"),
    funding: {
      type: "array",
      items: { type: "object", additionalProperties: false, properties: { name: { type: "string" }, amount: { type: "number" } }, required: ["name", "amount"] },
    },
    lots: { type: "array", items: { type: "string" } },
    remarks: { type: "string" },
    rows: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: {
          ref: { type: "string" },
          kind: { type: "string", enum: ["devis", "facture", "commande", "paiement", "autre"] },
          title: { type: "string" }, supplier: S("string"), lot: { type: "string" }, number: S("string"),
          date: DATE, estimate: S("number"), amount_ht: S("number"), amount_ttc: S("number"),
          status: { type: "string", enum: ["payee", "a_payer", "reglee_direct", "signe", "en_attente", "refuse", "inconnu"] },
          due_date: DATE, paid_date: DATE, paid_by: S("string"), devis_ref: S("string"), notes: S("string"),
        },
        required: ["ref", "kind", "title", "supplier", "lot", "number", "date", "estimate", "amount_ht", "amount_ttc", "status", "due_date", "paid_date", "paid_by", "devis_ref", "notes"],
      },
    },
  },
  required: ["budget_total", "funding", "lots", "remarks", "rows"],
};

const SHEET_RULES = `Tu lis le tableau de suivi (Excel) qu'un particulier tenait pour le chantier de sa maison. Chaque ligne commence par son numéro (L12…). Transforme-le en éléments :
- Pour chaque entreprise qui a un montant de devis : un élément « devis » (ref = numéro de la ligne, ex. « L18 »), amount_ttc = montant du devis, estimate = montant de la colonne estimatif / budget prévu s'il existe. Une ligne qui n'a qu'un estimatif sans devis = devis en_attente avec amount_ttc null et estimate rempli.
- Pour chaque montant réglé (colonne factures / payé / réglé), y compris les lignes de continuation sans lot ni entreprise qui appartiennent à l'entreprise au-dessus : un élément « facture » avec status payee, paid_date = la date de la ligne, paid_by = la personne ou le compte qui a payé (texte de la colonne « réglé par », tel quel), devis_ref = ref du devis de cette entreprise. Payé en espèces ou en dehors du circuit habituel = reglee_direct.
- Un montant indiqué « à payer » = facture a_payer liée au devis.
- Un devis qui a déjà des paiements ou qui est compté dans le reste à payer est signe ; « en attente » ou « à valider » = en_attente ; sinon inconnu.
- Dans ce genre de tableau les montants sont TTC sauf mention HT : mets-les dans amount_ttc.
- lot : utilise les lots du tableau, réécrits proprement (minuscules avec majuscule initiale et accents, ex. « Gros œuvre », « Maîtrise d'œuvre », « Électricité »). Renvoie la liste de ces lots dans lots, dans l'ordre du tableau. Les lignes sans lot appartiennent au lot au-dessus.
- funding : les sources de financement (héritage, vente, prêt, apport…) avec leur montant. budget_total = total disponible pour la construction s'il figure, sinon null.
- Ignore les lignes de total, sous-totaux, en-têtes, récapitulatifs (« payé par… », « budget restant… ») et les colonnes calculées (sous-total payé, reste à payer).
- title : court, ex. « Devis gros œuvre », « Acompte 2 gros œuvre ». Dates AAAA-MM-JJ. Montants en nombres.
- remarks : une phrase sur ce que tu as compris (nombre d'entreprises, de paiements, colonnes).`;

function contextText(ctx) {
  const lines = [];
  lines.push(`Date du jour : ${ctx.today}.`);
  if (ctx.moe) lines.push(`Le maître d'œuvre du chantier s'appelle : ${ctx.moe}.`);
  lines.push(`Lots possibles (utilise exactement un de ces libellés, ou « ? » si tu ne sais pas) : ${ctx.lots.join(" | ")}.`);
  if (ctx.artisans?.length) lines.push("Artisans connus (nom | lot | e-mails) :\n" + ctx.artisans.map((a) => `- ${a.name} | ${a.lot || "?"} | ${(a.emails || []).join(", ")}`).join("\n"));
  if (ctx.docs?.length) lines.push("Documents déjà enregistrés (id | type | fournisseur | n° | date | TTC | titre | n° commande | n° suivi) :\n" + ctx.docs.join("\n"));
  return lines.join("\n\n");
}

const ANALYSE_RULES = `Tu aides un particulier à suivre le chantier de construction de sa maison (en France). Tu lis des documents (devis, factures, bons de commande, mails de commande ou d'expédition, courriers du maître d'œuvre, avis de taxe…) et tu en extrais les informations utiles, sans rien inventer.

Règles :
- Renvoie un élément par document distinct. Un mail avec une facture en pièce jointe = un élément « facture » (source = n° de la pièce jointe). Un mail sans document mais avec une info utile (rendez-vous, question, consigne) = « courrier ».
- kind : « commande » = confirmation d'achat (magasin, site internet) ; « expedition » = colis expédié / numéro de suivi ; « livraison » = colis livré ; « facture » = facture ou acompte ; « devis » = devis, proposition, avenant chiffré.
- Montants en euros, nombres décimaux sans symbole. amount_ttc = total TTC du document. retenue_garantie = montant retenu au titre de la retenue de garantie s'il apparaît, sinon null.
- paid : « oui » si le document indique que c'est déjà réglé (facture acquittée, paiement par carte en ligne), « non » s'il reste à payer, « inconnu » sinon.
- due_date : date limite de paiement si indiquée (ou calculable : « à 30 jours » → date du document + 30 j).
- Retours : return_days / return_deadline / return_info seulement si le texte en parle explicitement. N'invente pas de délai légal : laisse null.
- online_purchase : vrai pour un achat à distance (site internet, téléphone).
- match_id : id d'un document déjà enregistré auquel celui-ci se rattache : facture d'un devis existant, expédition ou livraison d'une commande existante, ou MÊME document déjà saisi à la main / importé du tableau (même fournisseur, même type, même montant à 1 % près, date proche). Compare n° de commande, n° de suivi, fournisseur, montants. Sinon null.
- version_of : id d'un document déjà enregistré dont celui-ci est une NOUVELLE VERSION (même fournisseur, même objet, devis révisé, indice B, avenant qui remplace, facture rectifiée). Sinon null. Ne confonds pas avec match_id.
- is_moe : vrai si l'émetteur est le maître d'œuvre (honoraires, maîtrise d'œuvre, appels de fonds…).
- events : rendez-vous ou dates à retenir (réunion de chantier, passage d'un artisan, livraison prévue d'un gros équipement, échéance d'une taxe). time au format HH:MM ou null.
- supplier : l'ÉMETTEUR du document (l'entreprise en en-tête, avec son SIRET ou son logo), jamais le client ni le maître d'ouvrage. Si cet émetteur ressemble à un artisan connu (liste fournie), reprends exactement son nom. Si l'artisan est connu, son lot est en général le bon.
- Photos prises au téléphone : le document peut être de travers, coupé ou flou. Lis ce qui est lisible, mets null pour ce qui ne l'est pas, n'invente jamais un chiffre.
- question : une seule question très courte à poser à l'utilisateur, uniquement si une date importante manque pour agir (sinon null) ; question_event = titre de l'événement à créer avec la réponse.
- doubts : uniquement si tu hésites vraiment (photo floue, montant mal lu, émetteur inconnu ou ambigu, deux lots possibles, rattachement incertain à un document existant). Au plus 3, du plus important au moins important, et [] si tout est clair. Chaque question se répond par OUI ou NON, en tutoyant, 12 mots maximum, et OUI confirme ce que tu as rempli. Exemples : « C'est bien une facture de Prestige Elec ? », « Je lis 1 250,50 € TTC, c'est ça ? », « C'est pour le lot Électricité ? », « Elle est déjà payée ? » (field paid : OUI = payée), « C'est la facture du devis Durand du 12 mars ? » (field match, seulement si match_id est rempli). alt = ta 2e hypothèse si la réponse est non (autre lot exact de la liste, autre fournisseur, autre type parmi devis/facture/commande, autre montant ou date AAAA-MM-JJ), sinon null.
- summary : une phrase de 15 mots maximum, en français simple.
- mail : rempli uniquement si la source est un mail (résumé en 3 à 8 mots, artisan = nom de l'entreprise ou de la personne, lot, relevant = le mail concerne-t-il le chantier). Sinon null.
- Dates au format AAAA-MM-JJ.`;

const TRIAGE_RULES = `Tu tries les mails d'un particulier qui fait construire sa maison. Pour chaque mail :
- relevant : vrai seulement s'il concerne le chantier, les travaux, les artisans, le maître d'œuvre, des achats de matériaux, d'équipements ou de mobilier pour la maison, des livraisons, des taxes ou démarches liées à la construction. Faux pour les newsletters, publicités génériques et mails personnels sans rapport.
- artisan : nom de l'entreprise ou de l'artisan concerné (pas la plateforme d'envoi), sinon null.
- lot : un des lots fournis, ou « ? ».
- summary : résumé en 3 à 8 mots, ex. « Devis révisé pose carrelage étage », « RDV vendredi 9h pose escalier ».
- kind : nature principale du mail.
Renvoie un élément par mail, avec la même ref.`;

const COMPARE_RULES = `Compare deux versions d'un même document de chantier (A = ancienne, B = nouvelle). Liste les différences concrètes : lignes ajoutées, supprimées ou modifiées (quantités, prix, prestations, dates, conditions). delta_ht et delta_ttc = total B − total A. summary : une phrase courte qui dit l'essentiel (ex. « +2 prises et radiateur sèche-serviettes, +640 € TTC »). Maximum 25 changements, les plus importants d'abord.`;

function extractText(data) {
  if (typeof data.output_text === "string") return data.output_text;
  for (const o of data.output || []) for (const c of o.content || []) if (c.type === "output_text" && c.text) return c.text;
  throw new Error("Réponse vide de ChatGPT");
}
function friendly(status, data) {
  const m = data?.error?.message || "";
  if (status === 401) return "Clé OpenAI refusée : vérifie-la dans les réglages.";
  if (status === 429) return /quota|billing/i.test(m) ? "Crédit OpenAI épuisé : recharge ton compte OpenAI." : "Trop de demandes d'un coup, réessaie dans une minute.";
  if (status === 413) return "Fichier trop lourd pour l'analyse.";
  return m || `Erreur ${status}`;
}

async function call(body, cfg) {
  if (cfg.key) {
    const r = await fetchRetry("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.key },
      body: JSON.stringify(body),
    }, {
      // trop de demandes d'un coup ou serveur occupé : on patiente et on réessaie (pas pour un crédit épuisé)
      retry: async (r) => r.status >= 500 || (r.status === 429 && !/quota|billing/i.test(await r.text().catch(() => ""))),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(friendly(r.status, data));
    return data;
  }
  if (sync.isOn()) {
    const { ok, status, data } = await sync.callAnalyse(body);
    if (!ok) throw new Error(friendly(status, data));
    return data;
  }
  throw new Error("NO_KEY");
}

async function structured({ cfg, model, instructions, content, schema, name }) {
  const body = {
    model, instructions, store: false,
    input: [{ role: "user", content }],
    text: { format: { type: "json_schema", name, strict: true, schema } },
  };
  const data = await call(body, cfg);
  return JSON.parse(extractText(data));
}

export function hasEngine(cfg) { return !!cfg.key || sync.isOn(); }

// vérifie qu'une clé (ou la fonction serveur) répond, avec une toute petite demande
export async function testKey(cfg) {
  try {
    await call({ model: FAST_MODEL, input: "Réponds seulement : OK", max_output_tokens: 16, store: false }, cfg);
    return true;
  } catch (e) {
    if (e instanceof TypeError) throw new Error("Impossible de joindre OpenAI : vérifie la connexion internet.");
    throw e;
  }
}

export async function analyse(parts, ctx, cfg) {
  return structured({
    cfg, model: cfg.model || DEFAULT_MODEL, name: "analyse_chantier", schema: ANALYSE_SCHEMA,
    instructions: ANALYSE_RULES + "\n\n" + contextText(ctx),
    content: parts,
  });
}

export async function triage(mails, ctx, cfg) {
  const text = mails.map((m) => `--- ref: ${m.ref}\nDe : ${m.from}\nDate : ${m.date}\nObjet : ${m.subject}\nPièces jointes : ${m.attachments.join(", ") || "aucune"}\n${m.text.slice(0, 1800)}`).join("\n\n");
  return structured({
    cfg, model: cfg.fastModel || FAST_MODEL, name: "tri_mails", schema: TRIAGE_SCHEMA,
    instructions: TRIAGE_RULES + "\n\n" + contextText({ ...ctx, docs: [] }),
    content: [{ type: "input_text", text }],
  });
}

export async function compare(partsA, partsB, cfg) {
  return structured({
    cfg, model: cfg.model || DEFAULT_MODEL, name: "comparaison", schema: COMPARE_SCHEMA,
    instructions: COMPARE_RULES,
    content: [{ type: "input_text", text: "VERSION A (ancienne) :" }, ...partsA, { type: "input_text", text: "VERSION B (nouvelle) :" }, ...partsB],
  });
}

export async function readSheet(text, ctx, cfg) {
  return structured({
    cfg, model: cfg.model || DEFAULT_MODEL, name: "import_tableau", schema: SHEET_SCHEMA,
    instructions: SHEET_RULES + "\n\n" + contextText({ ...ctx, docs: [] }),
    content: [{ type: "input_text", text }],
  });
}

// ---------- reproches au maître d'œuvre, lus à la lumière de son contrat ----------
const GRIEF_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    summary: { type: "string" },
    contract_found: { type: "boolean" },
    items: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: {
          ref: { type: "string" },
          assessment: { type: "string", enum: ["fonde", "a_verifier", "hors_contrat"] },
          clause: S("string"),
          contract_says: S("string"),
          advice: { type: "string" },
          evidence: { type: "string" },
          priority: { type: "string", enum: ["haute", "moyenne", "basse"] },
        },
        required: ["ref", "assessment", "clause", "contract_says", "advice", "evidence", "priority"],
      },
    },
    next_steps: { type: "array", items: { type: "string" } },
    letter: { type: "string" },
  },
  required: ["summary", "contract_found", "items", "next_steps", "letter"],
};
const GRIEF_RULES = `Tu aides une particulière qui fait construire sa maison en France avec un maître d'œuvre (contrat de maîtrise d'œuvre, pas un CCMI). Elle liste ce qui ne va pas. Pour chaque point (ref fournie) :
- Cherche dans le contrat joint la mission ou l'obligation concernée (suivi et direction des travaux, visites de chantier, comptes rendus, vérification des situations et factures des entreprises, délais, assistance à la réception, réserves, assurances…). clause = numéro ou titre de l'article, contract_says = ce qu'il prévoit, en une ou deux phrases à toi (pas de longue citation).
- assessment : « fonde » si le contrat prévoit clairement cette mission, « a_verifier » si c'est ambigu ou si un fait reste à établir, « hors_contrat » si ce n'est pas dans sa mission.
- advice : conseil concret, calme et factuel (ce qu'elle peut demander, à qui, comment), 2 à 3 phrases.
- evidence : les preuves à rassembler (photos datées, comptes rendus, mails, factures).
- priority : haute si cela a un impact sur l'argent, la sécurité, l'étanchéité ou les délais ; sinon moyenne ou basse.
Puis : summary (3 phrases maximum, ton apaisé), next_steps (3 à 6 étapes dans l'ordre, du dialogue à l'écrit), letter (un courrier ou mail courtois et ferme au maître d'œuvre qui reprend les points fondés, demande une réponse sous un délai raisonnable, sans menace ; signature « [Prénom Nom] »).
Si aucun contrat n'est joint ou lisible, contract_found = false et base-toi sur les missions habituelles d'un maître d'œuvre en le disant. Rappelle dans summary que ce n'est pas un avis d'avocat. Ne qualifie jamais juridiquement une faute de façon définitive.`;
export async function analyseGriefs(contractParts, griefs, cfg) {
  const list = griefs.map((g) => `- ref ${g.id} · ${g.lot || "général"} · ${g.date || ""} : ${g.text}`).join("\n");
  return structured({
    cfg, model: cfg.model || DEFAULT_MODEL, name: "reproches_moe", schema: GRIEF_SCHEMA, instructions: GRIEF_RULES,
    content: [...(contractParts.length ? [{ type: "input_text", text: "CONTRAT DE MAÎTRISE D'ŒUVRE :" }, ...contractParts] : [{ type: "input_text", text: "Aucun contrat joint." }]),
      { type: "input_text", text: "POINTS QUI NE VONT PAS :\n" + list }],
  });
}

// ---------- conversation (captures d'écran) : situation, actions, réponse ----------
const CONV_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    summary: { type: "string" },
    who: S("string"),
    lot: { type: "string" },
    tone: { type: "string", enum: ["calme", "tendu", "urgent"] },
    advice: { type: "string" },
    actions: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: { title: { type: "string" }, date: DATE, time: S("string"), kind: { type: "string", enum: ["rappel", "rendez-vous", "paiement", "a_faire"] } },
        required: ["title", "date", "time", "kind"],
      },
    },
    reply_to: S("string"),
    reply: { type: "string" },
  },
  required: ["summary", "who", "lot", "tone", "advice", "actions", "reply_to", "reply"],
};
const CONV_RULES = `Tu aides une particulière qui fait construire sa maison. Elle t'envoie des captures d'écran d'une conversation (SMS, WhatsApp, mail) avec un artisan, un fournisseur ou son maître d'œuvre, et parfois une précision.
- summary : la situation en 2 ou 3 phrases simples (qui demande quoi, ce qui est promis, ce qui bloque).
- who : l'interlocuteur (entreprise ou prénom) ; lot : un des lots fournis ou « ? ».
- tone : calme, tendu ou urgent.
- advice : 2 ou 3 conseils concrets et apaisés pour avancer.
- actions : 1 à 5 choses à ne pas oublier, chacune avec une date (AAAA-MM-JJ) quand la conversation en donne une ou qu'un délai raisonnable s'impose (relance à J+3 si on attend une réponse, la veille d'un rendez-vous…). time HH:MM ou null.
- reply_to : à qui répondre ; reply : un message prêt à envoyer, court, poli et clair, dans le registre de la conversation (tutoiement si l'échange tutoie), qui confirme ce qui est convenu ou demande ce qui manque. Signe avec le prénom fourni s'il y en a un.
Ne présente jamais une hypothèse comme un fait ; si la capture est illisible, dis-le dans summary.`;
export async function analyseConversation(imageParts, note, ctx, cfg) {
  return structured({
    cfg, model: cfg.model || DEFAULT_MODEL, name: "conversation", schema: CONV_SCHEMA,
    instructions: CONV_RULES + "\n\n" + contextText({ ...ctx, docs: [] }) + (ctx.me ? `\n\nPrénom de l'utilisatrice : ${ctx.me}.` : ""),
    content: [...imageParts, { type: "input_text", text: note ? "Précision : " + note : "Analyse cette conversation." }],
  });
}

// ---------- le point du chantier ----------
const COACH_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    summary: { type: "string" },
    phase: { type: "string" },
    keep_in_mind: { type: "array", items: { type: "string" } },
    advice: {
      type: "array",
      items: { type: "object", additionalProperties: false, properties: { title: { type: "string" }, text: { type: "string" } }, required: ["title", "text"] },
    },
    todos: {
      type: "array",
      items: { type: "object", additionalProperties: false, properties: { title: { type: "string" }, date: DATE, time: S("string") }, required: ["title", "date", "time"] },
    },
    messages: {
      type: "array",
      items: { type: "object", additionalProperties: false, properties: { to: { type: "string" }, subject: { type: "string" }, body: { type: "string" } }, required: ["to", "subject", "body"] },
    },
  },
  required: ["summary", "phase", "keep_in_mind", "advice", "todos", "messages"],
};
const COACH_RULES = `Tu accompagnes une particulière qui fait construire sa maison en France avec un maître d'œuvre. Elle veut avoir la tête libre. À partir de l'état du chantier ci-dessous, fais le point avec elle, en la tutoyant, avec des phrases courtes et simples.
- summary : où en est le chantier, en 2 phrases (ce qui est fait, ce qui se passe maintenant).
- phase : l'étape en cours en 2 à 4 mots.
- keep_in_mind : 3 à 5 choses à garder en tête dans les semaines qui viennent, tirées des données (paiements, dates, retours, réception, garanties, factures manquantes).
- advice : 2 à 4 conseils concrets (titre de 3 à 6 mots + 1 ou 2 phrases), adaptés à l'étape en cours : ce qu'on vérifie à ce stade du chantier, les pièges classiques, les papiers à réclamer.
- todos : 3 à 8 actions précises, chacune avec une date réaliste (AAAA-MM-JJ, à partir d'aujourd'hui) et time HH:MM ou null. Pas de doublon avec la liste « À faire » existante.
- messages : 0 à 3 messages prêts à envoyer (to = nom de l'artisan, de l'entreprise ou du maître d'œuvre), polis et courts, signés du prénom fourni, uniquement s'ils sont vraiment utiles maintenant.
N'invente aucun chiffre ni aucune date absente des données. Pour tout ce qui touche au droit (réception, garanties, retenue, déclarations), reste prudent et précise que c'est à vérifier : ce n'est pas un avis juridique.`;
export async function coach(stateText, cfg) {
  return structured({
    cfg, model: cfg.model || DEFAULT_MODEL, name: "point_chantier", schema: COACH_SCHEMA, instructions: COACH_RULES,
    content: [{ type: "input_text", text: stateText }],
  });
}

// ---------- pense-bêtes administratifs ----------
const CHECK_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    items: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: { key: { type: "string" }, relevant: { type: "string", enum: ["oui", "non", "peut-etre"] }, priority: { type: "integer", enum: [1, 2, 3, 4, 5] }, why: { type: "string" }, due: DATE },
        required: ["key", "relevant", "priority", "why", "due"],
      },
    },
    extra: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        properties: { key: { type: "string" }, cat: { type: "string", enum: ["mairie", "impots", "garanties", "energie", "demarches", "maison"] }, q: { type: "string" }, short: { type: "string" }, why: { type: "string" }, steps: { type: "array", items: { type: "string" } }, priority: { type: "integer", enum: [1, 2, 3, 4, 5] } },
        required: ["key", "cat", "q", "short", "why", "steps", "priority"],
      },
    },
  },
  required: ["items", "extra"],
};
const CHECK_RULES = `Tu aides une particulière qui finit la construction de sa maison neuve en France (commune de Pfaffenheim, Haut-Rhin, Alsace), avec un maître d'œuvre et des artisans en lots séparés. Voici une liste de démarches administratives et pratiques de fin de chantier, puis l'état du chantier. Pour CHAQUE démarche de la liste (même clé) :
- relevant : « oui », « non » (seulement si elle ne s'applique clairement pas, d'après les données) ou « peut-etre ».
- priority : 1 à 5 selon l'importance et l'urgence à ce stade du chantier.
- why : une phrase courte et concrète (20 mots maximum), en tutoyant, qui explique pourquoi c'est utile pour CE chantier, en t'appuyant sur les données (dates, lots, ce qui est déjà fait). Pas de formule générale vide.
- due : date conseillée AAAA-MM-JJ si tu peux la déduire (par exemple de la date de réception), sinon null. N'invente pas de délai légal.
Puis, dans extra, 0 à 4 démarches utiles qui ne sont PAS déjà dans la liste (clé courte en minuscules avec tirets, question fermée q en tutoyant, short = l'action en quelques mots, why, 2 à 4 étapes courtes). Seulement des démarches courantes et sûres pour une maison neuve en France ou en Alsace. Aucun lien, aucun numéro de formulaire dont tu n'es pas certain. Ce n'est pas un avis juridique.`;
export async function checklist(stateText, cfg) {
  return structured({
    cfg, model: cfg.model || DEFAULT_MODEL, name: "pense_betes", schema: CHECK_SCHEMA, instructions: CHECK_RULES,
    content: [{ type: "input_text", text: stateText }],
  });
}
