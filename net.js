// Réseau sur téléphone : quand l'app passe en arrière-plan ou que le réseau saute,
// Safari coupe les requêtes (« Load failed »). On attend le retour dans l'app, puis on réessaie.
export const NET_MSG = "Connexion coupée (app en arrière-plan ou réseau)";
export function isNetErr(e) {
  const m = String(e?.message || e || "");
  return e instanceof TypeError || /load failed|failed to fetch|network ?error|network connection|internet connection|timed out|connexion coupée|réseau/i.test(m);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function whenVisible() {
  if (typeof document === "undefined" || document.visibilityState === "visible") return Promise.resolve();
  return new Promise((res) => {
    const f = () => { if (document.visibilityState === "visible") { document.removeEventListener("visibilitychange", f); res(); } };
    document.addEventListener("visibilitychange", f);
  });
}
// fetch qui réessaie après une coupure ; retry(status) dit si une réponse doit être retentée (429, 5xx…)
export async function fetchRetry(url, opts, { tries = 4, retry = () => false } = {}) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, opts);
      if (i < tries - 1 && (await retry(r.clone()))) { await sleep(2500 * (i + 1)); continue; }
      return r;
    } catch (e) {
      if (!isNetErr(e) || i >= tries - 1) throw isNetErr(e) ? new Error(NET_MSG) : e;
      await whenVisible();
      await sleep(1200 * (i + 1));
    }
  }
}
