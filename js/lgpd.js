/* =====================================================================
   PRISMA — LGPD: bloco legal no rodapé, dados da loja e aviso de cookies
   Carregado em TODAS as páginas (com "defer"), depois de js/loja.js e antes de js/main.js.
   1. Injeta no primeiro <footer> os links legais e os "Dados da loja".
   2. Preenche, nas páginas legais, os trechos marcados com data-loja="campo",
      data-loja-dados (lista de dados) e data-loja-contato (como falar com a loja).
   3. Mostra o aviso de cookies (informativo, não bloqueia nada) até a pessoa clicar em "Entendi".
   Os links são relativos a <body data-raiz="..."> (a 404.html usa /Prisma_Site/).
   Tudo entra com createElement/textContent: nenhum dado vira HTML. O e-mail só
   aparece se PRISMA_LOJA.email estiver preenchido; o link mailto: é montado aqui.
   ===================================================================== */
(function () {
  const L = window.PRISMA_LOJA;
  if (!L) return;
  const raiz = document.body.dataset.raiz || '';
  const CHAVE_AVISO = 'prisma-aviso-cookies';
  const RE_EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;
  const email = typeof L.email === 'string' && RE_EMAIL.test(L.email.trim()) ? L.email.trim() : '';
  const e = L.endereco;

  function el(tag, classe, texto) {
    const n = document.createElement(tag);
    if (classe) n.className = classe;
    if (texto !== undefined) n.textContent = texto;
    return n;
  }
  function link(texto, href, externo) {
    const a = el('a', '', texto);
    a.href = href;
    if (externo) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  }
  const linkWhats = () => link(L.whatsapp.exibicao, 'https://wa.me/' + L.whatsapp.numero, true);
  const linkEmail = () => link(email, 'mailto:' + email);
  const enderecoTexto = () => `${e.logradouro}, nº ${e.numero}, ${e.complemento} — ${e.bairro}, ${e.cidade}/${e.uf} — CEP ${e.cep}`;
  const dataBR = iso => iso.split('-').reverse().join('/');
  const prazoTexto = () => `${L.prazoEntregaExemplo} (exemplo)`;

  // Lista "Dados da loja": [rótulo, texto ou elemento]
  function linhasDados(comPrazo = true) {
    const linhas = [
      ['Loja', L.razaoSocial || L.nome],
      ['CNPJ', L.cnpj]
    ];
    if (email) linhas.push(['E-mail', linkEmail()]);
    linhas.push(['WhatsApp', linkWhats()], ['Endereço', enderecoTexto()]);
    if (comPrazo) linhas.push(['Prazo de entrega', prazoTexto()]);
    return linhas;
  }
  function listaDados(comPrazo = true) {
    const dl = el('dl', 'legal-dados');
    for (const [rotulo, valor] of linhasDados(comPrazo)) {
      const linha = el('div', 'legal-dado');
      linha.append(el('dt', '', rotulo + ':'), el('dd'));
      linha.lastChild.append(valor);
      dl.append(linha);
    }
    return dl;
  }

  // ---------- 1. rodapé ----------
  function montarRodape() {
    const footer = document.querySelector('footer');
    if (!footer || footer.querySelector('.legal-rodape')) return;
    const bloco = el('div', 'legal-rodape');
    const nav = el('nav');
    nav.setAttribute('aria-label', 'Informações legais');
    const ul = el('ul', 'legal-links');
    for (const [texto, href] of [['Trocas e entregas', 'trocas-e-entregas.html'], ['Política de privacidade', 'privacidade.html'], ['Aviso de cookies', 'privacidade.html#cookies']]) {
      const li = el('li');
      li.append(link(texto, raiz + href));
      ul.append(li);
    }
    nav.append(ul);
    // O prazo de entrega NÃO fica no rodapé: aparece no carrinho (junto do frete) e em Trocas e entregas.
    const dados = el('div', 'legal-loja');
    dados.append(el('p', 'legal-titulo', 'Dados da loja'), listaDados(false));
    bloco.append(nav, dados);
    const copy = footer.querySelector('.copy');
    if (copy) copy.before(bloco); else footer.append(bloco);
  }

  // ---------- 2. páginas legais ----------
  function preencherPagina() {
    const campos = {
      nome: () => L.nome, razao: () => L.razaoSocial, cnpj: () => L.cnpj, endereco: enderecoTexto, cep: () => e.cep, cidade: () => `${e.cidade}/${e.uf}`, whatsapp: () => L.whatsapp.exibicao,
      prazo: () => L.prazoEntregaExemplo, arrependimento: () => String(L.arrependimentoDias), atualizado: () => dataBR(L.atualizadoEm)
    };
    document.querySelectorAll('[data-loja]').forEach(n => { const f = campos[n.dataset.loja]; if (f) n.textContent = f(); });
    document.querySelectorAll('[data-loja-dados]').forEach(n => n.replaceChildren(listaDados(n.dataset.lojaDados !== 'sem-prazo')));
    document.querySelectorAll('[data-loja-contato]').forEach(n => {
      n.replaceChildren('WhatsApp: ', linkWhats());
      if (email) n.append(' · E-mail: ', linkEmail());
    });
  }

  // ---------- 3. aviso de cookies ----------
  function jaVisto() {
    try { return localStorage.getItem(CHAVE_AVISO) === '1'; } catch { return false; }
  }
  function montarAviso() {
    if (jaVisto() || document.querySelector('.aviso-cookies')) return;
    const aviso = el('div', 'aviso-cookies');
    aviso.setAttribute('role', 'region');
    aviso.setAttribute('aria-label', 'Aviso de cookies');
    const texto = el('p', 'aviso-cookies-texto', 'Usamos apenas armazenamento essencial (login, carrinho e segurança do CAPTCHA). Não usamos cookies de publicidade nem de rastreio.');
    const acoes = el('div', 'aviso-cookies-acoes');
    const mais = link('Saiba mais', raiz + 'privacidade.html#cookies');
    mais.className = 'aviso-cookies-mais';
    const ok = el('button', 'btn btn-primary aviso-cookies-ok', 'Entendi');
    ok.type = 'button';
    acoes.append(mais, ok);
    aviso.append(texto, acoes);
    document.body.prepend(aviso);   // primeiro no DOM: quem usa teclado chega nele primeiro (a posição visual é a base da tela)

    // reserva espaço no fim da página para o aviso não cobrir botões nem o rodapé
    const reservar = () => document.documentElement.style.setProperty('--aviso-h', Math.ceil(aviso.getBoundingClientRect().height + (parseFloat(getComputedStyle(aviso).bottom) || 0)) + 'px');
    document.body.classList.add('com-aviso-cookies');
    reservar();
    addEventListener('resize', reservar);
    ok.addEventListener('click', () => {
      try { localStorage.setItem(CHAVE_AVISO, '1'); } catch { /* sem armazenamento: some só nesta visita */ }
      removeEventListener('resize', reservar);
      aviso.remove();
      document.body.classList.remove('com-aviso-cookies');
      document.documentElement.style.removeProperty('--aviso-h');
    });
  }

  montarRodape();
  preencherPagina();
  montarAviso();
})();
