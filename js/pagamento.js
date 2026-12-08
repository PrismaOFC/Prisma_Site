/* =====================================================================
   PRISMA — Pagamento fictício (pagamento.html)
   Lê o pedido de teste guardado por carrinho-pagina.js em
   sessionStorage['prisma-pedido-<código>'] e mostra o resumo e um link
   de pagamento de teste. Nenhum valor é cobrado.
   Só o código validado (PRISMA- + 6 de A-Z0-9) vem da URL; todo o resto
   entra por textContent. Precisa ser carregado ANTES de main.js.
   ===================================================================== */
(function () {
  const CAT = window.PRISMA_CATALOGO;
  const $ = id => document.getElementById(id);
  const brl = v => CAT.formatarPreco(v);

  function mostrar(qual) {
    $('pag-carregando').hidden = true;
    $('pag-nao-encontrado').hidden = qual !== 'nao';
    $('pag-resumo').hidden = qual !== 'ok';
  }

  const num = v => typeof v === 'number' && Number.isFinite(v);

  // Devolve o pedido guardado ou null se não existir / não for confiável.
  function lerPedido(codigo) {
    if (!/^PRISMA-[A-Z0-9]{6}$/.test(codigo || '')) return null;
    try {
      const p = JSON.parse(sessionStorage.getItem('prisma-pedido-' + codigo));
      if (!p || typeof p !== 'object' || p.codigo !== codigo) return null;
      if (!num(p.subtotal) || !num(p.frete) || !num(p.total)) return null;
      if (!Array.isArray(p.itens) || !p.itens.length) return null;
      const ok = p.itens.every(i => i && typeof i.nome === 'string' && i.nome && num(i.preco) && Number.isInteger(i.quantidade) && i.quantidade > 0);
      return ok ? p : null;
    } catch { return null; }
  }

  function el(tag, classe, texto) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }

  function desenhar(p) {
    $('pag-codigo').textContent = p.codigo;
    $('pag-itens').replaceChildren(...p.itens.map(i => {
      const li = el('li', 'pag-item');
      li.append(el('span', 'pag-item-nome', `${i.nome} × ${i.quantidade}`), el('span', 'pag-item-valor', brl(i.preco * i.quantidade)));
      return li;
    }));
    $('pag-subtotal').lastElementChild.textContent = brl(p.subtotal);
    $('pag-frete').lastElementChild.textContent = brl(p.frete);
    $('pag-total').lastElementChild.textContent = brl(p.total);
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
