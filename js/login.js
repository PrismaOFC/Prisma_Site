/* Página de login: abas, validação, cadastro, entrar, recuperar senha.
   Depende de js/supabase.js (window.sb), js/config.js e js/toast.js. */
(function () {
  const sb = window.sb;
  const hashInicial = location.hash;               // lido antes do Supabase limpar a URL
  const base = location.href.split(/[?#]/)[0];     // .../login.html
  const $ = id => document.getElementById(id);
  const RE_USUARIO = /^[a-z0-9._]{3,20}$/;
  const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  // ---------- painéis e abas ----------
  const paineis = ['entrar', 'criar', 'esqueci', 'nova', 'confira'];
  function mostrar(nome) {
    paineis.forEach(p => { $('painel-' + p).hidden = p !== nome; });
    const abas = document.querySelector('.login-abas');
    abas.hidden = !(nome === 'entrar' || nome === 'criar');
    [['entrar', $('aba-entrar')], ['criar', $('aba-criar')]].forEach(([p, aba]) => {
      aba.setAttribute('aria-selected', String(p === nome));
      aba.tabIndex = p === nome ? 0 : -1;
    });
    document.title = { entrar: 'PRISMA — Entrar', criar: 'PRISMA — Criar conta', esqueci: 'PRISMA — Recuperar senha',
      nova: 'PRISMA — Nova senha', confira: 'PRISMA — Confira seu e-mail' }[nome];
    const foco = $('painel-' + nome).querySelector('input');
    if (foco && document.activeElement !== foco) foco.focus({ preventScroll: true });
  }
  $('aba-entrar').addEventListener('click', () => { history.replaceState(null, '', base); mostrar('entrar'); });
  $('aba-criar').addEventListener('click', () => { history.replaceState(null, '', base + '#criar'); mostrar('criar'); });
  document.querySelector('.login-abas').addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const ir = $('aba-entrar').getAttribute('aria-selected') === 'true' ? 'aba-criar' : 'aba-entrar';
      $(ir).click(); $(ir).focus();
    }
  });
  $('link-esqueci').addEventListener('click', () => { $('esq-email').value = RE_EMAIL.test($('ent-id').value.trim()) ? $('ent-id').value.trim() : ''; mostrar('esqueci'); });
  document.querySelectorAll('[data-ir]').forEach(b => b.addEventListener('click', () => mostrar(b.dataset.ir)));

  // ---------- mostrar/ocultar senha ----------
  const olho = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const olhoFechado = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.1 6.1C3.6 7.9 2 12 2 12s3.5 7 10 7a10 10 0 0 0 5.9-1.9M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  document.querySelectorAll('.ver-senha').forEach(b => {
    b.innerHTML = olho;
    b.addEventListener('click', () => {
      const inp = b.previousElementSibling, ver = inp.type === 'password';
      inp.type = ver ? 'text' : 'password';
      b.innerHTML = ver ? olhoFechado : olho;
      b.setAttribute('aria-pressed', String(ver));
      b.setAttribute('aria-label', ver ? 'Ocultar senha' : 'Mostrar senha');
    });
  });

  // ---------- validação ----------
  function erro(inp, msg) {
    const p = $('erro-' + inp.id);
    if (p) p.textContent = msg || '';
    inp.setAttribute('aria-invalid', msg ? 'true' : 'false');
    return !msg;
  }
  const regras = {
    'ent-id': v => v.trim() ? '' : 'Informe seu usuário ou e-mail.',
    'ent-senha': v => v ? '' : 'Informe sua senha.',
    'cad-nome': v => !v.trim() ? 'Informe seu nome.' : v.trim().length > 80 ? 'Use até 80 caracteres.' : '',
    'cad-usuario': v => !v ? 'Escolha um nome de usuário.' : RE_USUARIO.test(v) ? '' : 'Use 3 a 20 caracteres: letras minúsculas, números, ponto ou _.',
    'cad-email': v => RE_EMAIL.test(v.trim()) ? '' : 'Informe um e-mail válido.',
    'cad-senha': v => senhaForte(v) ? '' : 'A senha precisa atender a todos os requisitos abaixo.',
    'esq-email': v => RE_EMAIL.test(v.trim()) ? '' : 'Informe um e-mail válido.',
    'nova-senha': v => senhaForte(v) ? '' : 'A senha precisa atender a todos os requisitos abaixo.',
  };
  const validar = inp => erro(inp, regras[inp.id] ? regras[inp.id](inp.value) : '');
  const validarForm = form => [...form.querySelectorAll('input')].map(validar).every(Boolean);
  document.querySelectorAll('.login input').forEach(inp => {
    inp.addEventListener('blur', () => { if (inp.value) validar(inp); });
    inp.addEventListener('input', () => { if (inp.getAttribute('aria-invalid') === 'true') validar(inp); });
  });
  // usuário: minúsculas e sem espaços enquanto digita
  $('cad-usuario').addEventListener('input', e => {
    const v = e.target.value.toLowerCase().replace(/\s+/g, '');
    if (v !== e.target.value) e.target.value = v;
  });
  // requisitos da senha: cada um ganha um ✓ (e fica verde) quando atendido
  const REQUISITOS = {
    maiuscula: v => /\p{Lu}/u.test(v),
    minuscula: v => /\p{Ll}/u.test(v),
    numero: v => /[0-9]/.test(v),
    especial: v => /[^\p{L}\p{N}]/u.test(v),
    tamanho: v => v.length >= 8,
  };
  function senhaForte(v) { return Object.values(REQUISITOS).every(f => f(v)); }
  function ligarRequisitos(inputId, listaId) {
    const lista = $(listaId);
    const atualizar = () => lista.querySelectorAll('li').forEach(li => {
      li.dataset.ok = String(REQUISITOS[li.dataset.req]($(inputId).value));
    });
    $(inputId).addEventListener('input', atualizar);
    atualizar();
  }
  ligarRequisitos('cad-senha', 'requisitos-senha');
  ligarRequisitos('nova-senha', 'requisitos-nova');

  // envio com trava contra duplo clique
  function aoEnviar(form, rotulo, fn) {
    const botao = form.querySelector('button[type=submit]');
    const original = botao.textContent;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (form.dataset.enviando) return;
      if (!validarForm(form)) { form.querySelector('[aria-invalid=true]').focus(); return; }
      form.dataset.enviando = '1';
      botao.disabled = true; botao.textContent = rotulo; botao.setAttribute('aria-busy', 'true');
      try { await fn(); }
      catch { toast('Não foi possível conectar. Verifique sua internet e tente de novo.', 'erro'); }
      finally {
        delete form.dataset.enviando;
        botao.disabled = false; botao.textContent = original; botao.removeAttribute('aria-busy');
      }
    });
  }
  const irParaSite = () => setTimeout(() => location.assign('index.html'), 900);

  // ---------- ENTRAR ----------
  aoEnviar($('form-entrar'), 'Entrando…', async () => {
    const r = await fetch(`${window.PRISMA_SUPABASE.url}/functions/v1/entrar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: window.PRISMA_SUPABASE.chave },
      body: JSON.stringify({ identificador: $('ent-id').value.trim(), senha: $('ent-senha').value }),
    });
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok || !corpo.access_token) {
      toast(corpo.erro || 'Usuário/e-mail ou senha incorretos.', 'erro');
      $('ent-senha').value = '';
      return;
    }
    const { error } = await sb.auth.setSession({ access_token: corpo.access_token, refresh_token: corpo.refresh_token });
    if (error) { toast('Não foi possível entrar agora. Tente de novo.', 'erro'); return; }
    toast('Bem-vindo de volta!', 'sucesso');
    irParaSite();
  });

  // ---------- CRIAR CONTA ----------
  aoEnviar($('form-cadastro'), 'Criando conta…', async () => {
    const nome = $('cad-nome').value.trim().replace(/\s+/g, ' ');
    const usuario = $('cad-usuario').value.trim().toLowerCase();
    const email = $('cad-email').value.trim().toLowerCase();
    const senha = $('cad-senha').value;

    const { data: d, error: e1 } = await sb.rpc('disponibilidade', { p_usuario: usuario, p_email: email });
    if (e1) throw e1;
    const livre = d && d[0];
    let ocupado = false;
    if (livre && !livre.usuario_livre) { toast('Esse nome de usuário já está em uso.', 'erro'); erro($('cad-usuario'), 'Escolha outro nome de usuário.'); ocupado = true; }
    if (livre && !livre.email_livre) { toast('Já existe uma conta com esse e-mail.', 'erro'); erro($('cad-email'), 'Use outro e-mail ou entre na sua conta.'); ocupado = true; }
    if (ocupado) return;

    const { data, error } = await sb.auth.signUp({
      email, password: senha,
      options: { data: { nome, usuario }, emailRedirectTo: base },
    });
    if (error) {
      if (/database error|already|registered/i.test(error.message)) toast('Esse nome de usuário ou e-mail já está em uso.', 'erro');
      else if (/password/i.test(error.message)) toast('Senha muito fraca. Use uma senha mais forte.', 'erro');
      else if (error.status === 429) toast('Muitas tentativas. Tente de novo em alguns minutos.', 'erro');
      else toast('Não foi possível criar a conta. Tente de novo.', 'erro');
      return;
    }
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      toast('Já existe uma conta com esse e-mail.', 'erro'); return;   // e-mail já cadastrado
    }
    $('form-cadastro').reset();
    $('confira-email').textContent = email;
    mostrar('confira');
    toast('Conta criada! Confirme pelo link que enviamos ao seu e-mail.', 'sucesso');
  });

  // ---------- ESQUECI A SENHA ----------
  aoEnviar($('form-esqueci'), 'Enviando…', async () => {
    await sb.auth.resetPasswordForEmail($('esq-email').value.trim().toLowerCase(), { redirectTo: base });
    toast('Se existir uma conta com esse e-mail, enviamos um link para criar uma nova senha.', 'info');
    mostrar('entrar');
  });

  // ---------- NOVA SENHA ----------
  aoEnviar($('form-nova'), 'Salvando…', async () => {
    const { error } = await sb.auth.updateUser({ password: $('nova-senha').value });
    if (error) { toast('Não foi possível salvar. Abra o link do e-mail de novo.', 'erro'); return; }
    toast('Senha alterada! Você já está conectado.', 'sucesso');
    irParaSite();
  });

  // ---------- estado inicial ----------
  const recuperacao = /type=recovery/.test(hashInicial);
  const confirmacao = /type=(signup|email)/.test(hashInicial);
  const erroLink = /error_description=([^&]+)/.exec(hashInicial);
  sb.auth.onAuthStateChange(evento => { if (evento === 'PASSWORD_RECOVERY') mostrar('nova'); });
  mostrar(recuperacao ? 'nova' : hashInicial === '#criar' ? 'criar' : 'entrar');
  if (erroLink) toast('Esse link expirou ou já foi usado. Peça um novo.', 'erro');

  sb.auth.getSession().then(({ data }) => {
    if (!data || !data.session || recuperacao) return;
    if (confirmacao) toast('E-mail confirmado! Sua conta está ativa.', 'sucesso');
    else toast('Você já está conectado.', 'info');
    irParaSite();
  }).catch(() => {});
})();
