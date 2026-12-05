/* Avisos rápidos (toast). Uso: toast('Mensagem', 'sucesso' | 'erro' | 'info').
   O texto é sempre inserido como texto (nunca HTML) e anunciado por leitores de tela. */
(function () {
  let area;
  const icones = { sucesso: '✓', erro: '!', info: 'i' };
  window.toast = function (mensagem, tipo = 'info') {
    if (!area) {
      area = document.createElement('div');
      area.className = 'toasts';
      area.setAttribute('aria-live', 'polite');
      area.setAttribute('role', 'status');
      document.body.appendChild(area);
    }
    const t = document.createElement('div');
    t.className = `toast toast-${icones[tipo] ? tipo : 'info'}`;
    const ic = document.createElement('span');
    ic.className = 'toast-icone';
    ic.setAttribute('aria-hidden', 'true');
    ic.textContent = icones[tipo] || icones.info;
    const txt = document.createElement('p');
    txt.textContent = String(mensagem);
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'toast-fechar';
    x.setAttribute('aria-label', 'Fechar aviso');
    x.textContent = '×';
    t.append(ic, txt, x);
    area.appendChild(t);
    const sair = () => { t.classList.add('saindo'); setTimeout(() => t.remove(), 250); };
    x.addEventListener('click', sair);
    setTimeout(sair, 5000);
    return t;
  };
})();
