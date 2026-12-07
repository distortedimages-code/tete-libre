// Petites têtes pour les artisans et icônes de lots, dessinées en SVG (toujours la même tête pour un même nom).
import { ICONS } from "./icons.js";

const hash = (s) => { let h = 2166136261; for (const c of String(s || "?")) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const pick = (arr, h, salt = 0) => arr[(h >>> salt) % arr.length];
const ic = (n) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ""}</svg>`;

const BG = ["#FFE3D6", "#E3ECFF", "#E4F6EA", "#FFF0C9", "#F1E6FF", "#DDF3F3", "#FFE1EA", "#ECE8E1"];
const SHIRT = ["#4C6EF5", "#2F9E77", "#E8590C", "#7048E8", "#C2255C", "#1C7ED6", "#5C940D", "#495057"];
const SKIN = ["#F6D3B3", "#EBC09B", "#D9A27A", "#B77C55", "#8D5A3B", "#F3C9A8"];
const HAIR = ["#2B2118", "#5A3B22", "#8C5A2B", "#C9A15A", "#6B6B6B", "#1F1F1F", "#A33B20"];
const HAT = ["#FFC21A", "#FF8A1F", "#F5F5F0", "#2F9E44", "#1C7ED6"];

const SITE = /gros|terrass|charpente|couvert|branchement|enduit|échafaud|echafaud|conduit|chape|vrd|maçon|macon|carrel|plâtr|platr|isolation/i;
const OFFICE = /ma[iî]tr|archi|étude|etude|test|contr[oô]le|permis|thermique|parasism/i;
const SHOP = /darty|amazon|leroy|castorama|batinea|sanitino|ikea|schindele|aubade|livea|point ?p|brico|lapeyre|lumid|boutique|magasin|direct|voltère|voltere|spe\b/i;

// lot -> [icône simple, illustration générée]
const LOT_MAP = [
  [/ma[iî]tr|archi|permis/, "ruler-2", "moe"], [/terrass/, "shovel", "terrassement"], [/étude|etude|test|contr[oô]le|parasism|thermique/, "microscope", "etudes"],
  [/gros/, "wall", "gros-oeuvre"], [/charpente|couverture|toit/, "home-2", "charpente"], [/conduit|chemin|poêle|poele/, "flame", "conduit"],
  [/échafaud|echafaud/, "ladder", "echafaudage"], [/raccordement/, "plug", "raccordement"], [/branchements? (maison|ext)|vrd|réseau/, "road", "branchements"],
  [/commune|mairie/, "building-community", "commune"], [/menuiseries? ext|fenêtre|fenetre/, "window", "menuiseries-ext"],
  [/électri|electri/, "bolt", "electricite"], [/plâtr|platr/, "wall", "platrerie"], [/isolation|chape/, "temperature", "isolation"],
  [/clim|pac|adoucis/, "air-conditioning", "clim-pac"], [/sanitaire|plomb|salle de bain|chauff/, "bath", "sanitaire"], [/carrel/, "layout-grid", "carrelage"],
  [/parquet/, "stack-2", "parquet"], [/peint/, "brush", "peinture"], [/menuiseries? int|porte/, "door", "menuiseries-int"],
  [/enduit|façade|facade/, "paint", "enduit"], [/photovolt|solaire/, "solar-panel", "photovoltaique"], [/cuisine/, "tools-kitchen-2", "cuisine"],
  [/taxe|frais/, "percentage", "taxes"], [/divers/, "dots", "divers"], [/branchement/, "road", "branchements"],
];
const lotEntry = (lot) => { const l = String(lot || "").toLowerCase(); return LOT_MAP.find(([re]) => re.test(l)) || [null, "hammer", "divers"]; };
export const lotIcon = (lot) => lotEntry(lot)[1];

// illustrations générées par ChatGPT (img/icons.json), si elles existent
let SET = null;
export function setIconSet(s) { SET = s && typeof s === "object" ? s : null; }
export function lotVisual(lot) {
  const key = lotEntry(lot)[2];
  if (SET?.lots?.[key]) return `<img src="img/lots/${key}.webp" alt="" loading="lazy">`;
  return ic(lotIcon(lot));
}
const LOT_COLORS = ["violet", "blue", "amber", "coral", "teal", "green"];
export const lotColor = (lot) => pick(LOT_COLORS, hash(lot));

export function faceSVG(name, lot) {
  const h = hash(String(name || "").toLowerCase().trim());
  const bg = pick(BG, h), shirt = pick(SHIRT, h, 3), skin = pick(SKIN, h, 6), hair = pick(HAIR, h, 9);
  const site = SITE.test(lot || ""), office = OFFICE.test(lot || "") || OFFICE.test(name || "");
  let top = "";
  if (site) {
    const hat = pick(HAT, h, 12);
    top = `<path d="M13.5 20.5c0-7.2 4.7-11 10.5-11s10.5 3.8 10.5 11z" fill="${hat}"/><rect x="11" y="19.3" width="26" height="3.2" rx="1.6" fill="${hat}"/><path d="M24 9.6v10.6" stroke="rgba(0,0,0,.18)" stroke-width="1.6"/>`;
  } else {
    const style = (h >>> 14) % 4;
    if (style === 0) top = `<path d="M13.6 22c-.6-7.6 4.2-11.6 10.4-11.6s11 4 10.4 11.6c-1.6-4.6-5.6-6.2-10.4-6.2s-8.8 1.6-10.4 6.2z" fill="${hair}"/>`;
    else if (style === 1) top = `<path d="M13 30c-1.8-10.2 2-19.8 11-19.8S36.8 19.8 35 30c-1-5.6-1.5-9.4-3-11.6-2.4 1.8-6.8 2.6-12.4 1.6-2.6 1.8-4 5.4-6.6 10z" fill="${hair}"/>`;
    else if (style === 2) top = `<circle cx="24" cy="9.8" r="3.6" fill="${hair}"/><path d="M14 21.5c-.4-6.8 4-10.3 10-10.3s10.4 3.5 10 10.3c-2-3.4-5.8-5-10-5s-8 1.6-10 5z" fill="${hair}"/>`;
    else top = `<path d="M15.5 26.5c1.2 6 4.6 8.6 8.5 8.6s7.3-2.6 8.5-8.6c-2.4 2.2-5.2 3.2-8.5 3.2s-6.1-1-8.5-3.2z" fill="${hair}"/><path d="M15 18c1.4-4.4 4.8-6.4 9-6.4s7.6 2 9 6.4c-2.6-1.8-5.6-2.6-9-2.6s-6.4.8-9 2.6z" fill="${hair}"/>`;
  }
  const glasses = office ? `<g fill="none" stroke="#2b2b2b" stroke-width="1.2"><circle cx="20" cy="23.2" r="2.6"/><circle cx="28" cy="23.2" r="2.6"/><path d="M22.6 23.2h2.8"/></g>` : "";
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="${bg}"/>
    <path d="M8 49c0-9.5 7.2-14.6 16-14.6S40 39.5 40 49z" fill="${shirt}"/>
    <rect x="21" y="29" width="6" height="7" rx="2" fill="${skin}" filter="brightness(.95)"/>
    <circle cx="24" cy="22.5" r="10.2" fill="${skin}"/>
    <circle cx="19.3" cy="26.6" r="1.8" fill="#FF8A80" opacity=".35"/><circle cx="28.7" cy="26.6" r="1.8" fill="#FF8A80" opacity=".35"/>
    <circle cx="20" cy="23.2" r="1.25" fill="#2b2b2b"/><circle cx="28" cy="23.2" r="1.25" fill="#2b2b2b"/>
    <path d="M21 27.4q3 2.6 6 0" fill="none" stroke="#2b2b2b" stroke-width="1.3" stroke-linecap="round"/>
    ${top}${glasses}</svg>`;
}

