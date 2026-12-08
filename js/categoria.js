/* =====================================================================
   PRISMA — Página de categoria (categoria.html)
   Lê a categoria da URL (ex.: categoria.html?c=setup), preenche título,
   descrição e a grade de modelos. Os dados vêm de js/catalogo.js
   (para editar produtos, mexa só lá).
   Precisa ser carregado DEPOIS de js/catalogo.js e ANTES de js/main.js.
   ===================================================================== */
const CAT = window.PRISMA_CATALOGO;

const chave = new URLSearchParams(location.search).get('c');
const cat = Object.hasOwn(CAT.categorias, chave) ? CAT.categorias[chave] : null;

// Cria um elemento com classe e texto (sempre como texto, nunca como HTML).
function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

// Um card .prod por produto: foto, nome (link para a página do produto),
// preço e dois botões (WhatsApp e carrinho).
function montarCard(p) {
  const card = el('article', 'prod rv');

  const img = el('div', 'img');
  if (p.fotos.length) {
    const foto = document.createElement('img');
    foto.src = p.fotos[0]; foto.alt = p.nome; foto.loading = 'lazy';
    img.append(foto);
  } else {
    img.append(el('div', 'ph', 'Foto em breve'));
  }

  const info = el('div', 'info');
  const titulo = el('h3');
  const link = el('a', 'prod-link', p.nome);
  link.href = 'produto.html?p=' + encodeURIComponent(p.id);   // o ::after do link cobre o card inteiro
  titulo.append(link);

  const acoes = el('div', 'acoes');
  const zap = el('a', 'btn btn-ghost', 'Pedir pelo WhatsApp');
  zap.href = CAT.wa(`Olá, PRISMA! Tenho interesse no modelo "${p.nome}" (${cat.tag}). Pode me passar mais informações?`);
  zap.target = '_blank'; zap.rel = 'noopener';

  const add = el('button', 'btn btn-primary', 'Adicionar ao carrinho');
  add.type = 'button';
  add.addEventListener('click', async () => {
    if (add.disabled) return;
    add.disabled = true;   // desligado enquanto o pedido roda (e um instante depois)
    try {
      if (await window.PRISMA_CARRINHO.adicionar(p.id, 1)) window.toast(`${p.nome} foi adicionado ao carrinho.`, 'sucesso');
    } catch {
      window.toast('Não foi possível atualizar o carrinho. Tente de novo.', 'erro');
    } finally { setTimeout(() => { add.disabled = false; }, 400); }   // pequena pausa: cliques duplos não somam duas vezes
  });
  acoes.append(zap, add);

  info.append(el('span', 'tag', cat.tag), titulo, el('p', '', p.desc), el('p', 'preco', CAT.formatarPreco(p.preco)), acoes);
  card.append(img, info);
  return card;
}

if (!cat) {
  location.replace('erro.html?codigo=404');
} else {
  document.title = 'PRISMA — ' + cat.tag;
  document.getElementById('cat-tag').textContent = cat.tag;
  document.getElementById('cat-titulo').innerHTML = cat.titulo;   // fixo do código (único HTML permitido)
  document.getElementById('cat-desc').textContent = cat.desc;

  // Botões de WhatsApp do menu e do bloco final
  document.getElementById('wa-nav').href = CAT.wa('Olá, PRISMA! Vim pelo site e gostaria de falar com vocês.');
  document.getElementById('wa-cta').href = CAT.wa(`Olá, PRISMA! Vi a categoria ${cat.tag} no site e gostaria de um orçamento.`);

  document.getElementById('modelos').append(...CAT.daCategoria(chave).map(montarCard));
}
