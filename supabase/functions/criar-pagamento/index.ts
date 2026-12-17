// Edge Function "criar-pagamento" (verify_jwt = true): cria o pedido e o link de pagamento no Mercado Pago.
// Entrada: POST {cep, opcao:{id, preco_centavos}, itens:[{id, quantidade}], metodo:"pix"|"cartao"} com o token da pessoa.
// Tudo é recalculado aqui (carrinho e preços do banco, frete cotado de novo, desconto do Pix); o site só escolhe.
// O pedido nasce 'aguardando' e só vira 'pago' pelo webhook (webhook-pagamento), nunca pelo navegador.
// Segredos (Supabase): MP_ACCESS_TOKEN (e, já existentes no ambiente, SUPABASE_URL/ANON_KEY/SERVICE_ROLE_KEY).
// Saída 200: {pedido, checkout_url, total_centavos}. 409: itens_mudaram | produto_indisponivel | frete_mudou.
// 401 sem login; 502 Mercado Pago recusou; 503 banco/frete/pagamento indisponível.
import { cors, lerJson, respondeJson } from "../_shared/http.ts";
import { conferirCarrinho, orcar, type LinhaCarrinho } from "../_shared/orcamento.ts";
import { validarPagamento, montarOrder, valores, variantesDeParcelas } from "../_shared/pagamento.ts";
import { cotarMelhorEnvio } from "../_shared/melhor-envio.ts";

const TEMPO = 8_000;   // ms, banco e Mercado Pago
const MSG_INDISPONIVEL = "Não foi possível iniciar o pagamento agora. Tente de novo em instantes.";

const ehLinha = (x: unknown): x is LinhaCarrinho => {
  if (typeof x !== "object" || x === null) return false;
  const l = x as Record<string, unknown>;
  return typeof l.produto === "string" && Number.isInteger(l.quantidade) && typeof l.disponivel === "boolean"
    && (l.nome === null || typeof l.nome === "string") && (l.preco_centavos === null || typeof l.preco_centavos === "number");
};

async function banco(caminho: string, init: RequestInit): Promise<Response | null> {
  try { return await fetch(`${Deno.env.get("SUPABASE_URL")}${caminho}`, { ...init, signal: AbortSignal.timeout(TEMPO) }); }
  catch (e) { console.error("criar-pagamento: banco:", e instanceof Error ? e.name : "erro"); return null; }
}

