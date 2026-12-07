/* email-confirmado.html — página do link de confirmação de cadastro.
   O supabase-js lê o link (#access_token...&type=signup) sozinho e conecta a pessoa. */
(function () {
  const hash = location.hash;
  const $ = id => document.getElementById(id);
  const mostrar = id => { ['estado-ok', 'estado-erro', 'estado-vazio'].forEach(e => { $(e).hidden = e !== id; }); };

  if (/[#&](error|error_code|error_description)=/.test(hash)) return mostrar('estado-erro');
  if (!/[#&](access_token|type)=/.test(hash) && !/[?&]code=/.test(location.search)) return mostrar('estado-vazio');

  mostrar('estado-ok');   // mostra já; se o login pelo link falhar, troca pelo aviso
  window.sb.auth.getSession().then(({ data, error }) => {
    if (error || !data || !data.session) mostrar('estado-erro');
  }).catch(() => mostrar('estado-erro'));
})();
