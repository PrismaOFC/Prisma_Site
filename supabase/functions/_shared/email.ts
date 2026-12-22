// Texto dos e-mails de "pedido pago" (Edge Function "webhook-pagamento"). Só texto puro: nada vira HTML.
// Quem envia é o webhook, pelo SMTP da loja (Gmail), depois de o pedido virar 'pago'. Sem segredos aqui.
// Só sintaxe TypeScript "apagável", para o Node rodar os testes com --experimental-strip-types.
import { SITE_URL } from "./pagamento.ts";

export type PedidoPago = {
  id: string; cep: string; metodo: string | null;
  itens: { nome: string; quantidade: number; preco_centavos: number }[];
  entrega: Record<string, unknown>;
  frete: { nome?: string; empresa?: string; prazoMin?: number | null; prazoMax?: number | null };
  subtotal_centavos: number; frete_centavos: number; seguro_centavos: number; desconto_centavos: number; total_centavos: number;
};
export type Email = { assunto: string; texto: string };

const brl = (c: number) => "R$ " + (c / 100).toFixed(2).replace(".", ",");
const str = (v: unknown) => (typeof v === "string" ? v : "");
const prazo = (f: PedidoPago["frete"]) =>
  f.prazoMin && f.prazoMax ? (f.prazoMin === f.prazoMax ? `${f.prazoMax} dias úteis` : `${f.prazoMin} a ${f.prazoMax} dias úteis`) : "";

function resumo(p: PedidoPago): string {
  const e = p.entrega;
  const linhas = [
    ...p.itens.map((i) => `- ${i.nome} × ${i.quantidade}: ${brl(i.preco_centavos * i.quantidade)}`),
    "",
    `Subtotal: ${brl(p.subtotal_centavos)}`,
    `Frete: ${brl(p.frete_centavos)}`,
    ...(p.seguro_centavos > 0 ? [`Seguro do envio: ${brl(p.seguro_centavos)}`] : []),
    ...(p.desconto_centavos > 0 ? [`Desconto Pix: − ${brl(p.desconto_centavos)}`] : []),
    `Total pago: ${brl(p.total_centavos)}`,
    "",
    "Entrega:",
    `${str(e.logradouro) ? `${str(e.logradouro)}, ${str(e.numero)}` : `nº ${str(e.numero)}`}${str(e.complemento) ? ` — ${str(e.complemento)}` : ""}`,
    [str(e.bairro), `${str(e.cidade)}/${str(e.uf)}`, `CEP ${p.cep.slice(0, 5)}-${p.cep.slice(5)}`].filter(Boolean).join(" — "),
    `Envio: ${[p.frete.empresa, p.frete.nome].filter(Boolean).join(" ")}${prazo(p.frete) ? ` (${prazo(p.frete)})` : ""}`,
  ];
  if (str(e.observacoes)) linhas.push(`Observações: ${str(e.observacoes)}`);
  return linhas.join("\n");
}

export function emailCliente(p: PedidoPago, site: string = SITE_URL): Email {
  return {
    assunto: "PRISMA: pagamento confirmado",
    texto: `Olá! Recebemos o pagamento do seu pedido na PRISMA.\n\n${resumo(p)}\n\n` +
      `Acompanhe o pedido em: ${site}pedido.html?pedido=${p.id}\n\nObrigado pela compra!\nPRISMA`,
  };
}

export function emailLoja(p: PedidoPago, aviso: string = "", site: string = SITE_URL): Email {
  const e = p.entrega;
  return {
    assunto: `Novo pedido pago: ${brl(p.total_centavos)}`,
    texto: `Pedido ${p.id} foi pago${p.metodo ? ` (${p.metodo})` : ""}.\n\n${resumo(p)}\n\n` +
      `CPF: ${str(e.cpf) || "não informado"}\nTelefone: ${str(e.telefone) || "não informado"}\n\n` +
      `Página do pedido: ${site}pedido.html?pedido=${p.id}` + (aviso ? `\n\nATENÇÃO: ${aviso}` : ""),
  };
}

// O token pessoal do Melhor Envio é um JWT com "exp". Faltando menos de `dias`, devolve um aviso para o e-mail da loja.
export function avisoTokenFrete(token: string, agora: number = Date.now(), dias = 30): string {
  try {
    const exp = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp;
    if (typeof exp !== "number") return "";
    const falta = Math.floor((exp * 1000 - agora) / 86_400_000);
    if (falta >= dias) return "";
    return falta < 0 ? "o token do Melhor Envio VENCEU: a cotação de frete parou. Gere outro e troque o segredo MELHOR_ENVIO_TOKEN."
      : `o token do Melhor Envio vence em ${falta} dia(s). Gere outro no Melhor Envio e troque o segredo MELHOR_ENVIO_TOKEN.`;
  } catch { return ""; }
}
