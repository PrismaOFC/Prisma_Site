/* =====================================================================
   PRISMA — Resultado do pedido (pedido.html)
   O Mercado Pago devolve a pessoa para pedido.html?pedido=<uuid>. Esta página lê o pedido
   da CONTA (tabela pedidos; a regra do banco só deixa ver os próprios) e mostra o status que
   o webhook gravou. Nada do que vem na URL além do uuid conta. Enquanto está "aguardando"
   (Pix ainda não pago, webhook a caminho) consulta de novo a cada poucos segundos.
   Só quando o status é "pago" o carrinho é esvaziado (uma vez, logo após o pagamento) e os dados temporários
   do pedido somem. As etapas do envio ficam em pedidos.html?pedido=<uuid>.
   Todo texto entra por textContent. Precisa ser carregado ANTES de main.js.
   ===================================================================== */
(function () {
  const CAT = window.PRISMA_CATALOGO;
  const $ = id => document.getElementById(id);
  const brlC = c => CAT.formatarPreco(c / 100);
  const INTERVALO = 4000, TENTATIVAS = 45;   // ~3 minutos de espera ativa

  const MENSAGENS = {
    aguardando: 'Aguardando a confirmação do pagamento. Se você pagou com Pix, isso leva alguns instantes.',
    pago: 'Pagamento confirmado! Obrigado pela compra.',
    recusado: 'O pagamento não foi aprovado. Você pode tentar de novo pelo carrinho.',
    cancelado: 'Este pedido foi cancelado. Você pode fazer um novo pedido pelo carrinho.',
    expirado: 'O prazo para pagar este pedido terminou. Você pode fazer um novo pedido pelo carrinho.',
    reembolsado: 'O pagamento deste pedido foi devolvido.',
  };
  const inteiro = (v, min) => Number.isSafeInteger(v) && v >= min;

  function mostrar(qual) {
    $('ped-carregando').hidden = true;
    $('ped-nao-encontrado').hidden = qual !== 'nao';
    $('ped-conteudo').hidden = qual !== 'ok';
  }

  // Linha do banco coerente? (inteiros, itens somam o subtotal, total = subtotal + frete + seguro − desconto)
  function valido(p) {
    if (!p || typeof p !== 'object' || !MENSAGENS[p.status] || !Array.isArray(p.itens) || !p.itens.length) return false;
    if (!inteiro(p.subtotal_centavos, 1) || !inteiro(p.frete_centavos, 0) || !inteiro(p.seguro_centavos, 0) || !inteiro(p.desconto_centavos, 0) || !inteiro(p.total_centavos, 1)) return false;
    if (p.total_centavos !== p.subtotal_centavos + p.frete_centavos + p.seguro_centavos - p.desconto_centavos) return false;
    return p.itens.every(i => i && typeof i.nome === 'string' && inteiro(i.preco_centavos, 1) && Number.isInteger(i.quantidade) && i.quantidade >= 1)
      && p.itens.reduce((t, i) => t + i.preco_centavos * i.quantidade, 0) === p.subtotal_centavos;
  }

  function desenhar(p) {
    $('ped-codigo').textContent = p.id.slice(0, 8).toUpperCase();
    $('ped-status').textContent = MENSAGENS[p.status];
    $('ped-itens').replaceChildren(...p.itens.map(i => {
      const li = document.createElement('li'); li.className = 'pag-item';
      const a = document.createElement('span'); a.className = 'pag-item-nome'; a.textContent = `${i.nome} × ${i.quantidade}`;
      const b = document.createElement('span'); b.className = 'pag-item-valor'; b.textContent = brlC(i.preco_centavos * i.quantidade);
      li.append(a, b); return li;
    }));
    $('ped-subtotal').lastElementChild.textContent = brlC(p.subtotal_centavos);
    $('ped-frete').lastElementChild.textContent = brlC(p.frete_centavos);
    $('ped-seguro').hidden = p.seguro_centavos === 0;
    $('ped-seguro').lastElementChild.textContent = brlC(p.seguro_centavos);
    $('ped-desconto').hidden = p.desconto_centavos === 0;
    $('ped-desconto').lastElementChild.textContent = '− ' + brlC(p.desconto_centavos);
    $('ped-total').lastElementChild.textContent = brlC(p.total_centavos);
    const pago = p.status === 'pago', f = p.frete || {};
    $('ped-status').classList.toggle('ped-ok', pago);
    $('ped-pago').hidden = !pago;
    $('ped-acompanhar').href = 'pedidos.html?pedido=' + p.id;
    $('ped-prazo').hidden = !(inteiro(f.prazoMin, 1) && inteiro(f.prazoMax, 1));
    $('ped-prazo').textContent = `Prazo estimado do envio: ${f.prazoMin === f.prazoMax ? '' : f.prazoMin + ' a '}${f.prazoMax} ${f.prazoMax === 1 ? 'dia útil' : 'dias úteis'}.`;
    mostrar('ok');
  }

  async function ler(id) {
    const { data, error } = await window.sb.from('pedidos')
      .select('id,status,pago_em,frete,itens,subtotal_centavos,frete_centavos,seguro_centavos,desconto_centavos,total_centavos').eq('id', id).maybeSingle();
    return error ? undefined : data;   // undefined = falha de rede/servidor; null = não existe (ou não é desta conta)
  }

  // Pedido pago: esvazia o carrinho e apaga os dados temporários (frete e resumo guardados na aba).
  // Uma vez por pedido e só na primeira hora: reabrir a página depois não pode apagar um carrinho novo.
  async function concluir(p) {
    const marca = 'prisma-pedido-concluido';
    if (Date.now() - Date.parse(p.pago_em) > 3600e3 || localStorage.getItem(marca) === p.id) return;
    try {
      Object.keys(sessionStorage).filter(k => k === 'prisma-frete' || k.startsWith('prisma-pedido-')).forEach(k => sessionStorage.removeItem(k));
    } catch { /* sem armazenamento */ }
    if (await window.PRISMA_CARRINHO.limpar()) localStorage.setItem(marca, p.id);
  }

  async function iniciar() {
    let sessao = null;
    try { const { data } = await window.sb.auth.getSession(); sessao = data && data.session; } catch { /* trata como sem login */ }
    const id = new URLSearchParams(location.search).get('pedido') || '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) { mostrar('nao'); return; }
    if (!sessao) { location.assign('login.html?volta=' + encodeURIComponent('pedido.html?pedido=' + id)); return; }
    for (let n = 0; n < TENTATIVAS; n++) {
      const p = await ler(id);
      if (p === null || (p && !valido(p))) { mostrar('nao'); return; }
      if (p) {
        desenhar(p);
        if (p.status === 'pago') { await concluir(p); return; }
        if (p.status !== 'aguardando') return;
      } else if (n === 0) { mostrar('nao'); $('ped-nao-encontrado').firstElementChild.textContent = 'Não foi possível carregar o pedido agora. Recarregue a página.'; }
      await new Promise(r => setTimeout(r, INTERVALO));
    }
  }
  $('wa-nav').href = CAT.wa('Olá, PRISMA! Vim pelo site e gostaria de falar com vocês.');
  iniciar();
})();
