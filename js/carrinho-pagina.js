/* =====================================================================
   PRISMA — Página do carrinho (carrinho.html)
   Mostra os itens (js/carrinho.js), busca o endereço pelo CEP (ViaCEP) e já cota o
   frete (Edge Function "frete"; sem cotação usa um valor de teste), com seguro opcional
   (10% do frete); pede número / complemento / observações. Ao ir para o pagamento pede o
   orçamento ao servidor (Edge Function "orcamento": preço, frete e total calculados
   lá, em centavos) e só então cria o pedido de teste que pagamento.html lê.
   Precisa ser carregado DEPOIS de catalogo.js e carrinho.js e ANTES de main.js.
   Guardado em sessionStorage:
     prisma-frete          → {cep:'02859210', endereco:{logradouro,bairro,cidade,uf}, numero, semNumero,
                              complemento, observacoes, seguro (boolean), opcao:{id,nome,empresa,preco,prazoMin,prazoMax,teste}, valor,
                              assinatura (itens da cotação real; null no frete de teste)}
     prisma-pedido-<cód.>  → {versao:2, codigo, itens:[{id,nome,preco_centavos,quantidade}], cep, endereco, numero,
                              semNumero, complemento, observacoes, opcao:{id,nome,empresa,preco_centavos,prazoMin,prazoMax,teste},
                              prazo, seguro (boolean), subtotal_centavos, frete_centavos, seguro_centavos, total_centavos, calculado_em, criado}
                              (todos os valores vêm da resposta da função "orcamento", nunca do navegador)
   Dados do ViaCEP e da função de frete entram só por textContent.
   ===================================================================== */
