/* =====================================================================
   PRISMA — Pagamento (pagamento.html)
   Lê o pedido guardado por carrinho-pagina.js em sessionStorage['prisma-pedido-<código>'],
   mostra o resumo e deixa escolher Pix ou cartão. Ao pagar, chama a Edge Function
   "criar-pagamento", que RECALCULA tudo no servidor (o valor aqui é só para mostrar) e devolve
   o link do Mercado Pago. Pede CPF e telefone (etiqueta de envio), validados aqui e no servidor. O pedido só vira "pago" pelo webhook; pedido.html mostra o resultado.
   O snapshot (versao 2) traz os valores em CENTAVOS inteiros devolvidos pela função
   "orcamento" do servidor, além de endereço, número, complemento, observações, opção de
   frete, prazo e seguro (opcional, 10% do frete). Tudo é validado antes de mostrar (inteiros, itens somam o subtotal,
   total = subtotal + frete + seguro); snapshots antigos (sem versao 2, em reais) são "não encontrado".
   Só o código validado (PRISMA- + 6 de A-Z0-9) vem da URL; todo o resto
   entra por textContent. Precisa ser carregado ANTES de main.js.
   ===================================================================== */
(function () {
  const CAT = window.PRISMA_CATALOGO;
  const $ = id => document.getElementById(id);
  const brlC = c => CAT.formatarPreco(c / 100);   // centavos → "R$ 0,00"
  const URL_PAGAR = `${window.PRISMA_SUPABASE.url}/functions/v1/criar-pagamento`;
  const DESCONTO_PIX = 5;   // % sobre os produtos; mesmo valor da função (só para mostrar)
  const MSG_FALHA = 'Não foi possível iniciar o pagamento agora. Tente de novo em instantes.';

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
      if (!inteiro(p.subtotal_centavos, 1) || !inteiro(p.frete_centavos, 0) || typeof p.seguro !== 'boolean') return null;
      if (p.seguro_centavos !== (p.seguro ? Math.round(p.frete_centavos * 10 / 100) : 0)) return null;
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
    opcional('pag-seguro', p.seguro ? brlC(p.seguro_centavos) : '');
    $('pag-total').lastElementChild.textContent = brlC(p.total_centavos);
    const e = p.endereco, n = p.semNumero ? 'S/N' : p.numero;
    const partes = [e.logradouro ? `${e.logradouro}, ${n}` : `nº ${n}`, e.bairro, `${e.cidade}/${e.uf}`, `CEP ${p.cep.slice(0, 5)}-${p.cep.slice(5)}`].filter(Boolean);
    $('pag-entrega-endereco').textContent = partes.join(' — ');
    opcional('pag-entrega-complemento', p.complemento);
    const o = p.opcao;   // não repete a empresa quando o nome do serviço já começa com ela ("Loggi Loggi")
    $('pag-entrega-metodo').lastElementChild.textContent = o.nome.toLowerCase().startsWith(o.empresa.toLowerCase()) ? o.nome : `${o.empresa} ${o.nome}`.trim();
    $('pag-entrega-prazo').lastElementChild.textContent = p.prazo;
    opcional('pag-entrega-obs', p.observacoes);
    atual = p; totais();
    mostrar('ok');
  }

  // ---------- escolha do método e pagamento ----------
  let atual = null;
  const descontoPix = p => Math.round(p.subtotal_centavos * DESCONTO_PIX / 100);
  const metodo = () => document.querySelector('input[name="metodo"]:checked').value;
  function totais() {
    const d = descontoPix(atual), pix = metodo() === 'pix';
    $('pag-desconto').hidden = !pix;
    $('pag-desconto').lastElementChild.textContent = '− ' + brlC(d);
    $('pag-total').lastElementChild.textContent = brlC(atual.total_centavos - (pix ? d : 0));
    $('pag-total-pix').textContent = 'Total ' + brlC(atual.total_centavos - d);
    $('pag-total-cartao').textContent = 'Total ' + brlC(atual.total_centavos);
  }
  document.querySelectorAll('input[name="metodo"]').forEach(r => r.addEventListener('change', () => atual && totais()));

  // ---------- CPF e telefone (etiqueta de envio): mesmas regras do servidor ----------
  const digitos = v => v.replace(/\D/g, '');
  function cpfValido(c) {
    if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
    const dv = n => { let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i); return (s * 10) % 11 % 10; };
    return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
  }
  const telefoneValido = t => /^[1-9][1-9](?:[2-8]\d{7}|9\d{8})$/.test(t);
  function erroCampo(id, msg) {
    $(id).setAttribute('aria-invalid', msg ? 'true' : 'false');
    $(id + '-erro').textContent = msg;
  }
  ['cpf', 'telefone'].forEach(id => $(id).addEventListener('input', () => erroCampo(id, '')));
  // Devolve {cpf, telefone} só com dígitos, ou null (e mostra o erro no campo).
  function lerContato() {
    const cpf = digitos($('cpf').value), telefone = digitos($('telefone').value);
    const eCpf = cpfValido(cpf) ? '' : (cpf ? 'CPF inválido. Confira os números.' : 'Informe o CPF.');
    const eTel = telefoneValido(telefone) ? '' : (telefone ? 'Telefone inválido. Use DDD + número.' : 'Informe o telefone com DDD.');
    erroCampo('cpf', eCpf); erroCampo('telefone', eTel);
    if (eCpf || eTel) { $(eCpf ? 'cpf' : 'telefone').focus(); return null; }
    return { cpf, telefone };
  }

  // Só aceita levar a pessoa a um endereço https do Mercado Pago.
  const linkValido = u => { try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)mercadopago\.com(\.br)?$/.test(x.hostname); } catch { return false; } };

  $('pag-form').addEventListener('submit', async e => {
    e.preventDefault();
    const botao = $('pag-pagar'), erro = $('pag-erro');
    if (!atual || botao.disabled) return;
    const contato = lerContato();
    if (!contato) return;
    botao.disabled = true; erro.textContent = '';
    try {
      const { data } = await window.sb.auth.getSession();
      if (!data || !data.session) { location.assign('login.html?volta=carrinho.html'); return; }
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
      let r;
      try {
        r = await fetch(URL_PAGAR, { method: 'POST', signal: ctl.signal,
          headers: { 'Content-Type': 'application/json', apikey: window.PRISMA_SUPABASE.chave, Authorization: 'Bearer ' + data.session.access_token },
          body: JSON.stringify({ cep: atual.cep, opcao: { id: atual.opcao.id, preco_centavos: atual.opcao.preco_centavos },
            itens: atual.itens.map(i => ({ id: i.id, quantidade: i.quantidade })), seguro: atual.seguro, metodo: metodo(),
            entrega: { ...atual.endereco, numero: atual.numero, semNumero: atual.semNumero, complemento: atual.complemento, observacoes: atual.observacoes }, contato }) });
      } finally { clearTimeout(t); }
      let d = null;
      try { d = await r.json(); } catch { /* corpo ilegível */ }
      if (r.status === 401) { location.assign('login.html?volta=carrinho.html'); return; }
      if (r.status === 409) { erro.textContent = 'Seu carrinho ou o frete mudou. Volte ao carrinho, confira e tente de novo.'; }
      else if (r.status === 200 && d && /^[0-9a-f-]{36}$/.test(d.pedido) && linkValido(d.checkout_url)) { location.assign(d.checkout_url); return; }
      else erro.textContent = MSG_FALHA;
    } catch { erro.textContent = MSG_FALHA; }
    botao.disabled = false;
  });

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
