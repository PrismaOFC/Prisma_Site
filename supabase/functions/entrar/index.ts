// Edge Function "entrar": login com nome de usuário OU e-mail + senha.
// O e-mail de quem usa nome de usuário é buscado aqui no servidor e nunca é
// devolvido ao navegador. Todas as consultas ao banco são parametrizadas (RPC).
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGENS = ["https://prismaofc.github.io", "http://localhost", "http://127.0.0.1"];
const ERRO_LOGIN = "Usuário/e-mail ou senha incorretos.";

function cors(origem: string | null) {
  const ok = origem && ORIGENS.some((o) => origem === o || origem.startsWith(o + ":"));
  return {
    "Access-Control-Allow-Origin": ok ? origem! : ORIGENS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("Origin"));
  const responde = (status: number, corpo: unknown) =>
    new Response(JSON.stringify(corpo), { status, headers: { ...h, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return responde(405, { erro: "Método não permitido." });

  let identificador = "", senha = "";
  try {
    const b = await req.json();
    identificador = String(b?.identificador ?? "").trim().toLowerCase();
    senha = String(b?.senha ?? "");
  } catch {
    return responde(400, { erro: "Requisição inválida." });
  }
  if (!identificador || !senha || identificador.length > 254 || senha.length > 128) {
    return responde(401, { erro: ERRO_LOGIN });
  }

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const publico = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });

  const { data: bloqueado } = await admin.rpc("srv_bloqueado", { p: identificador });
  if (bloqueado) return responde(429, { erro: "Muitas tentativas. Tente de novo em alguns minutos." });

  let email = identificador;
  if (!identificador.includes("@")) {
    const { data } = await admin.rpc("srv_email_do_usuario", { p_usuario: identificador });
    email = typeof data === "string" ? data : "";
  }

  if (email) {
    const { data, error } = await publico.auth.signInWithPassword({ email, password: senha });
    if (!error && data.session) {
      await admin.rpc("srv_limpar_falhas", { p: identificador });
      const { access_token, refresh_token } = data.session;
      return responde(200, { access_token, refresh_token });
    }
    if (error?.code === "email_not_confirmed") {
      return responde(403, { erro: "Confirme seu e-mail antes de entrar. Verifique sua caixa de entrada." });
    }
  }

  await admin.rpc("srv_registrar_falha", { p: identificador });
  return responde(401, { erro: ERRO_LOGIN });
});
