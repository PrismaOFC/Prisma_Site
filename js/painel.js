/* =====================================================================
   PRISMA — Painel da loja (painel.html)
   Lista os pedidos pagos (RPC admin_pedidos) e marca etapa e rastreio (RPC admin_pedido_etapa).
   As duas conferem no banco se a conta é da loja; esconder a página não é a proteção.
   Todo texto entra por textContent. Precisa ser carregado ANTES de main.js.
   ===================================================================== */
(function () {
  const CAT = window.PRISMA_CATALOGO, ETAPAS = window.PRISMA_ETAPAS;
  const $ = id => document.getElementById(id);
  const el = (tag, classe, texto = '') => { const e = document.createElement(tag); e.className = classe; e.textContent = texto; return e; };

  function avisar(texto) {
    $('pnl-carregando').hidden = true;
    $('pnl-aviso').firstElementChild.textContent = texto;
    $('pnl-aviso').hidden = false;
  }

  function campo(rotulo, controle, id) {
    const d = el('div', 'res-campo'), l = el('label', '', rotulo);
    controle.id = l.htmlFor = id;
    d.append(l, controle);
    return d;
  }

  function dados(p) {
    const e = p.entrega || {}, f = p.frete || {};
    return [
      ...p.itens.map(i => `${i.quantidade} × ${i.nome}`),
      '',
      p.nome || 'Conta excluída',
      `${e.logradouro || ''}, ${e.numero || ''}${e.complemento ? ' — ' + e.complemento : ''}`,
      `${e.bairro || ''} — ${e.cidade || ''}/${e.uf || ''} — CEP ${p.cep.slice(0, 5)}-${p.cep.slice(5)}`,
      `CPF: ${e.cpf || 'não informado'} · Telefone: ${e.telefone || 'não informado'}`,
      ...(p.email ? ['E-mail: ' + p.email] : []),
      ...(e.observacoes ? ['Observações: ' + e.observacoes] : []),
      '',
      `Envio: ${[f.empresa, f.nome].filter(Boolean).join(' ')}${p.seguro_centavos ? ' (com seguro)' : ''}`,
      `Total pago: ${CAT.formatarPreco(p.total_centavos / 100)} em ${new Date(p.pago_em).toLocaleDateString('pt-BR')}`,
    ].join('\n');
  }

  function cartao(p) {
    const card = el('section', 'carrinho-resumo pag-card'), h = el('h2', '', 'Pedido '), cod = p.id.slice(0, 8).toUpperCase();
    card.setAttribute('aria-label', 'Pedido ' + cod);
    h.append(el('span', 'pag-codigo', cod));
    const form = el('form', 'pnl-form'), etapa = el('select', ''), rastreio = el('input', ''), botao = el('button', 'btn btn-primary', 'Salvar');
    form.noValidate = true;
    ETAPAS.forEach(e => etapa.add(new Option(e.nome, e.id)));
    etapa.value = window.PRISMA_ETAPA_ATUAL(p).id;
    rastreio.type = 'text'; rastreio.maxLength = 40; rastreio.autocomplete = 'off'; rastreio.value = p.rastreio || '';
    botao.type = 'submit';
    form.append(campo('Etapa', etapa, 'etapa-' + p.id), campo('Código de rastreio', rastreio, 'rastreio-' + p.id), botao);
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      if (botao.disabled) return;
      const cr = rastreio.value.trim();
      if (cr && !/^[A-Za-z0-9-]{5,40}$/.test(cr)) { window.toast('Código de rastreio inválido: use só letras, números e hífen.', 'erro'); rastreio.focus(); return; }
      botao.disabled = true;
      const { data, error } = await window.sb.rpc('admin_pedido_etapa', { p_pedido: p.id, p_etapa: etapa.value, p_rastreio: cr });
      botao.disabled = false;
      if (error || !data || !data[0]) { window.toast('Não foi possível salvar. Tente de novo.', 'erro'); return; }
      rastreio.value = data[0].rastreio || '';
      window.toast(`Pedido ${cod}: ${etapa.selectedOptions[0].text}.`, 'sucesso');
    });
    card.append(h, el('p', 'pnl-dados', dados(p)), form);
    return card;
  }

  async function iniciar() {
    let sessao = null;
    try { const { data } = await window.sb.auth.getSession(); sessao = data && data.session; } catch { /* trata como sem login */ }
    if (!sessao) { location.assign('login.html?volta=painel.html'); return; }
    const { data: pedidos, error } = await window.sb.rpc('admin_pedidos');
    if (error) { avisar(error.code === '42501' ? 'Esta página é só para a loja.' : 'Não foi possível carregar os pedidos agora. Recarregue a página.'); return; }
    if (!pedidos.length) { avisar('Nenhum pedido pago ainda.'); return; }
    $('pnl-carregando').hidden = true;
    $('pnl-conteudo').replaceChildren(...pedidos.map(cartao));
    $('pnl-conteudo').hidden = false;
  }
  $('wa-nav').href = CAT.wa('Olá, PRISMA! Vim pelo site e gostaria de falar com vocês.');
  // Ao sair da conta, os dados dos clientes não ficam na tela
  window.sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') location.assign('index.html'); });
  iniciar();
})();
