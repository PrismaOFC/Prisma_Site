// Testes da lógica pura de "criar-pagamento" (sem rede). Rodar: node --experimental-strip-types tests/pagamento.test.mjs
import assert from 'node:assert/strict';
import { validarEntrega, validarPagamento, cpfValido, telefoneValido, descontoPix, emReais, valores, montarItens, montarOrder } from '../supabase/functions/_shared/pagamento.ts';

let falhas = 0, total = 0;
function teste(nome, fn) { total++; try { fn(); console.log('ok   ' + nome); } catch (e) { falhas++; console.log('FALHOU ' + nome + '\n   ' + e.message); } }

const ORC = {
  itens: [
    { id: 'suporte-para-celular', nome: 'Suporte para Celular', preco_centavos: 3990, quantidade: 2, total_centavos: 7980 },
    { id: 'gancho-multiuso', nome: 'Gancho Multiuso', preco_centavos: 2990, quantidade: 1, total_centavos: 2990 },
  ],
  subtotal_centavos: 10970,
  frete: { id: '3', nome: 'SEDEX', empresa: 'Correios', prazoMin: 2, prazoMax: 3, teste: false, preco_centavos: 1555, frete_alterado: false },
  seguro_centavos: 0, total_centavos: 12525, calculado_em: '2026-12-16T00:00:00.000Z',
};
const CONTATO = { cpf: '52998224725', telefone: '11987654321' };
const soma = (itens) => itens.reduce((t, i) => t + Math.round(Number(i.unit_price) * 100) * i.quantity, 0);

