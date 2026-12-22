// Edge Function "webhook-pagamento" (verify_jwt = false: quem chama é o Mercado Pago, sem login do site).
// A segurança vem de 3 camadas: (1) assinatura x-signature com o segredo MP_WEBHOOK_SECRET; (2) a order é RELIDA
// na API do Mercado Pago (o corpo da notificação não decide nada); (3) o valor pago tem de ser igual ao do pedido.
// Só aqui o pedido vira 'pago'. Reenvio da mesma notificação é seguro (a decisão é idempotente).
// Segredos: MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET (+ SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY do ambiente).
// E-mail de "pedido pago" (opcional): SMTP_USUARIO e SMTP_SENHA (Gmail, senha de app), EMAIL_LOJA (padrão: SMTP_USUARIO).
// Sem eles o pedido é tratado igual e nenhum e-mail sai. O envio roda depois da resposta (não atrasa o Mercado Pago).
// Responde 200 quando tratou (inclusive ignorando); 401 assinatura ruim; 500/503 para o Mercado Pago tentar de novo.
import { assinaturaValida, decidir, type PedidoBanco } from "../_shared/webhook.ts";
import { emailCliente, emailLoja, avisoTokenFrete, type PedidoPago, type Email } from "../_shared/email.ts";
import nodemailer from "npm:nodemailer@6.9.16";

const TEMPO = 8_000;   // ms
const MAX_CORPO = 10 * 1024;
const ID_ORDER = /^[A-Za-z0-9]{10,40}$/;
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };   // global do Supabase Edge Runtime
const COLUNAS = "id,usuario,cep,metodo,itens,entrega,frete,subtotal_centavos,frete_centavos,seguro_centavos,desconto_centavos,total_centavos";

// Envia os dois e-mails; falha só vai para o log (o pedido já está pago e gravado).
async function avisarPagamento(p: PedidoPago & { usuario: string | null }, base: string, servico: string) {
  const usuario = Deno.env.get("SMTP_USUARIO")?.trim(), senha = Deno.env.get("SMTP_SENHA")?.replace(/\s/g, "");
  if (!usuario || !senha) { console.log("webhook-pagamento: SMTP não configurado, e-mail não enviado"); return; }
  const smtp = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: usuario, pass: senha },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 });
  const enviar = async (para: string, e: Email, quem: string) => {
    try { await smtp.sendMail({ from: `PRISMA <${usuario}>`, to: para, subject: e.assunto, text: e.texto }); }
    catch (err) { console.error(`webhook-pagamento: e-mail (${quem}) falhou:`, err instanceof Error ? err.message.slice(0, 200) : "erro"); }
  };
  let cliente = "";
  if (p.usuario) {
    try {
      const r = await fetch(`${base}/auth/v1/admin/users/${p.usuario}`, { headers: { "apikey": servico, "Authorization": `Bearer ${servico}` }, signal: AbortSignal.timeout(TEMPO) });
      cliente = r.ok ? String((await r.json())?.email ?? "") : "";
      if (!r.ok) await r.body?.cancel();
    } catch { /* sem e-mail do cliente: a loja ainda recebe */ }
  }
  const aviso = avisoTokenFrete(Deno.env.get("MELHOR_ENVIO_TOKEN")?.trim() ?? "");
  await Promise.all([
    cliente ? enviar(cliente, emailCliente(p), "cliente") : Promise.resolve(),
    enviar(Deno.env.get("EMAIL_LOJA")?.trim() || usuario, emailLoja(p, aviso), "loja"),
  ]);
}

