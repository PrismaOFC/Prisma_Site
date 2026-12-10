// Testes da lógica pura das Edge Functions "frete" e "orcamento" (sem rede).
// Rodar: node --experimental-strip-types tests/frete.test.mjs
import assert from 'node:assert/strict';
import {
  ORIGEM_CEP, MEDIDAS_PADRAO, validarEntrada, montarPedido, interpretarResposta, falhaDoMelhorEnvio, precosPorId,
} from '../supabase/functions/_shared/cotacao.ts';
import { FRETE_TESTE, validarOrcamento, conferirCarrinho, orcar, precosDasLinhas } from '../supabase/functions/_shared/orcamento.ts';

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
  assert.deepEqual(r, { ok: true, cep: '01018020', itens: [{ id: 'camiseta-preta', quantidade: 2 }], seguro: false });
});
teste('validarEntrada: seguro ausente = false; true/false aceitos', () => {
  const base = { cep: '01018020', itens: [{ id: 'a', quantidade: 1 }] };
  assert.equal(validarEntrada(base).seguro, false);
  assert.equal(validarEntrada({ ...base, seguro: true }).seguro, true);
  assert.equal(validarEntrada({ ...base, seguro: false }).seguro, false);
});
for (const seguro of ['true', 1, 0, null, {}, [], 100]) {
  teste('validarEntrada recusa seguro ' + JSON.stringify(seguro) + ' (400)', () => {
    const r = validarEntrada({ cep: '01018020', itens: [{ id: 'a', quantidade: 1 }], seguro });
    assert.equal(r.ok, false); assert.match(r.erro, /seguro/);
  });
}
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
teste('montarPedido sem seguro: origem fixa, medidas provisórias e insurance_value 0', () => {
  const p = montarPedido('01018020', [{ id: 'camiseta', quantidade: 2 }, { id: 'bone', quantidade: 1 }], {}, false);
  assert.equal(ORIGEM_CEP, '02859210');
  assert.deepEqual(p, {
    from: { postal_code: '02859210' },
    to: { postal_code: '01018020' },
    products: [
      { id: 'camiseta', width: 15, height: 10, length: 16, weight: 0.3, insurance_value: 0, quantity: 2 },
      { id: 'bone', width: 15, height: 10, length: 16, weight: 0.3, insurance_value: 0, quantity: 1 },
    ],
    options: { receipt: false, own_hand: false },
  });
});
teste('montarPedido sem seguro ignora os preços recebidos', () => {
  const p = montarPedido('01018020', [{ id: 'a', quantidade: 1 }], { a: 8990 }, false);
  assert.equal(p.products[0].insurance_value, 0);
});
teste('montarPedido com seguro: insurance_value = preço unitário do banco em reais (valor declarado = soma)', () => {
  const p = montarPedido('01018020', [{ id: 'sup', quantidade: 2 }, { id: 'vaso', quantidade: 1 }], { sup: 8990, vaso: 7990 }, true);
  assert.deepEqual(p.products.map((x) => [x.id, x.insurance_value, x.quantity]), [['sup', 89.9, 2], ['vaso', 79.9, 1]]);
  const declarado = p.products.reduce((t, x) => t + Math.round(x.insurance_value * 100) * x.quantity, 0);
  assert.equal(declarado, 8990 * 2 + 7990);   // R$ 259,70
  assert.equal(p.products[0].width, 15); assert.equal(p.products[0].weight, 0.3);   // medidas não mudam com o seguro
});
teste('montarPedido com seguro e preço ausente/inválido lança (nunca segura com valor inventado)', () => {
  assert.throws(() => montarPedido('01018020', [{ id: 'a', quantidade: 1 }], {}, true));
  assert.throws(() => montarPedido('01018020', [{ id: 'a', quantidade: 1 }], { a: 89.9 }, true));
  assert.throws(() => montarPedido('01018020', [{ id: 'toString', quantidade: 1 }], {}, true));
});
teste('montarPedido usa a tabela padrão para qualquer id (sem seguro fixo)', () => {
  assert.deepEqual(MEDIDAS_PADRAO, { width: 15, height: 10, length: 16, weight: 0.3 });
  const p = montarPedido('01018020', [{ id: 'qualquer-coisa', quantidade: 1 }], {}, false);
  assert.equal(p.products[0].insurance_value, 0);
});
teste('montarPedido aceita medidas por id (sobrepõe o padrão)', () => {
  const p = montarPedido('01018020', [{ id: 'caneca', quantidade: 1 }, { id: 'x', quantidade: 1 }], { caneca: 4990, x: 100 }, true,
    { caneca: { weight: 0.5 } });
  assert.deepEqual(p.products[0], { id: 'caneca', width: 15, height: 10, length: 16, weight: 0.5, insurance_value: 49.9, quantity: 1 });
  assert.equal(p.products[1].weight, 0.3);
});
teste('montarPedido arredonda as dimensões para cm inteiros acima (inclusive sobreposições)', () => {
  const p = montarPedido('01018020', [{ id: 'quadro', quantidade: 1 }], {}, false,
    { quadro: { width: 12.3, height: 2.01, length: 16.5, weight: 0.25 } });
  assert.deepEqual(p.products[0], { id: 'quadro', width: 13, height: 3, length: 17, weight: 0.25, insurance_value: 0, quantity: 1 });
});

