// Chamada ao Melhor Envio (cotação), usada pelas funções "frete" e "orcamento".
// O token fica só nos segredos do Supabase (MELHOR_ENVIO_TOKEN); nada dele ou da resposta crua
// é registrado nem repassado ao site. Como configurar: frete/LEIA-ME.md.
import { montarPedido, interpretarResposta, falhaDoMelhorEnvio, type Item, type Opcao, type Precos } from "./cotacao.ts";

const TEMPO_LIMITE = 10_000;   // ms

export type Cotacao =
  | { tipo: "sem_token" }                                  // dono ainda não configurou: ninguém é chamado
  | { tipo: "ok"; opcoes: Opcao[] }                        // pode vir vazia (nenhuma opção para o CEP)
  | { tipo: "falha"; status: number; erro: string };       // 503 frete_indisponivel / 502 frete_falhou

// precos: centavos por id, lidos do banco (só usados com seguro = true).
export async function cotarMelhorEnvio(cep: string, itens: Item[], precos: Precos, seguro: boolean, quem: string): Promise<Cotacao> {
  const token = Deno.env.get("MELHOR_ENVIO_TOKEN")?.trim();
  if (!token) return { tipo: "sem_token" };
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
      body: JSON.stringify(montarPedido(cep, itens, precos, seguro)),
      signal: AbortSignal.timeout(TEMPO_LIMITE),
    });
  } catch (e) {
    console.error(`${quem}: falha de rede/tempo no Melhor Envio:`, e instanceof Error ? e.name : "erro");
    return { tipo: "falha", ...falhaDoMelhorEnvio(0) };
  }

  if (!resp.ok) {
    await resp.body?.cancel();   // corpo do Melhor Envio não é registrado nem repassado
    console.error(`${quem}: Melhor Envio respondeu HTTP ${resp.status}` +
      (resp.status === 401 || resp.status === 403 ? " (token inválido/vencido ou sem escopo shipping-calculate)" : ""));
    return { tipo: "falha", ...falhaDoMelhorEnvio(resp.status) };
  }

  let json: unknown;
  try {
    json = await resp.json();
  } catch {
    console.error(`${quem}: resposta do Melhor Envio não é JSON`);
    return { tipo: "falha", status: 502, erro: "frete_falhou" };
  }
  return { tipo: "ok", opcoes: interpretarResposta(json).opcoes };
}
