/* Telas de erro (erro.html e 404.html).
   Lê o código de ?codigo=503 (ou de data-codigo no <body>), procura em TEXTOS e monta a tela.
   Tudo entra com textContent: nada que vem da URL vira HTML. Código desconhecido = 404. */
(function () {
  const raiz = document.body.dataset.raiz || '';
  const VOLTAR = 'voltar';   // "Tentar de novo": volta para a página de onde a pessoa veio
  const INICIO = { rotulo: 'Voltar ao início', href: raiz + 'index.html' };
  const TENTAR = { rotulo: 'Tentar de novo', acao: VOLTAR };

  const TEXTOS = {
    400: { titulo: 'Pedido inválido', texto: 'Não conseguimos entender esse pedido. Volte e tente de novo.', botoes: [TENTAR, INICIO] },
    401: { titulo: 'Entre para continuar', texto: 'Essa área é só para quem está logado. Entre na sua conta para ver.', botoes: [{ rotulo: 'Entrar na minha conta', href: raiz + 'login.html' }, INICIO] },
    403: { titulo: 'Acesso negado', texto: 'Você não tem permissão para abrir esta página.', botoes: [INICIO] },
    404: { titulo: 'Página não encontrada', texto: 'O endereço que você abriu não existe ou foi movido. Confira se digitou certo ou volte para o início.', botoes: [INICIO, { rotulo: 'Ver produtos', href: raiz + 'index.html#produtos' }] },
    408: { titulo: 'Tempo esgotado', texto: 'A conexão demorou demais para responder. Verifique sua internet e tente de novo.', botoes: [TENTAR, INICIO] },
    410: { titulo: 'Esta página saiu do ar', texto: 'O conteúdo que você procura foi removido e não volta mais. Veja o que temos de novo.', botoes: [INICIO, { rotulo: 'Ver produtos', href: raiz + 'index.html#produtos' }] },
    429: { titulo: 'Calma, muitas tentativas', texto: 'Você fez muitos pedidos em pouco tempo. Aguarde alguns minutos e tente de novo.', botoes: [TENTAR, INICIO] },
    500: { titulo: 'Algo deu errado aqui', texto: 'Tivemos um problema do nosso lado. Já estamos de olho nisso. Tente de novo em instantes.', botoes: [TENTAR, INICIO] },
    502: { titulo: 'Falha de comunicação', texto: 'Um dos nossos serviços não respondeu como esperado. Tente de novo em instantes.', botoes: [TENTAR, INICIO] },
    503: { titulo: 'Estamos em manutenção', texto: 'O site está temporariamente fora do ar para melhorias ou por excesso de acessos. Volte em alguns minutos.', botoes: [TENTAR, INICIO] },
    504: { titulo: 'O servidor demorou demais', texto: 'O serviço levou mais tempo do que deveria para responder. Tente de novo em instantes.', botoes: [TENTAR, INICIO] },
  };

  const pedido = document.body.dataset.codigo || new URLSearchParams(location.search).get('codigo') || '';
  const codigo = /^\d{3}$/.test(pedido) && Object.hasOwn(TEXTOS, pedido) ? pedido : '404';
  const t = TEXTOS[codigo];

  document.title = `PRISMA — ${t.titulo} (${codigo})`;
  document.getElementById('codigo').textContent = codigo;
  document.getElementById('titulo').textContent = t.titulo;
  document.getElementById('texto').textContent = t.texto;

  const acoes = document.getElementById('acoes');
  acoes.textContent = '';
  t.botoes.forEach((b, i) => {
    const a = document.createElement('a');
    a.className = 'btn btn-largo ' + (i === 0 ? 'btn-primary' : 'btn-ghost');
    a.textContent = b.rotulo;
    a.href = b.href || '#';
    if (b.acao === VOLTAR) {
      a.addEventListener('click', e => {
        e.preventDefault();
        if (history.length > 1) history.back(); else location.assign(raiz + 'index.html');
      });
    }
    acoes.appendChild(a);
  });
})();