// tête d'artisan (ou devanture pour un magasin), avec la petite icône de son lot
export function avatar(name, lot, size = 40, badge = true) {
  const n = String(name || "").trim();
  const shop = SHOP.test(n) || /mairie|enedis/i.test(n);
  const h = hash(n.toLowerCase());
  let img = null;
  if (SET) {
    const trade = lot ? SET.heads?.["trade-" + lotEntry(lot)[2]] : null;
    if (/mairie/i.test(n) && SET.heads?.["trade-commune"]?.length) img = `img/heads/${SET.heads["trade-commune"][h % SET.heads["trade-commune"].length]}.webp`;
    else if (SHOP.test(n) && SET.heads?.shopkeeper?.length) img = `img/heads/${SET.heads.shopkeeper[h % SET.heads.shopkeeper.length]}.webp`;
    else if (shop && !trade?.length) { const k = /mairie/i.test(n) ? "mairie" : /enedis/i.test(n) ? "energie" : "magasin"; if (SET.shops?.[k]) img = `img/shops/${k}.webp`; }
    else if (trade?.length) img = `img/heads/${trade[h % trade.length]}.webp`;
    else {
      const cat = !lot && !badge ? "personne" : SITE.test(lot || "") ? "chantier" : OFFICE.test(lot || "") || OFFICE.test(n) ? "bureau" : "artisan";
      const list = SET.heads?.[cat] || SET.heads?.artisan;
      if (list?.length) img = `img/heads/${list[h % list.length]}.webp`;
    }
  }
  const inner = img ? `<img src="${img}" alt="" loading="lazy" style="background:${pick(BG, h)}">` : shop
    ? `<span class="av-shop c-${lotColor(n)}">${ic(/mairie/i.test(n) ? "building-community" : /enedis/i.test(n) ? "plug" : "building-store")}</span>`
    : faceSVG(n, lot);
  const b = badge && lot ? `<span class="av-badge c-${lotColor(lot)}">${ic(lotIcon(lot))}</span>` : "";
  const label = n.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  return `<span class="av" style="--s:${size}px" title="${label}">${inner}${b}</span>`;
}

// tête d'une personne du foyer : les premières reçoivent des têtes fixes
export function personAvatar(name, idx = -1, size = 40) {
  const order = ["personne-1", "personne-3", "personne-2", "personne-4"];
  if (SET?.heads?.personne?.length && idx >= 0) {
    const pick1 = order.find((x, i) => i === idx % order.length && SET.heads.personne.includes(x)) || SET.heads.personne[idx % SET.heads.personne.length];
    return `<span class="av" style="--s:${size}px"><img src="img/heads/${pick1}.webp" alt="" style="background:${pick(BG, hash(name))}"></span>`;
  }
  return avatar(name, "", size, false);
}
