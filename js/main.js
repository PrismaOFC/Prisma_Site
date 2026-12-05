/* =====================================================================
   PRISMA — Comportamentos comuns a todas as páginas
   Usado por: index.html e categoria.html.
   Carregado com "defer" no <head>: roda depois que o HTML foi lido.
   Em categoria.html ele vem DEPOIS de js/categoria.js, para que os
   cards de modelos já existam quando a animação de entrada for ligada.
   ===================================================================== */

// Ano atual no rodapé (© 2026 PRISMA...).
document.getElementById('ano').textContent = new Date().getFullYear();

// Cabeçalho: ganha fundo desfocado (classe .scrolled) após rolar 20px.
const header = document.querySelector('header');
addEventListener('scroll', () => header.classList.toggle('scrolled', scrollY > 20), {passive: true});

// Animação de entrada: cada elemento .rv recebe a classe .in quando
// 12% dele aparece na tela (o CSS em css/style.css faz o fade + subida).
// Depois de animar, deixa de ser observado para não repetir.
const io = new IntersectionObserver(entradas => entradas.forEach(e => {
  if (e.isIntersecting) {
    e.target.classList.add('in');
    io.unobserve(e.target);
  }
}), {threshold: .12});
document.querySelectorAll('.rv').forEach(el => io.observe(el));

// Menu hambúrguer (tablet/celular): abre/fecha o painel de links.
const menuBtn = document.querySelector('.menu-btn');
const menu = document.getElementById('menu');
const cta = document.querySelector('.nav-acoes > .btn');
if (menuBtn && menu) {
  // Copia o botão de WhatsApp para dentro do menu (usado só no celular).
  if (cta) {
    const li = document.createElement('li');
    li.className = 'nav-cta';
    li.innerHTML = `<a class="btn btn-primary" target="_blank" rel="noopener" href="${cta.getAttribute('href')}">${cta.textContent}</a>`;
    menu.appendChild(li);
    new MutationObserver(() => li.firstChild.href = cta.href).observe(cta, {attributes: true, attributeFilter: ['href']});
  }
  const fechar = () => {
    menu.classList.remove('open');
    header.classList.remove('menu-open');
    menuBtn.setAttribute('aria-expanded', 'false');
  };
  menuBtn.addEventListener('click', () => {
    const abrir = !menu.classList.contains('open');
    menu.classList.toggle('open', abrir);
    header.classList.toggle('menu-open', abrir);
    menuBtn.setAttribute('aria-expanded', abrir);
  });
  menu.addEventListener('click', e => { if (e.target.closest('a')) fechar(); });
  addEventListener('keydown', e => { if (e.key === 'Escape') fechar(); });
  matchMedia('(min-width:981px)').addEventListener('change', fechar);
}
