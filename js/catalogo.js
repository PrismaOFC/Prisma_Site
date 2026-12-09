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
   - preco (reais, para mostrar) e precoCentavos (inteiro, igual ao do banco).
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

  // [id, categoria, nome, preço em CENTAVOS, desc (card), fotos, descricao (texto da página do produto)].
  // Preço: o valor cobrado é o da tabela public.produtos no Supabase (migração 0007); aqui é só o que
  // a página mostra. Os dois precisam ser iguais (tests/ui.test.js confere). Mudou o preço? Nova migração + aqui.
  const lista = [
    ['suporte-para-celular', 'utilidades', 'Suporte para Celular', 3990, 'Ângulo ideal para chamadas, vídeos e home office.', ['assets/suporte-celular.jpg'], 'Suporte impresso em 3D em PLA que deixa o celular inclinado no ângulo certo para chamadas de vídeo, séries e home office. Cores sob encomenda.'],
    ['suporte-para-tablet', 'utilidades', 'Suporte para Tablet', 5990, 'Base estável para leitura, receitas e estudos.', [], 'Base impressa em 3D em PLA para apoiar o tablet em leitura, receitas e estudos. Cores sob encomenda.'],
    ['porta-chaves-de-parede', 'utilidades', 'Porta-chaves de Parede', 3490, 'Chaves sempre no lugar, com visual limpo.', [], 'Porta-chaves de parede impresso em 3D em PLA, de visual limpo, para deixar as chaves sempre no mesmo lugar. Cores sob encomenda.'],
    ['gancho-multiuso', 'utilidades', 'Gancho Multiuso', 2990, 'Para bolsas, fones e cabos — fixação simples.', [], 'Gancho impresso em 3D em PLA para pendurar bolsas, fones e cabos. Cores sob encomenda.'],
    ['organizador-hexagonal', 'organizacao', 'Organizador Hexagonal', 4990, 'Canetas, clipes e planta no mesmo módulo.', ['assets/porta-canetas.jpg'], 'Módulo hexagonal impresso em 3D em PLA que reúne canetas, clipes e até uma plantinha na mesma peça. Cores sob encomenda.'],
    ['porta-cartoes', 'organizacao', 'Porta-cartões', 3290, 'Cartões de visita sempre à mão.', [], 'Porta-cartões impresso em 3D em PLA para manter os cartões de visita organizados e à mão. Cores sob encomenda.'],
    ['organizador-de-cabos', 'organizacao', 'Organizador de Cabos', 4490, 'Fim da bagunça de fios na mesa.', [], 'Organizador impresso em 3D em PLA para acabar com a bagunça de fios na mesa. Cores sob encomenda.'],
    ['caixa-modular', 'organizacao', 'Caixa Modular', 6990, 'Encaixe quantas quiser e monte seu sistema.', [], 'Caixas impressas em 3D em PLA que se encaixam entre si, para você montar o sistema de organização do seu jeito. Cores sob encomenda.'],
    ['vaso-geometrico', 'decoracao', 'Vaso Geométrico', 7990, 'Facetas que brincam com a luz do ambiente.', ['assets/vaso.jpg'], 'Vaso de facetas impresso em 3D em PLA, que brinca com a luz do ambiente. Cores sob encomenda.'],
    ['luminaria-facetada', 'decoracao', 'Luminária Facetada', 18990, 'Luz suave projetada em padrões geométricos.', [], 'Luminária facetada impressa em 3D em PLA, que projeta uma luz suave em padrões geométricos. Cores sob encomenda.'],
    ['porta-velas', 'decoracao', 'Porta-velas', 5490, 'Clima aconchegante com toque moderno.', [], 'Porta-velas impresso em 3D em PLA, com um toque moderno para deixar o ambiente mais aconchegante. Cores sob encomenda.'],
    ['escultura-low-poly', 'decoracao', 'Escultura Low-poly', 12990, 'Arte em 3D para estante e mesa.', [], 'Escultura low-poly impressa em 3D em PLA, uma peça de arte para estante ou mesa. Cores sob encomenda.'],
    ['suporte-para-headset', 'setup', 'Suporte para Headset', 8990, 'Base firme e visual limpo para o seu setup.', ['assets/suporte-headset.jpg'], 'Suporte impresso em 3D em PLA que mantém o headset firme e a mesa com visual limpo. Cores sob encomenda.'],
    ['suporte-para-controle', 'setup', 'Suporte para Controle', 6490, 'Controles organizados e à vista.', [], 'Suporte impresso em 3D em PLA para deixar os controles organizados e à vista. Cores sob encomenda.'],
    ['apoio-para-notebook', 'setup', 'Apoio para Notebook', 11990, 'Altura ideal e melhor ventilação.', [], 'Apoio impresso em 3D em PLA que eleva o notebook e ajuda na ventilação. Cores sob encomenda.'],
    ['suporte-para-microfone', 'setup', 'Suporte para Microfone', 9990, 'Microfone estável e bem posicionado.', [], 'Suporte impresso em 3D em PLA que mantém o microfone estável e bem posicionado. Cores sob encomenda.']
  ];
  const produtos = lista.map(([id, categoria, nome, precoCentavos, desc, fotos, descricao]) =>
    Object.freeze({ id, categoria, nome, desc, descricao, preco: precoCentavos / 100, precoCentavos, fotos: Object.freeze(fotos) }));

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
