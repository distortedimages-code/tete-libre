// Fonction « analyse » : relaie les demandes de l'app vers ChatGPT en gardant la clé OpenAI côté serveur.
// Supabase > Edge Functions > Deploy a new function > nom « analyse » > coller ce code > Deploy.
// Puis Edge Functions > Secrets : OPENAI_API_KEY = ta clé.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const ALLOWED = ["gpt-6.1-terra", "gpt-6-luna", "gpt-6.2-sol"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: { message: "POST uniquement" } }, 405);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: { message: "Connexion requise" } }, 401);

  const key = Deno.env.get("OPENAI_API_KEY");
  if (!key) return json({ error: { message: "Clé OpenAI absente des secrets Supabase" } }, 500);

  const body = await req.json();
  if (!ALLOWED.includes(body.model)) body.model = ALLOWED[0];
  body.store = false;

  const r = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  return new Response(await r.text(), { status: r.status, headers: { ...cors, "Content-Type": "application/json" } });
});
