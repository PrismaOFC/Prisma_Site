/* =====================================================================
   PRISMA — Catálogo único do site (window.PRISMA_CATALOGO)
   Fonte de verdade de categorias e produtos, usada pelo carrinho,
   pela página de categoria e pela página de produto.
   Para editar produtos, mexa só aqui.
   - id: nome em minúsculas, sem acento, espaços → "-" (vai na URL e no carrinho;
     não mude o id de um produto que já existe, senão ele some dos carrinhos).
   - titulo da categoria aceita HTML fixo (o <span class="grad">); todo o resto
     é montado na página como texto.
   - fotos: caminhos em assets/; lista vazia mostra "Foto em breve".
   ===================================================================== */
(function () {
  const categorias = {
    utilidades: {
      tag: 'Utilidades', titulo: 'Utilidades para a sua <span class="grad">rotina.</span>',
      desc: 'Suportes e acessórios práticos que deixam o dia a dia mais simples.'
    },
    organizacao: {
      tag: 'Organização', titulo: 'Tudo no lugar, <span class="grad">com estilo.</span>',
      desc: 'Organizadores modulares para mesa, escritório e casa.'
    },
    decoracao: {
      tag: 'Decoração', titulo: 'Objetos que <span class="grad">transformam ambientes.</span>',
      desc: 'Peças geométricas que brincam com luz, forma e cor.'
    },
    setup: {
      tag: 'Setup', titulo: 'Seu setup, <span class="grad">no próximo nível.</span>',
      desc: 'Acessórios para gamers, criadores e home office.'
    }
  };

  // [id, categoria, nome, desc, fotos]. descricao (texto longo) por enquanto = desc.
  const lista = [
    ['suporte-para-celular', 'utilidades', 'Suporte para Celular', 'Ângulo ideal para chamadas, vídeos e home office.', ['assets/suporte-celular.jpg']],
    ['suporte-para-tablet', 'utilidades', 'Suporte para Tablet', 'Base estável para leitura, receitas e estudos.', []],
    ['porta-chaves-de-parede', 'utilidades', 'Porta-chaves de Parede', 'Chaves sempre no lugar, com visual limpo.', []],
    ['gancho-multiuso', 'utilidades', 'Gancho Multiuso', 'Para bolsas, fones e cabos — fixação simples.', []],
    ['organizador-hexagonal', 'organizacao', 'Organizador Hexagonal', 'Canetas, clipes e planta no mesmo módulo.', ['assets/porta-canetas.jpg']],
    ['porta-cartoes', 'organizacao', 'Porta-cartões', 'Cartões de visita sempre à mão.', []],
    ['organizador-de-cabos', 'organizacao', 'Organizador de Cabos', 'Fim da bagunça de fios na mesa.', []],
    ['caixa-modular', 'organizacao', 'Caixa Modular', 'Encaixe quantas quiser e monte seu sistema.', []],
    ['vaso-geometrico', 'decoracao', 'Vaso Geométrico', 'Facetas que brincam com a luz do ambiente.', ['assets/vaso.jpg']],
    ['luminaria-facetada', 'decoracao', 'Luminária Facetada', 'Luz suave projetada em padrões geométricos.', []],
    ['porta-velas', 'decoracao', 'Porta-velas', 'Clima aconchegante com toque moderno.', []],
    ['escultura-low-poly', 'decoracao', 'Escultura Low-poly', 'Arte em 3D para estante e mesa.', []],
    ['suporte-para-headset', 'setup', 'Suporte para Headset', 'Base firme e visual limpo para o seu setup.', ['assets/suporte-headset.jpg']],
    ['suporte-para-controle', 'setup', 'Suporte para Controle', 'Controles organizados e à vista.', []],
    ['apoio-para-notebook', 'setup', 'Apoio para Notebook', 'Altura ideal e melhor ventilação.', []],
    ['suporte-para-microfone', 'setup', 'Suporte para Microfone', 'Microfone estável e bem posicionado.', []]
  ];
  const produtos = lista.map(([id, categoria, nome, desc, fotos]) =>
    Object.freeze({ id, categoria, nome, desc, descricao: desc, preco: 100, fotos: Object.freeze(fotos) }));

  // Busca por id com Map: ids vindos da URL ou do navegador ("__proto__", "toString"...) não acham nada.
  const porId = new Map(produtos.map(p => [p.id, p]));
  const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

  window.PRISMA_CATALOGO = Object.freeze({
    categorias,
    produtos,
    produto: id => porId.get(id) || null,
    daCategoria: chave => produtos.filter(p => p.categoria === chave),
    formatarPreco: valor => moeda.format(valor),
    // Link do WhatsApp com a mensagem já escrita (o número fica só aqui).
    wa: texto => 'https://wa.me/5511967429055?text=' + encodeURIComponent(texto)
  });
})();
