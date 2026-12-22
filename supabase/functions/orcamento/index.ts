// Edge Function "orcamento" (verify_jwt = true): preço, frete e total calculados no servidor.
// Entrada: POST {cep, opcao:{id, preco_centavos}, itens:[{id, quantidade}], seguro?: boolean} com o token da pessoa
// (Authorization: Bearer <access_token>). O carrinho e os preços vêm do banco
// (public.carrinho_orcar(), chamada com o token da pessoa: só lê o carrinho dela);
// o frete é cotado de novo no Melhor Envio (sem token: só o frete de teste) e já inclui 30%
// (embutirSeguro em ../_shared/cotacao.ts); o seguro opcional soma 10% do frete (seguroDoFrete em ../_shared/orcamento.ts).
// Saída 200: {itens, subtotal_centavos, frete:{..., preco_centavos, frete_alterado}, seguro_centavos, total_centavos, calculado_em}.
// 409: itens_mudaram | produto_indisponivel | frete_mudou. 401: sem login. 503: banco ou frete indisponível.
// Tudo em centavos inteiros. Lógica pura e testada: ../_shared/orcamento.ts (tests/frete.test.mjs).
import { cors, lerJson, respondeJson } from "../_shared/http.ts";
import { validarOrcamento, conferirCarrinho, orcar, type LinhaCarrinho } from "../_shared/orcamento.ts";
import { cotarMelhorEnvio } from "../_shared/melhor-envio.ts";

const TEMPO_BANCO = 5_000;   // ms
const MSG_INDISPONIVEL = "Não foi possível calcular o total agora. Tente de novo em instantes.";
const MSG_LOGIN = "Entre na sua conta para continuar.";

const ehLinha = (x: unknown): x is LinhaCarrinho => {
  if (typeof x !== "object" || x === null) return false;
  const l = x as Record<string, unknown>;
  return typeof l.produto === "string" && Number.isInteger(l.quantidade) && typeof l.disponivel === "boolean"
    && (l.nome === null || typeof l.nome === "string") && (l.preco_centavos === null || typeof l.preco_centavos === "number");
};

// Carrinho da pessoa com nome e preço de cada produto. "login" = token recusado pelo banco.
async function lerCarrinho(auth: string, apikey: string): Promise<LinhaCarrinho[] | "login" | "falha"> {
  const base = Deno.env.get("SUPABASE_URL");
  if (!base || !apikey) { console.error("orcamento: SUPABASE_URL/chave pública ausentes"); return "falha"; }
  let r: Response;
  try {
    r = await fetch(`${base}/rest/v1/rpc/carrinho_orcar`, {
      method: "POST",
      headers: { "apikey": apikey, "Authorization": auth, "Content-Type": "application/json", "Accept": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(TEMPO_BANCO),
    });
  } catch (e) {
    console.error("orcamento: falha ao ler o carrinho:", e instanceof Error ? e.name : "erro");
    return "falha";
  }
  if (r.status === 401 || r.status === 403) { await r.body?.cancel(); return "login"; }
  if (!r.ok) { await r.body?.cancel(); console.error(`orcamento: carrinho_orcar respondeu HTTP ${r.status}`); return "falha"; }
  try {
    const linhas = await r.json();
    return Array.isArray(linhas) && linhas.every(ehLinha) ? linhas : "falha";
  } catch {
    return "falha";
  }
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("Origin"));
  const responde = (status: number, corpo: unknown) => respondeJson(h, status, corpo);
  const indisponivel = () => responde(503, { erro: "orcamento_indisponivel", mensagem: MSG_INDISPONIVEL });
  const naoAutenticado = () => responde(401, { erro: "nao_autenticado", mensagem: MSG_LOGIN });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  const lido = await lerJson(req, h);
  if ("erro" in lido) return lido.erro;
  const v = validarOrcamento(lido.corpo);
  if (!v.ok) return responde(400, { erro: v.erro });

  const auth = req.headers.get("Authorization") ?? "";
  if (!/^Bearer [A-Za-z0-9._~+\/=-]{20,4096}$/.test(auth)) return naoAutenticado();
  const apikey = Deno.env.get("SUPABASE_ANON_KEY") ?? req.headers.get("apikey") ?? "";
  const linhas = await lerCarrinho(auth, apikey);
  if (linhas === "login") return naoAutenticado();
  if (linhas === "falha") return indisponivel();

  // Carrinho diferente ou produto fora de venda: responde antes de chamar o Melhor Envio.
  const recusa = conferirCarrinho(v, linhas);
  if (recusa) return responde(recusa.status, recusa.corpo);

  const c = await cotarMelhorEnvio(v.cep, v.itens, "orcamento");
  if (c.tipo === "falha") return responde(503, { erro: "frete_indisponivel", mensagem: MSG_INDISPONIVEL });
  const r = orcar(v, linhas, c.tipo === "sem_token" ? null : c.opcoes);
  return responde(r.status, r.corpo);
});
