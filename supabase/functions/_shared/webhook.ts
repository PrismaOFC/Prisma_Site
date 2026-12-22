// Lógica pura do webhook do Mercado Pago (Edge Function "webhook-pagamento"): confere a assinatura
// (x-signature) e decide o novo status do pedido a partir da order RELIDA na API do Mercado Pago.
// A notificação em si não é confiável: ela só diz "olhe a order X"; quem decide é a consulta à API.
// Só sintaxe TypeScript "apagável", para o Node rodar os testes com --experimental-strip-types.
import { emReais } from "./pagamento.ts";

export const TOLERANCIA_SEGUNDOS = 300;   // notificação com relógio fora disso é recusada (replay)

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
function iguais(a: string, b: string): boolean {   // tempo constante para o tamanho esperado
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// "ts=1742505638683,v1=abc..." → { ts, v1 }
export function lerAssinatura(h: string | null): { ts: string; v1: string } | null {
  let ts = "", v1 = "";
  for (const parte of (h ?? "").split(",")) {
    const i = parte.indexOf("=");
    if (i < 0) continue;
    const k = parte.slice(0, i).trim().toLowerCase(), v = parte.slice(i + 1).trim();
    if (k === "ts") ts = v; else if (k === "v1") v1 = v;
  }
  return /^\d{1,16}$/.test(ts) && /^[0-9a-f]{64}$/i.test(v1) ? { ts, v1: v1.toLowerCase() } : null;
}

// Texto assinado: "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" (partes ausentes são omitidas).
export const manifesto = (dataId: string, requestId: string, ts: string) =>
  `${dataId ? `id:${dataId};` : ""}${requestId ? `request-id:${requestId};` : ""}ts:${ts};`;

// ts pode vir em segundos ou em milissegundos (o exemplo da documentação usa milissegundos).
const emMs = (ts: string) => (ts.length > 11 ? Number(ts) : Number(ts) * 1000);

export async function assinaturaValida(segredo: string, header: string | null, dataId: string, requestId: string, agora: number = Date.now()): Promise<boolean> {
  const a = lerAssinatura(header);
  if (!a || !segredo || Math.abs(agora - emMs(a.ts)) > TOLERANCIA_SEGUNDOS * 1000) return false;
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  // Ids de order são maiúsculos; a documentação antiga manda minúsculas em ids alfanuméricos: aceita as duas formas.
  for (const id of new Set([dataId, dataId.toLowerCase()])) {
    const calc = hex(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(manifesto(id, requestId, a.ts))));
    if (iguais(calc, a.v1)) return true;
  }
  return false;
}

export type PedidoBanco = { id: string; status: string; total_centavos: number; mp_order_id: string | null };
export type OrderMp = { id?: unknown; status?: unknown; status_detail?: unknown; external_reference?: unknown; total_amount?: unknown;
  total_paid_amount?: unknown; currency?: unknown; transactions?: { payments?: { id?: unknown }[] } };
export type Decisao = { status: string | null; motivo: string; pagamento?: string };

// Status do pedido que decorre da order (null = nada a mudar). Regras:
// - a order tem de ser deste pedido (external_reference e, se já gravado, o id da order);
// - "pago" só com status processed + accredited, em BRL e com o valor EXATO do pedido (nunca o que o navegador disse);
// - pedido pago nunca volta a recusado/cancelado/expirado; só pode ir a reembolsado;
// - expirado (aguardando há mais de 24 h, marcado pelo banco) ainda aceita "pago": dinheiro recebido não se perde;
// - reembolsado e cancelado são finais.
export function decidir(p: PedidoBanco, o: OrderMp): Decisao {
  if (o.external_reference !== p.id) return { status: null, motivo: "referência não bate" };
  if (typeof o.id !== "string" || (p.mp_order_id !== null && p.mp_order_id !== o.id)) return { status: null, motivo: "order diferente da gravada" };
  const alvo = ((): string | null => {
    switch (o.status) {
      case "processed": return o.status_detail === "accredited" || o.status_detail === "partially_refunded" ? "pago" : null;
      case "refunded": return "reembolsado";
      case "canceled": return "cancelado";
      case "failed": return "recusado";
      default: return null;   // created, action_required...: ainda em andamento
    }
  })();
  if (alvo === null) return { status: null, motivo: "sem mudança" };
  if (alvo === "pago") {
    const esperado = emReais(p.total_centavos);
    if (o.currency !== undefined && o.currency !== "BRL") return { status: null, motivo: "moeda diferente" };
    if (o.total_amount !== esperado || (o.total_paid_amount !== undefined && o.total_paid_amount !== esperado)) return { status: null, motivo: "valor não bate" };
  }
  const aberto = p.status === "aguardando" || p.status === "recusado";
  const ok = (alvo === "pago" && (aberto || p.status === "expirado")) || (alvo === "recusado" && p.status === "aguardando")
    || (alvo === "cancelado" && aberto) || (alvo === "reembolsado" && p.status === "pago");
  const pg = o.transactions?.payments?.[0]?.id;
  return ok ? { status: alvo, motivo: "ok", pagamento: typeof pg === "string" ? pg : undefined } : { status: null, motivo: "transição não permitida" };
}
