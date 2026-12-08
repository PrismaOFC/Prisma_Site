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
  function verCarrinho() {
    if (!window.PRISMA_CARRINHO || $('ver-carrinho')) return;
    window.PRISMA_CARRINHO.contar().then(n => {
      if (!(n > 0) || $('ver-carrinho')) return;
      const a = document.createElement('a');
      a.id = 'ver-carrinho'; a.className = 'btn btn-ghost btn-largo'; a.href = 'carrinho.html';
      a.textContent = 'Ver meu carrinho';
      $('estado-ok').appendChild(a);
    }).catch(() => {});
  }

  mostrar('estado-ok');   // mostra já; se o login pelo link falhar, troca pelo aviso
  window.sb.auth.getSession().then(({ data, error }) => {
    if (error || !data || !data.session) return mostrar('estado-erro');
    verCarrinho();
    setTimeout(verCarrinho, 1500);   // o carrinho do navegador pode estar sendo somado à conta agora; confere de novo
  }).catch(() => mostrar('estado-erro'));
})();