// Carrinho, e-mail e id da pessoa, lidos com o token dela. "login" = token recusado.
async function lerPessoa(auth: string, apikey: string): Promise<{ linhas: LinhaCarrinho[]; email: string; id: string } | "login" | "falha"> {
  const h = { "apikey": apikey, "Authorization": auth, "Accept": "application/json" };
  const [c, u] = await Promise.all([
    banco("/rest/v1/rpc/carrinho_orcar", { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: "{}" }),
    banco("/auth/v1/user", { headers: h }),
  ]);
  if (!c || !u) { await c?.body?.cancel(); await u?.body?.cancel(); return "falha"; }
  if ([c.status, u.status].some((s) => s === 401 || s === 403)) { await c.body?.cancel(); await u.body?.cancel(); return "login"; }
  if (!c.ok || !u.ok) { await c.body?.cancel(); await u.body?.cancel(); return "falha"; }
  try {
    const linhas = await c.json();
    const { email, id } = (await u.json()) ?? {};
    return Array.isArray(linhas) && linhas.every(ehLinha) && typeof email === "string" && email && typeof id === "string" ? { linhas, email, id } : "falha";
  } catch { return "falha"; }
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("Origin"));
  const responde = (status: number, corpo: unknown) => respondeJson(h, status, corpo);
  const indisponivel = () => responde(503, { erro: "pagamento_indisponivel", mensagem: MSG_INDISPONIVEL });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  const lido = await lerJson(req, h);
  if ("erro" in lido) return lido.erro;
  const v = validarPagamento(lido.corpo);
  if (!v.ok) return responde(400, { erro: v.erro });

  const auth = req.headers.get("Authorization") ?? "";
  if (!/^Bearer [A-Za-z0-9._~+\/=-]{20,4096}$/.test(auth)) return responde(401, { erro: "nao_autenticado", mensagem: "Entre na sua conta para continuar." });
  const apikey = Deno.env.get("SUPABASE_ANON_KEY") ?? req.headers.get("apikey") ?? "";
  const servico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const mpToken = Deno.env.get("MP_ACCESS_TOKEN")?.trim() ?? "";
  if (!Deno.env.get("SUPABASE_URL") || !apikey || !servico || !mpToken) { console.error("criar-pagamento: segredo ausente"); return indisponivel(); }

  const p = await lerPessoa(auth, apikey);
  if (p === "login") return responde(401, { erro: "nao_autenticado", mensagem: "Entre na sua conta para continuar." });
  if (p === "falha") return indisponivel();
  const recusa = conferirCarrinho(v, p.linhas);
  if (recusa) return responde(recusa.status, recusa.corpo);

  const c = await cotarMelhorEnvio(v.cep, v.itens, "criar-pagamento");
  if (c.tipo === "falha") return indisponivel();
  const r = orcar(v, p.linhas, c.tipo === "sem_token" ? null : c.opcoes);
  if (r.status !== 200) return responde(r.status, r.corpo);
  const o = r.corpo;
  if (o.frete.frete_alterado) return responde(409, { erro: "frete_mudou", mensagem: "O frete mudou. Calcule o frete de novo." });
  const val = valores(o, v.metodo);

  // 1) grava o pedido (chave de serviço: o navegador não escreve nesta tabela)
  const hs = { "apikey": servico, "Authorization": `Bearer ${servico}`, "Content-Type": "application/json", "Accept": "application/json" };
  const ins = await banco("/rest/v1/pedidos", {
    method: "POST", headers: { ...hs, "Prefer": "return=representation" },
    body: JSON.stringify({
      usuario: p.id, itens: o.itens, cep: v.cep, entrega: v.entrega,
      frete: { id: o.frete.id, nome: o.frete.nome, empresa: o.frete.empresa, prazoMin: o.frete.prazoMin, prazoMax: o.frete.prazoMax },
      subtotal_centavos: val.subtotal, frete_centavos: val.frete, desconto_centavos: val.desconto, total_centavos: val.total, metodo: v.metodo,
    }),
  });
  const pedidoId = ins?.ok ? (await ins.json().catch(() => null))?.[0]?.id : null;
  if (typeof pedidoId !== "string") { if (ins) console.error(`criar-pagamento: insert HTTP ${ins.status}`); return indisponivel(); }

  // Só para testes no sandbox: o comprador de teste do Mercado Pago precisa ser o e-mail do pagador da order.
  // shortcut: segredo opcional MP_EMAIL_PAGADOR_TESTE; apagar o segredo ao ir para produção.
  const emailPagador = Deno.env.get("MP_EMAIL_PAGADOR_TESTE")?.trim() || null;

  // 2) cria a order no Mercado Pago; a chave de idempotência é o próprio pedido (repetir não duplica)
  let mp: Response | null = null;
  const tentativas = variantesDeParcelas(montarOrder(o, v.metodo, pedidoId, emailPagador ?? p.email));
  for (let i = 0; i < tentativas.length; i++) {
    try {
      mp = await fetch("https://api.mercadopago.com/v1/orders", {
        method: "POST",
        headers: { "Authorization": `Bearer ${mpToken}`, "Content-Type": "application/json", "X-Idempotency-Key": i === 0 ? pedidoId : crypto.randomUUID() },
        body: JSON.stringify(tentativas[i]),
        signal: AbortSignal.timeout(TEMPO),
      });
    } catch (e) { console.error("criar-pagamento: Mercado Pago:", e instanceof Error ? e.name : "erro"); mp = null; break; }
    if (mp.ok || mp.status !== 400 || i === tentativas.length - 1) { if (i > 0) console.log(`criar-pagamento: variante de parcelas ${i} usada`); break; }
    console.error(`criar-pagamento: Mercado Pago HTTP 400 (variante ${i})`, (await mp.text().catch(() => "")).slice(0, 400));
  }
  const ordem = mp?.ok ? await mp.json().catch(() => null) : null;
  if (mp && !mp.ok) console.error(`criar-pagamento: Mercado Pago HTTP ${mp.status}`, (await mp.text().catch(() => "")).slice(0, 600));   // erro de validação do MP (campos), sem dados pessoais
  if (!ordem || typeof ordem.id !== "string" || typeof ordem.checkout_url !== "string" || !ordem.checkout_url.startsWith("https://")) {
    await banco(`/rest/v1/pedidos?id=eq.${pedidoId}`, { method: "PATCH", headers: hs, body: JSON.stringify({ status: "cancelado", atualizado: new Date().toISOString() }) });
    return responde(502, { erro: "pagamento_recusado", mensagem: MSG_INDISPONIVEL });
  }
  console.log("criar-pagamento: order criada", ordem.status, JSON.stringify(ordem.config?.payment_method ?? null).slice(0, 400));   // como o MP entendeu as restrições
  await banco(`/rest/v1/pedidos?id=eq.${pedidoId}`, { method: "PATCH", headers: hs, body: JSON.stringify({ mp_order_id: ordem.id, atualizado: new Date().toISOString() }) });
  return responde(200, { pedido: pedidoId, checkout_url: ordem.checkout_url, total_centavos: val.total });
});
