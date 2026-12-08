// Edge Function "entrar": login com nome de usuário OU e-mail + senha.
// O e-mail de quem usa nome de usuário é buscado aqui no servidor e nunca é
// devolvido ao navegador. Todas as consultas ao banco são parametrizadas (RPC).
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGENS = ["https://prismaofc.github.io", "http://localhost", "http://127.0.0.1"];
const ERRO_LOGIN = "Usuário/e-mail ou senha incorretos.";
const ERRO_SERVICO = "Serviço indisponível no momento. Tente de novo em instantes.";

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
    new Response(JSON.stringify(corpo), { status, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return responde(405, { erro: "Método não permitido." });

  let identificador = "", senha = "", captcha = "";
  try {
    const b = await req.json();
    identificador = String(b?.identificador ?? "").trim().toLowerCase();
    senha = String(b?.senha ?? "");
    captcha = String(b?.captcha ?? "").slice(0, 2048);   // token do Turnstile (o Supabase confere)
  } catch {
    return responde(400, { erro: "Requisição inválida." });
  }
  if (!identificador || !senha || identificador.length > 254 || senha.length > 128) {
    return responde(401, { erro: ERRO_LOGIN });
  }

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const publico = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });

  // Resolve o e-mail ANTES de contar: usuário e e-mail da mesma conta dividem o contador.
  let email = identificador;
  if (!identificador.includes("@")) {
    const { data, error } = await admin.rpc("srv_email_do_usuario", { p_usuario: identificador });
    if (error) return responde(503, { erro: ERRO_SERVICO });
    email = typeof data === "string" ? data : "";
  }
  const chave = email || identificador;

  // Reserva a tentativa de forma atômica (trava no banco). Falha no banco = não deixa passar.
  const { data: reserva, error: erroReserva } = await admin.rpc("srv_reservar_tentativa", { p: chave });
  const r = Array.isArray(reserva) ? reserva[0] : reserva;
  if (erroReserva || !r) return responde(503, { erro: ERRO_SERVICO });
  if (r.bloqueado) return responde(429, { erro: "Muitas tentativas. Tente de novo em alguns minutos." });
  const desfazer = () => admin.rpc("srv_desfazer_tentativa", { p_id: r.tentativa });

  if (!email) return responde(401, { erro: ERRO_LOGIN });

  const { data, error } = await publico.auth.signInWithPassword({
    email, password: senha, options: captcha ? { captchaToken: captcha } : undefined,
  });
  if (!error && data.session) {
    await admin.rpc("srv_limpar_falhas", { p: chave });
    const { access_token, refresh_token } = data.session;
    return responde(200, { access_token, refresh_token });
  }
  if (error && (error.code === "captcha_failed" || /captcha/i.test(error.message))) {
    await desfazer();   // não chegou a testar a senha: não conta como tentativa
    return responde(400, { erro: "Não foi possível confirmar que você não é um robô. Tente de novo." });
  }
  if (error?.code === "email_not_confirmed") {
    await desfazer();   // senha certa: não conta como falha
    return responde(403, { erro: "Confirme seu e-mail antes de entrar. Verifique sua caixa de entrada." });
  }
  if (error && (error.status === 429 || (error.status ?? 0) >= 500)) {
    await desfazer();   // problema do serviço, não da senha
    return responde(503, { erro: ERRO_SERVICO });
  }
  return responde(401, { erro: ERRO_LOGIN });
});
