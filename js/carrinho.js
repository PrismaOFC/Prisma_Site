/* =====================================================================
   PRISMA — Carrinho (window.PRISMA_CARRINHO) e ícone no cabeçalho
   - Visitante: itens guardados no navegador (localStorage 'prisma-carrinho').
   - Logado: itens guardados na conta (funções carrinho_* do Supabase).
   - Ao entrar na conta, os itens do navegador são somados aos da conta; o
     navegador só é limpo se o Supabase confirmar.
   Depende de js/supabase.js (window.sb), js/toast.js e js/catalogo.js.
   Produtos que não existem no catálogo são ignorados.

   Uso:
     await PRISMA_CARRINHO.itens()          → [{id, quantidade}] (rejeita se o servidor falhar)
     await PRISMA_CARRINHO.adicionar(id, 1) → true/false (não mostra o toast de "adicionado")
     await PRISMA_CARRINHO.definir(id, 3)   → 0 remove
     await PRISMA_CARRINHO.remover(id)
     await PRISMA_CARRINHO.limpar()         → remove todos os itens de uma vez; true/false
     await PRISMA_CARRINHO.contar()         → soma das quantidades
   Depois de cada mudança: document dispara CustomEvent('prisma:carrinho', {detail: {total}}).
   Ao sair ou entrar na conta o evento leva também motivo: 'sair' | 'entrar' (a página do
   carrinho se redesenha). Ao sair, o frete e os pedidos de teste desta aba são apagados.
   ===================================================================== */
