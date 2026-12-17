// Lógica pura do pagamento (Edge Function "criar-pagamento"): monta o corpo da order do Checkout Pro
// (API de Orders do Mercado Pago, POST /v1/orders) a partir do orçamento JÁ calculado no servidor.
// Nada do que o site manda entra aqui além de cep, itens, opção de frete e o método (pix | cartao).
// Valores em CENTAVOS inteiros; o Mercado Pago recebe texto com 2 casas ("49.90").
// Só sintaxe TypeScript "apagável", para o Node rodar os testes com --experimental-strip-types.
import { ehObjeto } from "./cotacao.ts";
import { validarOrcamento, type Orcamento, type PedidoOrcamento } from "./orcamento.ts";

export const SITE_URL = "https://prismaofc.github.io/Prisma_Site/";
export const DESCONTO_PIX_PERCENTUAL = 5;      // sobre os produtos, não sobre o frete
export const MAX_PARCELAS = 6;                 // até 2x sem juros; de 3x a 6x o cliente paga os juros
export const PARCELAS_SEM_JUROS = 2;

export type Metodo = "pix" | "cartao";
export type Entrega = { logradouro: string; bairro: string; cidade: string; uf: string; numero: string; complemento: string; observacoes: string };
export type PedidoPagamento = PedidoOrcamento & { metodo: Metodo; entrega: Entrega };

// Mesmas regras da tela do carrinho; texto livre sem caracteres de controle (só quebra de linha nas observações).
const SEM_CONTROLE = /^[^\u0000-\u0008\u000b-\u001f\u007f]*$/;
const NUMERO = /^[A-Za-z0-9\-\/ ]{1,10}$/;
const texto = (v: unknown, min: number, max: number): v is string =>
  typeof v === "string" && v.length >= min && v.length <= max && SEM_CONTROLE.test(v);

export function validarEntrega(e: unknown): Entrega | null {
  if (!ehObjeto(e)) return null;
  const sn = e.semNumero === true;
  if (!texto(e.logradouro, 0, 120) || !texto(e.bairro, 0, 120) || !texto(e.cidade, 1, 80)) return null;
  if (typeof e.uf !== "string" || !/^[A-Z]{2}$/.test(e.uf)) return null;
  if (!texto(e.complemento, 0, 60) || !texto(e.observacoes, 0, 300)) return null;
  if (!sn && !(texto(e.numero, 1, 10) && NUMERO.test(e.numero) && e.numero === e.numero.trim())) return null;
  return { logradouro: e.logradouro, bairro: e.bairro, cidade: e.cidade, uf: e.uf, numero: sn ? "S/N" : (e.numero as string), complemento: e.complemento, observacoes: e.observacoes };
}

export function validarPagamento(corpo: unknown): PedidoPagamento | { ok: false; erro: string } {
  const v = validarOrcamento(corpo);
  if (!v.ok) return v;
  const c = ehObjeto(corpo) ? corpo : {};
  if (c.metodo !== "pix" && c.metodo !== "cartao") return { ok: false, erro: "Escolha Pix ou cartão." };
  const entrega = validarEntrega(c.entrega);
  if (!entrega) return { ok: false, erro: "Endereço de entrega inválido." };
  return { ...v, metodo: c.metodo, entrega };
}

export const descontoPix = (subtotalCentavos: number): number => Math.round(subtotalCentavos * DESCONTO_PIX_PERCENTUAL / 100);
export const emReais = (centavos: number): string => (centavos / 100).toFixed(2);

// Valores do pedido por método: Pix abate 5% dos produtos; cartão não tem desconto.
export function valores(o: Orcamento, metodo: Metodo) {
  const desconto = metodo === "pix" ? descontoPix(o.subtotal_centavos) : 0;
  return { subtotal: o.subtotal_centavos, frete: o.frete.preco_centavos, desconto, total: o.subtotal_centavos + o.frete.preco_centavos - desconto };
}

// A soma dos itens tem de ser igual ao total_amount. Cartão: um item por produto + o frete.
// Pix: um item só (o desconto não cabe como item negativo).
export function montarItens(o: Orcamento, metodo: Metodo, total: number) {
  if (metodo === "pix") return [{ title: "Pedido PRISMA (Pix, 5% de desconto)", quantity: 1, unit_price: emReais(total) }];
  return [
    ...o.itens.map((i) => ({ external_code: i.id.slice(0, 30), title: i.nome.slice(0, 256), quantity: i.quantidade, unit_price: emReais(i.preco_centavos) })),
    { title: "Frete".slice(0, 256), quantity: 1, unit_price: emReais(o.frete.preco_centavos) },
  ];
}

// Meios de pagamento oferecidos: Pix só no Pix; cartão sem Pix. Boleto e dinheiro em conta nunca.
// shortcut: ids de tipo conferidos só na documentação (bank_transfer = Pix); confirmar no sandbox.
const SO_PIX = ["credit_card", "debit_card", "prepaid_card", "ticket", "account_money"];
const SO_CARTAO = ["bank_transfer", "ticket", "account_money"];

export function montarOrder(o: Orcamento, metodo: Metodo, pedidoId: string, email: string, siteUrl: string = SITE_URL) {
  const v = valores(o, metodo);
  const volta = `${siteUrl}pedido.html?pedido=${pedidoId}`;
  const pagamento = metodo === "pix"
    ? { not_allowed_types: SO_PIX }
    : { max_installments: MAX_PARCELAS, not_allowed_types: SO_CARTAO,
        installments: { interest_free: { type: "range", values: [1, PARCELAS_SEM_JUROS] } } };
  return {
    type: "online",
    processing_mode: "manual",
    capture_mode: "automatic_async",
    external_reference: pedidoId,
    total_amount: emReais(v.total),
    payer: { email },
    config: {
      statement_descriptor: "PRISMA",
      online: { success_url: volta, failure_url: volta, pending_url: volta, auto_return: "approved" },
      payment_method: pagamento,
    },
    items: montarItens(o, metodo, v.total),
  };
}

// shortcut: o MP recusou "interest_free range [1,2]" com "invalid installment_type" (motivo ainda desconhecido).
// criar-pagamento tenta, nesta ordem, se o MP responder 400: parcela sem juros "list" e, por último, nenhuma sem juros.
export function variantesDeParcelas(order: ReturnType<typeof montarOrder>) {
  const pm = order.config.payment_method as Record<string, unknown>;
  if (!("installments" in pm)) return [order];
  const com = (installments?: unknown) => {
    const { installments: _a, ...resto } = pm;
    return { ...order, config: { ...order.config, payment_method: installments ? { ...resto, installments } : resto } };
  };
  return [order, com({ interest_free: { type: "list", values: [PARCELAS_SEM_JUROS] } }), com()];
}
