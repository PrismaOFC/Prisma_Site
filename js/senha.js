/* Regras de senha forte e lista de requisitos (usado por login.js e redefinir.js).
   Cada requisito ganha data-ok="true" (✓ e verde claro) quando atendido. */
(function () {
  const REQUISITOS = {
    maiuscula: v => /\p{Lu}/u.test(v),
    minuscula: v => /\p{Ll}/u.test(v),
    numero: v => /[0-9]/.test(v),
    especial: v => /[^\p{L}\p{N}]/u.test(v),
    tamanho: v => v.length >= 8,
  };
  const senhaForte = v => Object.values(REQUISITOS).every(f => f(v));
  function ligarRequisitos(inputId, listaId) {
    const input = document.getElementById(inputId), lista = document.getElementById(listaId);
    const atualizar = () => lista.querySelectorAll('li').forEach(li => {
      li.dataset.ok = String(REQUISITOS[li.dataset.req](input.value));
    });
    input.addEventListener('input', atualizar);
    atualizar();
  }
  window.PRISMA_SENHA = { senhaForte, ligarRequisitos };
})();
