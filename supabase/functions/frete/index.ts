// Edge Function "frete": cotação de frete no Melhor Envio para o carrinho.
// O token do Melhor Envio fica só aqui no servidor (segredo MELHOR_ENVIO_TOKEN);
// o navegador manda apenas o CEP e os produtos. Como habilitar: ver LEIA-ME.md.
// Medidas/peso provisórios dos produtos: topo de cotacao.ts.
// Pendência de segurança: limite de requisições por IP (hoje só há limites de tamanho de entrada).
import { validarEntrada, montarPedido, interpretarResposta, falhaDoMelhorEnvio } from "./cotacao.ts";

const ORIGENS = ["https://prismaofc.github.io", "http://localhost", "http://127.0.0.1"];
const MAX_CORPO = 10 * 1024;   // bytes
const TEMPO_LIMITE = 10_000;   // ms
const MSG_INDISPONIVEL = "Cotação de frete indisponível no momento. Tente de novo em instantes.";
const MSG_SEM_OPCOES = "Não encontramos opção de entrega para esse CEP.";
const MSG_FALHOU = "Não foi possível calcular o frete para esse CEP agora.";

function cors(origem: string | null) {
  const ok = origem && ORIGENS.some((o) => origem === o || origem.startsWith(o + ":"));
  return {
    "Access-Control-Allow-Origin": ok ? origem! : ORIGENS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// Lê o corpo parando em MAX_CORPO bytes (não confia só no Content-Length). null = grande demais.
async function lerCorpo(req: Request): Promise<string | null> {
  const declarado = Number(req.headers.get("Content-Length") ?? "0");
  if (declarado > MAX_CORPO) return null;
  if (!req.body) return "";
  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_CORPO) { await leitor.cancel(); return null; }
    partes.push(value);
  }
  const tudo = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) { tudo.set(p, pos); pos += p.byteLength; }
  return new TextDecoder().decode(tudo);
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("Origin"));
  const responde = (status: number, corpo: unknown) =>
    new Response(JSON.stringify(corpo), { status, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  const indisponivel = () => responde(503, { erro: "frete_indisponivel", mensagem: MSG_INDISPONIVEL });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return responde(405, { erro: "Método não permitido." });
  if (!/^application\/json\b/i.test(req.headers.get("Content-Type") ?? "")) {
    return responde(415, { erro: "Envie os dados em JSON." });
  }

  let corpo: unknown;
  try {
    const texto = await lerCorpo(req);
    if (texto === null) return responde(413, { erro: "Requisição grande demais." });
    corpo = JSON.parse(texto);
  } catch {
    return responde(400, { erro: "Requisição inválida." });
  }
  const v = validarEntrada(corpo);
  if (!v.ok) return responde(400, { erro: v.erro });

  const token = Deno.env.get("MELHOR_ENVIO_TOKEN")?.trim();
  if (!token) return indisponivel();   // dono ainda não configurou: não chama ninguém
  const contato = Deno.env.get("MELHOR_ENVIO_CONTATO")?.trim().replace(/[\r\n()]/g, "");
  const base = Deno.env.get("MELHOR_ENVIO_SANDBOX") === "1" ? "https://sandbox.melhorenvio.com.br" : "https://melhorenvio.com.br";

  let resp: Response;
  try {
    resp = await fetch(`${base}/api/v2/me/shipment/calculate`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/json",
        "Content-Type": "application/json",
        "User-Agent": `PRISMA Loja (${contato || "contato nao configurado"})`,
      },
      body: JSON.stringify(montarPedido(v.cep, v.itens)),
      signal: AbortSignal.timeout(TEMPO_LIMITE),
    });
  } catch (e) {
    console.error("frete: falha de rede/tempo no Melhor Envio:", e instanceof Error ? e.name : "erro");
    return indisponivel();
  }

  if (!resp.ok) {
    await resp.body?.cancel();   // corpo do Melhor Envio não é registrado nem repassado
    const f = falhaDoMelhorEnvio(resp.status);
    console.error(`frete: Melhor Envio respondeu HTTP ${resp.status}` +
      (resp.status === 401 || resp.status === 403 ? " (token inválido/vencido ou sem escopo shipping-calculate)" : ""));
    return responde(f.status, { erro: f.erro, mensagem: f.status === 503 ? MSG_INDISPONIVEL : MSG_FALHOU });
  }

  let json: unknown;
  try {
    json = await resp.json();
  } catch {
    console.error("frete: resposta do Melhor Envio não é JSON");
    return responde(502, { erro: "frete_falhou", mensagem: MSG_FALHOU });
  }
  const r = interpretarResposta(json);
  if (r.opcoes.length === 0) return responde(502, { erro: "sem_opcoes", mensagem: MSG_SEM_OPCOES });
  return responde(200, r);
});
