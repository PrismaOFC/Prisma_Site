/* redefinir-senha.html — página do link de recuperação de senha.
   O supabase-js lê o link (#access_token...&type=recovery), cria uma sessão
   temporária de recuperação e dispara PASSWORD_RECOVERY; só então o formulário aparece. */
(function () {
  const sb = window.sb;
  const $ = id => document.getElementById(id);
  const hash = location.hash;
  const { senhaForte, ligarRequisitos } = window.PRISMA_SENHA;
  const estado = nome => {
    $('estado-carregando').hidden = nome !== 'carregando';
    $('painel-nova').hidden = nome !== 'nova';
    $('estado-erro').hidden = nome !== 'erro';
    if (nome === 'nova') $('nova-senha').focus({ preventScroll: true });
  };

  // olho de mostrar/ocultar senha
  const olho = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const olhoFechado = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.1 6.1C3.6 7.9 2 12 2 12s3.5 7 10 7a10 10 0 0 0 5.9-1.9M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  const ver = document.querySelector('.ver-senha');
  ver.innerHTML = olho;
  ver.addEventListener('click', () => {
    const inp = $('nova-senha'), mostrar = inp.type === 'password';
    inp.type = mostrar ? 'text' : 'password';
    ver.innerHTML = mostrar ? olhoFechado : olho;
    ver.setAttribute('aria-pressed', String(mostrar));
    ver.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
  });

  ligarRequisitos('nova-senha', 'requisitos-nova');
  const erro = msg => { $('erro-nova-senha').textContent = msg || ''; $('nova-senha').setAttribute('aria-invalid', msg ? 'true' : 'false'); };
  $('nova-senha').addEventListener('input', () => { if ($('nova-senha').getAttribute('aria-invalid') === 'true') erro(senhaForte($('nova-senha').value) ? '' : 'A senha precisa atender a todos os requisitos abaixo.'); });

  const form = $('form-nova'), botao = form.querySelector('button[type=submit]');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (form.dataset.enviando) return;
    if (!senhaForte($('nova-senha').value)) { erro('A senha precisa atender a todos os requisitos abaixo.'); $('nova-senha').focus(); return; }
    erro('');
    form.dataset.enviando = '1'; botao.disabled = true; botao.textContent = 'Salvando…';
    try {
      const { error } = await sb.auth.updateUser({ password: $('nova-senha').value });
      if (error) {
        if (/same|different/i.test(error.message)) toast('A nova senha precisa ser diferente da atual.', 'erro');
        else if (error.code === 'weak_password' || /weak|should contain|at least/i.test(error.message)) toast('Senha fraca: ela precisa atender a todos os requisitos.', 'erro');
        else if (/session|expired|jwt/i.test(error.message)) { estado('erro'); }
        else toast('Não foi possível salvar. Tente de novo.', 'erro');
        return;
      }
      toast('Senha alterada com sucesso! Você já está conectado.', 'sucesso');
      setTimeout(() => location.assign('index.html'), 1200);
    } catch {
      toast('Não foi possível conectar. Verifique sua internet e tente de novo.', 'erro');
    } finally {
      delete form.dataset.enviando; botao.disabled = false; botao.textContent = 'Salvar nova senha';
    }
  });

  // Estado inicial: link com erro, sem link, ou link de recuperação válido
  if (/[#&](error|error_code|error_description)=/.test(hash)) return estado('erro');
  if (!/type=recovery/.test(hash)) return estado('erro');
  estado('carregando');
  let pronto = false;
  sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') { pronto = true; estado('nova'); } });
  setTimeout(() => { if (!pronto) estado('erro'); }, 6000);   // link que não gerou sessão de recuperação
})();
