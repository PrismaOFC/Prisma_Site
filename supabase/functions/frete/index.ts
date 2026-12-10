// Edge Function "frete": cotação de frete no Melhor Envio para o carrinho.
// O token do Melhor Envio fica só no servidor (segredo MELHOR_ENVIO_TOKEN);
// o navegador manda apenas o CEP, os produtos e se quer seguro (boolean). Com seguro, o valor
// declarado vem dos preços do banco (../_shared/produtos.ts), nunca do navegador. Como habilitar: ver LEIA-ME.md.
// Lógica pura (validação, medidas/peso provisórios, leitura da resposta): ../_shared/cotacao.ts.
// Pendência de segurança: limite de requisições por IP (hoje só há limites de tamanho de entrada).
import { validarEntrada } from "../_shared/cotacao.ts";
import { cors, lerJson, respondeJson } from "../_shared/http.ts";
import { cotarMelhorEnvio } from "../_shared/melhor-envio.ts";
import { lerPrecos } from "../_shared/produtos.ts";

const MSG_INDISPONIVEL = "Cotação de frete indisponível no momento. Tente de novo em instantes.";
const MSG_TESTE = "Cotação real ainda não configurada: valor de teste.";
const MSG_SEM_OPCOES = "Não encontramos opção de entrega para esse CEP.";
const MSG_FALHOU = "Não foi possível calcular o frete para esse CEP agora.";

Deno.serve(async (req) => {
  const h = cors(req.headers.get("Origin"));
  const responde = (status: number, corpo: unknown) => respondeJson(h, status, corpo);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  const lido = await lerJson(req, h);
  if ("erro" in lido) return lido.erro;
  const v = validarEntrada(lido.corpo);
  if (!v.ok) return responde(400, { erro: v.erro });

  // Seguro sem preço confiável não é cotado (nem cai para valor do navegador): 503.
  const precos = v.seguro ? await lerPrecos(v.itens.map((i) => i.id), "frete") : {};
  if (!precos) return responde(503, { erro: "frete_indisponivel", mensagem: MSG_INDISPONIVEL });

  const c = await cotarMelhorEnvio(v.cep, v.itens, precos, v.seguro, "frete");
  if (c.tipo === "sem_token") return responde(503, { erro: "frete_teste", mensagem: MSG_TESTE });   // dono ainda não configurou: o site usa o frete de teste
  if (c.tipo === "falha") return responde(c.status, { erro: c.erro, mensagem: c.status === 503 ? MSG_INDISPONIVEL : MSG_FALHOU });
  if (c.opcoes.length === 0) return responde(502, { erro: "sem_opcoes", mensagem: MSG_SEM_OPCOES });
  return responde(200, { opcoes: c.opcoes });
});
