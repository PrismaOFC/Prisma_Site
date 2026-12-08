/* email-confirmado.html — página do link de confirmação de cadastro.
   O supabase-js lê o link (#access_token...&type=signup) sozinho e conecta a pessoa. */
(function () {
  const hash = location.hash;
  const $ = id => document.getElementById(id);
  const mostrar = id => { ['estado-ok', 'estado-erro', 'estado-vazio'].forEach(e => { $(e).hidden = e !== id; }); };

  if (/[#&](error|error_code|error_description)=/.test(hash)) return mostrar('estado-erro');
  if (!/[#&](access_token|type)=/.test(hash) && !/[?&]code=/.test(location.search)) return mostrar('estado-vazio');

  // Se a pessoa já tinha itens no carrinho, oferece abrir o carrinho (js/carrinho.js soma os
  // itens do navegador à conta recém-confirmada).
  function mostrarBotao() {
    if ($('ver-carrinho')) return;
    const a = document.createElement('a');
      a.id = 'ver-carrinho'; a.className = 'btn btn-ghost btn-largo'; a.href = 'carrinho.html';
      a.textContent = 'Ver meu carrinho';
    $('estado-ok').appendChild(a);
  }
  function verCarrinho() {
    if (!window.PRISMA_CARRINHO) return;
    window.PRISMA_CARRINHO.contar().then(n => { if (n > 0) mostrarBotao(); }).catch(() => {});
  }
  // A soma do carrinho do navegador à conta avisa o total por este evento (sem timers)
  document.addEventListener('prisma:carrinho', e => { if (e.detail && e.detail.total > 0) mostrarBotao(); });

  mostrar('estado-ok');   // mostra já; se o login pelo link falhar, troca pelo aviso
  window.sb.auth.getSession().then(({ data, error }) => {
    if (error || !data || !data.session) return mostrar('estado-erro');
    verCarrinho();
  }).catch(() => mostrar('estado-erro'));
})();