(function () {
  const CHAVE = 'prisma-carrinho';
  const MAX_QTD = 10;
  const MAX_PRODUTOS = 50;
  const MSG_LIMITE_QTD = 'Limite de 10 unidades por produto.';
  const MSG_LIMITE_PRODUTOS = 'Seu carrinho chegou ao limite de 50 produtos diferentes.';
  const MSG_FALHA = 'Não foi possível atualizar o carrinho. Tente de novo.';
  const MSG_FALHA_SOMAR = 'Não foi possível juntar os itens deste navegador à sua conta. Eles continuam aqui; tente de novo mais tarde.';

  const avisar = (msg, tipo) => window.toast && window.toast(msg, tipo);
  const existe = id => typeof id === 'string' && !!(window.PRISMA_CATALOGO && window.PRISMA_CATALOGO.produto(id));
  const somar = lista => lista.reduce((t, i) => t + i.quantidade, 0);

  // Limpa uma lista vinda de fora (navegador ou servidor): só produtos do catálogo,
  // quantidade inteira de 1 a 10, sem ids repetidos.
  function normalizar(bruto) {
    if (!Array.isArray(bruto)) return [];
    const vistos = new Set(), saida = [];
    for (const i of bruto) {
      if (!i || typeof i !== 'object' || !existe(i.id) || vistos.has(i.id)) continue;
      if (!Number.isInteger(i.quantidade) || i.quantidade < 1) continue;
      vistos.add(i.id);
      saida.push({ id: i.id, quantidade: Math.min(i.quantidade, MAX_QTD) });
    }
    return saida;
  }

  // ---------- navegador (visitante) ----------
  function lerLocal() {
    try { return normalizar(JSON.parse(localStorage.getItem(CHAVE))); } catch { return []; }
  }
  function gravarLocal(lista) {
    try {
      if (lista.length) localStorage.setItem(CHAVE, JSON.stringify(lista));
      else localStorage.removeItem(CHAVE);
      return true;
    } catch { return false; }   // navegador sem espaço ou com armazenamento bloqueado
  }

  // ---------- conta (logado) ----------
  async function logado() {
    if (!window.sb) return false;
    try {
      const { data } = await window.sb.auth.getSession();
      return !!(data && data.session);
    } catch { return false; }
  }
  async function lerServidor() {
    const { data, error } = await window.sb.rpc('carrinho_listar');
    if (error) throw error;
    const linhas = (data || []).map(r => ({ id: r && r.produto, quantidade: r && r.quantidade }));
    // Produto que saiu do catálogo travaria o pagamento (o servidor o vê, o site não): some da conta.
    await Promise.all(linhas.filter(i => typeof i.id === 'string' && !existe(i.id)).map(i => definirNoServidor(i.id, 0)));
    return normalizar(linhas);
  }
  function avisarErroServidor(error) {
    avisar(error && error.code === '54000' ? MSG_LIMITE_PRODUTOS : MSG_FALHA, 'erro');
  }

  // ---------- leitura ----------
  // Leituras esperam a soma do carrinho do visitante (ao carregar ou ao entrar), senão mostrariam
  // a conta sem os itens do navegador. Soma que falha não trava a leitura.
  async function itens() {
    await somaInicial;
    if (mesclando) await mesclando.catch(() => {});
    return (await logado()) ? lerServidor() : lerLocal();
  }

  // Mudanças em fila: dois cliques rápidos não leem o mesmo estado e perdem uma unidade.
  let fila = Promise.resolve();
  function emFila(fn) {
    const r = fila.then(fn);
    fila = r.catch(() => {});
    return r;
  }

  function anunciar(total, motivo) {
    const detail = motivo ? { total, motivo } : { total };
    document.dispatchEvent(new CustomEvent('prisma:carrinho', { detail }));
  }

  // Lê o carrinho de onde ele está (conta ou navegador). null = o servidor falhou (já avisou).
  async function lerAtual() {
    const conta = await logado();
    try { return { conta, atual: conta ? await lerServidor() : lerLocal() }; }
    catch { avisar(MSG_FALHA, 'erro'); return null; }
  }
  // Grava uma quantidade na conta; devolve o erro (ou null). Rede caindo vira erro, não rejeição.
  async function definirNoServidor(id, qtd) {
    try { return (await window.sb.rpc('carrinho_definir', { p_produto: id, p_quantidade: qtd })).error; }
    catch (e) { return e || true; }
  }

  // Grava a nova quantidade de um produto (0 remove) e anuncia o total.
  // Devolve true se gravou.
  async function gravar(id, qtd, contaAberta, atual) {
    const nova = atual.filter(i => i.id !== id);
    if (qtd > 0) {
      const pos = atual.findIndex(i => i.id === id);
      pos >= 0 ? nova.splice(pos, 0, { id, quantidade: qtd }) : nova.push({ id, quantidade: qtd });
    }
    if (contaAberta) {
      const error = await definirNoServidor(id, qtd);
      if (error) {
        avisarErroServidor(error);
        anunciar(somar(atual));
        return false;
      }
    } else if (!gravarLocal(nova)) {
      avisar(MSG_FALHA, 'erro');
      return false;
    }
    anunciar(somar(nova));
    return true;
  }

  function adicionar(id, qtd = 1) {
    return emFila(async () => {
      if (!existe(id)) return false;
      qtd = Number.isInteger(qtd) && qtd > 0 ? qtd : 1;
      const lido = await lerAtual();
      if (!lido) return false;
      const { conta, atual } = lido;
      const tinha = (atual.find(i => i.id === id) || { quantidade: 0 }).quantidade;
      if (tinha >= MAX_QTD) { avisar(MSG_LIMITE_QTD, 'info'); return false; }
      if (!tinha && atual.length >= MAX_PRODUTOS) { avisar(MSG_LIMITE_PRODUTOS, 'info'); return false; }
      if (tinha + qtd > MAX_QTD) avisar(MSG_LIMITE_QTD, 'info');
      return gravar(id, Math.min(tinha + qtd, MAX_QTD), conta, atual);
    });
  }

  function definir(id, qtd) {
    return emFila(async () => {
      if (typeof id !== 'string') return;
      qtd = Math.trunc(Number(qtd));
      if (!Number.isFinite(qtd) || qtd < 0) qtd = 0;
      if (qtd > 0 && !existe(id)) return;
      if (qtd > MAX_QTD) { avisar(MSG_LIMITE_QTD, 'info'); qtd = MAX_QTD; }
      const lido = await lerAtual();
      if (!lido) return;
      const { conta, atual } = lido;
      if (qtd > 0 && !atual.some(i => i.id === id) && atual.length >= MAX_PRODUTOS) {
        avisar(MSG_LIMITE_PRODUTOS, 'info');
        return;
      }
      await gravar(id, qtd, conta, atual);
    });
  }

  // Esvazia o carrinho (visitante: navegador; logado: um carrinho_definir 0 por item).
  // Devolve true se ficou vazio; se o servidor falhar no meio, avisa e devolve false.
  function limpar() {
    return emFila(async () => {
      const lido = await lerAtual();
      if (!lido) return false;
      const { conta, atual } = lido;
      if (!atual.length) return true;
      if (!conta) {
        if (!gravarLocal([])) { avisar(MSG_FALHA, 'erro'); return false; }
        anunciar(0);
        return true;
      }
      let restantes = atual;
      for (const { id } of atual) {
        const error = await definirNoServidor(id, 0);
        if (error) {
          avisarErroServidor(error);
          anunciar(somar(restantes));
          return false;
        }
        restantes = restantes.filter(i => i.id !== id);
      }
      anunciar(0);
      return true;
    });
  }

  const remover = id => definir(id, 0);
  const contar = async () => somar(await itens());

  // ---------- entrar na conta: soma o carrinho do visitante ----------
  // Várias abas abertas recebem o mesmo "entrou" (o supabase-js avisa todas). Para não somar
  // duas vezes:
  // - com navigator.locks: uma aba por vez, relendo o navegador dentro da trava; o navegador
  //   só é limpo depois que o Supabase confirma (a próxima aba já o encontra vazio);
  // - sem navigator.locks: os itens saem do navegador ANTES da chamada (a outra aba já não os
  //   vê) e voltam se a soma falhar, junto com o que tiver sido gravado nesse meio-tempo.
  async function somarNaConta(locais) {
    try {
      const { error } = await window.sb.rpc('carrinho_somar',
        { p_itens: locais.map(i => ({ produto: i.id, quantidade: i.quantidade })) });
      return !error;
    } catch { return false; }
  }
  // Devolve ao navegador itens que não foram somados, juntando com os que estão lá agora.
  function devolverLocal(locais) {
    const juntos = locais.map(i => ({ ...i }));
    for (const n of lerLocal()) {
      const e = juntos.find(i => i.id === n.id);
      if (e) e.quantidade = Math.min(e.quantidade + n.quantidade, MAX_QTD); else juntos.push(n);
    }
    gravarLocal(juntos);
  }
  // Devolve true se somou algo na conta.
  async function mesclarAgora() {
    if (!(await logado())) return false;
    const travas = navigator.locks;
    if (travas && typeof travas.request === 'function') {
      return travas.request('prisma-carrinho-somar', async () => {
        const locais = lerLocal();
        if (!locais.length) return false;
        if (!(await somarNaConta(locais))) { avisar(MSG_FALHA_SOMAR, 'erro'); return false; }
        gravarLocal([]);
        return true;
      });
    }
    const locais = lerLocal();
    if (!locais.length) return false;
    gravarLocal([]);   // lido e apagado no mesmo instante: nenhuma outra aba lê no meio
    if (!(await somarNaConta(locais))) { devolverLocal(locais); avisar(MSG_FALHA_SOMAR, 'erro'); return false; }
    return true;
  }
  let mesclando = null;
  function mesclar() {
    if (mesclando) return mesclando;   // login e carregamento ao mesmo tempo: soma uma vez só
    mesclando = emFila(async () => {
      if (!(await mesclarAgora())) return;
      // Avisa o total já somado (quem está na página, como a de "Conta criada", reage ao evento)
      try { anunciar(somar(await lerServidor())); } catch { /* o ícone se atualiza na próxima releitura */ }
    }).finally(() => { mesclando = null; });
    return mesclando;
  }

  // ---------- ícone no cabeçalho ----------
  let qtdEl, iconeEl;
  function criarIcone() {
    const acoes = document.querySelector('.nav-acoes');
    if (!acoes) return;
    iconeEl = document.createElement('a');
    iconeEl.className = 'carrinho-icone';
    iconeEl.href = 'carrinho.html';
    // SVG fixo do código (sem dados), como o ícone de "Entrar" em js/auth.js
    iconeEl.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2"/></svg>';
    qtdEl = document.createElement('span');
    qtdEl.className = 'carrinho-qtd';
    qtdEl.setAttribute('aria-hidden', 'true');   // o número já está no aria-label
    iconeEl.appendChild(qtdEl);
    acoes.insertBefore(iconeEl, document.getElementById('conta'));
    mostrar(0);
  }
  function mostrar(total) {
    if (!iconeEl) return;
    qtdEl.textContent = String(total);
    qtdEl.hidden = total === 0;
    iconeEl.setAttribute('aria-label', `Carrinho: ${total} ${total === 1 ? 'item' : 'itens'}`);
  }
  // Releitura completa (carregar, entrar, sair, outra aba). A última pedida vence.
  let pedido = 0;
  async function atualizarIcone() {
    const meu = ++pedido;
    let total;
    try { total = await contar(); } catch { return; }   // servidor fora do ar: mantém o que está
    if (meu === pedido) mostrar(total);
  }
  // Ao entrar: relê e avisa a página (que se redesenha), mesmo sem nada a somar.
  async function aoEntrar() {
    await mesclar();
    let total;
    try { total = await contar(); } catch { return; }   // servidor fora do ar: mantém o que está
    anunciar(total, 'entrar');
  }
  // Ao sair: CEP, frete e pedidos de teste desta aba somem; volta o carrinho do visitante.
  function aoSair() {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k === 'prisma-frete' || (k && k.startsWith('prisma-pedido-'))) sessionStorage.removeItem(k);
      }
    } catch { /* sem armazenamento: nada guardado */ }
    anunciar(somar(lerLocal()), 'sair');
  }

  window.PRISMA_CARRINHO = Object.freeze({ itens, adicionar, definir, remover, limpar, contar });

  document.addEventListener('prisma:carrinho', e => {
    pedido++;   // descarta releituras antigas ainda em andamento
    mostrar(e.detail && Number.isInteger(e.detail.total) ? e.detail.total : 0);
  });
  // Outra aba mudou o carrinho do visitante
  addEventListener('storage', e => { if (e.key === CHAVE || e.key === null) atualizarIcone(); });

  criarIcone();
  // Criada já na carga do script: nenhuma leitura chega antes de a soma inicial começar
  const somaInicial = (async () => {
    try { if (lerLocal().length && (await logado())) await mesclar(); } catch { /* segue sem somar */ }
  })();
  somaInicial.then(atualizarIcone);
  if (window.sb) {
    let usuario = null;   // o supabase-js repete SIGNED_IN ao voltar para a aba: só o primeiro de cada login conta
    window.sb.auth.onAuthStateChange((evento, sessao) => {
      // setTimeout: não chamar o Supabase de dentro do aviso de login (pode travar o supabase-js)
      if (evento === 'INITIAL_SESSION' && sessao) usuario = sessao.user.id;   // já logado ao abrir: a soma inicial já cuidou
      if (evento === 'SIGNED_IN' && !(sessao && sessao.user.id === usuario)) { usuario = sessao && sessao.user.id; setTimeout(aoEntrar); }
      if (evento === 'SIGNED_OUT') { usuario = null; setTimeout(aoSair); }
    });
  }
})();
