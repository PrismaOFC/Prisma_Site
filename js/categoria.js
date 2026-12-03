/* =====================================================================
   PRISMA — Página de categoria (categoria.html)
   Lê a categoria da URL (ex.: categoria.html?c=setup), preenche título,
   descrição e a grade de modelos, e monta os links de WhatsApp.
   Os cards de Destaques em index.html apontam para cá.
   Precisa ser carregado ANTES de js/main.js (ver comentário lá).
   ===================================================================== */

/* ---------- DADOS DAS CATEGORIAS --------------------------------------
   Para editar modelos, mexa só aqui.
   - A chave (utilidades, organizacao...) é o valor de ?c= na URL.
   - titulo aceita HTML (o <span class="grad"> deixa o trecho em gradiente).
   - img: caminho da foto em assets/, ou null para mostrar "Foto em breve". */
const CATEGORIAS = {
  utilidades: {
    tag: 'Utilidades', titulo: 'Utilidades para a sua <span class="grad">rotina.</span>',
    desc: 'Suportes e acessórios práticos que deixam o dia a dia mais simples.',
    modelos: [
      {nome: 'Suporte para Celular', desc: 'Ângulo ideal para chamadas, vídeos e home office.', img: 'assets/suporte-celular.jpg'},
      {nome: 'Suporte para Tablet', desc: 'Base estável para leitura, receitas e estudos.', img: null},
      {nome: 'Porta-chaves de Parede', desc: 'Chaves sempre no lugar, com visual limpo.', img: null},
      {nome: 'Gancho Multiuso', desc: 'Para bolsas, fones e cabos — fixação simples.', img: null}
    ]
  },
  organizacao: {
    tag: 'Organização', titulo: 'Tudo no lugar, <span class="grad">com estilo.</span>',
    desc: 'Organizadores modulares para mesa, escritório e casa.',
    modelos: [
      {nome: 'Organizador Hexagonal', desc: 'Canetas, clipes e planta no mesmo módulo.', img: 'assets/porta-canetas.jpg'},
      {nome: 'Porta-cartões', desc: 'Cartões de visita sempre à mão.', img: null},
      {nome: 'Organizador de Cabos', desc: 'Fim da bagunça de fios na mesa.', img: null},
      {nome: 'Caixa Modular', desc: 'Encaixe quantas quiser e monte seu sistema.', img: null}
    ]
  },
  decoracao: {
    tag: 'Decoração', titulo: 'Objetos que <span class="grad">transformam ambientes.</span>',
    desc: 'Peças geométricas que brincam com luz, forma e cor.',
    modelos: [
      {nome: 'Vaso Geométrico', desc: 'Facetas que brincam com a luz do ambiente.', img: 'assets/vaso.jpg'},
      {nome: 'Luminária Facetada', desc: 'Luz suave projetada em padrões geométricos.', img: null},
      {nome: 'Porta-velas', desc: 'Clima aconchegante com toque moderno.', img: null},
      {nome: 'Escultura Low-poly', desc: 'Arte em 3D para estante e mesa.', img: null}
    ]
  },
  setup: {
    tag: 'Setup', titulo: 'Seu setup, <span class="grad">no próximo nível.</span>',
    desc: 'Acessórios para gamers, criadores e home office.',
    modelos: [
      {nome: 'Suporte para Headset', desc: 'Base firme e visual limpo para o seu setup.', img: 'assets/suporte-headset.jpg'},
      {nome: 'Suporte para Controle', desc: 'Controles organizados e à vista.', img: null},
      {nome: 'Apoio para Notebook', desc: 'Altura ideal e melhor ventilação.', img: null},
      {nome: 'Suporte para Microfone', desc: 'Microfone estável e bem posicionado.', img: null}
    ]
  }
};

/* ---------- WHATSAPP --------------------------------------------------
   Monta o link do WhatsApp com a mensagem já escrita.
   O número fica só aqui; para trocar, altere "phone=". */
const wa = txt => 'https://web.whatsapp.com/send?phone=5511967429055&text=' + encodeURIComponent(txt);

/* ---------- MONTAGEM DA PÁGINA ----------------------------------------
   Pega ?c= da URL. Só aceita chaves que existem em CATEGORIAS;
   qualquer outro valor volta para os Destaques da página inicial. */
const chave = new URLSearchParams(location.search).get('c');
const cat = Object.hasOwn(CATEGORIAS, chave) ? CATEGORIAS[chave] : null;

if (!cat) {
  location.replace('index.html#produtos');
} else {
  // Título da aba e cabeçalho da página
  document.title = 'PRISMA — ' + cat.tag;
  document.getElementById('cat-tag').textContent = cat.tag;
  document.getElementById('cat-titulo').innerHTML = cat.titulo;
  document.getElementById('cat-desc').textContent = cat.desc;

  // Botões de WhatsApp do menu e do bloco final
  document.getElementById('wa-nav').href = wa('Olá, PRISMA! Vim pelo site e gostaria de falar com vocês.');
  document.getElementById('wa-cta').href = wa(`Olá, PRISMA! Vi a categoria ${cat.tag} no site e gostaria de um orçamento.`);

  // Um card .prod por modelo (mesmo visual e animação dos Destaques),
  // cada um com seu botão de WhatsApp citando o nome do modelo.
  document.getElementById('modelos').innerHTML = cat.modelos.map(m => `
    <article class="prod rv">
      <div class="img">${m.img ? `<img src="${m.img}" alt="${m.nome}" loading="lazy">` : '<div class="ph">Foto em breve</div>'}</div>
      <div class="info">
        <span class="tag">${cat.tag}</span><h3>${m.nome}</h3><p>${m.desc}</p>
        <a href="${wa(`Olá, PRISMA! Tenho interesse no modelo "${m.nome}" (${cat.tag}). Pode me passar mais informações?`)}" target="_blank" rel="noopener" class="btn btn-primary">Pedir pelo WhatsApp</a>
      </div>
    </article>`).join('');
}