const resp = (status: number, corpo: unknown = {}) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp(405);
  const segredo = Deno.env.get("MP_WEBHOOK_SECRET")?.trim() ?? "";
  const mpToken = Deno.env.get("MP_ACCESS_TOKEN")?.trim() ?? "";
  const base = Deno.env.get("SUPABASE_URL") ?? "", servico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!segredo || !mpToken || !base || !servico) { console.error("webhook-pagamento: segredo ausente"); return resp(503); }

  const url = new URL(req.url);
  const dataId = url.searchParams.get("data.id") ?? "";
  if (!(await assinaturaValida(segredo, req.headers.get("x-signature"), dataId, req.headers.get("x-request-id") ?? ""))) {
    console.error("webhook-pagamento: assinatura inválida");
    return resp(401);
  }

  let corpo: Record<string, unknown> = {};
  try {
    const texto = await req.text();
    if (texto.length > MAX_CORPO) return resp(413);
    corpo = JSON.parse(texto) ?? {};
  } catch { return resp(400); }
  if (url.searchParams.get("type") !== "order" && corpo.type !== "order") return resp(200, { ignorado: "tipo" });
  if (!ID_ORDER.test(dataId)) return resp(400);

  const hs = { "apikey": servico, "Authorization": `Bearer ${servico}`, "Content-Type": "application/json", "Accept": "application/json" };
  const f = async (u: string, init: RequestInit) => {
    try { return await fetch(u, { ...init, signal: AbortSignal.timeout(TEMPO) }); }
    catch (e) { console.error("webhook-pagamento: rede:", e instanceof Error ? e.name : "erro"); return null; }
  };

  // Relê a order na API (fonte da verdade)
  const mp = await f(`https://api.mercadopago.com/v1/orders/${encodeURIComponent(dataId)}`, { headers: { "Authorization": `Bearer ${mpToken}`, "Accept": "application/json" } });
  if (!mp?.ok) { console.error(`webhook-pagamento: GET order HTTP ${mp?.status ?? "sem resposta"}`); await mp?.body?.cancel(); return resp(503); }
  const ordem = await mp.json().catch(() => null);
  if (!ordem || typeof ordem.external_reference !== "string" || !/^[0-9a-f-]{36}$/.test(ordem.external_reference)) return resp(200, { ignorado: "order de outro sistema" });

  const pr = await f(`${base}/rest/v1/pedidos?id=eq.${ordem.external_reference}&select=id,status,total_centavos,mp_order_id`, { headers: hs });
  if (!pr?.ok) { await pr?.body?.cancel(); return resp(503); }
  const pedido = ((await pr.json().catch(() => [])) as PedidoBanco[])[0];
  if (!pedido) return resp(200, { ignorado: "pedido desconhecido" });

  const d = decidir(pedido, ordem);
  if (d.status) {
    const agora = new Date().toISOString();
    const patch = { status: d.status, atualizado: agora, mp_order_id: ordem.id, ...(d.pagamento ? { mp_payment_id: d.pagamento } : {}), ...(d.status === "pago" ? { pago_em: agora } : {}) };
    // só muda se o status ainda for o que lemos (duas notificações ao mesmo tempo não se atropelam)
    const up = await f(`${base}/rest/v1/pedidos?id=eq.${pedido.id}&status=eq.${pedido.status}&select=${COLUNAS}`, { method: "PATCH", headers: { ...hs, "Prefer": "return=representation" }, body: JSON.stringify(patch) });
    if (!up?.ok) { console.error(`webhook-pagamento: PATCH HTTP ${up?.status ?? "sem resposta"}`); await up?.body?.cancel(); return resp(503); }
    const mudado = (await up.json().catch(() => []))?.[0];
    // só quem de fato mudou o status manda o e-mail (notificação repetida não muda nada e não reenvia)
    if (d.status === "pago" && mudado) EdgeRuntime.waitUntil(avisarPagamento(mudado, base, servico));
  } else if (d.motivo !== "sem mudança") {
    console.error(`webhook-pagamento: pedido ${pedido.id} não alterado (${d.motivo})`);
  }
  // registro da notificação (auditoria; chave repetida é ignorada)
  const chave = `${String(corpo.action ?? "")}:${dataId}:${String(corpo.id ?? req.headers.get("x-request-id") ?? "")}`.slice(0, 200);
  await f(`${base}/rest/v1/pedido_eventos?on_conflict=chave`, { method: "POST", headers: { ...hs, "Prefer": "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({ chave, pedido: pedido.id, corpo: { action: corpo.action ?? null, status: ordem.status ?? null, detalhe: ordem.status_detail ?? null, decisao: d.status ?? d.motivo } }) });
  return resp(200);
});
