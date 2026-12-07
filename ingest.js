// Lecture des fichiers déposés : PDF, photos, mails (.eml), textes, dossiers.
// Produit des « sources » : aperçu, texte, et morceaux prêts à envoyer à ChatGPT.

let pdfjs = null;
async function pdf() {
  if (!pdfjs) {
    pdfjs = await import("./vendor/pdf.min.js");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.js", import.meta.url).href;
  }
  return pdfjs;
}
let PostalMime = null;
async function mailParser() {
  if (!PostalMime) PostalMime = (await import("./vendor/postal-mime.js")).default;
  return PostalMime;
}

// ---- récupération des fichiers (y compris dossiers glissés) ----
export function collectFromDrop(dt) {
  // à appeler de façon synchrone dans l'évènement drop
  const entries = [...(dt.items || [])].map((i) => (i.kind === "file" && i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
  const files = [...(dt.files || [])];
  return (async () => {
    if (!entries.length) return files;
    const out = [];
    for (const e of entries) await walk(e, out);
    return out;
  })();
}
async function walk(entry, out) {
  if (entry.isFile) out.push(await new Promise((res, rej) => entry.file(res, rej)));
  else if (entry.isDirectory) {
    const r = entry.createReader();
    let batch;
    do {
      batch = await new Promise((res, rej) => r.readEntries(res, rej));
      for (const e of batch) await walk(e, out);
    } while (batch.length);
  }
}

// ---- type ----
export function typeOf(file) {
  const n = (file.name || "").toLowerCase();
  const t = file.type || "";
  if (n.startsWith(".") || n === "thumbs.db") return "skip";
  if (t === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (t.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp|gif)$/.test(n)) return "image";
  if (t === "message/rfc822" || n.endsWith(".eml")) return "eml";
  if (n.endsWith(".msg")) return "msg";
  if (t.startsWith("text/") || /\.(txt|html?|md)$/.test(n)) return "text";
  if (/\.(xlsx|xlsm|xls|ods|csv|numbers)$/.test(n)) return "sheet";
  if (/\.(docx?|odt|rtf)$/.test(n)) return "office";
  return "other";
}

// ---- utilitaires ----
export async function sha256(buf) {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function b64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const dataUrl = (mime, buf) => `data:${mime};base64,${b64(buf)}`;

async function loadImage(blob) {
  if ("createImageBitmap" in window) {
    try { return await createImageBitmap(blob); } catch { /* repli ci-dessous */ }
  }
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("Image illisible"));
    img.src = URL.createObjectURL(blob);
  });
}
function toJpeg(src, maxW, quality) {
  const w0 = src.width, h0 = src.height;
  const k = Math.min(1, maxW / Math.max(w0, h0));
  const c = document.createElement("canvas");
  c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}

export async function pdfThumbAndText(buf) {
  const lib = await pdf();
  const doc = await lib.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
  const page = await doc.getPage(1);
  const vp0 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: 300 / vp0.width });
  const c = document.createElement("canvas");
  c.width = vp.width; c.height = vp.height;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  let text = "";
  for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
    const p = await doc.getPage(i);
    const tc = await p.getTextContent();
    text += tc.items.map((x) => x.str).join(" ") + "\n";
  }
  return { thumb: c.toDataURL("image/jpeg", 0.72), text: text.trim(), pages: doc.numPages };
}

export async function renderPdfPages(blob, container, maxPages = 12) {
  const lib = await pdf();
  const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const width = Math.min(1200, (container.clientWidth || 600) * (window.devicePixelRatio || 1));
  for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
    const page = await doc.getPage(i);
    const vp0 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: width / vp0.width });
    const c = document.createElement("canvas");
    c.width = vp.width; c.height = vp.height;
    container.appendChild(c);
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
  }
  return doc.numPages;
}

