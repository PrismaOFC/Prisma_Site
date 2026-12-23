/* =====================================================================
   PRISMA — Meus pedidos e acompanhamento (pedidos.html)
   Lê a tabela pedidos (a regra do banco só deixa ver os da própria conta).
   Sem ?pedido= mostra a lista; com ?pedido=<uuid>, a linha do tempo daquele pedido.
   Todo texto entra por textContent. Precisa ser carregado ANTES de main.js.
   ===================================================================== */
(function () {
  const CAT = window.PRISMA_CATALOGO, ETAPAS = window.PRISMA_ETAPAS;
  const $ = id => document.getElementById(id);
  const STATUS = { aguardando: 'Aguardando pagamento', recusado: 'Pagamento não aprovado', cancelado: 'Cancelado', expirado: 'Prazo de pagamento encerrado', reembolsado: 'Pagamento devolvido' };
  const situacao = p => p.status === 'pago' ? window.PRISMA_ETAPA_ATUAL(p).nome : STATUS[p.status] || p.status;
  const codigo = p => p.id.slice(0, 8).toUpperCase();
  const data = (iso, hora) => new Date(iso).toLocaleString('pt-BR', hora ? { dateStyle: 'short', timeStyle: 'short' } : { dateStyle: 'short' });
  const el = (tag, classe, texto = '') => { const e = document.createElement(tag); e.className = classe; e.textContent = texto; return e; };
  const link = (classe, href, texto) => { const a = el('a', classe, texto); a.href = href; return a; };

  function mostrar(...nos) {
    $('meus-carregando').hidden = true;
    $('meus-conteudo').replaceChildren(...nos);
    $('meus-conteudo').hidden = false;
  }
  function avisar(texto) {
    $('meus-carregando').hidden = true;
    $('meus-aviso').firstElementChild.textContent = texto;
    $('meus-aviso').hidden = false;
  }

  function item(p) {
    const a = link('ped-item', 'pedidos.html?pedido=' + p.id, '');
    const esq = el('span', '', 'Pedido '), dir = el('span', '', situacao(p));
    esq.append(el('span', 'pag-codigo', codigo(p)), el('small', '', data(p.criado)));
    dir.append(el('small', '', CAT.formatarPreco(p.total_centavos / 100)));
    a.append(esq, dir);
    return a;
  }

  function acompanhamento(p) {
    const card = el('section', 'carrinho-resumo pag-card');
    card.setAttribute('aria-label', 'Acompanhamento do pedido');
    const h = el('h2', '', 'Pedido '); h.append(el('span', 'pag-codigo', codigo(p)));
    card.append(h);
    if (p.status === 'pago') {
      const atual = window.PRISMA_ETAPA_ATUAL(p), ol = el('ol', 'ped-etapas');
      ol.append(...ETAPAS.map(e => {
        const li = el('li', (p[e.campo] ? 'feita' : '') + (e === atual ? ' atual' : ''), e.nome);
        if (p[e.campo]) li.append(el('small', '', data(p[e.campo], true)));
        if (e === atual) li.setAttribute('aria-current', 'step');
        return li;
      }));
      card.append(ol);
      if (p.rastreio) {
        const r = el('p', 'ped-rastreio', `Código de rastreio${p.frete && p.frete.empresa ? ` (${p.frete.empresa})` : ''}: `);
        r.append(el('strong', '', p.rastreio));
        card.append(r);
      }
    } else card.append(el('p', 'pag-endereco', situacao(p)));
    return [card, link('btn btn-ghost pag-voltar', 'pedido.html?pedido=' + p.id, 'Ver resumo e valores'), link('btn btn-ghost pag-voltar', 'pedidos.html', 'Todos os pedidos')];
  }

  async function iniciar() {
    const id = new URLSearchParams(location.search).get('pedido');
    const umSo = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id || '');
    if (umSo) $('meus-titulo').textContent = 'Acompanhar pedido';
    let sessao = null;
    try { const { data: d } = await window.sb.auth.getSession(); sessao = d && d.session; } catch { /* trata como sem login */ }
    if (!sessao) { location.assign('login.html?volta=' + encodeURIComponent('pedidos.html' + (umSo ? '?pedido=' + id : ''))); return; }
    let q = window.sb.from('pedidos').select('id,status,criado,total_centavos,frete,rastreio,' + ETAPAS.map(e => e.campo).join(','));
    if (umSo) q = q.eq('id', id);
    // shortcut: só os 50 pedidos mais recentes, paginar se alguém passar disso
    const { data: pedidos, error } = await q.order('criado', { ascending: false }).limit(50);
    if (error || !Array.isArray(pedidos)) { avisar('Não foi possível carregar seus pedidos agora. Recarregue a página.'); return; }
    if (umSo) { if (pedidos[0]) mostrar(...acompanhamento(pedidos[0])); else avisar('Pedido não encontrado.'); return; }
    if (pedidos.length) mostrar(...pedidos.map(item)); else avisar('Você ainda não fez nenhum pedido.');
    const { data: admin } = await window.sb.rpc('sou_admin');
    if (admin === true) $('meus-conteudo').before(link('btn btn-ghost pnl-link', 'painel.html', 'Abrir painel da loja'));
  }
  $('wa-nav').href = CAT.wa('Olá, PRISMA! Vim pelo site e gostaria de falar com vocês.');
  // Ao sair da conta, os pedidos não ficam na tela
  window.sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') location.assign('index.html'); });
  iniciar();
})();