(function () {
  const CAT = window.PRISMA_CATALOGO;
  const CARRINHO = window.PRISMA_CARRINHO;
  const CHAVE_FRETE = 'prisma-frete';
  const MAX_QTD = 10;
  const OPCAO_TESTE = Object.freeze({ id: 'teste', nome: 'Frete de teste', empresa: '', preco: 50, prazoMin: 7, prazoMax: 7, teste: true });
  const RE_NUMERO = /^[A-Za-z0-9\-\/ ]{1,10}$/;
  const MSG_FRETE_FORA = 'Cotação de frete indisponível no momento. Tente de novo em instantes.';
  const URL_FRETE = `${window.PRISMA_SUPABASE.url}/functions/v1/frete`;
  const URL_ORCAMENTO = `${window.PRISMA_SUPABASE.url}/functions/v1/orcamento`;
  const MSG_ORCAMENTO = 'Não foi possível calcular o total agora. Tente de novo.';
  const $ = id => document.getElementById(id);

  function el(tag, classe, texto) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }

  const brl = v => CAT.formatarPreco(v);
  const rotuloItens = n => `${n} ${n === 1 ? 'item' : 'itens'}`;
  const emCentavos = reais => Math.round(reais * 100);
  const brlC = c => brl(c / 100);
  // Seguro opcional: 10% do frete (mesma conta de seguroDoFrete em supabase/functions/_shared/orcamento.ts).
  // Aqui é só para mostrar: o valor cobrado vem da função "orcamento".
  const seguroDoFrete = freteCentavos => Math.round(freteCentavos * 10 / 100);
  const soDigitos = v => v.replace(/\D/g, '');
  const mascaraCep = d => d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d;

  // ---------- validação (valores vindos do ViaCEP, da função de frete ou do sessionStorage) ----------
  const texto = (v, min, max) => typeof v === 'string' && v.length >= min && v.length <= max;
  const DIAS_PREPARO = 1;   // dia útil extra no início do prazo: preparação e criação da peça
  const prazoOk = v => v === null || (Number.isInteger(v) && v >= 0 && v <= 365);
  function opcaoValida(o) {
    return !!o && typeof o === 'object' && texto(o.id, 1, 60) && texto(o.nome, 1, 80) && texto(o.empresa, 0, 80)
      && typeof o.preco === 'number' && Number.isFinite(o.preco) && o.preco >= 0 && o.preco <= 100000
      && prazoOk(o.prazoMin) && prazoOk(o.prazoMax) && (o.prazoMin === null) === (o.prazoMax === null)
      && typeof o.teste === 'boolean';
  }
  function enderecoValido(e) {
    return !!e && typeof e === 'object' && texto(e.logradouro, 0, 120) && texto(e.bairro, 0, 120)
      && texto(e.cidade, 1, 80) && typeof e.uf === 'string' && /^[A-Z]{2}$/.test(e.uf);
  }
  const copiaOpcao = o => ({ id: o.id, nome: o.nome, empresa: o.empresa, preco: o.preco, prazoMin: o.prazoMin, prazoMax: o.prazoMax, teste: o.teste });
  const copiaEndereco = e => ({ logradouro: e.logradouro, bairro: e.bairro, cidade: e.cidade, uf: e.uf });

  // "Loggi Loggi" → "Loggi": não repete a empresa quando o nome do serviço já começa com ela
  const nomeEnvio = o => o.nome.toLowerCase().startsWith(o.empresa.toLowerCase()) ? o.nome : `${o.empresa} ${o.nome}`.trim();

  function prazoTexto(o) {
    if (o.teste) return `${7 + DIAS_PREPARO} dias úteis (exemplo)`;
    if (o.prazoMin === null || o.prazoMax === null) return 'prazo a confirmar';
    const dias = n => `${n} ${n === 1 ? 'dia útil' : 'dias úteis'}`;
    const min = o.prazoMin + DIAS_PREPARO, max = o.prazoMax + DIAS_PREPARO;
    return min === max ? dias(min) : `de ${min} a ${max} dias úteis`;
  }

  // ---------- frete (sessionStorage) ----------
  function lerFrete() {
    try {
      const f = JSON.parse(sessionStorage.getItem(CHAVE_FRETE));
      if (!f || typeof f !== 'object' || typeof f.cep !== 'string' || !/^\d{8}$/.test(f.cep)) return null;
      if (!enderecoValido(f.endereco) || typeof f.semNumero !== 'boolean') return null;
      if (typeof f.numero !== 'string' || (f.semNumero ? f.numero !== '' : !(f.numero === '' || (RE_NUMERO.test(f.numero) && f.numero === f.numero.trim())))) return null;
      if (!texto(f.complemento, 0, 60) || !texto(f.observacoes, 0, 300) || !opcaoValida(f.opcao) || f.valor !== f.opcao.preco) return null;
      if (typeof f.seguro !== 'boolean' || (f.assinatura !== null && !texto(f.assinatura, 1, 2000))) return null;
      if (f.opcao.teste ? f.assinatura !== null : f.assinatura === null) return null;   // cotação real sempre guarda os itens
      return { cep: f.cep, endereco: copiaEndereco(f.endereco), numero: f.numero, semNumero: f.semNumero, complemento: f.complemento,
        observacoes: f.observacoes, seguro: f.seguro, opcao: copiaOpcao(f.opcao), valor: f.opcao.preco, assinatura: f.assinatura };
    } catch { return null; }
  }
  function gravarFrete(f) {
    try { f ? sessionStorage.setItem(CHAVE_FRETE, JSON.stringify(f)) : sessionStorage.removeItem(CHAVE_FRETE); } catch { /* sem armazenamento: o frete vale só nesta tela */ }
  }
  let frete = lerFrete();
  let endereco = frete ? { cep: frete.cep, ...frete.endereco } : null;   // endereço mostrado (resultado do ViaCEP)
  let opcoes = frete ? [frete.opcao] : [];                               // opções de frete mostradas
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

    li.append(info, controles, el('strong', 'item-total', brlC(p.precoCentavos * item.quantidade)));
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

  // ---------- limpar carrinho (com confirmação) ----------
  function confirmarLimpar(aberto) {
    $('limpar-confirma').hidden = !aberto;
    $('limpar-carrinho').hidden = aberto;
    if (aberto) $('limpar-nao').focus(); else $('limpar-carrinho').focus();
  }
  $('limpar-carrinho').addEventListener('click', () => confirmarLimpar(true));
  $('limpar-nao').addEventListener('click', () => confirmarLimpar(false));
  $('limpar-sim').addEventListener('click', async () => {
    if (ocupado) return;
    ocupado = true;
    const botoes = $('carrinho-barra').querySelectorAll('button');
    botoes.forEach(b => { b.disabled = true; });
    try { await CARRINHO.limpar(); } catch { /* js/carrinho.js já avisa */ }
    botoes.forEach(b => { b.disabled = false; });
    ocupado = false;
    $('limpar-confirma').hidden = true;
    $('limpar-carrinho').hidden = false;
    carregar();
  });

  const totalItens = () => lista.reduce((t, i) => t + i.quantidade, 0);
  const assinatura = () => lista.map(i => `${i.id}:${i.quantidade}`).sort().join(',');

  // ---------- resumo ----------
  function desenharResumo() {
    const n = totalItens();
    const subtotal = lista.reduce((t, i) => t + CAT.produto(i.id).precoCentavos * i.quantidade, 0);   // centavos
    $('res-subtotal-rotulo').textContent = `Subtotal (${rotuloItens(n)})`;
    $('res-subtotal').textContent = brlC(subtotal);
    const f = $('res-frete'), t = $('res-total'), pz = $('res-prazo');
    const seguroC = frete ? seguroDoFrete(emCentavos(frete.valor)) : 0;
    $('seguro-bloco').hidden = !frete;
    $('seguro-valor').textContent = brlC(seguroC);
    $('res-seguro-linha').hidden = !(frete && frete.seguro);
    $('res-seguro').textContent = brlC(seguroC);
    if (frete) {
      f.textContent = brl(frete.valor) + (frete.opcao.teste ? ' (valor de teste)' : '');
      t.textContent = brlC(subtotal + emCentavos(frete.valor) + (frete.seguro ? seguroC : 0));
      pz.textContent = prazoTexto(frete.opcao);
    } else {
      f.textContent = '—';
      t.textContent = '—';
      pz.textContent = '—';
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
    // a cotação real depende dos itens; a de teste vale sempre. Itens mudaram: cota de novo sozinho.
    const recotar = frete && !frete.opcao.teste && assinatura() !== frete.assinatura;
    if (recotar) invalidar('');
    if (!lista.length) { estado('vazio'); return; }
    desenhar();
    if (recotar) calcularFrete();
  }

  // ---------- CEP (ViaCEP) ----------
  const campo = $('cep'), numero = $('numero'), semNumero = $('sem-numero'), complemento = $('complemento'), obs = $('observacoes'), seguro = $('seguro');
  const alvoErro = (campoEl, idErro, msg) => {
    $(idErro).textContent = msg;
    if (campoEl) campoEl.setAttribute('aria-invalid', msg ? 'true' : 'false');
  };
  const erroCep = msg => alvoErro(campo, 'cep-erro', msg);
  const erroNumero = msg => alvoErro(numero, 'numero-erro', msg);
  const erroFrete = msg => { $('frete-erro').textContent = msg; };
  const aviso = msg => { $('frete-aviso').textContent = msg; };

  // Chamada com tempo limite; devolve a Response ou lança (rede / tempo)
  async function buscar(url, opcoesFetch, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try { return await fetch(url, { ...opcoesFetch, signal: ctl.signal }); }
    finally { clearTimeout(t); }
  }

  // 'ok' (com dados) | 'naoencontrado' | 'falha'
  async function consultarCep(cep) {
    let r;
    try { r = await buscar(`https://viacep.com.br/ws/${cep}/json/`, { credentials: 'omit' }, 8000); }
    catch { return { tipo: 'falha' }; }
    if (!r.ok) return { tipo: 'falha' };   // 400 = formato inválido
    let d;
    try { d = await r.json(); } catch { return { tipo: 'falha' }; }
    if (!d || typeof d !== 'object') return { tipo: 'falha' };
    if (d.erro === true || d.erro === 'true') return { tipo: 'naoencontrado' };
    const e = { logradouro: typeof d.logradouro === 'string' ? d.logradouro.trim().slice(0, 120) : '', bairro: typeof d.bairro === 'string' ? d.bairro.trim().slice(0, 120) : '',
      cidade: typeof d.localidade === 'string' ? d.localidade.trim().slice(0, 80) : '', uf: typeof d.uf === 'string' ? d.uf.trim().toUpperCase() : '' };
    return enderecoValido(e) ? { tipo: 'ok', endereco: e } : { tipo: 'falha' };
  }

  function desenharEndereco() {
    const bloco = $('endereco-bloco');
    $('form-endereco').hidden = !endereco;
    bloco.hidden = !endereco;
    if (!endereco) { bloco.replaceChildren(); return; }
    const cidade = `${endereco.cidade}/${endereco.uf}`;
    const linhas = [];
    if (endereco.logradouro || endereco.bairro) {
      if (endereco.logradouro) linhas.push(el('p', 'end-linha1', endereco.logradouro));
      if (endereco.bairro) linhas.push(el('p', 'end-linha2', endereco.bairro));
      linhas.push(el('p', 'end-linha2', `${cidade} — CEP ${mascaraCep(endereco.cep)}`));
    } else {   // CEP de cidade inteira: sem rua nem bairro
      linhas.push(el('p', 'end-linha1', cidade), el('p', 'end-linha2', `CEP ${mascaraCep(endereco.cep)}`));
    }
    bloco.replaceChildren(...linhas);
  }

  let buscaId = 0;
  $('form-cep').addEventListener('submit', async e => {
    e.preventDefault();
    const cep = soDigitos(campo.value);
    if (cep.length !== 8) { erroCep('Digite um CEP com 8 dígitos.'); return; }
    erroCep('');
    const id = ++buscaId;
    const botao = $('buscar-cep');
    botao.disabled = true; botao.textContent = 'Buscando…';
    const r = await consultarCep(cep);
    if (id !== buscaId) return;   // outra busca ou saída da conta enquanto esperava
    botao.disabled = false; botao.textContent = 'Buscar CEP';
    if (soDigitos(campo.value) !== cep) return;   // o CEP foi editado durante a busca
    cancelarCotacao();   // cotação em andamento era de outro endereço
    if (r.tipo === 'ok') {
      endereco = { cep, ...r.endereco };
      if (frete && frete.cep === cep) frete = { ...frete, endereco: copiaEndereco(r.endereco) };
      desenharEndereco();
      calcularFrete();   // sem botão "Calcular frete": as opções aparecem logo depois do CEP
    } else {
      if (!(frete && frete.cep === cep)) { endereco = null; invalidar(''); desenharEndereco(); }   // mesmo CEP do frete: mantém o endereço na tela
      erroCep(r.tipo === 'naoencontrado' ? 'CEP não encontrado. Confira os números.' : 'Não foi possível consultar o CEP agora. Tente de novo.');
    }
  });

  // Mudou algo que muda o preço/prazo (CEP ou itens): o frete e as opções deixam de valer até cotar de novo.
  let cotacaoId = 0;
  // Descarta qualquer cotação em andamento (a resposta, quando chegar, é ignorada).
  function cancelarCotacao() {
    if (cotando) { cotando = false; aviso(''); }
    cotacaoId++;
  }
  let cotando = false;
  function invalidar(msg) {
    const tinha = !!frete || opcoes.length > 0;
    cancelarCotacao();
    frete = null; opcoes = [];
    gravarFrete(null);
    desenharOpcoes();
    desenharResumo();
    if (tinha) { erroFrete(''); aviso(msg); }
  }

  campo.addEventListener('input', () => {
    const d = soDigitos(campo.value).slice(0, 8);
    const m = mascaraCep(d);
    if (campo.value !== m) campo.value = m;
    erroCep('');
    cancelarCotacao();   // mesmo sem frete ainda: uma cotação em andamento seria de outro CEP
    if (frete && d !== frete.cep) invalidar('CEP mudou: clique em Buscar CEP para ver o frete.');
  });

  // ---------- número, complemento e observações ----------
  const valorNumero = () => semNumero.checked ? '' : numero.value.trim();
  function contador() { $('obs-contador').textContent = `${obs.value.length}/300`; }

  // Número, complemento e observações não mudam o preço (a cotação usa só o CEP): só atualizam o que está guardado.
  function guardarCampos() {
    if (frete) { frete = { ...frete, ...camposAtuais(), observacoes: obs.value.trim() }; gravarFrete(frete); }
  }
  numero.addEventListener('input', () => { erroNumero(''); guardarCampos(); });
  complemento.addEventListener('input', guardarCampos);
  semNumero.addEventListener('change', () => {
    numero.disabled = semNumero.checked;
    if (semNumero.checked) numero.value = '';
    erroNumero('');
    guardarCampos();
  });
  obs.addEventListener('input', () => { contador(); guardarCampos(); });
  seguro.addEventListener('change', () => {
    if (!frete) return;
    frete = { ...frete, seguro: seguro.checked };
    gravarFrete(frete);
    desenharResumo();
  });

  // ---------- opções de frete ----------
  function desenharOpcoes() {
    const caixa = $('frete-opcoes');
    caixa.hidden = !opcoes.length;
    caixa.querySelectorAll('label').forEach(l => l.remove());
    opcoes.forEach((o, i) => {
      const r = document.createElement('input');
      r.type = 'radio'; r.name = 'frete-opcao'; r.value = String(i);
      r.checked = !!frete && frete.opcao.id === o.id;
      r.addEventListener('change', () => { if (r.checked) escolher(o); });
      const txt = el('span', 'frete-op-txt');
      txt.append(el('strong', '', nomeEnvio(o)), el('span', 'frete-op-prazo', prazoTexto(o)));
      const l = el('label', 'frete-op');
      l.append(r, txt, el('span', 'frete-op-preco', brl(o.preco)));
      caixa.append(l);
    });
  }

  const camposAtuais = () => ({ cep: endereco.cep, numero: valorNumero(), semNumero: semNumero.checked, complemento: complemento.value.trim() });
  function montarFrete(o, assin) {
    const c = camposAtuais();
    return { cep: c.cep, endereco: copiaEndereco(endereco), numero: c.numero, semNumero: c.semNumero, complemento: c.complemento,
      observacoes: obs.value.trim(), seguro: seguro.checked, opcao: copiaOpcao(o), valor: o.preco, assinatura: assin };
  }
  function escolher(o) {
    frete = montarFrete(o, frete ? frete.assinatura : null);
    gravarFrete(frete);
    desenharResumo();
  }

  // Interpreta a resposta da função "frete": {tipo:'real', opcoes} | {tipo:'erro', mensagem} | {tipo:'teste'}
  async function cotar(cep) {
    let r;
    try {
      r = await buscar(URL_FRETE, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: window.PRISMA_SUPABASE.chave },
        body: JSON.stringify({ cep, itens: lista.map(i => ({ id: i.id, quantidade: i.quantidade })) }) }, 10000);
    } catch { return { tipo: 'erro', mensagem: MSG_FRETE_FORA }; }
    let d = null;
    try { d = await r.json(); } catch { /* corpo ilegível */ }
    const msg = d && typeof d.mensagem === 'string' && d.mensagem ? d.mensagem.slice(0, 200) : '';
    if (r.status === 400) return { tipo: 'erro', mensagem: msg || 'Confira o CEP e tente de novo.' };
    if (r.status === 502 && d && d.erro === 'sem_opcoes') return { tipo: 'erro', mensagem: msg || 'Não encontramos opção de entrega para este CEP.' };
    if (r.status === 503 && d && d.erro === 'frete_teste') return { tipo: 'teste' };   // só sem token do Melhor Envio
    if (!r.ok || !d || !Array.isArray(d.opcoes)) return { tipo: 'erro', mensagem: MSG_FRETE_FORA };   // 503 / 502 / resposta inesperada
    const validas = d.opcoes.map(o => o && typeof o === 'object' && (typeof o.id === 'string' || typeof o.id === 'number') ? { id: String(o.id), nome: o.nome, empresa: typeof o.empresa === 'string' ? o.empresa : '', preco: o.preco,
      prazoMin: Number.isInteger(o.prazoMin) && Number.isInteger(o.prazoMax) ? o.prazoMin : null, prazoMax: Number.isInteger(o.prazoMin) && Number.isInteger(o.prazoMax) ? o.prazoMax : null, teste: false } : null)
      .filter(o => opcaoValida(o)).sort((a, b) => a.preco - b.preco).slice(0, 5);
    return validas.length ? { tipo: 'real', opcoes: validas } : { tipo: 'erro', mensagem: MSG_FRETE_FORA };
  }

  // Enter num campo do endereço não envia nada (o frete já foi cotado pelo CEP).
  $('form-endereco').addEventListener('submit', e => e.preventDefault());

  // Cota o frete do endereço buscado e mostra as opções (mantém a opção escolhida, se ela continuar na lista).
  async function calcularFrete() {
    if (!endereco || !lista.length) return;
    const id = ++cotacaoId, cep = endereco.cep, sig = assinatura();
    erroFrete(''); aviso('Calculando o frete…'); cotando = true;
    const r = await cotar(cep);
    if (id !== cotacaoId) return;   // CEP, itens ou conta mudaram durante a cotação
    cotando = false; aviso('');
    if (sig !== assinatura()) { calcularFrete(); return; }
    if (r.tipo === 'erro') { invalidar(''); erroFrete(r.mensagem); return; }
    let assin = null;
    if (r.tipo === 'real') { opcoes = r.opcoes; assin = sig; }
    else { opcoes = [copiaOpcao(OPCAO_TESTE)]; aviso('Cotação real indisponível no momento — valor de teste.'); }
    const antes = frete && frete.cep === cep ? opcoes.find(o => o.id === frete.opcao.id) : null;
    frete = montarFrete(antes || opcoes[0], assin);
    gravarFrete(frete);
    desenharOpcoes();
    desenharResumo();
  }

  // Restaura os campos a partir do frete guardado (recarregou a página)
  function aplicarFrete(f) {
    campo.value = mascaraCep(f.cep);
    semNumero.checked = f.semNumero;
    seguro.checked = f.seguro;
    numero.disabled = f.semNumero;
    numero.value = f.numero;
    complemento.value = f.complemento;
    obs.value = f.observacoes;
    contador();
  }
  if (frete) aplicarFrete(frete);
  desenharEndereco();
  desenharOpcoes();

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

  // Resposta 200 da função "orcamento" coerente com o que foi enviado? (inteiros, somas, mesmos itens)
  const inteiro = (v, min) => Number.isSafeInteger(v) && v >= min;
  function orcamentoValido(d, enviados, comSeguro) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.itens) || d.itens.length !== enviados.length) return false;
    const ok = d.itens.every(i => i && typeof i === 'object' && texto(i.nome, 1, 120) && inteiro(i.preco_centavos, 1)
      && enviados.some(e => e.id === i.id && e.quantidade === i.quantidade) && i.total_centavos === i.preco_centavos * i.quantidade);
    const f = d.frete;
    if (!ok || !f || typeof f !== 'object' || !inteiro(f.preco_centavos, 0) || typeof f.frete_alterado !== 'boolean') return false;
    if (!opcaoValida({ ...f, preco: f.preco_centavos / 100 })) return false;
    if (d.seguro_centavos !== (comSeguro ? seguroDoFrete(f.preco_centavos) : 0)) return false;
    const sub = d.itens.reduce((t, i) => t + i.total_centavos, 0);
    return d.subtotal_centavos === sub && d.total_centavos === sub + f.preco_centavos + d.seguro_centavos && texto(d.calculado_em, 1, 40);
  }

  // Pede o orçamento ao servidor. Devolve {status, d} ou null (rede / tempo esgotado).
  async function orcar(sessao, itens) {
    try {
      const r = await buscar(URL_ORCAMENTO, { method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: window.PRISMA_SUPABASE.chave, Authorization: 'Bearer ' + sessao.access_token },
        body: JSON.stringify({ cep: frete.cep, opcao: { id: frete.opcao.id, preco_centavos: emCentavos(frete.valor) },
          itens: itens.map(i => ({ id: i.id, quantidade: i.quantidade })), seguro: frete.seguro }) }, 10000);
      let d = null;
      try { d = await r.json(); } catch { /* corpo ilegível */ }
      return { status: r.status, d };
    } catch { return null; }
  }

  const pagar = $('ir-pagamento');
  pagar.addEventListener('click', async () => {
    if (pagar.disabled || !frete) return;
    const n = valorNumero();
    if (!semNumero.checked && !n) { erroNumero('Informe o número ou marque Sem número.'); numero.focus(); return; }
    if (!semNumero.checked && !RE_NUMERO.test(n)) { erroNumero('Use só letras, números, hífen e barra (até 10 caracteres).'); numero.focus(); return; }
    pagar.disabled = true;
    try {
      const { data } = await window.sb.auth.getSession();
      if (!data || !data.session) { location.assign('login.html?volta=carrinho.html'); return; }

      const itens = await CARRINHO.itens();
      if (!itens.length) { await carregar(); return; }
      const enviado = frete;
      const r = await orcar(data.session, itens);
      if (frete !== enviado) { pagar.disabled = !frete || !lista.length; return; }   // frete mudou/saiu da conta durante a chamada: resposta não vale
      const erro = r && r.d && typeof r.d.erro === 'string' ? r.d.erro : '';
      if (r && r.status === 401) { location.assign('login.html?volta=carrinho.html'); return; }
      if (r && r.status === 409 && erro === 'itens_mudaram') {
        window.toast('Seu carrinho mudou. Confira os itens e tente de novo.', 'info');
        await carregar();
      } else if (r && r.status === 409 && erro === 'frete_mudou') {
        invalidar('');
        window.toast('O frete mudou. Confira as opções e o total.', 'info');
        calcularFrete();
      } else if (r && r.status === 409 && erro === 'produto_indisponivel') {
        const nomes = (Array.isArray(r.d.produtos) ? r.d.produtos : []).map(id => CAT.produto(id)).filter(Boolean).map(p => p.nome);
        window.toast(nomes.length ? `${nomes.join(', ')} não está mais disponível. Remova do carrinho para continuar.`
          : 'Algum produto do carrinho não está mais disponível. Remova-o para continuar.', 'erro');
      } else if (!r || r.status !== 200 || !orcamentoValido(r.d, itens, enviado.seguro)) {
        window.toast(MSG_ORCAMENTO, 'erro');
      } else if (r.d.frete.frete_alterado) {
        // mesma opção, preço novo: mostra o total certo e espera a pessoa confirmar com outro clique
        const o = { ...copiaOpcao(frete.opcao), preco: r.d.frete.preco_centavos / 100 };
        opcoes = opcoes.map(x => x.id === o.id ? o : x);
        frete = { ...frete, opcao: o, valor: o.preco };
        gravarFrete(frete);
        desenharOpcoes(); desenharResumo();
        aviso(`O valor do frete mudou para ${brl(o.preco)}. Confira o total e clique de novo em Ir para o pagamento.`);
      } else {
        const d = r.d, f = d.frete;
        const opcao = { id: f.id, nome: f.nome, empresa: f.empresa, preco_centavos: f.preco_centavos, prazoMin: f.prazoMin, prazoMax: f.prazoMax, teste: f.teste };
        const codigo = novoCodigo();
        const pedido = { versao: 2, codigo, itens: d.itens.map(i => ({ id: i.id, nome: i.nome, preco_centavos: i.preco_centavos, quantidade: i.quantidade })),
          cep: frete.cep, endereco: frete.endereco, numero: frete.numero, semNumero: frete.semNumero, complemento: frete.complemento,
          observacoes: frete.observacoes, opcao, prazo: prazoTexto(opcao), seguro: frete.seguro,
          subtotal_centavos: d.subtotal_centavos, frete_centavos: f.preco_centavos, seguro_centavos: d.seguro_centavos, total_centavos: d.total_centavos,
          calculado_em: d.calculado_em, criado: new Date().toISOString() };
        sessionStorage.setItem('prisma-pedido-' + codigo, JSON.stringify(pedido));
        location.assign('pagamento.html?pedido=' + codigo);
        return;   // o botão fica desabilitado até a página trocar
      }
    } catch {
      window.toast('Não foi possível seguir para o pagamento agora. Tente de novo.', 'erro');
    }
    pagar.disabled = !frete || !lista.length;
  });

  // Saiu da conta: CEP, endereço, campos e frete somem da tela (js/carrinho.js já apagou o que estava na aba).
  function limparFrete() {
    buscaId++;
    frete = null; endereco = null; opcoes = [];
    campo.value = ''; numero.value = ''; numero.disabled = false; semNumero.checked = false; seguro.checked = false; complemento.value = ''; obs.value = '';
    for (const [c, id] of [[campo, 'cep-erro'], [numero, 'numero-erro']]) alvoErro(c, id, '');
    erroFrete(''); aviso(''); contador();
    $('buscar-cep').disabled = false; $('buscar-cep').textContent = 'Buscar CEP';
    cancelarCotacao();
    desenharEndereco(); desenharOpcoes(); desenharResumo();
  }

  // Mudança que não veio desta tela (soma ao entrar, outra aba): redesenha se o total mudou.
  // Ao entrar ou sair da conta redesenha sempre (o carrinho passa a ser outro).
  // Durante uma ação da própria tela (+/−/remover) ela mesma redesenha ao terminar.
  document.addEventListener('prisma:carrinho', e => {
    if (!e.detail) return;
    if (e.detail.motivo === 'sair') limparFrete();
    if (ocupado) return;
    if (e.detail.motivo || e.detail.total !== totalItens()) carregar();
  });
  addEventListener('storage', e => { if (!ocupado && (e.key === 'prisma-carrinho' || e.key === null)) carregar(); });

  $('carrinho-tentar').addEventListener('click', () => { estado('carregando'); carregar(); });

  $('wa-nav').href = CAT.wa('Olá, PRISMA! Vim pelo site e gostaria de falar com vocês.');
  carregar();
})();
