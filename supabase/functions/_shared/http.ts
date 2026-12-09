// Partes HTTP comuns às Edge Functions do site ("frete" e "orcamento"):
// CORS só para o site/localhost e leitura do corpo com limite de tamanho.

export const ORIGENS = ["https://prismaofc.github.io", "http://localhost", "http://127.0.0.1"];
export const MAX_CORPO = 10 * 1024;   // bytes

export function cors(origem: string | null) {
  const ok = origem && ORIGENS.some((o) => origem === o || origem.startsWith(o + ":"));
  return {
    "Access-Control-Allow-Origin": ok ? origem! : ORIGENS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// Lê o corpo parando em MAX_CORPO bytes (não confia só no Content-Length). null = grande demais.
export async function lerCorpo(req: Request): Promise<string | null> {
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

// Resposta JSON sem cache, com os cabeçalhos de CORS da requisição.
export function respondeJson(h: Record<string, string>, status: number, corpo: unknown) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

// Método, tipo e tamanho do corpo. Devolve a Response de erro (405/415/413/400) ou o JSON lido.
export async function lerJson(req: Request, h: Record<string, string>): Promise<{ erro: Response } | { corpo: unknown }> {
  if (req.method !== "POST") return { erro: respondeJson(h, 405, { erro: "Método não permitido." }) };
  if (!/^application\/json\b/i.test(req.headers.get("Content-Type") ?? "")) {
    return { erro: respondeJson(h, 415, { erro: "Envie os dados em JSON." }) };
  }
  try {
    const texto = await lerCorpo(req);
    if (texto === null) return { erro: respondeJson(h, 413, { erro: "Requisição grande demais." }) };
    return { corpo: JSON.parse(texto) };
  } catch {
    return { erro: respondeJson(h, 400, { erro: "Requisição inválida." }) };
  }
}
