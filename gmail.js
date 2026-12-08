// Accès en lecture seule à Gmail (connexion Google dans le navigateur, aucun serveur).
import { fetchRetry } from "./net.js";
const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const API = "https://gmail.googleapis.com/gmail/v1/users/me/";
let token = null, tokenExp = 0, tokenClient = null, loading = null, clientIdLoaded = null;
let pending = null;

export function preload(clientId) {
  if (!clientId) return Promise.resolve(false);
  if (!loading) {
    loading = new Promise((res) => {
      if (window.google?.accounts?.oauth2) return res(true);
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.onload = () => res(true);
      s.onerror = () => { loading = null; res(false); };
      document.head.appendChild(s);
    });
  }
  return loading.then((ok) => {
    if (ok && clientIdLoaded !== clientId) {
      clientIdLoaded = clientId;
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPE,
        callback: (r) => {
          const p = pending; pending = null;
          if (!p) return;
          if (r.error) return p.rej(new Error(r.error_description || r.error));
          token = r.access_token;
          tokenExp = Date.now() + (Number(r.expires_in || 3600) - 60) * 1000;
          localStorage.setItem("tete-libre-gmail-ok", "1");
          p.res(token);
        },
        error_callback: (e) => {
          const p = pending; pending = null;
          if (p) p.rej(new Error(e?.type === "popup_closed" ? "Connexion Google annulée." : "La fenêtre Google n'a pas pu s'ouvrir."));
        },
      });
    }
    return ok;
  });
}

export const connected = () => !!token && Date.now() < tokenExp;
export const everConnected = () => localStorage.getItem("tete-libre-gmail-ok") === "1";
export const ready = () => !!tokenClient;

// doit être appelé directement dans un clic (sinon la fenêtre Google est bloquée)
export function connect(email) {
  if (!tokenClient) return Promise.reject(new Error("Google n'est pas encore chargé, réessaie dans 2 secondes."));
  return new Promise((res, rej) => {
    pending = { res, rej };
    tokenClient.requestAccessToken({ prompt: everConnected() ? "" : "consent", login_hint: email || undefined });
  });
}
export function disconnect() {
  if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token, () => {});
  token = null; tokenExp = 0;
  localStorage.removeItem("tete-libre-gmail-ok");
}

async function api(path, params = {}) {
  if (!connected()) throw new Error("AUTH");
  const u = new URL(API + path);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
  const r = await fetchRetry(u, { headers: { Authorization: "Bearer " + token } }, { retry: (x) => x.status === 429 || x.status >= 500 });
  if (r.status === 401) { token = null; throw new Error("AUTH"); }
  if (!r.ok) throw new Error(`Gmail : erreur ${r.status}`);
  return r.json();
}

export async function listIds(q, max = 150) {
  const ids = [];
  let pageToken;
  do {
    const r = await api("messages", { q, maxResults: Math.min(100, max - ids.length), pageToken });
    for (const m of r.messages || []) ids.push(m.id);
    pageToken = r.nextPageToken;
  } while (pageToken && ids.length < max);
  return ids;
}

function b64urlToBytes(s) {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
const utf8 = (s) => new TextDecoder().decode(b64urlToBytes(s));

// aperçu léger d'un mail (sans télécharger les pièces jointes)
export async function getLight(id) {
  const m = await api("messages/" + id, { format: "full" });
  const h = {};
  for (const x of m.payload?.headers || []) h[x.name.toLowerCase()] = x.value;
  let text = "", html = "";
  const attachments = [];
  const walk = (p) => {
    if (!p) return;
    if (p.filename && p.body?.attachmentId) attachments.push({ name: p.filename, mime: p.mimeType, size: p.body.size || 0 });
    else if (p.mimeType === "text/plain" && p.body?.data && !text) text = utf8(p.body.data);
    else if (p.mimeType === "text/html" && p.body?.data && !html) html = utf8(p.body.data);
    (p.parts || []).forEach(walk);
  };
  walk(m.payload);
  if (!text && html) {
    const d = new DOMParser().parseFromString(html, "text/html");
    d.querySelectorAll("style,script").forEach((n) => n.remove());
    text = (d.body.textContent || "").replace(/\s+\n/g, "\n").replace(/[ \t]+/g, " ");
  }
  const fromRaw = h.from || "";
  const em = /<([^>]+)>/.exec(fromRaw);
  return {
    id: m.id,
    threadId: m.threadId,
    from: { name: fromRaw.replace(/<[^>]+>/, "").replace(/"/g, "").trim(), email: em ? em[1] : fromRaw.trim() },
    subject: h.subject || "(sans objet)",
    date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : null,
    snippet: m.snippet || "",
    text: (text || m.snippet || "").trim().slice(0, 12000),
    attachments: attachments.filter((a) => /pdf|image|officedocument|msword|excel|spreadsheet/i.test(a.mime) && !(a.mime.startsWith("image/") && a.size < 25000)),
  };
}

// mail complet (avec pièces jointes), au format .eml
export async function getRaw(id) {
  const m = await api("messages/" + id, { format: "raw" });
  return b64urlToBytes(m.raw).buffer;
}

export const webLink = (threadId) => `https://mail.google.com/mail/u/0/#all/${threadId}`;
