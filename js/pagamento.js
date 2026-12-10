/* =====================================================================
   PRISMA — Pagamento fictício (pagamento.html)
   Lê o pedido de teste guardado por carrinho-pagina.js em
   sessionStorage['prisma-pedido-<código>'] e mostra o resumo e um link
   de pagamento de teste. Nenhum valor é cobrado.
   O snapshot (versao 2) traz os valores em CENTAVOS inteiros devolvidos pela função
   "orcamento" do servidor, além de endereço, número, complemento, observações, opção de
   frete, prazo e seguro_centavos (0 sem seguro). Tudo é validado antes de mostrar (inteiros, itens somam o subtotal,
   total = subtotal + frete + seguro); snapshots antigos (sem versao 2, em reais) são "não encontrado".
   Só o código validado (PRISMA- + 6 de A-Z0-9) vem da URL; todo o resto
   entra por textContent. Precisa ser carregado ANTES de main.js.
   ===================================================================== */
(function () {
  const CAT = window.PRISMA_CATALOGO;
  const $ = id => document.getElementById(id);
  const brlC = c => CAT.formatarPreco(c / 100);   // centavos → "R$ 0,00"

  function mostrar(qual) {
    $('pag-carregando').hidden = true;
    $('pag-nao-encontrado').hidden = qual !== 'nao';
    $('pag-resumo').hidden = qual !== 'ok';
  }

  const inteiro = (v, min) => Number.isSafeInteger(v) && v >= min;

  const texto = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max;
  const prazoOk = v => v === null || (Number.isInteger(v) && v >= 0 && v <= 365);
  // Dados de entrega do snapshot: endereço, número, complemento, observações, opção de frete e prazo
  function entregaValida(p) {
    const e = p.endereco, o = p.opcao;
    if (!e || typeof e !== 'object' || !texto(e.logradouro, 0, 120) || !texto(e.bairro, 0, 120) || !texto(e.cidade, 1, 80) || !/^[A-Z]{2}$/.test(e.uf || '')) return false;
    if (typeof p.cep !== 'string' || !/^\d{8}$/.test(p.cep) || typeof p.semNumero !== 'boolean') return false;
    if (p.semNumero ? p.numero !== '' : !(typeof p.numero === 'string' && /^[A-Za-z0-9\-\/ ]{1,10}$/.test(p.numero))) return false;
    if (!texto(p.complemento, 0, 60) || !texto(p.observacoes, 0, 300) || !texto(p.prazo, 1, 80)) return false;
    if (!o || typeof o !== 'object' || !texto(o.id, 1, 60) || !texto(o.nome, 1, 80) || !texto(o.empresa, 0, 80)) return false;
    if (!inteiro(o.preco_centavos, 0) || !prazoOk(o.prazoMin) || !prazoOk(o.prazoMax) || typeof o.teste !== 'boolean') return false;
    return o.preco_centavos === p.frete_centavos;
  }

  // Devolve o pedido guardado ou null se não existir / não for confiável.
  function lerPedido(codigo) {
    if (!/^PRISMA-[A-Z0-9]{6}$/.test(codigo || '')) return null;
    try {
      const p = JSON.parse(sessionStorage.getItem('prisma-pedido-' + codigo));
      if (!p || typeof p !== 'object' || p.versao !== 2 || p.codigo !== codigo || !texto(p.calculado_em, 1, 40)) return null;
      if (!inteiro(p.subtotal_centavos, 1) || !inteiro(p.frete_centavos, 0) || !inteiro(p.seguro_centavos, 0)) return null;
      if (p.total_centavos !== p.subtotal_centavos + p.frete_centavos + p.seguro_centavos) return null;
      if (!Array.isArray(p.itens) || !p.itens.length) return null;
      const ok = p.itens.every(i => i && texto(i.nome, 1, 120) && inteiro(i.preco_centavos, 1) && Number.isInteger(i.quantidade) && i.quantidade >= 1 && i.quantidade <= 10);
      if (!ok || p.itens.reduce((t, i) => t + i.preco_centavos * i.quantidade, 0) !== p.subtotal_centavos) return null;
      return entregaValida(p) ? p : null;
    } catch { return null; }
  }

  function el(tag, classe, texto) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }

  // Linha opcional (seguro / complemento / observações): some quando vazia
  function opcional(id, valor) {
    const linha = $(id);
    linha.hidden = !valor;
    linha.lastElementChild.textContent = valor;
  }

  function desenhar(p) {
    $('pag-codigo').textContent = p.codigo;
    $('pag-itens').replaceChildren(...p.itens.map(i => {
      const li = el('li', 'pag-item');
      li.append(el('span', 'pag-item-nome', `${i.nome} × ${i.quantidade}`), el('span', 'pag-item-valor', brlC(i.preco_centavos * i.quantidade)));
      return li;
    }));
    $('pag-subtotal').lastElementChild.textContent = brlC(p.subtotal_centavos);
    $('pag-frete').lastElementChild.textContent = brlC(p.frete_centavos);
    opcional('pag-seguro', p.seguro_centavos > 0 ? brlC(p.seguro_centavos) : '');
    $('pag-total').lastElementChild.textContent = brlC(p.total_centavos);
    const e = p.endereco, n = p.semNumero ? 'S/N' : p.numero;
    const partes = [e.logradouro ? `${e.logradouro}, ${n}` : `nº ${n}`, e.bairro, `${e.cidade}/${e.uf}`, `CEP ${p.cep.slice(0, 5)}-${p.cep.slice(5)}`].filter(Boolean);
    $('pag-entrega-endereco').textContent = partes.join(' — ');
    opcional('pag-entrega-complemento', p.complemento);
    $('pag-entrega-metodo').lastElementChild.textContent = `${p.opcao.empresa} ${p.opcao.nome}`.trim();
    $('pag-entrega-prazo').lastElementChild.textContent = p.prazo;
    opcional('pag-entrega-obs', p.observacoes);
    $('pag-link').value = location.href;
    mostrar('ok');
  }

  // ---------- link de teste ----------
  $('pag-copiar').addEventListener('click', async () => {
    const campo = $('pag-link');
    try {
      await navigator.clipboard.writeText(campo.value);
      window.toast('Link copiado.', 'sucesso');
    } catch {
      campo.focus(); campo.select();   // sem permissão: deixa o texto selecionado para copiar à mão
      window.toast('Não foi possível copiar sozinho. O link está selecionado: use Ctrl+C.', 'info');
    }
  });
  $('pag-link').addEventListener('focus', e => e.target.select());

  async function iniciar() {
    let sessao = null;
    try { const { data } = await window.sb.auth.getSession(); sessao = data && data.session; } catch { /* trata como sem login */ }
    if (!sessao) { location.assign('login.html?volta=carrinho.html'); return; }
    const pedido = lerPedido(new URLSearchParams(location.search).get('pedido'));
    if (pedido) desenhar(pedido); else mostrar('nao');
  }
  $('wa-nav').href = CAT.wa('Olá, PRISMA! Vim pelo site e gostaria de falar com vocês.');
  iniciar();
})();
