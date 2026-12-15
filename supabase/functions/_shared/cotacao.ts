// Lógica pura da cotação de frete (sem rede, sem Deno): validar a entrada,
// montar o pedido do Melhor Envio e interpretar a resposta.
// Só sintaxe TypeScript "apagável" (sem enum/namespace/parameter properties),
// para o Node rodar os testes com --experimental-strip-types.

// ===================== MEDIDAS PROVISÓRIAS (trocar pelas reais) =====================
// Por UNIDADE de produto: cm (arredondados para cima) e kg.
// Mínimo dos Correios: 11 (largura) × 2 (altura) × 16 (comprimento) cm.
// MEDIDAS_PADRAO vale para todo id; para um produto específico, acrescente em
// MEDIDAS_POR_ID só o que muda, ex.: "caneca-prisma": { weight: 0.5 }
// Sem valor declarado (insurance_value 0): o seguro não é contratado; a loja embute 30% no frete (embutirSeguro, abaixo).
export const MEDIDAS_PADRAO = Object.freeze({ width: 15, height: 10, length: 16, weight: 0.3 });
export const MEDIDAS_POR_ID: Record<string, Partial<Medidas>> = {};
// ====================================================================================

export const ORIGEM_CEP = "02859210";   // endereço da loja (Jardim Vitória Régia, São Paulo/SP)
export const MAX_ITENS = 50;
export const MAX_QUANTIDADE = 10;
export const MAX_OPCOES = 5;
const ID_VALIDO = /^[a-z0-9-]{1,60}$/;

export type Medidas = { width: number; height: number; length: number; weight: number };
export type Item = { id: string; quantidade: number };
export type Opcao = { id: string; nome: string; empresa: string; preco: number; prazoMin: number | null; prazoMax: number | null };
export type Validacao = { ok: true; cep: string; itens: Item[] } | { ok: false; erro: string };

// Seguro embutido: o frete mostrado e cobrado = preço do Melhor Envio + 30% (em centavos inteiros, arredondado).
export const embutirSeguro = (centavos: number): number => Math.round(centavos * 13 / 10);

export const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

export function validarEntrada(corpo: unknown): Validacao {
  if (!ehObjeto(corpo)) return { ok: false, erro: "Requisição inválida." };
  const cep = typeof corpo.cep === "string" ? corpo.cep.replace(/[-\s]/g, "") : "";
  if (!/^\d{8}$/.test(cep)) return { ok: false, erro: "CEP inválido. Informe os 8 números do CEP." };
  const itens = corpo.itens;
  if (!Array.isArray(itens) || itens.length < 1 || itens.length > MAX_ITENS) {
    return { ok: false, erro: "Lista de produtos inválida." };
  }
  const limpos: Item[] = [];
  for (const it of itens) {
    if (!ehObjeto(it) || typeof it.id !== "string" || !ID_VALIDO.test(it.id)) {
      return { ok: false, erro: "Produto inválido na lista." };
    }
    const q = it.quantidade;
    if (typeof q !== "number" || !Number.isInteger(q) || q < 1 || q > MAX_QUANTIDADE) {
      return { ok: false, erro: `Quantidade inválida (de 1 a ${MAX_QUANTIDADE} por produto).` };
    }
    limpos.push({ id: it.id, quantidade: q });
  }
  return { ok: true, cep, itens: limpos };
}

export function montarPedido(cep: string, itens: Item[], porId: Record<string, Partial<Medidas>> = MEDIDAS_POR_ID) {
  return {
    from: { postal_code: ORIGEM_CEP },
    to: { postal_code: cep },
    products: itens.map((it) => {
      const m = { ...MEDIDAS_PADRAO, ...(Object.hasOwn(porId, it.id) ? porId[it.id] : {}) };
      return { id: it.id, width: Math.ceil(m.width), height: Math.ceil(m.height), length: Math.ceil(m.length), weight: m.weight,
        insurance_value: 0, quantity: it.quantidade };
    }),
    options: { receipt: false, own_hand: false },
  };
}

// Número a partir de número ou string ("37.79"); qualquer outra coisa → NaN
function numero(x: unknown): number {
  if (typeof x === "number") return x;
  if (typeof x === "string" && x.trim() !== "") return Number(x.trim());
  return NaN;
}
const dias = (x: unknown): number | null => {
  const n = numero(x);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};

function prazo(e: Record<string, unknown>): [number | null, number | null] {
  for (const chave of ["custom_delivery_range", "delivery_range"]) {
    const r = e[chave];
    if (ehObjeto(r)) {
      const min = dias(r.min), max = dias(r.max);
      if (min !== null && max !== null) return min <= max ? [min, max] : [max, min];
    }
  }
  const t = dias(e.custom_delivery_time) ?? dias(e.delivery_time);
  return [t, t];
}

// Formato do "serviço indisponível" não é confirmado pela documentação: na dúvida, descarta.
const temErro = (e: Record<string, unknown>) =>
  e.error !== undefined && e.error !== null && e.error !== false && e.error !== "";

export function interpretarResposta(json: unknown): { opcoes: Opcao[] } {
  if (!Array.isArray(json)) return { opcoes: [] };
  const opcoes: Opcao[] = [];
  for (const e of json) {
    if (!ehObjeto(e) || temErro(e)) continue;
    const nome = typeof e.name === "string" ? e.name.trim().slice(0, 60) : "";
    if (!nome) continue;
    let preco = numero(e.custom_price);
    if (!Number.isFinite(preco) || preco <= 0) preco = numero(e.price);
    if (!Number.isFinite(preco) || preco <= 0) continue;
    const [prazoMin, prazoMax] = prazo(e);
    const empresa = ehObjeto(e.company) && typeof e.company.name === "string" ? e.company.name.trim().slice(0, 60) : "";
    const id = typeof e.id === "number" || typeof e.id === "string" ? String(e.id).slice(0, 20) : nome;
    opcoes.push({ id, nome, empresa, preco: embutirSeguro(Math.round(preco * 100)) / 100, prazoMin, prazoMax });
  }
  opcoes.sort((a, b) => a.preco - b.preco);
  return { opcoes: opcoes.slice(0, MAX_OPCOES) };
}

// Status HTTP do Melhor Envio (0 = rede/tempo esgotado) → resposta ao site.
// 401/403 (token vencido/sem permissão), 429 e 5xx são passageiros/da configuração → 503;
// 422 e outros 4xx (pedido recusado) → 502.
export function falhaDoMelhorEnvio(status: number): { status: number; erro: string } {
  if (status === 0 || status === 401 || status === 403 || status === 429 || status >= 500) {
    return { status: 503, erro: "frete_indisponivel" };
  }
  return { status: 502, erro: "frete_falhou" };
}