function htmlToText(html) {
  try {
    const d = new DOMParser().parseFromString(html, "text/html");
    d.querySelectorAll("style,script,head").forEach((n) => n.remove());
    d.querySelectorAll("br").forEach((n) => n.replaceWith("\n"));
    d.querySelectorAll("p,div,tr,li,h1,h2,h3,h4").forEach((n) => n.append("\n"));
    return (d.body.textContent || "").replace(/[ \t ]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
  } catch { return html.replace(/<[^>]+>/g, " "); }
}

// ---- morceaux pour ChatGPT ----
export async function partsFor(kind, blob, name) {
  const buf = await blob.arrayBuffer();
  if (kind === "pdf") return [{ type: "input_file", filename: name || "document.pdf", file_data: dataUrl("application/pdf", buf) }];
  if (kind === "image") {
    const img = await loadImage(blob);
    return [{ type: "input_image", image_url: toJpeg(img, 2000, 0.85), detail: "high" }];
  }
  if (kind === "office") return [{ type: "input_file", filename: name, file_data: dataUrl(blob.type || "application/octet-stream", buf) }];
  if (kind === "text") {
    const t = new TextDecoder().decode(buf);
    return [{ type: "input_text", text: (/\.html?$/i.test(name) ? htmlToText(t) : t).slice(0, 30000) }];
  }
  return [];
}

// ---- préparation d'un fichier ----
// renvoie { kind, name, mime, blob, hash, thumb, text, mail?, attachments? }
export async function prepare(file) {
  const kind = typeOf(file);
  if (kind === "skip") return null;
  if (kind === "msg") throw new Error("Les fichiers .msg d'Outlook ne sont pas lus : enregistre le mail en PDF.");
  if (kind === "other") throw new Error("Format non pris en charge");
  const buf = await file.arrayBuffer();
  const src = { kind, name: file.name, mime: file.type || "", blob: file, hash: await sha256(buf) };
  if (kind === "pdf") {
    try { Object.assign(src, await pdfThumbAndText(buf)); } catch { /* PDF protégé : pas d'aperçu */ }
  } else if (kind === "image") {
    try { const img = await loadImage(file); src.thumb = toJpeg(img, 320, 0.7); }
    catch { throw new Error("Photo illisible ici : exporte-la en JPEG."); }
  } else if (kind === "eml") {
    Object.assign(src, await parseMail(buf));
  } else if (kind === "text") {
    src.text = new TextDecoder().decode(buf).slice(0, 30000);
    if (/\.html?$/i.test(file.name)) src.text = htmlToText(src.text);
  }
  return src;
}

// mail brut (fichier .eml ou message Gmail)
export async function parseMail(buf) {
  const P = await mailParser();
  const m = await P.parse(buf);
  const body = (m.text && m.text.trim()) || (m.html ? htmlToText(m.html) : "");
  const attachments = [];
  for (const a of m.attachments || []) {
    const name = a.filename || "piece-jointe";
    const mime = a.mimeType || "";
    const size = a.content?.byteLength || 0;
    const fake = { name, type: mime };
    const k = typeOf(fake);
    if (!["pdf", "image", "office"].includes(k)) continue;
    if (k === "image" && (size < 25000 || a.disposition === "inline")) continue; // logos de signature
    const blob = new Blob([a.content], { type: mime || (k === "pdf" ? "application/pdf" : "") });
    const att = { kind: k, name, mime: blob.type, blob, size };
    try {
      if (k === "pdf") att.thumb = (await pdfThumbAndText(await blob.arrayBuffer())).thumb;
      if (k === "image") att.thumb = toJpeg(await loadImage(blob), 320, 0.7);
    } catch { /* sans aperçu */ }
    attachments.push(att);
  }
  const from = m.from ? { name: m.from.name || "", email: m.from.address || "" } : { name: "", email: "" };
  let date = null;
  try { if (m.date) date = new Date(m.date).toISOString(); } catch { /* date illisible */ }
  return {
    mail: { subject: m.subject || "(sans objet)", from, date, messageId: m.messageId || null },
    text: body.slice(0, 20000),
    attachments,
  };
}

export async function mailParts(src) {
  const parts = [];
  const m = src.mail;
  parts.push({ type: "input_text", text: `MAIL (source 0)\nDe : ${m.from.name} <${m.from.email}>\nDate : ${m.date || "?"}\nObjet : ${m.subject}\n\n${(src.text || "").slice(0, 15000)}` });
  let i = 1;
  for (const a of src.attachments || []) {
    parts.push({ type: "input_text", text: `Pièce jointe n°${i} (source ${i}) : ${a.name}` });
    parts.push(...(await partsFor(a.kind, a.blob, a.name)));
    i++;
  }
  return parts;
}

// ---- tableau Excel / CSV → texte (dates en AAAA-MM-JJ, nombres bruts, lignes numérotées) ----
export async function sheetToText(file) {
  if (/\.numbers$/i.test(file.name)) throw new Error("Fichier Numbers : exporte-le d'abord en Excel (.xlsx).");
  const XLSX = await import("./vendor/xlsx.js");
  const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array", cellDates: true });
  const z = (n) => String(n).padStart(2, "0");
  const fmt = (v) => {
    if (v instanceof Date) { const d = new Date(v.getTime() + 12 * 3600e3); return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`; }
    if (typeof v === "number") return String(Math.round(v * 100) / 100);
    return String(v ?? "").replace(/[;\n\r]+/g, " ").trim();
  };
  let out = "";
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: "", blankrows: false });
    let block = "";
    rows.forEach((r, i) => {
      const cells = r.map(fmt);
      while (cells.length && !cells.at(-1)) cells.pop();
      if (cells.length) block += `L${i + 1};` + cells.join(";") + "\n";
    });
    if (block) out += `=== Feuille « ${name} » ===\n${block}\n`;
    if (out.length > 90000) break;
  }
  if (!out) throw new Error("Tableau vide");
  return out.slice(0, 90000);
}

// vignette d'une photo (journal de chantier)
export async function imageThumb(file, max = 420) {
  const img = await loadImage(file);
  return toJpeg(img, max, 0.75);
}
