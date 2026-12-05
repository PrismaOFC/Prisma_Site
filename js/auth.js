/* Cabeçalho da conta: mostra "Entrar" ou o avatar de quem está logado.
   Depende de js/supabase.js (window.sb). */
(function () {
  const area = document.getElementById('conta');
  if (!area || !window.sb) return;

  const iniciais = nome => nome.trim().split(/\s+/).filter(Boolean)
    .slice(0, 2).map(p => p[0]).join('').toUpperCase() || '?';

  function mostrarEntrar() {
    area.replaceChildren();
    const a = document.createElement('a');
    a.href = 'login.html';
    a.className = 'conta-entrar';
    a.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg><span>Entrar</span>';
    area.appendChild(a);
  }

  function mostrarConta(perfil) {
    area.replaceChildren();
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'conta-avatar';
    botao.setAttribute('aria-haspopup', 'menu');
    botao.setAttribute('aria-expanded', 'false');
    botao.setAttribute('aria-label', `Conta de ${perfil.nome}`);
    botao.textContent = iniciais(perfil.nome);

    const menu = document.createElement('div');
    menu.className = 'conta-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    const ola = document.createElement('p');
    ola.className = 'conta-ola';
    ola.textContent = `Olá, ${perfil.nome}`;
    const user = document.createElement('p');
    user.className = 'conta-usuario';
    user.textContent = `@${perfil.usuario}`;
    const sair = document.createElement('button');
    sair.type = 'button';
    sair.className = 'conta-sair';
    sair.setAttribute('role', 'menuitem');
    sair.textContent = 'Sair';
    menu.append(ola, user, sair);
    area.append(botao, menu);

    const alternar = abrir => { menu.hidden = !abrir; botao.setAttribute('aria-expanded', String(abrir)); };
    botao.addEventListener('click', e => { e.stopPropagation(); alternar(menu.hidden); });
    document.addEventListener('click', e => { if (!area.contains(e.target)) alternar(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') alternar(false); });
    sair.addEventListener('click', async () => {
      await window.sb.auth.signOut({ scope: 'local' }).catch(() => {});
      mostrarEntrar();
      window.toast && window.toast('Você saiu da sua conta.', 'info');
    });
  }

  async function atualizar() {
    try {
      const { data } = await window.sb.auth.getSession();
      if (!data || !data.session) return mostrarEntrar();
      const { data: perfis, error } = await window.sb.rpc('meu_perfil');
      if (error || !perfis || !perfis.length) return mostrarEntrar();
      mostrarConta(perfis[0]);
    } catch {
      mostrarEntrar();
    }
  }

  mostrarEntrar();
  atualizar();
  window.sb.auth.onAuthStateChange(evento => {
    if (evento === 'SIGNED_OUT') mostrarEntrar();
    if (evento === 'SIGNED_IN') atualizar();
  });
})();
