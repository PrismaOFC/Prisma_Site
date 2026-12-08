/* =====================================================================
   PRISMA — Página do produto (produto.html)
   Lê o produto da URL (ex.: produto.html?p=vaso-geometrico) e monta
   galeria, textos e botões. Dados vêm de js/catalogo.js.
   Precisa ser carregado DEPOIS de catalogo.js e carrinho.js e ANTES de main.js.
   ===================================================================== */
const CAT = window.PRISMA_CATALOGO;

// produto() devolve null para id desconhecido (inclusive ?p=__proto__)
const prod = CAT.produto(new URLSearchParams(location.search).get('p'));

function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

// Galeria: com fotos, a principal + miniaturas (só se houver mais de uma);
// sem fotos, três quadros "Foto em breve".
function montarGaleria(p) {
  const principal = document.getElementById('galeria-principal');
  const minis = document.getElementById('galeria-minis');

  if (!p.fotos.length) {
    principal.append(el('div', 'ph', 'Foto em breve'));
    minis.append(el('div', 'ph', 'Foto em breve'), el('div', 'ph', 'Foto em breve'));
    return;
  }

  const foto = document.createElement('img');
  foto.src = p.fotos[0]; foto.alt = p.nome;
  principal.append(foto);

  if (p.fotos.length < 2) return;
  p.fotos.forEach((caminho, i) => {
    const b = el('button', 'galeria-mini');
    b.type = 'button';
    b.setAttribute('aria-label', `Ver foto ${i + 1} de ${p.fotos.length}`);
    b.setAttribute('aria-pressed', String(i === 0));
    const img = document.createElement('img');
    img.src = caminho; img.alt = '';
    b.append(img);
    b.addEventListener('click', () => {
      foto.src = caminho;
      minis.querySelectorAll('.galeria-mini').forEach(m => m.setAttribute('aria-pressed', String(m === b)));
    });
    minis.append(b);
  });
}

if (!prod) {
  location.replace('erro.html?codigo=404');
} else {
  const cat = CAT.categorias[prod.categoria];
  document.title = 'PRISMA — ' + prod.nome;
  document.getElementById('prod-categoria').textContent = cat.tag;
  document.getElementById('prod-nome').textContent = prod.nome;
  document.getElementById('prod-preco').textContent = CAT.formatarPreco(prod.preco);
  document.getElementById('prod-descricao').textContent = prod.descricao;
  montarGaleria(prod);

  const voltar = document.getElementById('prod-voltar');
  voltar.href = 'categoria.html?c=' + encodeURIComponent(prod.categoria);
  voltar.lastChild.textContent = ' Voltar para ' + cat.tag;

  document.getElementById('wa-nav').href = CAT.wa('Olá, PRISMA! Vim pelo site e gostaria de falar com vocês.');
  document.getElementById('prod-zap').href = CAT.wa(`Olá, PRISMA! Tenho interesse no modelo "${prod.nome}" (${cat.tag}). Pode me passar mais informações?`);

  const add = document.getElementById('prod-add');
  const finalizar = document.getElementById('prod-finalizar');

  add.addEventListener('click', async () => {
    if (add.disabled) return;
    add.disabled = true;   // desligado enquanto o pedido roda (e um instante depois)
    try {
      if (await window.PRISMA_CARRINHO.adicionar(prod.id, 1)) window.toast(`${prod.nome} foi adicionado ao carrinho.`, 'sucesso');
    } catch {
      window.toast('Não foi possível atualizar o carrinho. Tente de novo.', 'erro');
    } finally { setTimeout(() => { add.disabled = false; }, 400); }   // pausa: cliques duplos não somam duas vezes
  });

  // Finalizar compra: se o produto já está no carrinho, só abre o carrinho; senão adiciona e abre.
  finalizar.addEventListener('click', async () => {
    if (finalizar.disabled) return;
    finalizar.disabled = true;
    add.disabled = true;
    let vai = false;
    try {
      const itens = await window.PRISMA_CARRINHO.itens();
      vai = itens.some(i => i.id === prod.id) || await window.PRISMA_CARRINHO.adicionar(prod.id, 1);
    } catch {
      window.toast('Não foi possível abrir o carrinho agora. Tente de novo.', 'erro');
    }
    if (vai) location.href = 'carrinho.html';
    else { finalizar.disabled = false; add.disabled = false; }
  });
}
