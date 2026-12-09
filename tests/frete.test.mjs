// Testes da lógica pura da Edge Function "frete" (sem rede).
// Rodar: node --experimental-strip-types tests/frete.test.mjs
import assert from 'node:assert/strict';
import {
  ORIGEM_CEP, MEDIDAS_PADRAO, validarEntrada, montarPedido, interpretarResposta, falhaDoMelhorEnvio,
} from '../supabase/functions/frete/cotacao.ts';

let falhas = 0, total = 0;
function teste(nome, fn) {
  total++;
  try { fn(); console.log('ok   ' + nome); }
  catch (e) { falhas++; console.log('FALHOU ' + nome + '\n   ' + e.message); }
}

// Amostra oficial (docs/pesquisa-apis-cep-frete.md): PAC com custom_price e delivery_range
const PAC = {
  id: 1, name: 'PAC', price: '37.79', custom_price: '37.79', discount: '2.09', currency: 'R$',
  delivery_time: 9, delivery_range: { min: 8, max: 9 },
  custom_delivery_time: 9, custom_delivery_range: { min: 8, max: 9 },
  packages: [{ price: '37.79', discount: '2.09', format: 'box', dimensions: { height: 2, width: 11, length: 16 },
    weight: '0.10', insurance_value: '50.00', products: [{ id: 'pequeno', quantity: 1 }] }],
  additional_services: { receipt: true, own_hand: true, collect: false },
  company: { id: 1, name: 'Correios', picture: 'https://exemplo/correios.png' },
};
const SEDEX = { ...PAC, id: 2, name: 'SEDEX', price: '61.50', custom_price: '59.9',
  custom_delivery_range: { min: 3, max: 4 }, custom_delivery_time: 4 };
const COM_ERRO = { id: 17, name: 'Mini Envios', error: 'Transportadora não atende este trecho.', company: { id: 1, name: 'Correios' } };
const PRECO_ZERO = { id: 3, name: '.Package', price: '0.00', custom_price: '0.00', delivery_time: 5, company: { id: 2, name: 'Jadlog' } };

// ---------- validarEntrada ----------
teste('validarEntrada aceita CEP com hífen/espaço e itens válidos', () => {
  const r = validarEntrada({ cep: ' 01018-020 ', itens: [{ id: 'camiseta-preta', quantidade: 2 }] });
  assert.deepEqual(r, { ok: true, cep: '01018020', itens: [{ id: 'camiseta-preta', quantidade: 2 }] });
});
for (const [nome, corpo] of [
  ['CEP curto', { cep: '0101802', itens: [{ id: 'a', quantidade: 1 }] }],
  ['CEP com letras', { cep: '0101802a', itens: [{ id: 'a', quantidade: 1 }] }],
  ['CEP com 9 dígitos', { cep: '010180200', itens: [{ id: 'a', quantidade: 1 }] }],
  ['CEP numérico (não string)', { cep: 1018020, itens: [{ id: 'a', quantidade: 1 }] }],
  ['sem CEP', { itens: [{ id: 'a', quantidade: 1 }] }],
]) {
  teste('validarEntrada recusa ' + nome, () => {
    const r = validarEntrada(corpo);
    assert.equal(r.ok, false); assert.match(r.erro, /CEP/);
  });
}
for (const [nome, itens] of [
  ['itens vazio', []],
  ['itens não é array', { id: 'a', quantidade: 1 }],
  ['51 itens', Array.from({ length: 51 }, () => ({ id: 'a', quantidade: 1 }))],
  ['quantidade 11', [{ id: 'a', quantidade: 11 }]],
  ['quantidade 0', [{ id: 'a', quantidade: 0 }]],
  ['quantidade fracionária', [{ id: 'a', quantidade: 1.5 }]],
  ['quantidade em string', [{ id: 'a', quantidade: '2' }]],
  ["id com aspas '", [{ id: "a' OR 1=1", quantidade: 1 }]],
  ['id maiúsculo', [{ id: 'Camiseta', quantidade: 1 }]],
  ['id com 61 caracteres', [{ id: 'a'.repeat(61), quantidade: 1 }]],
  ['id vazio', [{ id: '', quantidade: 1 }]],
  ['item nulo', [null]],
]) {
  teste('validarEntrada recusa ' + nome, () => {
    const r = validarEntrada({ cep: '01018020', itens });
    assert.equal(r.ok, false); assert.equal(typeof r.erro, 'string');
  });
}
teste('validarEntrada aceita 50 itens e id com 60 caracteres', () => {
  assert.equal(validarEntrada({ cep: '01018020', itens: Array.from({ length: 50 }, () => ({ id: 'a'.repeat(60), quantidade: 10 })) }).ok, true);
});
teste('validarEntrada recusa corpo que não é objeto', () => {
  for (const c of [null, 'x', 5, []]) assert.equal(validarEntrada(c).ok, false);
});