teste('descontoPix: 5% arredondado ao centavo', () => {
  assert.equal(descontoPix(10970), 549);   // 548,5 → 549
  assert.equal(descontoPix(3990), 200);    // 199,5 → 200
  assert.equal(descontoPix(1), 0);
});
teste('emReais: texto com 2 casas', () => {
  assert.equal(emReais(4990), '49.90'); assert.equal(emReais(5), '0.05'); assert.equal(emReais(100), '1.00');
});
teste('valores: cartão sem desconto; Pix abate 5% só dos produtos', () => {
  assert.deepEqual(valores(ORC, 'cartao'), { subtotal: 10970, frete: 1555, seguro: 0, desconto: 0, total: 12525 });
  assert.deepEqual(valores(ORC, 'pix'), { subtotal: 10970, frete: 1555, seguro: 0, desconto: 549, total: 11976 });
});
teste('itens: a soma bate com o total em cartão e em Pix', () => {
  for (const m of ['cartao', 'pix']) {
    const v = valores(ORC, m);
    assert.equal(soma(montarItens(ORC, m, v.total)), v.total, m);
  }
});
const COM_SEGURO = { ...ORC, seguro_centavos: 156, total_centavos: 12525 + 156 };   // 10% de 1555 = 155,5 → 156
teste('seguro: entra no total dos dois métodos, sem desconto do Pix, e vira item no cartão', () => {
  assert.equal(valores(COM_SEGURO, 'cartao').total, 12681);
  assert.equal(valores(COM_SEGURO, 'pix').total, 12681 - 549);   // 5% de 10970 = 548,5 → 549
  const itens = montarItens(COM_SEGURO, 'cartao', 12681);
  assert.deepEqual(itens.at(-1), { title: 'Seguro do envio', quantity: 1, unit_price: '1.56' });
  for (const m of ['cartao', 'pix']) assert.equal(soma(montarItens(COM_SEGURO, m, valores(COM_SEGURO, m).total)), valores(COM_SEGURO, m).total, m);
  assert.equal(montarItens(ORC, 'cartao', 12525).some((i) => i.title === 'Seguro do envio'), false);
});
teste('montarOrder cartão: até 6x, sem interest_free (o MP recusa), sem Pix/boleto, e-mail e referência', () => {
  const o = montarOrder(ORC, 'cartao', '11111111-2222-3333-4444-555555555555', 'a@b.com', 'https://x.test/S/');
  assert.equal(o.type, 'online'); assert.equal(o.processing_mode, 'manual'); assert.equal(o.capture_mode, 'automatic_async');
  assert.equal(o.total_amount, '125.25'); assert.equal(o.external_reference, '11111111-2222-3333-4444-555555555555');
  assert.deepEqual(o.payer, { email: 'a@b.com' });
  assert.equal(o.config.payment_method.max_installments, 6);
  assert.equal('installments' in o.config.payment_method, false);
  assert.ok(o.config.payment_method.not_allowed_types.includes('bank_transfer'));
  assert.equal(o.config.online.success_url, 'https://x.test/S/pedido.html?pedido=11111111-2222-3333-4444-555555555555');
  assert.equal(o.config.online.auto_return, 'approved');
});
teste('montarOrder Pix: total com desconto, sem cartão, sem parcelas', () => {
  const o = montarOrder(ORC, 'pix', 'p1', 'a@b.com');
  assert.equal(o.total_amount, '119.76');
  assert.ok(o.config.payment_method.not_allowed_types.includes('credit_card'));
  assert.equal(o.config.payment_method.max_installments, undefined);
  assert.equal(o.items.length, 1);
});
teste('external_reference cabe no limite do Mercado Pago (uuid: 36, só letras/números/hífen)', () => {
  const o = montarOrder(ORC, 'pix', crypto.randomUUID(), 'a@b.com');
  assert.match(o.external_reference, /^[A-Za-z0-9_-]{1,64}$/);
});
const ENTREGA = { logradouro: 'Praça da Sé', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP', numero: '10', semNumero: false, complemento: 'ap 2', observacoes: 'portaria\n24h' };
teste('validarEntrega: aceita endereço completo e S/N; recusa campos fora da regra', () => {
  assert.equal(validarEntrega(ENTREGA).numero, '10');
  assert.equal(validarEntrega({ ...ENTREGA, semNumero: true, numero: '' }).numero, 'S/N');
  for (const x of [null, 'x', { ...ENTREGA, cidade: '' }, { ...ENTREGA, uf: 'sp' }, { ...ENTREGA, numero: '' }, { ...ENTREGA, numero: ' 1' },
    { ...ENTREGA, numero: 'a'.repeat(11) }, { ...ENTREGA, complemento: 'x'.repeat(61) }, { ...ENTREGA, observacoes: 'x'.repeat(301) },
    { ...ENTREGA, bairro: 'a\u0000b' }, { ...ENTREGA, logradouro: 5 }]) assert.equal(validarEntrega(x), null, JSON.stringify(x));
});
teste('validarPagamento: exige método pix|cartao e as regras do orçamento', () => {
  const base = { cep: '01001-000', itens: [{ id: 'a', quantidade: 1 }], opcao: { id: '1', preco_centavos: 1000 }, entrega: ENTREGA, contato: CONTATO };
  assert.equal(validarPagamento({ ...base, metodo: 'pix' }).ok, true);
  assert.equal(validarPagamento({ ...base, metodo: 'cartao' }).metodo, 'cartao');
  for (const m of [undefined, 'boleto', 'PIX', 1, null]) assert.equal(validarPagamento({ ...base, metodo: m }).ok, false, String(m));
  assert.equal(validarPagamento({ ...base, metodo: 'pix', opcao: { id: '1', preco_centavos: -1 } }).ok, false);
  assert.equal(validarPagamento({ ...base, metodo: 'pix', entrega: undefined }).ok, false);
  assert.equal(validarPagamento('x').ok, false);
});
teste('validarPagamento: exige CPF e telefone válidos (só dígitos)', () => {
  const base = { cep: '01001-000', itens: [{ id: 'a', quantidade: 1 }], opcao: { id: '1', preco_centavos: 1000 }, entrega: ENTREGA, metodo: 'pix' };
  assert.deepEqual(validarPagamento({ ...base, contato: CONTATO }).contato, CONTATO);
  for (const c of [undefined, {}, { ...CONTATO, cpf: '529.982.247-25' }, { ...CONTATO, cpf: '52998224724' }, { ...CONTATO, telefone: '(11) 98765-4321' }])
    assert.equal(validarPagamento({ ...base, contato: c }).ok, false, JSON.stringify(c));
});
teste('cpfValido e telefoneValido', () => {
  for (const c of ['52998224725', '11144477735']) assert.equal(cpfValido(c), true, c);
  for (const c of ['11111111111', '52998224724', '5299822472', '529982247250', 52998224725, null]) assert.equal(cpfValido(c), false, String(c));
  for (const t of ['11987654321', '1132345678', '21912345678']) assert.equal(telefoneValido(t), true, t);
  for (const t of ['01987654321', '1198765432', '11887654321', '1112345678', '119876543210', 11987654321]) assert.equal(telefoneValido(t), false, String(t));
});

console.log(`\n${total - falhas}/${total} ok, falhas: ${falhas}`);
process.exit(falhas ? 1 : 0);
