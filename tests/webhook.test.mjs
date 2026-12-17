// Testes da lógica pura de "webhook-pagamento" (sem rede). Rodar: node --experimental-strip-types tests/webhook.test.mjs
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { lerAssinatura, manifesto, assinaturaValida, decidir } from '../supabase/functions/_shared/webhook.ts';

let falhas = 0, total = 0;
async function teste(nome, fn) { total++; try { await fn(); console.log('ok   ' + nome); } catch (e) { falhas++; console.log('FALHOU ' + nome + '\n   ' + e.message); } }

const SEGREDO = 'segredo-de-teste', ORDER = 'ORD01JQ4S4KY8HWQ6NA5PXB65B3D3', REQ = '2066ca19-c6f1-498a-be75-1923005edd06';
const AGORA = 1742505638683;
const assinar = (id, ts, req = REQ, seg = SEGREDO) => `ts=${ts},v1=${createHmac('sha256', seg).update(manifesto(id, req, String(ts))).digest('hex')}`;

await teste('manifesto: formato id;request-id;ts', () => {
  assert.equal(manifesto('A', 'r', '1'), 'id:A;request-id:r;ts:1;');
  assert.equal(manifesto('A', '', '1'), 'id:A;ts:1;');
});
await teste('lerAssinatura: aceita ts+v1, recusa o resto', () => {
  assert.deepEqual(lerAssinatura('ts=12,v1=' + 'a'.repeat(64)), { ts: '12', v1: 'a'.repeat(64) });
  for (const h of [null, '', 'ts=12', 'v1=' + 'a'.repeat(64), 'ts=x,v1=' + 'a'.repeat(64), 'ts=12,v1=curto']) assert.equal(lerAssinatura(h), null, String(h));
});
await teste('assinatura: válida (ts em ms), com id em minúsculas, e em segundos', async () => {
  assert.equal(await assinaturaValida(SEGREDO, assinar(ORDER, AGORA), ORDER, REQ, AGORA), true);
  assert.equal(await assinaturaValida(SEGREDO, assinar(ORDER.toLowerCase(), AGORA), ORDER, REQ, AGORA), true);
  assert.equal(await assinaturaValida(SEGREDO, assinar(ORDER, 1742505638), ORDER, REQ, AGORA), true);
});
await teste('assinatura: recusa segredo errado, id/request-id trocados, ausente e replay antigo', async () => {
  assert.equal(await assinaturaValida(SEGREDO, assinar(ORDER, AGORA, REQ, 'outro'), ORDER, REQ, AGORA), false);
  assert.equal(await assinaturaValida(SEGREDO, assinar(ORDER, AGORA), 'ORD01OUTRAORDEM', REQ, AGORA), false);
  assert.equal(await assinaturaValida(SEGREDO, assinar(ORDER, AGORA), ORDER, 'outro-request', AGORA), false);
  assert.equal(await assinaturaValida(SEGREDO, null, ORDER, REQ, AGORA), false);
  assert.equal(await assinaturaValida('', assinar(ORDER, AGORA), ORDER, REQ, AGORA), false);
  assert.equal(await assinaturaValida(SEGREDO, assinar(ORDER, AGORA), ORDER, REQ, AGORA + 6 * 60 * 1000), false);
});

const PED = { id: '11111111-2222-3333-4444-555555555555', status: 'aguardando', total_centavos: 12525, mp_order_id: null };
const ORD = (o = {}) => ({ id: ORDER, status: 'processed', status_detail: 'accredited', external_reference: PED.id, total_amount: '125.25', total_paid_amount: '125.25', currency: 'BRL',
  transactions: { payments: [{ id: 'PAY1' }] }, ...o });

await teste('decidir: order paga com valor exato → pago (e guarda o pagamento)', () => {
  assert.deepEqual(decidir(PED, ORD()), { status: 'pago', motivo: 'ok', pagamento: 'PAY1' });
  assert.equal(decidir({ ...PED, status: 'recusado' }, ORD()).status, 'pago');
});
await teste('decidir: valor diferente, moeda estranha ou referência errada → nada', () => {
  assert.equal(decidir(PED, ORD({ total_amount: '1.00' })).status, null);
  assert.equal(decidir(PED, ORD({ total_paid_amount: '1.00' })).status, null);
  assert.equal(decidir(PED, ORD({ currency: 'USD' })).status, null);
  assert.equal(decidir(PED, ORD({ external_reference: 'outro' })).status, null);
  assert.equal(decidir({ ...PED, mp_order_id: 'ORDOUTRA' }, ORD()).status, null);
});
await teste('decidir: order em andamento ou sem accredited → nada', () => {
  for (const o of [{ status: 'created', status_detail: 'created' }, { status: 'action_required', status_detail: 'waiting_capture' }, { status: 'processed', status_detail: 'x' }])
    assert.equal(decidir(PED, ORD(o)).status, null, o.status);
});
await teste('decidir: pedido pago nunca volta atrás, só reembolsa', () => {
  const pago = { ...PED, status: 'pago', mp_order_id: ORDER };
  assert.equal(decidir(pago, ORD({ status: 'failed', status_detail: 'rejected_by_issuer' })).status, null);
  assert.equal(decidir(pago, ORD({ status: 'canceled', status_detail: 'canceled' })).status, null);
  assert.equal(decidir(pago, ORD({ status: 'refunded', status_detail: 'refunded' })).status, 'reembolsado');
  assert.equal(decidir({ ...PED, status: 'aguardando' }, ORD({ status: 'refunded', status_detail: 'refunded' })).status, null);
});
await teste('decidir: recusado e cancelado em pedido aguardando; finais não mudam', () => {
  assert.equal(decidir(PED, ORD({ status: 'failed', status_detail: 'high_risk' })).status, 'recusado');
  assert.equal(decidir(PED, ORD({ status: 'canceled', status_detail: 'canceled' })).status, 'cancelado');
  assert.equal(decidir({ ...PED, status: 'cancelado' }, ORD()).status, null);
  assert.equal(decidir({ ...PED, status: 'reembolsado' }, ORD()).status, null);
});

console.log(`\n${total - falhas}/${total} ok, falhas: ${falhas}`);
process.exit(falhas ? 1 : 0);
