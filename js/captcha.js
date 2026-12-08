/* CAPTCHA (Cloudflare Turnstile) dos formulários do login.
   Cada <div class="captcha" data-acao="..."> vira um widget. Na maioria das vezes ele
   fica invisível (só aparece se a Cloudflare precisar de uma confirmação).
   O token vai junto com o pedido e quem confere é o servidor (Supabase), nunca o navegador.
   Cada token só vale uma vez: depois de cada envio, reiniciar() pede um novo. */
(function () {
  const SITEKEY = window.PRISMA_SUPABASE.captcha;
  const ids = {};                       // ação → id do widget
  let carregou;
  const pronto = new Promise(r => { carregou = r; });

  window.prismaCaptchaCarregou = () => {
    document.querySelectorAll('.captcha[data-acao]').forEach(el => {
      ids[el.dataset.acao] = window.turnstile.render(el, {
        sitekey: SITEKEY, action: el.dataset.acao, theme: 'dark', language: 'pt-br',
        appearance: 'interaction-only', 'refresh-expired': 'auto',
      });
    });
    carregou();
  };

  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=prismaCaptchaCarregou';
  s.async = true;
  document.head.appendChild(s);

  const espera = ms => new Promise(r => setTimeout(r, ms));

  // Devolve o token da ação (espera até 10 s ele ficar pronto). Sem token devolve '':
  // o servidor recusa e o site avisa a pessoa.
  async function token(acao) {
    const limite = Date.now() + 10000;
    await Promise.race([pronto, espera(10000)]);
    while (Date.now() < limite) {
      const id = ids[acao];
      const t = id !== undefined && window.turnstile ? window.turnstile.getResponse(id) : '';
      if (t) return t;
      await espera(250);
    }
    return '';
  }
  function reiniciar(acao) {
    if (ids[acao] !== undefined && window.turnstile) window.turnstile.reset(ids[acao]);
  }
  const ehErroCaptcha = e => !!e && (e.code === 'captcha_failed' || /captcha/i.test(e.message || ''));
  const AVISO = 'Não foi possível confirmar que você não é um robô. Tente de novo.';

  window.PRISMA_CAPTCHA = { token, reiniciar, ehErroCaptcha, AVISO };
})();