// ---------- precosPorId (resposta de /rest/v1/produtos) ----------
teste('precosPorId monta o mapa id → centavos quando todos os ids vieram', () => {
  assert.deepEqual(precosPorId([{ id: 'a', preco_centavos: 2990 }, { id: 'b', preco_centavos: 18990 }], ['b', 'a']), { a: 2990, b: 18990 });
});
teste('precosPorId: id desconhecido (não veio do banco) → null', () => {
  assert.equal(precosPorId([{ id: 'a', preco_centavos: 2990 }], ['a', 'nao-existe']), null);
  assert.equal(precosPorId([], ['a']), null);
});
teste('precosPorId: resposta fora do formato → null', () => {
  for (const x of [null, {}, 'x', [{ id: 'a' }], [{ id: 'a', preco_centavos: 29.9 }], [{ id: 'a', preco_centavos: '2990' }],
    [{ id: 'a', preco_centavos: 0 }], [{ id: 'a', preco_centavos: 10_000_001 }], [{ id: 1, preco_centavos: 2990 }], [null]]) {
    assert.equal(precosPorId(x, ['a']), null, JSON.stringify(x));
  }
});
teste('medidas padrão respeitam o mínimo dos Correios (11×2×16 cm)', () => {
  assert.ok(MEDIDAS_PADRAO.width >= 11 && MEDIDAS_PADRAO.height >= 2 && MEDIDAS_PADRAO.length >= 16);
});
teste('montarPedido não muda os objetos de entrada nem a tabela', () => {
  const itens = [{ id: 'a', quantidade: 1 }];
  montarPedido('01018020', itens, {}, false).products[0].weight = 99;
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

// ---------- orcamento: validarOrcamento ----------
const SUP = 'suporte-para-headset', VASO = 'vaso-geometrico';
const OK = { cep: '02859-210', opcao: { id: 'teste', preco_centavos: 5000 }, itens: [{ id: SUP, quantidade: 2 }, { id: VASO, quantidade: 1 }] };
teste('validarOrcamento aceita cep, opção e itens (cep limpo)', () => {
  assert.deepEqual(validarOrcamento(OK), { ok: true, cep: '02859210', opcao: { id: 'teste', preco_centavos: 5000 },
    itens: [{ id: SUP, quantidade: 2 }, { id: VASO, quantidade: 1 }], seguro: false });
});
teste('validarOrcamento aceita seguro boolean e recusa outro tipo', () => {
  assert.equal(validarOrcamento({ ...OK, seguro: true }).seguro, true);
  for (const seguro of ['sim', 1, null]) {
    const r = validarOrcamento({ ...OK, seguro });
    assert.equal(r.ok, false); assert.match(r.erro, /seguro/);
  }
});
teste('validarOrcamento usa as regras de validarEntrada para cep e itens', () => {
  assert.match(validarOrcamento({ ...OK, cep: '123' }).erro, /CEP/);
  assert.equal(validarOrcamento({ ...OK, itens: [] }).ok, false);
  assert.equal(validarOrcamento({ ...OK, itens: [{ id: "a' or 1=1", quantidade: 1 }] }).ok, false);
  assert.equal(validarOrcamento({ ...OK, itens: [{ id: 'a', quantidade: 11 }] }).ok, false);
  for (const c of [null, [], 'x']) assert.equal(validarOrcamento(c).ok, false);
});
teste('validarOrcamento recusa produto repetido na lista', () => {
  const r = validarOrcamento({ ...OK, itens: [{ id: SUP, quantidade: 1 }, { id: SUP, quantidade: 1 }] });
  assert.equal(r.ok, false); assert.match(r.erro, /repetido/);
});
for (const [nome, opcao] of [
  ['sem opção', undefined], ['opção nula', null], ['opção string', 'teste'], ['id vazio', { id: '', preco_centavos: 5000 }],
  ['id numérico', { id: 1, preco_centavos: 5000 }], ['id com 61 caracteres', { id: 'a'.repeat(61), preco_centavos: 1 }],
  ['id com quebra de linha', { id: 'a\nb', preco_centavos: 1 }], ['preço fracionário', { id: '1', preco_centavos: 32.5 }],
  ['preço em reais (string)', { id: '1', preco_centavos: '3250' }], ['preço negativo', { id: '1', preco_centavos: -1 }],
  ['preço acima do limite', { id: '1', preco_centavos: 10_000_001 }], ['sem preço', { id: '1' }],
]) {
  teste('validarOrcamento recusa opção: ' + nome, () => {
    const r = validarOrcamento({ ...OK, opcao });
    assert.equal(r.ok, false); assert.match(r.erro, /frete/i);
  });
}

// ---------- orcamento: conferirCarrinho e orcar ----------
const linha = (produto, quantidade, preco_centavos, nome, disponivel = true) => ({ produto, nome, preco_centavos, quantidade, disponivel });
const LINHAS = [linha(SUP, 2, 8990, 'Suporte para Headset'), linha(VASO, 1, 7990, 'Vaso Geométrico')];
const pedido = (extra = {}) => { const v = validarOrcamento({ ...OK, ...extra }); assert.equal(v.ok, true, v.erro); return v; };
const AGORA = new Date('2026-12-09T12:00:00.000Z');
const COTACAO = [{ id: '1', nome: 'PAC', empresa: 'Correios', preco: 32.5, prazoMin: 6, prazoMax: 9 },
  { id: '2', nome: 'SEDEX', empresa: 'Correios', preco: 48.9, prazoMin: 2, prazoMax: 3 }];

teste('orcar sem token: frete de teste (5000 centavos, prazo 7) e total em centavos inteiros', () => {
  const r = orcar(pedido(), LINHAS, null, AGORA);
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, {
    itens: [
      { id: SUP, nome: 'Suporte para Headset', preco_centavos: 8990, quantidade: 2, total_centavos: 17980 },
      { id: VASO, nome: 'Vaso Geométrico', preco_centavos: 7990, quantidade: 1, total_centavos: 7990 }],
    subtotal_centavos: 25970,
    frete: { id: 'teste', nome: 'Frete de teste', empresa: '', prazoMin: 7, prazoMax: 7, teste: true, preco_centavos: 5000, frete_alterado: false },
    seguro: false,
    total_centavos: 30970,
    calculado_em: '2026-12-09T12:00:00.000Z',
  });
  assert.deepEqual(FRETE_TESTE, { id: 'teste', nome: 'Frete de teste', empresa: '', prazoMin: 7, prazoMax: 7, teste: true, preco_centavos: 5000 });
});
teste('orcar segue a ordem do carrinho no servidor (não a da requisição)', () => {
  const r = orcar(pedido({ itens: [{ id: VASO, quantidade: 1 }, { id: SUP, quantidade: 2 }] }), LINHAS, null, AGORA);
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.itens.map((i) => i.id), [SUP, VASO]);
});
teste('orcar: preço vem do banco, nunca da requisição (campos extras ignorados)', () => {
  const v = validarOrcamento({ ...OK, itens: [{ id: SUP, quantidade: 2, preco: 1 }, { id: VASO, quantidade: 1, preco_centavos: 1 }], subtotal_centavos: 1 });
  assert.equal(v.ok, true);
  assert.equal(orcar(v, LINHAS, null, AGORA).corpo.subtotal_centavos, 25970);
});
teste('orcar sem token recusa opção real (frete_mudou)', () => {
  const r = orcar(pedido({ opcao: { id: '1', preco_centavos: 3250 } }), LINHAS, null, AGORA);
  assert.equal(r.status, 409); assert.equal(r.corpo.erro, 'frete_mudou');
});
teste('orcar com token nunca aceita a opção "teste" (frete_mudou)', () => {
  const r = orcar(pedido(), LINHAS, COTACAO, AGORA);
  assert.equal(r.status, 409); assert.equal(r.corpo.erro, 'frete_mudou');
});
teste('orcar com token procura a opção pelo id na nova cotação', () => {
  const r = orcar(pedido({ opcao: { id: '2', preco_centavos: 4890 } }), LINHAS, COTACAO, AGORA);
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.frete, { id: '2', nome: 'SEDEX', empresa: 'Correios', prazoMin: 2, prazoMax: 3, teste: false, preco_centavos: 4890, frete_alterado: false });
  assert.equal(r.corpo.total_centavos, 25970 + 4890);
});
teste('orcar com token: preço da opção mudou → frete_alterado com o preço novo', () => {
  const r = orcar(pedido({ opcao: { id: '1', preco_centavos: 3000 } }), LINHAS, COTACAO, AGORA);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.frete.preco_centavos, 3250); assert.equal(r.corpo.frete.frete_alterado, true);
  assert.equal(r.corpo.total_centavos, 25970 + 3250);
});
teste('orcar com token: opção sumiu da cotação (ou cotação vazia) → frete_mudou', () => {
  assert.equal(orcar(pedido({ opcao: { id: '9', preco_centavos: 3250 } }), LINHAS, COTACAO, AGORA).corpo.erro, 'frete_mudou');
  assert.equal(orcar(pedido({ opcao: { id: '1', preco_centavos: 3250 } }), LINHAS, [], AGORA).corpo.erro, 'frete_mudou');
});
teste('orcar converte reais da cotação em centavos sem erro de arredondamento', () => {
  const r = orcar(pedido({ opcao: { id: 'x', preco_centavos: 1001 } }), LINHAS, [{ id: 'x', nome: 'X', empresa: '', preco: 10.01, prazoMin: null, prazoMax: null }], AGORA);
  assert.equal(r.corpo.frete.preco_centavos, 1001); assert.equal(r.corpo.frete.frete_alterado, false);
  assert.ok(Number.isInteger(r.corpo.total_centavos));
});
teste('orcar devolve seguro (boolean) e não muda os valores dos itens', () => {
  const r = orcar(pedido({ seguro: true, opcao: { id: '1', preco_centavos: 3250 } }), LINHAS, COTACAO, AGORA);
  assert.equal(r.status, 200); assert.equal(r.corpo.seguro, true);
  assert.equal(r.corpo.subtotal_centavos, 25970); assert.equal(r.corpo.total_centavos, 25970 + 3250);
  assert.equal(r.corpo.frete.frete_alterado, false);
  assert.equal(orcar(pedido({ seguro: true }), LINHAS, null, AGORA).corpo.seguro, true);   // frete de teste: seguro guardado, valor igual
  assert.equal(orcar(pedido({ seguro: true }), LINHAS, null, AGORA).corpo.frete.preco_centavos, 5000);
});
teste('orçamento com seguro: valor declarado sai dos preços de carrinho_orcar (não da requisição)', () => {
  const v = validarOrcamento({ ...OK, seguro: true, itens: [{ id: SUP, quantidade: 2, preco_centavos: 1 }, { id: VASO, quantidade: 1, insurance_value: 1 }] });
  assert.equal(v.ok, true);
  const precos = precosDasLinhas(LINHAS);
  assert.deepEqual(precos, { [SUP]: 8990, [VASO]: 7990 });
  const p = montarPedido(v.cep, v.itens, precos, v.seguro);
  assert.deepEqual(p.products.map((x) => x.insurance_value), [89.9, 79.9]);
});
teste('conferirCarrinho: quantidade, produto a mais ou a menos → itens_mudaram', () => {
  for (const linhas of [
    [linha(SUP, 3, 8990, 'S'), linha(VASO, 1, 7990, 'V')],
    [linha(SUP, 2, 8990, 'S')],
    [...LINHAS, linha('porta-velas', 1, 5490, 'P')],
    [],
  ]) {
    const r = conferirCarrinho(pedido(), linhas);
    assert.equal(r?.status, 409); assert.equal(r.corpo.erro, 'itens_mudaram');
    assert.equal(orcar(pedido(), linhas, null, AGORA).corpo.erro, 'itens_mudaram');
  }
  assert.equal(conferirCarrinho(pedido(), LINHAS), null);
});
teste('conferirCarrinho: produto inativo ou fora da tabela → produto_indisponivel com os ids', () => {
  const linhas = [linha(SUP, 2, null, null, false), linha(VASO, 1, 7990, 'Vaso Geométrico')];
  const r = orcar(pedido(), linhas, null, AGORA);
  assert.equal(r.status, 409); assert.equal(r.corpo.erro, 'produto_indisponivel');
  assert.deepEqual(r.corpo.produtos, [SUP]);
  assert.equal(typeof r.corpo.mensagem, 'string');
});
teste('conferirCarrinho: linha do banco com preço inválido é tratada como indisponível', () => {
  for (const preco of [0, -1, 1.5, null, '8990']) {
    const r = orcar(pedido(), [linha(SUP, 2, preco, 'S'), LINHAS[1]], null, AGORA);
    assert.equal(r.corpo.erro, 'produto_indisponivel', String(preco));
  }
});

console.log(`\n${total - falhas}/${total} ok, falhas: ${falhas}`);
process.exit(falhas ? 1 : 0);
