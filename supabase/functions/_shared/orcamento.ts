// Lógica pura do orçamento (Edge Function "orcamento"): confere o carrinho gravado no banco
// contra o que o site enviou e monta itens, subtotal, frete, seguro e total — tudo em CENTAVOS inteiros.
// O preço vem sempre do banco (função carrinho_orcar); da requisição só se usam cep, ids,
// quantidades, a opção de frete escolhida (id + preço que a pessoa viu) e se quer seguro (boolean).
// Só sintaxe TypeScript "apagável", para o Node rodar os testes com --experimental-strip-types.
import { ehObjeto, validarEntrada, type Item, type Opcao } from "./cotacao.ts";

export const MAX_PRECO_CENTAVOS = 10_000_000;
// Seguro opcional do envio: cobrado pela loja, 30% do frete escolhido (não é valor declarado ao Melhor Envio).
// O site repete a mesma conta só para mostrar (js/carrinho-pagina.js); o valor cobrado é o daqui.
export const seguroDoFrete = (freteCentavos: number): number => Math.round(freteCentavos * 30 / 100);
// Frete de teste: só vale enquanto o token do Melhor Envio não está configurado.
export const FRETE_TESTE = Object.freeze({ id: "teste", nome: "Frete de teste", empresa: "", prazoMin: 7, prazoMax: 7, teste: true, preco_centavos: 5000 });

export type OpcaoEscolhida = { id: string; preco_centavos: number };
export type PedidoOrcamento = { ok: true; cep: string; itens: Item[]; seguro: boolean; opcao: OpcaoEscolhida };
// Uma linha de public.carrinho_orcar(): preço/nome nulos quando o produto não está na tabela.
export type LinhaCarrinho = { produto: string; nome: string | null; preco_centavos: number | null; quantidade: number; disponivel: boolean };
export type FreteOrcado = { id: string; nome: string; empresa: string; prazoMin: number | null; prazoMax: number | null; teste: boolean;
  preco_centavos: number; frete_alterado: boolean };
export type Orcamento = {
  itens: { id: string; nome: string; preco_centavos: number; quantidade: number; total_centavos: number }[];
  subtotal_centavos: number; frete: FreteOrcado; seguro_centavos: number; total_centavos: number; calculado_em: string;
};
export type Recusa = { status: 409; corpo: { erro: "itens_mudaram" | "produto_indisponivel" | "frete_mudou"; mensagem: string; produtos?: string[] } };
export type Resultado = { status: 200; corpo: Orcamento } | Recusa;

const centavosOk = (v: unknown, min: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= MAX_PRECO_CENTAVOS;
const ID_OPCAO = /^[^\u0000-\u001f\u007f]{1,60}$/;

export function validarOrcamento(corpo: unknown): PedidoOrcamento | { ok: false; erro: string } {
  const v = validarEntrada(corpo);
  if (!v.ok) return v;
  if (new Set(v.itens.map((i) => i.id)).size !== v.itens.length) return { ok: false, erro: "Produto repetido na lista." };
  const o = (corpo as Record<string, unknown>).opcao;
  if (!ehObjeto(o) || typeof o.id !== "string" || !ID_OPCAO.test(o.id) || !centavosOk(o.preco_centavos, 0)) {
    return { ok: false, erro: "Opção de frete inválida." };
  }
  const seguro = (corpo as Record<string, unknown>).seguro === undefined ? false : (corpo as Record<string, unknown>).seguro;
  if (typeof seguro !== "boolean") return { ok: false, erro: "Opção de seguro inválida." };
  return { ok: true, cep: v.cep, itens: v.itens, seguro, opcao: { id: o.id, preco_centavos: o.preco_centavos } };
}

const recusa = (erro: Recusa["corpo"]["erro"], mensagem: string, produtos?: string[]): Recusa =>
  ({ status: 409, corpo: produtos ? { erro, mensagem, produtos } : { erro, mensagem } });

// null = carrinho do banco igual ao enviado e todos os produtos à venda; senão a recusa 409.
export function conferirCarrinho(pedido: PedidoOrcamento, linhas: LinhaCarrinho[]): Recusa | null {
  const enviados = new Map(pedido.itens.map((i) => [i.id, i.quantidade]));
  if (linhas.length !== enviados.size || linhas.some((l) => enviados.get(l.produto) !== l.quantidade)) {
    return recusa("itens_mudaram", "Seu carrinho mudou. Confira os itens e tente de novo.");
  }
  const fora = linhas.filter((l) => !l.disponivel || !centavosOk(l.preco_centavos, 1) || typeof l.nome !== "string" || !l.nome)
    .map((l) => l.produto);
  if (fora.length) return recusa("produto_indisponivel", "Algum produto do carrinho não está mais disponível. Remova-o para continuar.", fora);
  return null;
}

// cotacao: opções da nova cotação do Melhor Envio; null = sem token (só o frete de teste vale).
export function orcar(pedido: PedidoOrcamento, linhas: LinhaCarrinho[], cotacao: Opcao[] | null, agora: Date = new Date()): Resultado {
  const r = conferirCarrinho(pedido, linhas);
  if (r) return r;

  const mudou = () => recusa("frete_mudou", "O frete mudou. Calcule o frete de novo.");
  let frete: Omit<FreteOrcado, "frete_alterado">;
  if (cotacao === null) {
    if (pedido.opcao.id !== FRETE_TESTE.id) return mudou();
    frete = { ...FRETE_TESTE };
  } else {
    if (pedido.opcao.id === FRETE_TESTE.id) return mudou();   // com token o frete de teste nunca vale
    const o = cotacao.find((c) => c.id === pedido.opcao.id);
    const preco = o ? Math.round(o.preco * 100) : NaN;
    if (!o || !centavosOk(preco, 1)) return mudou();
    frete = { id: o.id, nome: o.nome, empresa: o.empresa, prazoMin: o.prazoMin, prazoMax: o.prazoMax, teste: false, preco_centavos: preco };
  }

  const itens = linhas.map((l) => ({ id: l.produto, nome: l.nome as string, preco_centavos: l.preco_centavos as number,
    quantidade: l.quantidade, total_centavos: (l.preco_centavos as number) * l.quantidade }));
  const subtotal = itens.reduce((t, i) => t + i.total_centavos, 0);
  const seguro = pedido.seguro ? seguroDoFrete(frete.preco_centavos) : 0;   // sobre o frete recotado (inclusive se mudou)
  return {
    status: 200,
    corpo: {
      itens,
      subtotal_centavos: subtotal,
      frete: { ...frete, frete_alterado: frete.preco_centavos !== pedido.opcao.preco_centavos },
      seguro_centavos: seguro,
      total_centavos: subtotal + frete.preco_centavos + seguro,
      calculado_em: agora.toISOString(),
    },
  };
}
