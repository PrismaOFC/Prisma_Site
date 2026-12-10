// Preços dos produtos lidos do banco (public.produtos) com a service role, para o valor declarado do seguro.
// A tabela não é legível por anon/authenticated (migração 0007); a chave fica só no ambiente da Edge Function
// (SUPABASE_SERVICE_ROLE_KEY, injetada pelo Supabase) e nunca vai ao site.
// null = falha de leitura, resposta fora do formato ou id desconhecido: quem chama responde 503.
import { precosPorId, type Precos } from "./cotacao.ts";

const TEMPO_BANCO = 5_000;   // ms

export async function lerPrecos(ids: string[], quem: string): Promise<Precos | null> {
  const base = Deno.env.get("SUPABASE_URL");
  const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!base || !chave) { console.error(`${quem}: SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY ausentes`); return null; }
  // ids já validados por validarEntrada (^[a-z0-9-]{1,60}$): seguros dentro de in.(...)
  const url = `${base}/rest/v1/produtos?select=id,preco_centavos&id=in.(${ids.join(",")})`;
  let r: Response;
  try {
    r = await fetch(url, {
      headers: { "apikey": chave, "Authorization": `Bearer ${chave}`, "Accept": "application/json" },
      signal: AbortSignal.timeout(TEMPO_BANCO),
    });
  } catch (e) {
    console.error(`${quem}: falha ao ler os preços:`, e instanceof Error ? e.name : "erro");
    return null;
  }
  if (!r.ok) { await r.body?.cancel(); console.error(`${quem}: produtos respondeu HTTP ${r.status}`); return null; }
  try {
    const precos = precosPorId(await r.json(), ids);
    if (!precos) console.error(`${quem}: preço ausente ou inválido para algum produto`);
    return precos;
  } catch {
    return null;
  }
}
