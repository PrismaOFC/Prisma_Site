// Lógica pura do pagamento (Edge Function "criar-pagamento"): monta o corpo da order do Checkout Pro
// (API de Orders do Mercado Pago, POST /v1/orders) a partir do orçamento JÁ calculado no servidor.
// Nada do que o site manda entra aqui além de cep, itens, opção de frete e o método (pix | cartao).
// Valores em CENTAVOS inteiros; o Mercado Pago recebe texto com 2 casas ("49.90").
// Só sintaxe TypeScript "apagável", para o Node rodar os testes com --experimental-strip-types.
import { ehObjeto } from "./cotacao.ts";
import { validarOrcamento, type Orcamento, type PedidoOrcamento } from "./orcamento.ts";

export const SITE_URL = "https://prismaofc.github.io/Prisma_Site/";
export const DESCONTO_PIX_PERCENTUAL = 5;      // sobre os produtos, não sobre o frete
export const MAX_PARCELAS = 6;                 // juros por conta do cliente; parcelas sem juros, se houver, vêm do painel do MP

export type Metodo = "pix" | "cartao";
export type Entrega = { logradouro: string; bairro: string; cidade: string; uf: string; numero: string; complemento: string; observacoes: string };
export type Contato = { cpf: string; telefone: string };   // só dígitos; vão no pedido para a etiqueta de envio
export type PedidoPagamento = PedidoOrcamento & { metodo: Metodo; entrega: Entrega; contato: Contato };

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

// CPF com os dois dígitos verificadores; recusa sequências repetidas (111.111.111-11).
export function cpfValido(cpf: unknown): cpf is string {
  if (typeof cpf !== "string" || !/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const dv = (n: number) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(cpf[i]) * (n + 1 - i);
    return (soma * 10) % 11 % 10;
  };
  return dv(9) === Number(cpf[9]) && dv(10) === Number(cpf[10]);
}

// DDD (11–99) + 8 dígitos (fixo) ou 9 começando com 9 (celular).
export const telefoneValido = (t: unknown): t is string => typeof t === "string" && /^[1-9][1-9](?:[2-8]\d{7}|9\d{8})$/.test(t);

export function validarPagamento(corpo: unknown): PedidoPagamento | { ok: false; erro: string } {
  const v = validarOrcamento(corpo);
  if (!v.ok) return v;
  const c = ehObjeto(corpo) ? corpo : {};
  if (c.metodo !== "pix" && c.metodo !== "cartao") return { ok: false, erro: "Escolha Pix ou cartão." };
  const entrega = validarEntrega(c.entrega);
  if (!entrega) return { ok: false, erro: "Endereço de entrega inválido." };
  const ct = ehObjeto(c.contato) ? c.contato : {};
  if (!cpfValido(ct.cpf)) return { ok: false, erro: "CPF inválido." };
  if (!telefoneValido(ct.telefone)) return { ok: false, erro: "Telefone inválido." };
  return { ...v, metodo: c.metodo, entrega, contato: { cpf: ct.cpf, telefone: ct.telefone } };
}

export const descontoPix = (subtotalCentavos: number): number => Math.round(subtotalCentavos * DESCONTO_PIX_PERCENTUAL / 100);
export const emReais = (centavos: number): string => (centavos / 100).toFixed(2);

// Valores do pedido por método: Pix abate 5% dos produtos; cartão não tem desconto. Seguro igual nos dois.
export function valores(o: Orcamento, metodo: Metodo) {
  const desconto = metodo === "pix" ? descontoPix(o.subtotal_centavos) : 0;
  return { subtotal: o.subtotal_centavos, frete: o.frete.preco_centavos, seguro: o.seguro_centavos, desconto,
    total: o.subtotal_centavos + o.frete.preco_centavos + o.seguro_centavos - desconto };
}

// A soma dos itens tem de ser igual ao total_amount. Cartão: um item por produto + o frete (+ o seguro, se houver).
// Pix: um item só (o desconto não cabe como item negativo).
export function montarItens(o: Orcamento, metodo: Metodo, total: number) {
  if (metodo === "pix") return [{ title: "Pedido PRISMA (Pix, 5% de desconto)", quantity: 1, unit_price: emReais(total) }];
  return [
    ...o.itens.map((i) => ({ external_code: i.id.slice(0, 30), title: i.nome.slice(0, 256), quantity: i.quantidade, unit_price: emReais(i.preco_centavos) })),
    { title: "Frete", quantity: 1, unit_price: emReais(o.frete.preco_centavos) },
    ...(o.seguro_centavos > 0 ? [{ title: "Seguro do envio", quantity: 1, unit_price: emReais(o.seguro_centavos) }] : []),
  ];
}

// Meios de pagamento oferecidos: Pix só no Pix; cartão sem Pix. Boleto e dinheiro em conta nunca.
// shortcut: ids de tipo conferidos só na documentação (bank_transfer = Pix); cartão conferido no sandbox, Pix só dá para conferir em produção.
const SO_PIX = ["credit_card", "debit_card", "prepaid_card", "ticket", "account_money"];
const SO_CARTAO = ["bank_transfer", "ticket", "account_money"];

export function montarOrder(o: Orcamento, metodo: Metodo, pedidoId: string, email: string, siteUrl: string = SITE_URL) {
  const v = valores(o, metodo);
  const volta = `${siteUrl}pedido.html?pedido=${pedidoId}`;
  const pagamento = metodo === "pix"
    ? { not_allowed_types: SO_PIX }
    // A API de Orders recusa "installments.interest_free" ("invalid installment_type"); sem juros só pelo painel do MP.
    : { max_installments: MAX_PARCELAS, not_allowed_types: SO_CARTAO };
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
