/* Regras de senha forte e lista de requisitos (usado por login.js e redefinir.js).
   Cada requisito ganha data-ok="true" (✓ e verde claro) quando atendido. */
(function () {
  // Mesmas regras do Supabase (Authentication → Password): só A-Z, a-z, 0-9
  // e estes símbolos contam. Assim o ✓ do site nunca promete o que o servidor recusa.
  const SIMBOLOS = "!@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~";
  const REQUISITOS = {
    maiuscula: v => /[A-Z]/.test(v),
    minuscula: v => /[a-z]/.test(v),
    numero: v => /[0-9]/.test(v),
    especial: v => [...v].some(c => SIMBOLOS.includes(c)),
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
