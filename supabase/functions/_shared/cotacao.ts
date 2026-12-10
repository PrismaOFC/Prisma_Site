// Lógica pura da cotação de frete (sem rede, sem Deno): validar a entrada,
// montar o pedido do Melhor Envio e interpretar a resposta.
// Só sintaxe TypeScript "apagável" (sem enum/namespace/parameter properties),
// para o Node rodar os testes com --experimental-strip-types.

// ===================== MEDIDAS PROVISÓRIAS (trocar pelas reais) =====================
// Por UNIDADE de produto: cm (arredondados para cima) e kg.
// Mínimo dos Correios: 11 (largura) × 2 (altura) × 16 (comprimento) cm.
// MEDIDAS_PADRAO vale para todo id; para um produto específico, acrescente em
// MEDIDAS_POR_ID só o que muda, ex.: "caneca-prisma": { weight: 0.5 }
// O seguro (insurance_value) não fica aqui: é opcional e sai do preço do produto no banco (montarPedido).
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
export type Validacao = { ok: true; cep: string; itens: Item[]; seguro: boolean } | { ok: false; erro: string };
// Preço unitário em centavos (do banco) por id de produto
export type Precos = Record<string, number>;
export const MAX_PRECO_CENTAVOS = 10_000_000;

export const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

export function validarEntrada(corpo: unknown): Validacao {
  if (!ehObjeto(corpo)) return { ok: false, erro: "Requisição inválida." };
  const cep = typeof corpo.cep === "string" ? corpo.cep.replace(/[-\s]/g, "") : "";
  if (!/^\d{8}$/.test(cep)) return { ok: false, erro: "CEP inválido. Informe os 8 números do CEP." };
  const itens = corpo.itens;
  if (!Array.isArray(itens) || itens.length < 1 || itens.length > MAX_ITENS) {
    return { ok: false, erro: "Lista de produtos inválida." };
  }
  const seguro = corpo.seguro === undefined ? false : corpo.seguro;   // só o pedido de seguro vem do navegador; o valor segurado sai do banco
  if (typeof seguro !== "boolean") return { ok: false, erro: "Opção de seguro inválida." };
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
  return { ok: true, cep, itens: limpos, seguro };
}

// Com seguro, insurance_value = preço unitário do produto em reais (o Melhor Envio multiplica pela quantidade,
// então o valor declarado é a soma dos produtos); sem seguro, 0. Preço ausente com seguro é erro de quem chamou.
export function montarPedido(cep: string, itens: Item[], precos: Precos, seguro: boolean,
  porId: Record<string, Partial<Medidas>> = MEDIDAS_POR_ID) {
  return {
    from: { postal_code: ORIGEM_CEP },
    to: { postal_code: cep },
    products: itens.map((it) => {
      const m = { ...MEDIDAS_PADRAO, ...(Object.hasOwn(porId, it.id) ? porId[it.id] : {}) };
      const preco = Object.hasOwn(precos, it.id) ? precos[it.id] : NaN;
      if (seguro && !precoOk(preco)) throw new Error("montarPedido: preço ausente para o seguro");
      return { id: it.id, width: Math.ceil(m.width), height: Math.ceil(m.height), length: Math.ceil(m.length), weight: m.weight,
        insurance_value: seguro ? preco / 100 : 0, quantity: it.quantidade };
    }),
    options: { receipt: false, own_hand: false },
  };
}

const precoOk = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_PRECO_CENTAVOS;

// Linhas de /rest/v1/produtos?select=id,preco_centavos → preços por id. null se faltar algum id pedido
// ou vier algo fora do formato (quem chama responde 503: nunca usa valor do navegador).
export function precosPorId(linhas: unknown, ids: string[]): Precos | null {
  if (!Array.isArray(linhas)) return null;
  const precos: Precos = {};
  for (const l of linhas) {
    if (!ehObjeto(l) || typeof l.id !== "string" || !precoOk(l.preco_centavos)) return null;
    precos[l.id] = l.preco_centavos;
  }
  return ids.every((id) => Object.hasOwn(precos, id)) ? precos : null;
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
    opcoes.push({ id, nome, empresa, preco: Math.round(preco * 100) / 100, prazoMin, prazoMax });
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
