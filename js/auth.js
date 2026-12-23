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
    const pedidos = document.createElement('a');
    pedidos.href = 'pedidos.html';
    pedidos.className = 'conta-pedidos';
    pedidos.setAttribute('role', 'menuitem');
    pedidos.textContent = 'Meus pedidos';
    const sair = document.createElement('button');
    sair.type = 'button';
    sair.className = 'conta-sair';
    sair.setAttribute('role', 'menuitem');
    sair.textContent = 'Sair';
    const excluir = document.createElement('button');
    excluir.type = 'button';
    excluir.className = 'conta-excluir';
    excluir.setAttribute('role', 'menuitem');
    excluir.textContent = 'Excluir conta';
    menu.append(ola, user, pedidos, sair, excluir);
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
    excluir.addEventListener('click', () => { alternar(false); confirmarExclusao(); });
  }

  // Mini tela de confirmação para excluir a conta (criada só quando precisa)
  function confirmarExclusao() {
    let d = document.getElementById('dialogo-excluir');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'dialogo-excluir';
      d.className = 'dialogo';
      d.setAttribute('aria-labelledby', 'excluir-titulo');
      d.setAttribute('aria-describedby', 'excluir-texto');
      d.innerHTML = `
        <div class="dialogo-icone" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/></svg>
        </div>
        <h2 id="excluir-titulo">Excluir sua conta?</h2>
        <p id="excluir-texto">Todos os seus dados serão apagados permanentemente. Essa ação não pode ser desfeita.</p>
        <div class="dialogo-acoes">
          <button type="button" class="btn btn-ghost excluir-cancelar">Cancelar</button>
          <button type="button" class="btn excluir-confirmar">Excluir conta</button>
        </div>`;
      document.body.appendChild(d);
      const confirmar = d.querySelector('.excluir-confirmar');
      // Trava: só os dois botões fecham a tela. Esc e clique fora não fazem nada.
      const fechar = () => { d.dataset.fechar = '1'; d.close(); document.documentElement.classList.remove('travado'); };
      d.querySelector('.excluir-cancelar').addEventListener('click', () => {
        if (d.dataset.excluindo) return;
        fechar();
        location.assign('index.html');
      });
      d.addEventListener('keydown', e => {
        if (e.key === 'Escape') e.preventDefault();
        if (e.key === 'Tab') {   // o foco circula só entre os botões da confirmação
          const bs = [...d.querySelectorAll('button:not(:disabled)')];
          if (!bs.length) return e.preventDefault();
          const i = bs.indexOf(document.activeElement);
          const prox = e.shiftKey ? bs[(i <= 0 ? bs.length : i) - 1] : bs[(i + 1) % bs.length];
          e.preventDefault(); prox.focus();
        }
      });
      d.addEventListener('cancel', e => e.preventDefault());
      d.addEventListener('close', () => { if (!d.dataset.fechar) d.showModal(); });  // se o navegador fechar sozinho, reabre
      confirmar.addEventListener('click', async () => {
        if (d.dataset.excluindo) return;
        d.dataset.excluindo = '1';
        confirmar.disabled = true;
        confirmar.textContent = 'Excluindo…';
        try {
          const { error } = await window.sb.rpc('excluir_minha_conta');
          if (error) throw error;
          await window.sb.auth.signOut({ scope: 'local' }).catch(() => {});
          fechar();
          mostrarEntrar();
          window.toast && window.toast('Sua conta foi excluída. Seus dados foram apagados.', 'sucesso');
        } catch {
          window.toast && window.toast('Não foi possível excluir sua conta agora. Tente de novo.', 'erro');
        } finally {
          delete d.dataset.excluindo;
          confirmar.disabled = false;
          confirmar.textContent = 'Excluir conta';
        }
      });
    }
    delete d.dataset.fechar;
    document.documentElement.classList.add('travado');   // trava a rolagem da página
    d.showModal();
    d.querySelector('.excluir-cancelar').focus();
  }

  let usuarioMostrado = null;   // id de quem está no cabeçalho; o supabase-js repete SIGNED_IN ao voltar para a aba
  async function atualizar() {
    try {
      const { data } = await window.sb.auth.getSession();
      if (!data || !data.session) return mostrarEntrar();
      const { data: perfis, error } = await window.sb.rpc('meu_perfil');
      if (error || !perfis || !perfis.length) return mostrarEntrar();
      mostrarConta(perfis[0]);
      usuarioMostrado = data.session.user.id;
    } catch {
      mostrarEntrar();
    }
  }

  mostrarEntrar();
  atualizar();
  window.sb.auth.onAuthStateChange((evento, sessao) => {
    if (evento === 'SIGNED_OUT') { usuarioMostrado = null; mostrarEntrar(); }
    if (evento === 'SIGNED_IN' && !(sessao && sessao.user.id === usuarioMostrado)) atualizar();
  });
})();