// ---------- montarPedido ----------
teste('montarPedido monta o corpo do Melhor Envio com origem fixa e medidas provisórias', () => {
  const p = montarPedido('01018020', [{ id: 'camiseta', quantidade: 2 }, { id: 'bone', quantidade: 1 }]);
  assert.equal(ORIGEM_CEP, '02859210');
  assert.deepEqual(p, {
    from: { postal_code: '02859210' },
    to: { postal_code: '01018020' },
    products: [
      { id: 'camiseta', width: 15, height: 10, length: 16, weight: 0.3, insurance_value: 100, quantity: 2 },
      { id: 'bone', width: 15, height: 10, length: 16, weight: 0.3, insurance_value: 100, quantity: 1 },
    ],
    options: { receipt: false, own_hand: false },
  });
});
teste('montarPedido usa a tabela padrão para qualquer id', () => {
  assert.deepEqual(MEDIDAS_PADRAO, { width: 15, height: 10, length: 16, weight: 0.3, insurance_value: 100 });
  const p = montarPedido('01018020', [{ id: 'qualquer-coisa', quantidade: 1 }]);
  assert.equal(p.products[0].insurance_value, 100);
});
teste('montarPedido aceita medidas por id (sobrepõe o padrão)', () => {
  const p = montarPedido('01018020', [{ id: 'caneca', quantidade: 1 }, { id: 'x', quantidade: 1 }],
    { caneca: { weight: 0.5, insurance_value: 49.9 } });
  assert.deepEqual(p.products[0], { id: 'caneca', width: 15, height: 10, length: 16, weight: 0.5, insurance_value: 49.9, quantity: 1 });
  assert.equal(p.products[1].weight, 0.3);
});
teste('montarPedido arredonda as dimensões para cm inteiros acima (inclusive sobreposições)', () => {
  const p = montarPedido('01018020', [{ id: 'quadro', quantidade: 1 }],
    { quadro: { width: 12.3, height: 2.01, length: 16.5, weight: 0.25 } });
  assert.deepEqual(p.products[0], { id: 'quadro', width: 13, height: 3, length: 17, weight: 0.25, insurance_value: 100, quantity: 1 });
});
teste('medidas padrão respeitam o mínimo dos Correios (11×2×16 cm)', () => {
  assert.ok(MEDIDAS_PADRAO.width >= 11 && MEDIDAS_PADRAO.height >= 2 && MEDIDAS_PADRAO.length >= 16);
});
teste('montarPedido não muda os objetos de entrada nem a tabela', () => {
  const itens = [{ id: 'a', quantidade: 1 }];
  montarPedido('01018020', itens).products[0].weight = 99;
  assert.deepEqual(itens, [{ id: 'a', quantidade: 1 }]);
  assert.equal(MEDIDAS_PADRAO.weight, 0.3);
});

