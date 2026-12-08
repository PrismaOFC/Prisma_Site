/* =====================================================================
   PRISMA — Página do carrinho (carrinho.html)
   Mostra os itens (js/carrinho.js), calcula o frete de teste e cria o
   pedido de teste que pagamento.html lê.
   Precisa ser carregado DEPOIS de catalogo.js e carrinho.js e ANTES de main.js.
   Guardado em sessionStorage:
     prisma-frete          → {cep:'01001000', valor:50}
     prisma-pedido-<cód.>  → {codigo, itens:[{id,nome,preco,quantidade}], cep, subtotal, frete, total, criado}
   ===================================================================== */
(function () {
  const CAT = window.PRISMA_CATALOGO;
  const CARRINHO = window.PRISMA_CARRINHO;
  const CHAVE_FRETE = 'prisma-frete';
  const FRETE_TESTE = 50;
  const MAX_QTD = 10;
  const $ = id => document.getElementById(id);

  function el(tag, classe, texto) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }

  const brl = v => CAT.formatarPreco(v);
  const rotuloItens = n => `${n} ${n === 1 ? 'item' : 'itens'}`;

  // ---------- frete (sessionStorage) ----------
  function lerFrete() {
    try {
      const f = JSON.parse(sessionStorage.getItem(CHAVE_FRETE));
      return f && /^\d{8}$/.test(f.cep) && f.valor === FRETE_TESTE ? { cep: f.cep, valor: f.valor } : null;
    } catch { return null; }
  }
  function gravarFrete(f) {
    try { f ? sessionStorage.setItem(CHAVE_FRETE, JSON.stringify(f)) : sessionStorage.removeItem(CHAVE_FRETE); } catch { /* sem armazenamento: o frete vale só nesta tela */ }
  }
  let frete = lerFrete();
  let lista = [];   // itens atuais: [{id, quantidade}] já com produto do catálogo

  // ---------- estados da tela ----------
  function estado(qual) {
    $('carrinho-carregando').hidden = qual !== 'carregando';
    $('carrinho-erro').hidden = qual !== 'erro';
    $('carrinho-vazio').hidden = qual !== 'vazio';
    $('carrinho-conteudo').hidden = qual !== 'itens';
  }

  // ---------- linha de um item ----------
  function foto(p) {
    const caixa = el('div', 'item-foto');
    if (p.fotos.length) {
      const img = document.createElement('img');
      img.src = p.fotos[0]; img.alt = p.nome;
      caixa.append(img);
    } else {
      caixa.append(el('div', 'ph', 'Foto em breve'));
    }
    return caixa;
  }

  function botaoQtd(classe, rotulo, texto, desabilitado, aoClicar) {
    const b = el('button', 'item-btn ' + classe, texto);
    b.type = 'button';
    b.setAttribute('aria-label', rotulo);
    b.disabled = desabilitado;
    b.addEventListener('click', aoClicar);
    return b;
  }

  function linha(item) {
    const p = CAT.produto(item.id);
    const li = el('li', 'item');
    li.append(foto(p));

    const info = el('div', 'item-info');
    const nome = el('a', 'item-nome', p.nome);
    nome.href = 'produto.html?p=' + encodeURIComponent(p.id);
    info.append(nome, el('span', 'item-cat', CAT.categorias[p.categoria].tag), el('span', 'item-preco', brl(p.preco)));

    const controles = el('div', 'item-controles');
    const qtd = el('span', 'item-qtd-valor', String(item.quantidade));
    qtd.setAttribute('aria-live', 'polite');
    const grupo = el('div', 'item-qtd');
    grupo.append(
      botaoQtd('item-menos', `Diminuir a quantidade de ${p.nome}`, '−', item.quantidade <= 1, () => mudar(item.id, item.quantidade - 1, li)),
      qtd,
      botaoQtd('item-mais', `Aumentar a quantidade de ${p.nome}`, '+', item.quantidade >= MAX_QTD, () => mudar(item.id, item.quantidade + 1, li)));
    const remover = el('button', 'item-remover', 'Remover');
    remover.type = 'button';
    remover.setAttribute('aria-label', `Remover ${p.nome} do carrinho`);
    remover.addEventListener('click', () => mudar(item.id, 0, li));
    controles.append(grupo, remover);

    li.append(info, controles, el('strong', 'item-total', brl(p.preco * item.quantidade)));
    return li;
  }

  // Altera a quantidade (0 remove) e redesenha pelo que o carrinho realmente guardou.
  let ocupado = false;
  async function mudar(id, qtd, li) {
    if (ocupado) return;
    ocupado = true;
    li.querySelectorAll('button').forEach(b => { b.disabled = true; });
    try { await CARRINHO.definir(id, qtd); } catch { /* js/carrinho.js já avisa */ }
    ocupado = false;
    carregar();
  }

  // ---------- resumo ----------
  function desenharResumo() {
    const n = lista.reduce((t, i) => t + i.quantidade, 0);
    const subtotal = lista.reduce((t, i) => t + CAT.produto(i.id).preco * i.quantidade, 0);
    $('res-subtotal-rotulo').textContent = `Subtotal (${rotuloItens(n)})`;
    $('res-subtotal').textContent = brl(subtotal);
    const f = $('res-frete'), t = $('res-total');
    if (frete) {
      f.textContent = brl(frete.valor) + ' (valor de teste)';
      t.textContent = brl(subtotal + frete.valor);
    } else {
      f.textContent = '—';
      t.textContent = '—';
    }
    $('ir-pagamento').disabled = !frete || !lista.length;
  }

  function desenhar() {
    const ul = $('carrinho-itens');
    ul.replaceChildren(...lista.map(linha));
    desenharResumo();
    estado('itens');
  }

  async function carregar() {
    let itens;
    try { itens = await CARRINHO.itens(); }
    catch { estado('erro'); return; }   // erro do servidor: não finge que o carrinho está vazio
    lista = itens;
    if (!lista.length) { estado('vazio'); return; }
    desenhar();
  }

  // ---------- CEP e frete ----------
  const campo = $('cep');
  const soDigitos = v => v.replace(/\D/g, '');
  function erroCep(msg) {
    $('cep-erro').textContent = msg;
    campo.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }

  $('form-cep').addEventListener('submit', e => {
    e.preventDefault();
    const cep = soDigitos(campo.value);
    if (cep.length !== 8) { erroCep('Digite um CEP com 8 dígitos.'); return; }
    erroCep('');
    frete = { cep, valor: FRETE_TESTE };
    gravarFrete(frete);
    desenharResumo();
  });

  // Mudou o CEP depois de calcular: o frete deixa de valer até calcular de novo.
  campo.addEventListener('input', () => {
    erroCep('');
    if (frete && soDigitos(campo.value) !== frete.cep) {
      frete = null;
      gravarFrete(null);
      desenharResumo();
    }
  });

  if (frete) campo.value = frete.cep.slice(0, 5) + '-' + frete.cep.slice(5);

  // ---------- ir para o pagamento ----------
  const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  function novoCodigo() {
    // 252 = maior múltiplo de 36 até 255: descarta o resto para todos os caracteres saírem com a mesma chance
    let c = '';
    while (c.length < 6) {
      for (const b of crypto.getRandomValues(new Uint8Array(12))) {
        if (b < 252 && c.length < 6) c += ALFABETO[b % 36];
      }
    }
    return 'PRISMA-' + c;
  }

  const pagar = $('ir-pagamento');
  pagar.addEventListener('click', async () => {
    if (pagar.disabled || !frete) return;
    pagar.disabled = true;
    try {
      const { data } = await window.sb.auth.getSession();
      if (!data || !data.session) { location.assign('login.html?volta=carrinho.html'); return; }

      const itens = (await CARRINHO.itens()).map(i => {
        const p = CAT.produto(i.id);
        return { id: p.id, nome: p.nome, preco: p.preco, quantidade: i.quantidade };
      });
      if (!itens.length) { await carregar(); return; }
      const subtotal = itens.reduce((t, i) => t + i.preco * i.quantidade, 0);
      const codigo = novoCodigo();
      const pedido = { codigo, itens, cep: frete.cep, subtotal, frete: frete.valor, total: subtotal + frete.valor, criado: new Date().toISOString() };
      sessionStorage.setItem('prisma-pedido-' + codigo, JSON.stringify(pedido));
      location.assign('pagamento.html?pedido=' + codigo);
      return;   // o botão fica desabilitado até a página trocar
    } catch {
      window.toast('Não foi possível seguir para o pagamento agora. Tente de novo.', 'erro');
    }
    pagar.disabled = !frete;
  });

  // Saiu da conta: o CEP e o frete somem da tela (js/carrinho.js já os apagou da aba).
  function limparFrete() {
    frete = null;
    campo.value = '';
    erroCep('');
    desenharResumo();
  }

  // Mudança que não veio desta tela (soma ao entrar, outra aba): redesenha se o total mudou.
  // Ao entrar ou sair da conta redesenha sempre (o carrinho passa a ser outro).
  // Durante uma ação da própria tela (+/−/remover) ela mesma redesenha ao terminar.
  document.addEventListener('prisma:carrinho', e => {
    if (!e.detail) return;
    if (e.detail.motivo === 'sair') limparFrete();
    if (ocupado) return;
    const atual = lista.reduce((t, i) => t + i.quantidade, 0);
    if (e.detail.motivo || e.detail.total !== atual) carregar();
  });
  addEventListener('storage', e => { if (!ocupado && (e.key === 'prisma-carrinho' || e.key === null)) carregar(); });

  $('carrinho-tentar').addEventListener('click', () => { estado('carregando'); carregar(); });

  $('wa-nav').href = CAT.wa('Olá, PRISMA! Vim pelo site e gostaria de falar com vocês.');
  carregar();
})();
