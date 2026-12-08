// Génère les icônes de l'app avec ChatGPT (API Images d'OpenAI). Lancé par GitHub Actions avec le secret OPENAI_API_KEY.
// Ne régénère que les images manquantes, sauf si FORCE=true. Écrit img/icons.json pour que l'app sache quoi utiliser.
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const KEY = process.env.OPENAI_API_KEY;
const FORCE = process.env.FORCE === "true";
const cfg = JSON.parse(await fs.readFile("tools/icons/prompts.json", "utf8"));
const exists = (p) => fs.access(p).then(() => true, () => false);

async function generate(item) {
  const prompt = `${cfg.styles[item.style]}\n\n${item.prompt}`;
  let lastError = "";
  for (const model of cfg.models) {
    const transparentOk = model !== "gpt-image-2";
    const body = {
      model, prompt, n: 1, size: item.size || "1024x1024", quality: cfg.quality || "medium", output_format: "png",
      background: item.opaque ? "opaque" : transparentOk ? "transparent" : "auto",
    };
    const r = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.data?.[0]?.b64_json) return Buffer.from(j.data[0].b64_json, "base64");
    lastError = `${r.status} ${j.error?.message || ""}`;
    if (r.status === 401) throw new Error("Clé OpenAI refusée : vérifie le secret OPENAI_API_KEY.");
    if (r.status === 429 && /quota|billing/i.test(lastError)) throw new Error("Crédit OpenAI épuisé.");
    if (r.status === 403 && /verif/i.test(lastError)) throw new Error("OpenAI demande de vérifier l'organisation pour les images (platform.openai.com > Settings > Organization > Verify).");
    // modèle indisponible ou paramètre refusé : on essaie le suivant
  }
  throw new Error(lastError);
}

async function main() {
  if (!KEY) { console.log("Pas de secret OPENAI_API_KEY : rien à générer."); return; }
  const todo = [];
  for (const it of cfg.items) {
    const out = `img/${it.file}.webp`;
    if (FORCE || !(await exists(out))) todo.push(it);
  }
  console.log(`${todo.length} image(s) à générer sur ${cfg.items.length}.`);
  let ok = 0, fail = 0, fatal = null;
  const queue = [...todo];
  async function worker() {
    while (queue.length && !fatal) {
      const it = queue.shift();
      try {
        const buf = await generate(it);
        const out = `img/${it.file}.webp`;
        await fs.mkdir(path.dirname(out), { recursive: true });
        const [w, h] = it.out || [256, 256];
        await sharp(buf).resize(w, h, { fit: "cover" }).webp({ quality: it.out ? 80 : 82, alphaQuality: 90 }).toFile(out);
        if (it.app) {
          await sharp(buf).resize(180, 180).flatten({ background: "#F6F4EF" }).png().toFile("icon-180.png");
          await sharp(buf).resize(512, 512).flatten({ background: "#F6F4EF" }).png().toFile("icon-512.png");
        }
        ok++;
        console.log(`✓ ${it.file}`);
      } catch (e) {
        fail++;
        console.log(`✗ ${it.file} : ${e.message}`);
        if (/refusée|épuisé|vérifier/.test(e.message)) fatal = e.message;
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);

  // inventaire des images disponibles pour l'app
  const set = { heads: {}, lots: {}, shops: {}, tour: {}, check: {}, app: await exists("img/app.webp") };
  for (const it of cfg.items) {
    if (!(await exists(`img/${it.file}.webp`))) continue;
    const [dir, name] = it.file.split("/");
    if (dir === "lots") set.lots[name] = true;
    if (dir === "shops") set.shops[name] = true;
    if (dir === "tour") set.tour[name] = true;
    if (dir === "check") set.check[name] = true;
    if (dir === "heads") { const cat = name.replace(/-\d+$/, ""); (set.heads[cat] = set.heads[cat] || []).push(name); }
  }
  await fs.mkdir("img", { recursive: true });
  await fs.writeFile("img/icons.json", JSON.stringify(set, null, 1));
  console.log(`Terminé : ${ok} générée(s), ${fail} en échec.`);
  if (fatal) { console.error(fatal); process.exitCode = 1; }
}
await main();