// ---------- interpretarResposta ----------
teste('interpretarResposta: amostra PAC da documentação', () => {
  assert.deepEqual(interpretarResposta([PAC]), {
    opcoes: [{ id: '1', nome: 'PAC', empresa: 'Correios', preco: 37.79, prazoMin: 8, prazoMax: 9 }],
  });
});
teste('interpretarResposta descarta item com campo error', () => {
  assert.deepEqual(interpretarResposta([COM_ERRO, PAC]).opcoes.map((o) => o.nome), ['PAC']);
});
teste('interpretarResposta descarta preço "0.00"', () => {
  assert.deepEqual(interpretarResposta([PRECO_ZERO, PAC]).opcoes.map((o) => o.nome), ['PAC']);
});
teste('interpretarResposta: preços em string viram número com 2 casas e ordena pelo preço', () => {
  const r = interpretarResposta([SEDEX, PAC, { ...PAC, id: 9, name: 'Barato', custom_price: '12.345' }]);
  assert.deepEqual(r.opcoes.map((o) => [o.nome, o.preco]), [['Barato', 12.35], ['PAC', 37.79], ['SEDEX', 59.9]]);
  assert.equal(typeof r.opcoes[0].preco, 'number');
  assert.deepEqual([r.opcoes[2].prazoMin, r.opcoes[2].prazoMax], [3, 4]);
});
teste('interpretarResposta usa price quando custom_price falta ou não é número', () => {
  const sem = { ...PAC }; delete sem.custom_price;
  assert.equal(interpretarResposta([sem]).opcoes[0].preco, 37.79);
  assert.equal(interpretarResposta([{ ...PAC, custom_price: 'abc', price: '20.10' }]).opcoes[0].preco, 20.1);
  assert.equal(interpretarResposta([{ ...PAC, custom_price: undefined, price: 15 }]).opcoes[0].preco, 15);
});
teste('interpretarResposta: sem ranges usa custom_delivery_time / delivery_time', () => {
  const a = { ...PAC }; delete a.custom_delivery_range; delete a.delivery_range;
  assert.deepEqual([interpretarResposta([a]).opcoes[0].prazoMin, interpretarResposta([a]).opcoes[0].prazoMax], [9, 9]);
  const b = { id: 5, name: 'X', price: '10.00', delivery_time: 6, company: { name: 'Y' } };
  assert.deepEqual(interpretarResposta([b]).opcoes[0], { id: '5', nome: 'X', empresa: 'Y', preco: 10, prazoMin: 6, prazoMax: 6 });
  const c = { ...PAC, custom_delivery_range: undefined };   // cai no delivery_range
  assert.deepEqual([interpretarResposta([c]).opcoes[0].prazoMin, interpretarResposta([c]).opcoes[0].prazoMax], [8, 9]);
});
teste('interpretarResposta: sem prazo nenhum → prazoMin/prazoMax null', () => {
  const o = interpretarResposta([{ id: 7, name: 'Z', price: '9.90' }]).opcoes[0];
  assert.deepEqual([o.prazoMin, o.prazoMax, o.empresa], [null, null, '']);
});
teste('interpretarResposta: no máximo 5 opções (as mais baratas)', () => {
  const lista = Array.from({ length: 8 }, (_, i) => ({ ...PAC, id: i + 1, custom_price: String(80 - i * 10) }));
  const r = interpretarResposta(lista);
  assert.deepEqual(r.opcoes.map((o) => o.preco), [10, 20, 30, 40, 50]);
});
teste('interpretarResposta: array vazio → nenhuma opção', () => {
  assert.deepEqual(interpretarResposta([]), { opcoes: [] });
});
teste('interpretarResposta: entrada que não é array → nenhuma opção', () => {
  for (const x of [null, undefined, 'x', 42, { message: 'The given data was invalid.', errors: {} }, PAC]) {
    assert.deepEqual(interpretarResposta(x), { opcoes: [] });
  }
});
teste('interpretarResposta ignora entradas lixo (null, string, sem nome, preço negativo/infinito)', () => {
  const r = interpretarResposta([null, 'PAC', 3, { id: 1, price: '10' }, { ...PAC, custom_price: '-5', price: '-5' },
    { ...PAC, custom_price: 'Infinity', price: 'NaN' }, PAC]);
  assert.deepEqual(r.opcoes.map((o) => o.nome), ['PAC']);
});

// ---------- falhaDoMelhorEnvio ----------
teste('falhaDoMelhorEnvio mapeia status do Melhor Envio para a resposta ao site', () => {
  assert.deepEqual(falhaDoMelhorEnvio(401), { status: 503, erro: 'frete_indisponivel' });
  assert.deepEqual(falhaDoMelhorEnvio(403), { status: 503, erro: 'frete_indisponivel' });
  assert.equal(falhaDoMelhorEnvio(422).status, 502);
  assert.equal(falhaDoMelhorEnvio(404).status, 502);
  assert.equal(falhaDoMelhorEnvio(429).status, 503);
  assert.equal(falhaDoMelhorEnvio(500).status, 503);
  assert.equal(falhaDoMelhorEnvio(503).status, 503);
  assert.equal(falhaDoMelhorEnvio(0).status, 503);   // rede/tempo esgotado
});

console.log(`\n${total - falhas}/${total} ok, falhas: ${falhas}`);
process.exit(falhas ? 1 : 0);
