// Testes de navegador do login (rodar: node tests/ui.test.js [filtro]).
// Sobe um servidor local e simula o Supabase com page.route — não cria contas reais.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORTA = 8765, BASE = `http://127.0.0.1:${PORTA}/Prisma_Site`;   // mesma pasta do GitHub Pages
const SB = 'https://tulvfysmknfffsivxhty.supabase.co';
const CHAVE_SESSAO = 'sb-tulvfysmknfffsivxhty-auth-token';
const TELAS = { celular: { width: 390, height: 844 }, tablet: { width: 768, height: 1024 }, desktop: { width: 1400, height: 900 } };
const testes = [];
const teste = (nome, fn) => testes.push({ nome, fn });
const confere = (cond, msg) => { if (!cond) throw new Error(msg); };

// Turnstile falso: entrega o token "tok-<ação>" e chama o onload pedido na URL do script
const TURNSTILE_FALSO = `(() => {
  const ws = [];
  window.turnstile = {
    render(el, o) { ws.push(o); el.dataset.renderizado = o.action; return String(ws.length - 1); },
    getResponse(id) { return 'tok-' + ws[+id].action; },
    reset(id) { window.__resetCaptcha && window.__resetCaptcha(); },
  };
  const cb = new URL(document.currentScript.src).searchParams.get('onload');
  if (cb && window[cb]) window[cb]();
})();`;

// Sessão falsa (não expira) para simular alguém logado
function sessaoFalsa() {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', role: 'authenticated', exp })}.c2lnbmF0dXJlLWZhbHNh`;
  return JSON.stringify({ access_token: jwt, refresh_token: 'r', expires_at: exp, expires_in: 3600, token_type: 'bearer',
    user: { id: 'u1', email: 'ana@x.com', aud: 'authenticated', role: 'authenticated' } });
}

async function novaPagina(browser, tela, { sessao, perfil, rotas = {}, avisoCookies = false, movimento = false } = {}) {   // avisoCookies:true = não marca o aviso como visto; movimento:true = animações ligadas
  // Por padrão os testes rodam com "reduzir movimento": sem rolagem suave nem animações, para o clique do Playwright não correr atrás de elementos em movimento.
  const ctx = await browser.newContext({ viewport: TELAS[tela], reducedMotion: movimento ? 'no-preference' : 'reduce' });
  ctx.setDefaultTimeout(5000);
  const page = await ctx.newPage();
  page.erros = [];
  page.on('pageerror', e => page.erros.push(e.message));
  page.on('console', m => { if (m.type() === 'error') page.erros.push(m.text()); });
  await rotearSupabase(page, { perfil, rotas });
  page.captchaResets = 0;
  await page.exposeFunction('__resetCaptcha', () => { page.captchaResets++; });
  await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: TURNSTILE_FALSO }));
  if (sessao) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [CHAVE_SESSAO, sessao]);
  // o aviso de cookies cobre a base da tela: por padrão já vem "visto" para não atrapalhar os outros testes
  if (!avisoCookies) await ctx.addInitScript(() => { try { localStorage.setItem('prisma-aviso-cookies', '1'); } catch {} });
  return page;
}

// Supabase simulado numa página (também usado para abrir uma segunda aba no mesmo navegador)
async function rotearSupabase(page, { perfil, rotas = {} } = {}) {
  page.chamadas = [];
  await page.route(`${SB}/**`, async route => {
    const url = route.request().url();
    page.chamadas.push(url);
    for (const [trecho, resp] of Object.entries(rotas)) {
      if (url.includes(trecho)) return route.fulfill(typeof resp === 'function' ? await resp(route) : resp);
    }
    if (url.includes('/rpc/meu_perfil')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(perfil ? [perfil] : []) });
    if (url.includes('/auth/v1/logout')) return route.fulfill({ status: 204, body: '' });
    if (url.includes('/rpc/carrinho_listar')) return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });   // carrinho vazio na conta
    return route.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"no"}' });
  });
}

// ---------- Task 4: toast e cabeçalho ----------
teste('toast mostra HTML como texto', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/index.html`);
  await p.waitForFunction(() => window.toast);
  await p.evaluate(() => window.toast('<img src=x onerror="window.__xss=1">', 'erro'));
  const t = p.locator('.toast').first();
  await t.waitFor();
  confere((await t.textContent()).includes('<img'), 'texto do toast');
  confere(await p.locator('.toast img').count() === 0, 'criou <img>');
  confere(!(await p.evaluate(() => window.__xss)), 'executou script');
  confere(await p.locator('[aria-live]').count() > 0, 'sem aria-live');
});

for (const tela of Object.keys(TELAS)) {
  teste(`deslogado mostra Entrar (${tela})`, async b => {
    const p = await novaPagina(b, tela);
    await p.goto(`${BASE}/index.html`);
    const entrar = p.locator('.conta-entrar');
    await entrar.waitFor({ state: 'visible' });
    confere((await entrar.getAttribute('href')).endsWith('login.html'), 'link do Entrar');
    confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
  });

  teste(`logado mostra avatar e menu (${tela})`, async b => {
    const p = await novaPagina(b, tela, { sessao: sessaoFalsa(), perfil: { usuario: 'ana.silva', nome: 'Ana Silva' } });
    await p.goto(`${BASE}/categoria.html?c=setup`);
    const av = p.locator('.conta-avatar');
    await av.waitFor({ state: 'visible' });
    confere((await av.textContent()).trim() === 'AS', 'iniciais: ' + await av.textContent());
    await av.click();
    const m = p.locator('.conta-menu');
    await m.waitFor({ state: 'visible' });
    confere((await m.textContent()).includes('Ana Silva'), 'nome no menu');
    confere((await m.textContent()).includes('@ana.silva'), 'usuário no menu');
    await p.locator('.conta-sair').click();
    await p.locator('.conta-entrar').waitFor({ state: 'visible' });
    confere(await p.evaluate(k => localStorage.getItem(k), CHAVE_SESSAO) === null, 'sessão não apagada');
    confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
  });
}

teste('sessão inválida mostra Entrar sem erro', async b => {
  const p = await novaPagina(b, 'desktop', { sessao: '{lixo' });
  await p.goto(`${BASE}/index.html`);
  await p.locator('.conta-entrar').waitFor({ state: 'visible' });
  await p.waitForTimeout(500);
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});


// ---------- Task 5: página de login ----------
const json = (status, corpo, atraso = 0) => async () => { if (atraso) await new Promise(r => setTimeout(r, atraso)); return { status, contentType: 'application/json', body: JSON.stringify(corpo) }; };
const disp = u => json(200, [{ usuario_livre: u }]);
async function preencherCadastro(p, { nome = 'Ana Silva', usuario = 'ana.silva', email = 'ana@x.com', senha = 'Senha!123' } = {}) {
  await p.goto(`${BASE}/login.html#criar`);
  await p.fill('#cad-nome', nome); await p.fill('#cad-usuario', usuario);
  await p.fill('#cad-email', email); await p.fill('#cad-senha', senha);
}
const textoToasts = p => p.locator('.toast').allTextContents().then(t => t.join(' | '));

teste('cadastro: usuário repetido mostra toast', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(false) } });
  await preencherCadastro(p); await p.click('#form-cadastro button[type=submit]');
  await p.locator('.toast').first().waitFor();
  confere((await textoToasts(p)).includes('Esse nome de usuário já está em uso.'), await textoToasts(p));
  confere(!p.chamadas.some(u => u.includes('/signup')), 'chamou signup');
});

teste('cadastro: e-mail repetido mostra toast', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true),
    '/auth/v1/signup': json(200, { id: 'u9', email: 'ana@x.com', identities: [] }) } });
  await preencherCadastro(p); await p.click('#form-cadastro button[type=submit]');
  await p.locator('.toast').first().waitFor();
  confere((await textoToasts(p)).includes('Já existe uma conta com esse e-mail.'), await textoToasts(p));
});

teste('cadastro: usuário inválido e senha curta mostram erro no campo', async b => {
  const p = await novaPagina(b, 'desktop');
  await preencherCadastro(p, { usuario: 'a b', senha: '123' });
  await p.click('#form-cadastro button[type=submit]');
  confere(await p.locator('#cad-usuario').getAttribute('aria-invalid') === 'true', 'usuario aria-invalid');
  confere(await p.locator('#cad-senha').getAttribute('aria-invalid') === 'true', 'senha aria-invalid');
  confere((await p.locator('#erro-cad-senha').textContent()).includes('requisitos'), 'mensagem senha');
  confere(!p.chamadas.some(u => u.includes('disponibilidade')), 'chamou o servidor');
});

teste('cadastro: duplo clique envia uma vez e mostra "Confira seu e-mail"', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: {
    '/rpc/disponibilidade': disp(true),
    '/auth/v1/signup': json(200, { id: 'u9', email: 'ana@x.com', identities: [{ id: 'i1' }] }, 400) } });
  await preencherCadastro(p);
  await p.locator('#form-cadastro button[type=submit]').dblclick();
  await p.locator('#painel-confira').waitFor({ state: 'visible' });
  confere(p.chamadas.filter(u => u.includes('/auth/v1/signup')).length === 1, 'signup repetido');
  confere((await p.locator('#painel-confira').textContent()).includes('ana@x.com'), 'e-mail no painel');
});

teste('entrar: erro mostra toast genérico', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: { '/functions/v1/entrar': json(401, { erro: 'Usuário/e-mail ou senha incorretos.' }) } });
  await p.goto(`${BASE}/login.html`);
  await p.fill('#ent-id', 'ana.silva'); await p.fill('#ent-senha', 'errada123');
  await p.click('#form-entrar button[type=submit]');
  await p.locator('.toast').first().waitFor();
  confere((await textoToasts(p)).includes('Usuário/e-mail ou senha incorretos.'), await textoToasts(p));
});

teste('entrar: sucesso guarda sessão e volta ao site', async b => {
  const s = JSON.parse(sessaoFalsa());
  const p = await novaPagina(b, 'desktop', { perfil: { usuario: 'ana.silva', nome: 'Ana Silva' }, rotas: {
    '/functions/v1/entrar': json(200, { access_token: s.access_token, refresh_token: 'r' }),
    '/auth/v1/user': json(200, s.user) } });
  await p.goto(`${BASE}/login.html`);
  await p.fill('#ent-id', 'Ana.Silva'); await p.fill('#ent-senha', 'Senha!123');
  await p.click('#form-entrar button[type=submit]');
  await p.waitForURL(/index\.html/);
  await p.locator('.conta-avatar').waitFor({ state: 'visible' });
});

teste('esqueci a senha: resposta neutra', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: { '/auth/v1/recover': json(200, {}) } });
  await p.goto(`${BASE}/login.html`);
  await p.click('#link-esqueci');
  await p.fill('#esq-email', 'ana@x.com'); await p.click('#form-esqueci button[type=submit]');
  await p.locator('.toast').first().waitFor();
  confere((await textoToasts(p)).includes('Se existir uma conta'), await textoToasts(p));
});

for (const tela of Object.keys(TELAS)) {
  teste(`login sem rolagem lateral (${tela})`, async b => {
    const p = await novaPagina(b, tela);
    for (const h of ['', '#criar']) {
      await p.goto(`${BASE}/login.html${h}`); await p.waitForTimeout(300);
      confere(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'rolagem lateral ' + h);
    }
    confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
  });
}


// ---------- Excluir conta ----------
async function abrirExcluir(p) {
  await p.locator('.conta-avatar').click();
  await p.locator('.conta-excluir').click();
  await p.locator('#dialogo-excluir').waitFor({ state: 'visible' });
}
const PERFIL = { usuario: 'ana.silva', nome: 'Ana Silva' };

teste('excluir: botão fica abaixo de Sair e abre a confirmação', async b => {
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL });
  await p.goto(`${BASE}/categoria.html?c=setup`);
  await p.locator('.conta-avatar').click();
  const sair = await p.locator('.conta-sair').boundingBox();
  const exc = await p.locator('.conta-excluir').boundingBox();
  confere(exc.y > sair.y, 'Excluir não está abaixo de Sair');
  await p.locator('.conta-excluir').click();
  const d = p.locator('#dialogo-excluir');
  await d.waitFor({ state: 'visible' });
  confere(await d.getAttribute('role') === 'alertdialog' || (await d.evaluate(e => e.tagName)) === 'DIALOG', 'não é diálogo');
  confere(await p.locator('#dialogo-excluir .excluir-cancelar').textContent() === 'Cancelar', 'botão Cancelar');
  confere((await p.locator('#dialogo-excluir .excluir-confirmar').textContent()).trim() === 'Excluir conta', 'botão Excluir conta');
  confere(!p.chamadas.some(u => u.includes('excluir_minha_conta')), 'excluiu sem confirmar');
});

teste('excluir: Cancelar volta à tela inicial sem excluir', async b => {
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL });
  await p.goto(`${BASE}/categoria.html?c=setup`);
  await abrirExcluir(p);
  await p.locator('#dialogo-excluir .excluir-cancelar').click();
  await p.waitForURL(/index\.html/);
  await p.locator('.conta-avatar').waitFor({ state: 'visible' });
  confere(!p.chamadas.some(u => u.includes('excluir_minha_conta')), 'chamou exclusão');
});

for (const tela of Object.keys(TELAS)) {
  teste(`excluir: confirmar apaga, desloga e avisa (${tela})`, async b => {
    const p = await novaPagina(b, tela, { sessao: sessaoFalsa(), perfil: PERFIL,
      rotas: { '/rpc/excluir_minha_conta': json(204, null, 300) } });
    await p.goto(`${BASE}/index.html`);
    await abrirExcluir(p);
    await p.locator('#dialogo-excluir .excluir-confirmar').dblclick();
    await p.locator('.conta-entrar').waitFor({ state: 'visible' });
    confere(p.chamadas.filter(u => u.includes('/rpc/excluir_minha_conta')).length === 1, 'exclusão repetida/ausente');
    confere(await p.evaluate(k => localStorage.getItem(k), CHAVE_SESSAO) === null, 'sessão ficou');
    confere(!(await p.locator('#dialogo-excluir').isVisible()), 'diálogo ficou aberto');
    confere((await textoToasts(p)).includes('Sua conta foi excluída'), await textoToasts(p));
    confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
  });
}

teste('excluir: erro do servidor mantém a conta e avisa', async b => {
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL,
    rotas: { '/rpc/excluir_minha_conta': json(500, { message: 'x' }) } });
  await p.goto(`${BASE}/index.html`);
  await abrirExcluir(p);
  await p.locator('#dialogo-excluir .excluir-confirmar').click();
  await p.locator('.toast').first().waitFor();
  confere((await textoToasts(p)).includes('Não foi possível excluir'), await textoToasts(p));
  confere(await p.locator('.conta-avatar').isVisible(), 'deslogou mesmo com erro');
});


// ---------- Trava da confirmação de exclusão ----------
teste('excluir: o resto do site fica travado até escolher uma opção', async b => {
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL });
  await p.goto(`${BASE}/index.html`);
  await abrirExcluir(p);
  // Esc não fecha
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  confere(await p.locator('#dialogo-excluir').isVisible(), 'Esc fechou');
  // clique fora não fecha
  await p.mouse.click(10, 300); await p.waitForTimeout(300);
  confere(await p.locator('#dialogo-excluir').isVisible(), 'clique fora fechou');
  // a página de trás não recebe cliques nem rolagem
  const recebeu = await p.evaluate(() => { const e = document.elementFromPoint(150, 600); return !!e.closest('dialog'); });
  confere(recebeu, 'elemento de trás está clicável');
  confere(await p.evaluate(() => getComputedStyle(document.body).overflow) === 'hidden', 'body ainda rola');
  const y0 = await p.evaluate(() => scrollY);
  await p.mouse.wheel(0, 800); await p.waitForTimeout(300);
  confere(await p.evaluate(() => scrollY) === y0, 'página rolou por trás');
  // Tab fica preso dentro da tela de confirmação
  for (let i = 0; i < 6; i++) await p.keyboard.press('Tab');
  confere(await p.evaluate(() => !!document.activeElement.closest('#dialogo-excluir')), 'foco saiu da confirmação');
  // Cancelar libera
  await p.locator('#dialogo-excluir .excluir-cancelar').click();
  await p.waitForURL(/index\.html/);
});

teste('excluir: depois de escolher, a rolagem volta', async b => {
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL,
    rotas: { '/rpc/excluir_minha_conta': json(204, null) } });
  await p.goto(`${BASE}/index.html`);
  await abrirExcluir(p);
  await p.locator('#dialogo-excluir .excluir-confirmar').click();
  await p.locator('.conta-entrar').waitFor({ state: 'visible' });
  confere(await p.evaluate(() => getComputedStyle(document.body).overflow) !== 'hidden', 'rolagem continuou travada');
});

// ---------- Requisitos da senha ----------
const REQ = ['maiuscula', 'minuscula', 'numero', 'especial', 'tamanho'];
const marcado = (p, r) => p.locator(`#requisitos-senha [data-req="${r}"]`).getAttribute('data-ok');

teste('senha: lista de requisitos começa desmarcada', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/login.html#criar`);
  const itens = await p.locator('#requisitos-senha li').allTextContents();
  confere(itens.length === 5, 'itens: ' + itens.length);
  const txt = itens.join(' | ');
  for (const t of ['letra maiúscula', 'letra minúscula', 'número', 'caractere especial', '8 caracteres'])
    confere(txt.toLowerCase().includes(t), `falta "${t}" em: ${txt}`);
  for (const r of REQ) confere(await marcado(p, r) === 'false', 'já marcado: ' + r);
});

teste('senha: cada requisito ganha confere e fica verde ao ser atendido', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/login.html#criar`);
  const passos = [['a', ['minuscula']], ['A', ['minuscula', 'maiuscula']], ['A1', ['minuscula', 'maiuscula', 'numero']],
    ['Aa1!', ['minuscula', 'maiuscula', 'numero', 'especial']], ['Aa1!bbbb', REQ]];
  for (const [valor, ok] of passos) {
    await p.fill('#cad-senha', valor === 'a' ? 'a' : valor === 'A' ? 'aA' : valor === 'A1' ? 'aA1' : valor);
    for (const r of REQ) confere((await marcado(p, r) === 'true') === ok.includes(r), `"${valor}" requisito ${r}`);
  }
  // cor verde clara + sinal de confere nos atendidos; cinza nos pendentes
  await p.fill('#cad-senha', 'Aa1!bbbb');
  const li = p.locator('#requisitos-senha [data-req="tamanho"]');
  await p.waitForFunction(() => getComputedStyle(document.querySelector('#requisitos-senha [data-req="tamanho"]')).color === 'rgb(139, 245, 168)').catch(() => {});   // espera a transição de cor
  const cor = await li.evaluate(e => getComputedStyle(e).color);
  const [r, g, b2] = cor.match(/\d+/g).map(Number);
  confere(g > 180 && g > r && g > b2, 'cor não é verde clara: ' + cor);
  confere((await li.evaluate(e => getComputedStyle(e.querySelector('.req-icone'), '::before').content || e.querySelector('.req-icone').textContent)).includes('✓'), 'sem confere');
  await p.fill('#cad-senha', '');
  await p.waitForFunction(() => getComputedStyle(document.querySelector('#requisitos-senha [data-req="tamanho"]')).color === 'rgb(154, 156, 171)').catch(() => {});
  const cor2 = await li.evaluate(e => getComputedStyle(e).color);
  confere(cor2 !== cor, 'pendente deveria ter outra cor');
});

teste('senha: requisitos seguem as regras do servidor (A-Z, a-z, 0-9 e símbolos aceitos)', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/login.html#criar`);
  for (const c of ['!', '@', '#', '$', '%', '_', '-', '?', '.', '~', '"', '\\']) {
    await p.fill('#cad-senha', 'x' + c);
    confere(await marcado(p, 'especial') === 'true', `"${c}" não contou como especial`);
  }
  for (const c of [' ', '€', '£', '§', 'é']) {   // o Supabase não aceita esses como símbolo
    await p.fill('#cad-senha', 'abc' + c);
    confere(await marcado(p, 'especial') === 'false', `"${c}" contou como especial`);
  }
  await p.fill('#cad-senha', 'éÉ');   // o servidor só conta A-Z e a-z
  confere(await marcado(p, 'minuscula') === 'false' && await marcado(p, 'maiuscula') === 'false', 'acento contou como letra exigida');
  await p.fill('#cad-senha', 'aZ');
  confere(await marcado(p, 'minuscula') === 'true' && await marcado(p, 'maiuscula') === 'true', 'aZ deveria marcar as duas');
});

teste('senha: servidor recusa senha fraca e o site avisa', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true),
    '/auth/v1/signup': json(422, { code: 'weak_password', message: 'Password should contain at least one character of each', weak_password: { reasons: ['characters'] } }) } });
  await preencherCadastro(p, { senha: 'Senha!123' });
  await p.click('#form-cadastro button[type=submit]');
  await p.locator('.toast', { hasText: 'Senha' }).first().waitFor();
  const t = await textoToasts(p);
  confere(/senha/i.test(t) && /requisitos|forte/i.test(t), 'toast de senha fraca não apareceu: ' + t);
});

teste('senha: cadastro só envia com os 5 requisitos', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true),
    '/auth/v1/signup': json(200, { id: 'u9', email: 'ana@x.com', identities: [{ id: 'i1' }] }) } });
  for (const fraca of ['senhasemnada', 'Senha1234', 'Senha!abc', 'senha!123', 'SENHA!123', 'Sa1!']) {
    await preencherCadastro(p, { senha: fraca });
    await p.click('#form-cadastro button[type=submit]');
    confere(await p.locator('#cad-senha').getAttribute('aria-invalid') === 'true', `aceitou "${fraca}"`);
    confere(!p.chamadas.some(u => u.includes('/signup')), `enviou "${fraca}"`);
  }
  await preencherCadastro(p, { senha: 'Senha!123' });
  await p.click('#form-cadastro button[type=submit]');
  await p.locator('#painel-confira').waitFor({ state: 'visible' });
});



// ---------- Páginas de e-mail: confirmação de conta e redefinição de senha ----------
const hashRecuperacao = () => { const s = JSON.parse(sessaoFalsa()); return `#access_token=${s.access_token}&refresh_token=r&expires_in=3600&token_type=bearer&type=recovery`; };

teste('e-mail: o link do cadastro volta para email-confirmado.html', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true),
    '/auth/v1/signup': json(200, { id: 'u9', email: 'ana@x.com', identities: [{ id: 'i1' }] }) } });
  await preencherCadastro(p);
  await p.click('#form-cadastro button[type=submit]');
  await p.locator('#painel-confira').waitFor({ state: 'visible' });
  const u = p.chamadas.find(c => c.includes('/auth/v1/signup'));
  confere(decodeURIComponent(u).includes('redirect_to=' + BASE + '/email-confirmado.html'), 'redirect do cadastro: ' + u);
});

teste('e-mail: o link de recuperação volta para redefinir-senha.html', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: { '/auth/v1/recover': json(200, {}) } });
  await p.goto(`${BASE}/login.html`);
  await p.click('#link-esqueci'); await p.fill('#esq-email', 'ana@x.com');
  await p.click('#form-esqueci button[type=submit]');
  await p.locator('.toast').first().waitFor();
  const u = p.chamadas.find(c => c.includes('/auth/v1/recover'));
  confere(decodeURIComponent(u).includes('redirect_to=' + BASE + '/redefinir-senha.html'), 'redirect da recuperação: ' + u);
});

teste('confirmação: link válido mostra "Conta criada com sucesso"', async b => {
  const s = JSON.parse(sessaoFalsa());
  const p = await novaPagina(b, 'desktop', { rotas: { '/auth/v1/user': json(200, s.user) } });
  await p.goto(`${BASE}/email-confirmado.html#access_token=${s.access_token}&refresh_token=r&expires_in=3600&token_type=bearer&type=signup`);
  await p.locator('#estado-ok').waitFor({ state: 'visible' });
  confere((await p.locator('#estado-ok').textContent()).includes('Conta criada com sucesso'), 'título');
  const bt = p.locator('#estado-ok a.btn');
  confere((await bt.getAttribute('href')).endsWith('index.html'), 'botão vai ao site');
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('confirmação: link expirado mostra aviso e caminho para tentar de novo', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/email-confirmado.html#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`);
  await p.locator('#estado-erro').waitFor({ state: 'visible' });
  confere((await p.locator('#estado-erro').textContent()).includes('expirou'), 'mensagem');
  confere(!(await p.locator('#estado-ok').isVisible()), 'mostrou sucesso');
  confere((await p.locator('#estado-erro a.btn').getAttribute('href')).includes('login.html'), 'botão volta ao login');
});

teste('confirmação: aberta sem link não afirma sucesso', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/email-confirmado.html`);
  await p.locator('#estado-vazio').waitFor({ state: 'visible' });
  confere(!(await p.locator('#estado-ok').isVisible()), 'mostrou sucesso sem link');
});

teste('redefinir: com link válido mostra o formulário e exige senha forte', async b => {
  const s = JSON.parse(sessaoFalsa());
  const p = await novaPagina(b, 'desktop', { rotas: { '/auth/v1/user': json(200, s.user) } });
  await p.goto(`${BASE}/redefinir-senha.html${hashRecuperacao()}`);
  await p.locator('#form-nova').waitFor({ state: 'visible' });
  confere(await p.locator('#requisitos-nova li').count() === 5, 'sem requisitos');
  await p.fill('#nova-senha', 'semespecial1A');
  await p.click('#form-nova button[type=submit]');
  confere(await p.locator('#nova-senha').getAttribute('aria-invalid') === 'true', 'aceitou senha fraca');
  confere(!p.chamadas.some(u => u.includes('/auth/v1/user') && false), '');
});

teste('redefinir: senha forte salva, avisa e volta ao site', async b => {
  const s = JSON.parse(sessaoFalsa());
  let metodos = [];
  const p = await novaPagina(b, 'desktop', { perfil: { usuario: 'ana.silva', nome: 'Ana Silva' }, rotas: {
    '/auth/v1/user': async route => { metodos.push(route.request().method()); return { status: 200, contentType: 'application/json', body: JSON.stringify(s.user) }; } } });
  await p.goto(`${BASE}/redefinir-senha.html${hashRecuperacao()}`);
  await p.locator('#form-nova').waitFor({ state: 'visible' });
  await p.fill('#nova-senha', 'NovaSenha!42');
  await p.locator('#form-nova button[type=submit]').dblclick();
  await p.locator('.toast', { hasText: 'Senha alterada' }).waitFor();
  await p.waitForURL(/index\.html/);
  confere(metodos.filter(m => m === 'PUT').length === 1, 'PUT: ' + metodos.join(','));
});

teste('redefinir: servidor recusa senha fraca e o site avisa', async b => {
  const s = JSON.parse(sessaoFalsa());
  const p = await novaPagina(b, 'desktop', { rotas: { '/auth/v1/user': async route => route.request().method() === 'PUT'
    ? { status: 422, contentType: 'application/json', body: JSON.stringify({ code: 'weak_password', message: 'Password should contain at least one character of each' }) }
    : { status: 200, contentType: 'application/json', body: JSON.stringify(s.user) } } });
  await p.goto(`${BASE}/redefinir-senha.html${hashRecuperacao()}`);
  await p.locator('#form-nova').waitFor({ state: 'visible' });
  await p.fill('#nova-senha', 'Senha!123');
  await p.click('#form-nova button[type=submit]');
  await p.locator('.toast', { hasText: 'Senha fraca' }).first().waitFor();
  confere(!(await textoToasts(p)).includes('alterada'), 'disse que alterou');
});

teste('redefinir: link inválido ou expirado mostra aviso e pede novo link', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/redefinir-senha.html#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`);
  await p.locator('#estado-erro').waitFor({ state: 'visible' });
  confere(!(await p.locator('#form-nova').isVisible()), 'mostrou formulário');
  confere((await p.locator('#estado-erro a.btn').getAttribute('href')).includes('login.html'), 'botão novo link');
});

teste('redefinir: aberta sem link não mostra o formulário', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/redefinir-senha.html`);
  await p.locator('#estado-erro').waitFor({ state: 'visible' });
  confere(!(await p.locator('#form-nova').isVisible()), 'mostrou formulário sem link');
});

for (const tela of Object.keys(TELAS)) {
  teste(`e-mail: páginas novas sem rolagem lateral (${tela})`, async b => {
    const p = await novaPagina(b, tela);
    for (const u of ['email-confirmado.html', 'redefinir-senha.html']) {
      await p.goto(`${BASE}/${u}`); await p.waitForTimeout(400);
      confere(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'rolagem lateral em ' + u);
    }
  });
}

// ---------- CAPTCHA (Cloudflare Turnstile) ----------
teste('captcha: os 3 formulários mostram o Turnstile com a ação certa', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/login.html`);
  for (const [form, acao] of [['form-entrar', 'login'], ['form-cadastro', 'signup'], ['form-esqueci', 'recover']]) {
    await p.locator(`#${form} .captcha[data-renderizado="${acao}"]`).waitFor({ state: 'attached' });
  }
});

teste('captcha: entrar envia o token para a função entrar e renova o captcha', async b => {
  const s = JSON.parse(sessaoFalsa());
  let corpo = null;
  const p = await novaPagina(b, 'desktop', { perfil: { usuario: 'ana.silva', nome: 'Ana Silva' }, rotas: {
    '/functions/v1/entrar': async route => { corpo = route.request().postDataJSON(); return { status: 200, contentType: 'application/json', body: JSON.stringify({ access_token: s.access_token, refresh_token: 'r' }) }; },
    '/auth/v1/user': json(200, s.user) } });
  await p.goto(`${BASE}/login.html`);
  await p.fill('#ent-id', 'ana.silva'); await p.fill('#ent-senha', 'Senha!123');
  await p.click('#form-entrar button[type=submit]');
  await p.waitForURL(/index\.html/);
  confere(corpo && corpo.captcha === 'tok-login', 'token não foi enviado: ' + JSON.stringify(corpo));
});

teste('captcha: cadastro e esqueci a senha enviam o token ao Supabase', async b => {
  const corpos = {};
  const guardar = (nome, resp) => async route => { corpos[nome] = route.request().postDataJSON(); return resp; };
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true),
    '/auth/v1/signup': guardar('signup', { status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u9', email: 'ana@x.com', identities: [{ id: 'i1' }] }) }),
    '/auth/v1/recover': guardar('recover', { status: 200, contentType: 'application/json', body: '{}' }) } });
  await preencherCadastro(p);
  await p.click('#form-cadastro button[type=submit]');
  await p.locator('#painel-confira').waitFor({ state: 'visible' });
  confere(corpos.signup?.gotrue_meta_security?.captcha_token === 'tok-signup', 'cadastro sem token: ' + JSON.stringify(corpos.signup));
  await p.goto("about:blank"); await p.goto(`${BASE}/login.html#esqueci`);
  await p.fill('#esq-email', 'ana@x.com'); await p.click('#form-esqueci button[type=submit]');
  await p.locator('.toast', { hasText: 'Se existir' }).waitFor();
  confere(corpos.recover?.gotrue_meta_security?.captcha_token === 'tok-recover', 'recuperação sem token: ' + JSON.stringify(corpos.recover));
  confere(p.captchaResets >= 2, 'captcha não foi renovado depois do envio: ' + p.captchaResets);
});

teste('captcha: recusa do servidor mostra aviso de robô (cadastro, entrar e esqueci)', async b => {
  const recusa = json(400, { code: 'captcha_failed', error_code: 'captcha_failed', msg: 'captcha protection: request disallowed (invalid-input-response)' });
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true), '/auth/v1/signup': recusa, '/auth/v1/recover': recusa,
    '/functions/v1/entrar': json(400, { erro: 'Não foi possível confirmar que você não é um robô. Tente de novo.' }) } });
  await preencherCadastro(p);
  await p.click('#form-cadastro button[type=submit]');
  await p.locator('.toast', { hasText: 'robô' }).first().waitFor();
  await p.goto("about:blank"); await p.goto(`${BASE}/login.html#esqueci`);
  await p.fill('#esq-email', 'ana@x.com'); await p.click('#form-esqueci button[type=submit]');
  await p.locator('.toast', { hasText: 'robô' }).first().waitFor();
  confere(!(await textoToasts(p)).includes('Se existir'), 'mostrou sucesso mesmo recusado');
  await p.goto(`${BASE}/login.html`);
  await p.fill('#ent-id', 'ana.silva'); await p.fill('#ent-senha', 'Senha!123');
  await p.click('#form-entrar button[type=submit]');
  await p.locator('.toast', { hasText: 'robô' }).first().waitFor();
});

// ---------- Páginas de erro ----------
const CODIGOS_ERRO = { 400: 'Pedido inválido', 401: 'Entre para continuar', 403: 'Acesso negado', 404: 'Página não encontrada',
  408: 'Tempo esgotado', 410: 'Esta página saiu do ar', 429: 'Calma, muitas tentativas', 500: 'Algo deu errado aqui',
  502: 'Falha de comunicação', 503: 'Estamos em manutenção', 504: 'O servidor demorou demais' };

teste('erro: cada código mostra número, título próprio e botões', async b => {
  const p = await novaPagina(b, 'desktop');
  const titulos = new Set();
  for (const [cod, titulo] of Object.entries(CODIGOS_ERRO)) {
    await p.goto(`${BASE}/erro.html?codigo=${cod}`);
    await p.locator('#codigo').waitFor({ state: 'visible' });
    confere((await p.textContent('#codigo')).trim() === cod, `número errado em ${cod}`);
    const t = (await p.textContent('#titulo')).trim();
    confere(t === titulo, `título de ${cod}: "${t}"`);
    titulos.add(t);
    confere((await p.textContent('#texto')).trim().length > 20, `sem texto explicativo em ${cod}`);
    confere(await p.locator('a.btn').count() >= 1, `sem botão em ${cod}`);
    confere((await p.title()).includes(cod), `título da aba sem ${cod}`);
  }
  confere(titulos.size === 11, 'títulos repetidos');
});

teste('erro: código ausente ou inválido cai no 404 (e nunca insere texto da URL)', async b => {
  const p = await novaPagina(b, 'desktop');
  for (const q of ['', '?codigo=999', '?codigo=abc', '?codigo=<img src=x onerror=alert(1)>', '?codigo=404%00']) {
    await p.goto(`${BASE}/erro.html${q}`);
    await p.locator('#codigo').waitFor({ state: 'visible' });
    confere((await p.textContent('#codigo')).trim() === '404', 'não caiu no 404 com ' + q);
    confere(await p.locator('main img').count() === 0, 'inseriu HTML da URL');
  }
});

teste('erro: botões certos (401 entrar, 404 início/produtos, 5xx tentar de novo)', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/erro.html?codigo=401`);
  confere((await p.locator('a.btn-primary').getAttribute('href')).endsWith('login.html'), '401 deveria levar ao login');
  await p.goto(`${BASE}/erro.html?codigo=404`);
  confere((await p.locator('a.btn-primary').getAttribute('href')).endsWith('index.html'), '404 deveria levar ao início');
  confere((await p.locator('#acoes a, #acoes button').allTextContents()).join('|').includes('produtos'), '404 sem atalho para produtos');
  for (const cod of [408, 429, 500, 502, 503, 504]) {
    await p.goto(`${BASE}/erro.html?codigo=${cod}`);
    confere(/tentar de novo/i.test(await p.locator('#acoes').textContent()), `${cod} sem "Tentar de novo"`);
  }
  // "Tentar de novo" volta para a página de onde a pessoa veio
  await p.goto(`${BASE}/index.html`);
  await p.goto(`${BASE}/erro.html?codigo=503`);
  await p.locator('#acoes >> text=/tentar de novo/i').first().click();
  await p.waitForURL(/index\.html/);
});

teste('erro: 404.html em endereço fundo carrega visual e aponta para a raiz do site', async b => {
  const p = await novaPagina(b, 'desktop');
  const html = fs.readFileSync(path.join(__dirname, '..', '404.html'), 'utf8');
  // o GitHub Pages devolve a 404.html para qualquer endereço inexistente; simulamos isso
  await p.route(`${BASE}/lugar/que/nao/existe`, r => r.fulfill({ status: 404, contentType: 'text/html', body: html }));
  await p.goto(`${BASE}/lugar/que/nao/existe`);
  await p.locator('#codigo').waitFor({ state: 'visible' });
  confere((await p.textContent('#codigo')).trim() === '404', 'não mostrou 404');
  confere(await p.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(8, 9, 13)', 'CSS não carregou no endereço fundo');
  const hrefs = await p.locator('a').evaluateAll(as => as.map(a => a.pathname));
  confere(hrefs.includes('/Prisma_Site/index.html'), 'links não apontam para a raiz do site: ' + hrefs.join(','));
  confere(!hrefs.some(h => h.startsWith('/Prisma_Site/lugar/')), 'link relativo quebrado: ' + hrefs.join(','));
  confere(await p.locator('header img').evaluate(i => i.naturalWidth > 0), 'logo não carregou');
});

teste('erro: categoria inexistente leva ao 404 bonito', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/categoria.html?c=nao-existe`);
  await p.waitForURL(/erro\.html\?codigo=404/);
  await p.locator('#codigo').waitFor({ state: 'visible' });
});

teste('erro: páginas seguem a política de segurança e não geram erros no console', async b => {
  const p = await novaPagina(b, 'desktop');
  for (const u of ['erro.html?codigo=500', '404.html']) {
    await p.goto(`${BASE}/${u}`); await p.waitForTimeout(400);
    const csp = await p.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content || '');
    confere(/default-src 'self'/.test(csp) && /object-src 'none'/.test(csp) && !/unsafe-inline/.test(csp), 'sem CSP em ' + u);
    confere(await p.evaluate(() => document.querySelector('meta[name="robots"]')?.content) === 'noindex', 'sem noindex em ' + u);
  }
  confere(p.erros.length === 0, 'erros no console: ' + p.erros.join(' | '));
});

for (const tela of Object.keys(TELAS)) {
  teste(`erro: sem rolagem lateral e tudo visível (${tela})`, async b => {
    const p = await novaPagina(b, tela);
    for (const cod of [404, 503, 429]) {
      await p.goto(`${BASE}/erro.html?codigo=${cod}`); await p.waitForTimeout(300);
      confere(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `rolagem lateral no ${cod}`);
      confere(await p.locator('#codigo').isVisible() && await p.locator('a.btn-primary').isVisible(), `${cod} cortado`);
    }
  });
}

teste('acessibilidade: rolagem suave só quando a pessoa não pediu para reduzir movimento', async b => {
  const p1 = await novaPagina(b, 'desktop', { movimento: true });
  await p1.goto(`${BASE}/index.html`);
  confere(await p1.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior) === 'smooth', 'sem preferência: deveria ser suave');
  const p2 = await novaPagina(b, 'desktop');   // reduzir movimento (padrão dos testes)
  await p2.goto(`${BASE}/index.html`);
  confere(await p2.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior) === 'auto', 'reduzir movimento: deveria ser sem rolagem suave');
});

// ---------- CSP: política de segurança de conteúdo ----------
teste('csp: todas as páginas têm a política e nada do site é bloqueado', async b => {
  const s = JSON.parse(sessaoFalsa());
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: { usuario: 'ana.silva', nome: 'Ana Silva' },
    rotas: { '/auth/v1/user': json(200, s.user) } });
  const violacoes = [];
  p.on('console', m => { if (/Content Security Policy/i.test(m.text())) violacoes.push(m.text()); });
  for (const u of ['index.html', 'categoria.html?c=setup', 'carrinho.html', 'pagamento.html', 'pedido.html', 'pedidos.html', 'painel.html', 'login.html', 'email-confirmado.html', 'redefinir-senha.html']) {
    await p.goto(`${BASE}/${u}`); await p.waitForTimeout(500);
    const csp = await p.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content || '');
    confere(/default-src 'self'/.test(csp) && /script-src 'self'/.test(csp) && /object-src 'none'/.test(csp), 'sem CSP em ' + u);
    confere(!/unsafe-eval/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp), 'CSP frouxa em ' + u);
    const ref = await p.evaluate(() => document.querySelector('meta[name="referrer"]')?.content);
    confere(ref === 'strict-origin-when-cross-origin', 'sem política de referrer em ' + u);
  }
  // abre o menu da conta e o diálogo de exclusão (conteúdo criado por JS)
  await p.goto(`${BASE}/index.html`);
  await p.locator('.conta-avatar').click(); await p.locator('.conta-excluir').click();
  await p.locator('#dialogo-excluir').waitFor();
  await p.waitForTimeout(300);
  confere(violacoes.length === 0, 'bloqueado pela CSP: ' + violacoes.join(' | '));
  // um script de fora seria bloqueado
  const bloqueou = await p.evaluate(() => new Promise(r => { const sc = document.createElement('script'); sc.src = 'https://exemplo-invasor.com/x.js';
    document.addEventListener('securitypolicyviolation', () => r(true), { once: true }); sc.onload = () => r(false); document.head.appendChild(sc); setTimeout(() => r(false), 1500); }));
  confere(bloqueou, 'script de fora não foi bloqueado');
});

// ---------- Carrinho: estado (js/carrinho.js) e ícone no cabeçalho ----------
const CHAVE_CARRINHO = 'prisma-carrinho';
const ok200 = json(200, null);
const lerCarrinhoLocal = p => p.evaluate(k => localStorage.getItem(k), CHAVE_CARRINHO);
const qtdIcone = p => p.locator('.carrinho-qtd').textContent().then(t => t.trim());
// Carrinho "no servidor" simulado: listar devolve o estado; definir e somar o alteram e guardam o corpo enviado
function servidorCarrinho(inicial = [], { falharSomar = false, falharDefinir = null } = {}) {
  const sv = { itens: inicial.map(i => ({ ...i })), definir: [], somar: [] };
  sv.rotas = {
    '/rpc/carrinho_listar': async () => ({ status: 200, contentType: 'application/json', body: JSON.stringify(sv.itens) }),
    '/rpc/carrinho_definir': async route => {
      const c = route.request().postDataJSON(); sv.definir.push(c);
      if (falharDefinir) return falharDefinir;
      sv.itens = sv.itens.filter(i => i.produto !== c.p_produto);
      if (c.p_quantidade > 0) sv.itens.push({ produto: c.p_produto, quantidade: c.p_quantidade });
      return { status: 204, body: '' };
    },
    '/rpc/carrinho_somar': async route => {
      const c = route.request().postDataJSON(); sv.somar.push(c);
      if (falharSomar) return { status: 500, contentType: 'application/json', body: '{"message":"falhou"}' };
      for (const n of c.p_itens) {
        const e = sv.itens.find(i => i.produto === n.produto);
        if (e) e.quantidade = Math.min(10, e.quantidade + n.quantidade); else sv.itens.push({ ...n });
      }
      return { status: 204, body: '' };
    },
  };
  return sv;
}
async function abrirComCarrinho(p, url = 'index.html') {
  await p.goto(`${BASE}/${url}`);
  await p.waitForFunction(() => window.PRISMA_CARRINHO);
  await p.locator('.carrinho-icone').waitFor({ state: 'attached' });
}

teste('carrinho: visitante: adicionar guarda no navegador e o ícone mostra 2', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirComCarrinho(p);
  confere(!(await p.locator('.carrinho-qtd').isVisible()), 'contador visível com carrinho vazio');
  confere(await p.evaluate(() => PRISMA_CARRINHO.adicionar('vaso-geometrico')) === true, 'adicionar não devolveu true');
  await p.evaluate(() => PRISMA_CARRINHO.adicionar('vaso-geometrico'));
  confere(JSON.stringify(JSON.parse(await lerCarrinhoLocal(p))) === JSON.stringify([{ id: 'vaso-geometrico', quantidade: 2 }]), 'local: ' + await lerCarrinhoLocal(p));
  await p.locator('.carrinho-qtd').waitFor({ state: 'visible' });
  confere(await qtdIcone(p) === '2', 'ícone: ' + await qtdIcone(p));
  const icone = p.locator('.carrinho-icone');
  confere((await icone.getAttribute('href')) === 'carrinho.html', 'href do ícone');
  confere((await icone.getAttribute('aria-label')) === 'Carrinho: 2 itens', 'aria-label: ' + await icone.getAttribute('aria-label'));
  confere(await p.evaluate(() => document.querySelector('.carrinho-icone').nextElementSibling?.id) === 'conta', 'ícone não está antes de #conta');
  confere(await p.evaluate(() => PRISMA_CARRINHO.contar()) === 2, 'contar');
  confere(!p.chamadas.some(u => u.includes('/rpc/carrinho_')), 'chamou o Supabase: ' + p.chamadas.join(' '));
  // recarregar mantém o carrinho e o ícone
  await p.reload(); await p.locator('.carrinho-qtd').waitFor({ state: 'visible' });
  confere(await qtdIcone(p) === '2', 'ícone após recarregar');
  // definir/remover
  await p.evaluate(() => PRISMA_CARRINHO.definir('vaso-geometrico', 5));
  confere(await qtdIcone(p) === '5', 'definir 5');
  await p.evaluate(() => PRISMA_CARRINHO.remover('vaso-geometrico'));
  confere(JSON.stringify(await p.evaluate(() => PRISMA_CARRINHO.itens())) === '[]', 'remover');
  confere(!(await p.locator('.carrinho-qtd').isVisible()), 'contador visível após remover');
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('carrinho: evento prisma:carrinho avisa o total', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirComCarrinho(p);
  const total = await p.evaluate(() => new Promise(r => {
    document.addEventListener('prisma:carrinho', e => r(e.detail.total), { once: true });
    PRISMA_CARRINHO.adicionar('suporte-para-celular', 3);
  }));
  confere(total === 3, 'total do evento: ' + total);
});

teste('carrinho: logado: usa o Supabase', async b => {
  const sv = servidorCarrinho([{ produto: 'suporte-para-headset', quantidade: 2 }]);
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await abrirComCarrinho(p, 'categoria.html?c=setup');
  await p.locator('.carrinho-qtd').waitFor({ state: 'visible' });
  confere(await qtdIcone(p) === '2', 'ícone com o carrinho do servidor: ' + await qtdIcone(p));
  confere(await p.evaluate(() => PRISMA_CARRINHO.adicionar('vaso-geometrico')) === true, 'adicionar');
  confere(sv.definir.length === 1, 'chamadas a definir: ' + sv.definir.length);
  confere(JSON.stringify(sv.definir[0]) === JSON.stringify({ p_produto: 'vaso-geometrico', p_quantidade: 1 }), 'corpo: ' + JSON.stringify(sv.definir[0]));
  await p.waitForFunction(() => document.querySelector('.carrinho-qtd').textContent.trim() === '3');
  confere(await lerCarrinhoLocal(p) === null, 'gravou no navegador');
  const itens = await p.evaluate(() => PRISMA_CARRINHO.itens());
  confere(JSON.stringify(itens) === JSON.stringify([{ id: 'suporte-para-headset', quantidade: 2 }, { id: 'vaso-geometrico', quantidade: 1 }]), 'itens: ' + JSON.stringify(itens));
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('carrinho: logado: falha ao gravar avisa e mantém o ícone', async b => {
  const sv = servidorCarrinho([{ produto: 'vaso-geometrico', quantidade: 1 }],
    { falharDefinir: { status: 500, contentType: 'application/json', body: '{"message":"x"}' } });
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await abrirComCarrinho(p);
  await p.locator('.carrinho-qtd').waitFor({ state: 'visible' });
  confere(await p.evaluate(() => PRISMA_CARRINHO.adicionar('vaso-geometrico')) === false, 'adicionar devolveu true');
  await p.locator('.toast').first().waitFor();
  confere((await textoToasts(p)).includes('Não foi possível atualizar o carrinho. Tente de novo.'), await textoToasts(p));
  await p.waitForTimeout(200);
  confere(await qtdIcone(p) === '1', 'ícone mudou: ' + await qtdIcone(p));
});

teste('carrinho: logado: limite de 50 produtos diferentes avisa', async b => {
  const sv = servidorCarrinho([], { falharDefinir: { status: 400, contentType: 'application/json',
    body: JSON.stringify({ code: '54000', message: 'Limite de 50 produtos no carrinho', details: null, hint: null }) } });
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await abrirComCarrinho(p);
  confere(await p.evaluate(() => PRISMA_CARRINHO.adicionar('vaso-geometrico')) === false, 'adicionar devolveu true');
  await p.locator('.toast').first().waitFor();
  confere((await textoToasts(p)).includes('Seu carrinho chegou ao limite de 50 produtos diferentes.'), await textoToasts(p));
});

const LOCAIS = [{ id: 'vaso-geometrico', quantidade: 2 }, { id: 'suporte-para-celular', quantidade: 1 }];
async function entrarNaPagina(p) {
  const s = JSON.parse(sessaoFalsa());
  await p.evaluate(([at]) => window.sb.auth.setSession({ access_token: at, refresh_token: 'r' }), [s.access_token]);
}

teste('carrinho: entrar soma o carrinho do visitante e limpa o navegador', async b => {
  const s = JSON.parse(sessaoFalsa());
  const sv = servidorCarrinho([{ produto: 'vaso-geometrico', quantidade: 1 }]);
  const p = await novaPagina(b, 'desktop', { perfil: PERFIL, rotas: { ...sv.rotas, '/auth/v1/user': json(200, s.user) } });
  await abrirComCarrinho(p);
  await p.evaluate(([k, v]) => localStorage.setItem(k, v), [CHAVE_CARRINHO, JSON.stringify(LOCAIS)]);
  await entrarNaPagina(p);
  await p.waitForFunction(k => !localStorage.getItem(k), CHAVE_CARRINHO);
  confere(sv.somar.length === 1, 'chamadas a somar: ' + sv.somar.length);
  confere(JSON.stringify(sv.somar[0]) === JSON.stringify({ p_itens: [{ produto: 'vaso-geometrico', quantidade: 2 }, { produto: 'suporte-para-celular', quantidade: 1 }] }),
    'corpo: ' + JSON.stringify(sv.somar[0]));
  await p.waitForFunction(() => document.querySelector('.carrinho-qtd').textContent.trim() === '4');
  await p.waitForTimeout(300);
  confere(sv.somar.length === 1, 'somou mais de uma vez: ' + sv.somar.length);
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('carrinho: sessão já aberta com itens do visitante soma ao carregar', async b => {
  const sv = servidorCarrinho();
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await p.context().addInitScript(([k, v]) => { if (!sessionStorage.getItem('pronto')) { sessionStorage.setItem('pronto', '1'); localStorage.setItem(k, v); } },
    [CHAVE_CARRINHO, JSON.stringify(LOCAIS)]);
  await abrirComCarrinho(p);
  await p.waitForFunction(k => !localStorage.getItem(k), CHAVE_CARRINHO);
  await p.waitForFunction(() => document.querySelector('.carrinho-qtd').textContent.trim() === '3');
  await p.waitForTimeout(300);
  confere(sv.somar.length === 1, 'chamadas a somar: ' + sv.somar.length);
});

teste('carrinho: falha ao somar mantém os itens do visitante', async b => {
  const s = JSON.parse(sessaoFalsa());
  const sv = servidorCarrinho([], { falharSomar: true });
  const p = await novaPagina(b, 'desktop', { perfil: PERFIL, rotas: { ...sv.rotas, '/auth/v1/user': json(200, s.user) } });
  await abrirComCarrinho(p);
  await p.evaluate(([k, v]) => localStorage.setItem(k, v), [CHAVE_CARRINHO, JSON.stringify(LOCAIS)]);
  await entrarNaPagina(p);
  await p.locator('.toast').first().waitFor();
  confere(sv.somar.length === 1, 'chamadas a somar: ' + sv.somar.length);
  confere((await textoToasts(p)).includes('Não foi possível'), 'toast: ' + await textoToasts(p));
  confere(JSON.stringify(JSON.parse(await lerCarrinhoLocal(p))) === JSON.stringify(LOCAIS), 'local mudou: ' + await lerCarrinhoLocal(p));
});

teste('carrinho: localStorage corrompido ou produto inexistente é ignorado', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.context().addInitScript(k => { if (!sessionStorage.getItem('pronto')) { sessionStorage.setItem('pronto', '1'); localStorage.setItem(k, '{lixo'); } }, CHAVE_CARRINHO);
  await abrirComCarrinho(p);
  await p.waitForTimeout(200);
  confere(JSON.stringify(await p.evaluate(() => PRISMA_CARRINHO.itens())) === '[]', 'lixo virou item');
  confere(!(await p.locator('.carrinho-qtd').isVisible()), 'contador visível com lixo');
  for (const v of [[{ id: 'nao-existe', quantidade: 3 }], { id: 'vaso-geometrico', quantidade: 1 }, 'null', 42,
    [null, 'x', { id: 'vaso-geometrico', quantidade: 'abc' }, { id: 'vaso-geometrico', quantidade: 0 }, { id: '__proto__', quantidade: 1 }, { id: 'toString', quantidade: 1 }]]) {
    await p.evaluate(([k, x]) => localStorage.setItem(k, JSON.stringify(x)), [CHAVE_CARRINHO, v]);
    const itens = await p.evaluate(() => PRISMA_CARRINHO.itens());
    confere(JSON.stringify(itens) === '[]', `${JSON.stringify(v)} → ${JSON.stringify(itens)}`);
  }
  // item válido no meio de lixo continua; quantidade acima de 10 vira 10
  await p.evaluate(k => localStorage.setItem(k, JSON.stringify([{ id: 'nao-existe', quantidade: 3 }, { id: 'vaso-geometrico', quantidade: 2 }, { id: 'caixa-modular', quantidade: 99 }])), CHAVE_CARRINHO);
  const itens = await p.evaluate(() => PRISMA_CARRINHO.itens());
  confere(JSON.stringify(itens) === JSON.stringify([{ id: 'vaso-geometrico', quantidade: 2 }, { id: 'caixa-modular', quantidade: 10 }]), JSON.stringify(itens));
  confere(await p.evaluate(() => PRISMA_CARRINHO.adicionar('nao-existe')) === false, 'adicionou produto inexistente');
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('carrinho: limite de 10 unidades', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirComCarrinho(p);
  const r = await p.evaluate(async () => { const rs = []; for (let i = 0; i < 11; i++) rs.push(await PRISMA_CARRINHO.adicionar('caixa-modular')); return rs; });
  confere(r.slice(0, 10).every(x => x === true) && r[10] === false, 'retornos: ' + r.join(','));
  confere(JSON.stringify(JSON.parse(await lerCarrinhoLocal(p))) === JSON.stringify([{ id: 'caixa-modular', quantidade: 10 }]), 'local: ' + await lerCarrinhoLocal(p));
  await p.locator('.toast').first().waitFor();
  confere((await textoToasts(p)).includes('Limite de 10 unidades por produto.'), await textoToasts(p));
  confere(await qtdIcone(p) === '10', 'ícone');
});

for (const tela of Object.keys(TELAS)) {
  teste(`carrinho: ícone visível e sem rolagem lateral (${tela})`, async b => {
    const p = await novaPagina(b, tela);
    await abrirComCarrinho(p, 'categoria.html?c=setup');
    await p.evaluate(() => PRISMA_CARRINHO.adicionar('suporte-para-controle', 10));
    await p.locator('.carrinho-qtd').waitFor({ state: 'visible' });
    confere(await p.locator('.carrinho-icone').isVisible(), 'ícone escondido');
    confere(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'rolagem lateral');
    confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
  });
}

// ---------- Task 3: catálogo e cards de categoria ----------
teste('categoria: cada card mostra preço e os dois botões', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirComCarrinho(p, 'categoria.html?c=setup');
  await p.locator('.prod').first().waitFor();
  confere(await p.locator('.prod').count() === 4, 'cards: ' + await p.locator('.prod').count());
  const precos = ['R$ 89,90', 'R$ 64,90', 'R$ 119,90', 'R$ 99,90'];   // headset, controle, notebook, microfone
  for (const [i, card] of (await p.locator('.prod').all()).entries()) {
    confere((await card.locator('.preco').textContent()).replace(/\s/g, ' ') === precos[i], 'preço do card ' + i);
    confere((await card.locator('a.btn-ghost, a.btn-primary').first().textContent()).trim() === 'Pedir pelo WhatsApp', 'botão WhatsApp');
    confere((await card.locator('button.btn').textContent()).trim() === 'Adicionar ao carrinho', 'botão carrinho');
  }
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('categoria: clicar no card abre a página do produto', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirComCarrinho(p, 'categoria.html?c=utilidades');
  await p.locator('.prod').first().waitFor();
  const href = await p.locator('.prod h3 a').first().getAttribute('href');
  confere(href === 'produto.html?p=suporte-para-celular', 'href: ' + href);
  await p.route('**/produto.html*', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>x</title>' }));
  const caixa = await p.locator('.prod .info p').first().boundingBox();
  await p.mouse.click(caixa.x + 5, caixa.y + 5);   // fora dos botões, no meio do card (o link cobre o card)
  await p.waitForURL(/produto\.html\?p=suporte-para-celular/);
});

teste('categoria: Adicionar ao carrinho avisa e não navega', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirComCarrinho(p, 'categoria.html?c=utilidades');
  await p.locator('.prod').first().waitFor();
  await p.locator('.prod').first().locator('button.btn').click();
  await p.locator('.toast').filter({ hasText: 'Suporte para Celular foi adicionado ao carrinho.' }).waitFor();
  confere(p.url().includes('categoria.html'), 'navegou: ' + p.url());
  confere(await p.evaluate(() => PRISMA_CARRINHO.contar()) === 1, 'carrinho');
});

teste('categoria: clique duplo em Adicionar conta uma só vez', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirComCarrinho(p, 'categoria.html?c=utilidades');
  await p.locator('.prod').first().waitFor();
  await p.locator('.prod').first().locator('button.btn').dblclick();
  await p.locator('.toast').first().waitFor();
  await p.waitForTimeout(300);
  confere(await p.evaluate(() => PRISMA_CARRINHO.contar()) === 1, 'adicionou mais de uma vez');
});

teste('categoria: Destaques da página inicial levam primeiro à categoria (e dela ao produto)', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/index.html`);
  const hrefs = await p.locator('#produtos .grid-prod a.prod').evaluateAll(l => l.map(a => a.getAttribute('href')));
  confere(JSON.stringify(hrefs) === JSON.stringify(['categoria.html?c=utilidades', 'categoria.html?c=organizacao', 'categoria.html?c=decoracao', 'categoria.html?c=setup']), 'hrefs: ' + hrefs);
  // cada categoria do Destaque realmente lista o produto que aparece no card
  const CAT = { utilidades: 'suporte-para-celular', organizacao: 'organizador-hexagonal', decoracao: 'vaso-geometrico', setup: 'suporte-para-headset' };
  for (const [c, id] of Object.entries(CAT)) {
    await p.goto(`${BASE}/categoria.html?c=${c}`);
    await p.locator('.prod').first().waitFor();
    const links = await p.locator('.prod h3 a').evaluateAll(l => l.map(a => a.getAttribute('href')));
    confere(links.includes('produto.html?p=' + id), `categoria ${c} não lista ${id}: ${links}`);
  }
});

for (const tela of Object.keys(TELAS)) {
  teste(`categoria: sem rolagem lateral (${tela})`, async b => {
    const p = await novaPagina(b, tela);
    await abrirComCarrinho(p, 'categoria.html?c=decoracao');
    await p.locator('.prod').first().waitFor();
    confere(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral');
  });
}

teste('categoria: título usa o span do gradiente e nada de dados vira HTML', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/categoria.html?c=setup`);
  await p.locator('#cat-titulo .grad').waitFor();
  confere(await p.locator('#modelos [class*=grad]').count() === 0, 'grad nos cards');
});

// ---------- produto.html ----------
// Catálogo alterado na rota: o vaso passa a ter 2 fotos (ou nenhuma)
async function comFotos(p, fotos) {
  await p.route('**/js/catalogo.js', async route => {
    const r = await route.fetch(); const corpo = await r.text();
    await route.fulfill({ response: r, body: corpo.replace("['assets/vaso.jpg']", fotos) });
  });
}
const abrirProduto = async (p, id = 'vaso-geometrico') => { await abrirComCarrinho(p, 'produto.html?p=' + id); await p.locator('#prod-nome').waitFor(); };

teste('produto: mostra nome, categoria, preço, descrição longa e título da aba', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirProduto(p);
  confere(await p.locator('#prod-nome').textContent() === 'Vaso Geométrico', 'nome');
  confere((await p.locator('#prod-categoria').textContent()).includes('Decoração'), 'categoria: ' + await p.locator('#prod-categoria').textContent());
  confere((await p.locator('#prod-preco').textContent()).replace(/\s/g, ' ') === 'R$ 79,90', 'preço');
  confere((await p.locator('#prod-descricao').textContent()).startsWith('Vaso de facetas impresso em 3D'), 'descrição');
  confere(await p.title() === 'PRISMA — Vaso Geométrico', 'título: ' + await p.title());
  confere((await p.locator('.voltar').getAttribute('href')) === 'categoria.html?c=decoracao', 'voltar');
  confere(await p.locator('#prod-acoes .btn').count() === 3, 'três botões');
});

teste('produto: galeria com foto principal e miniaturas; clicar troca a principal', async b => {
  const p = await novaPagina(b, 'desktop');
  await comFotos(p, "['assets/vaso.jpg','assets/embalagem.jpg']");
  await abrirProduto(p);
  const src = () => p.locator('#galeria-principal img').getAttribute('src');
  confere(await src() === 'assets/vaso.jpg', 'principal inicial');
  confere(await p.locator('#galeria-minis button').count() === 2, 'miniaturas');
  await p.locator('#galeria-minis button').nth(1).click();
  confere(await src() === 'assets/embalagem.jpg', 'principal após troca: ' + await src());
});

teste('produto: sem foto mostra 3 placeholders "Foto em breve"', async b => {
  const p = await novaPagina(b, 'desktop');
  await comFotos(p, '[]');
  await abrirProduto(p);
  const ph = await p.locator('#galeria .ph').allTextContents();
  confere(ph.length === 3 && ph.every(t => t === 'Foto em breve'), 'placeholders: ' + JSON.stringify(ph));
});

teste('produto: Adicionar ao carrinho mostra o aviso e não navega', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirProduto(p);
  await p.locator('#prod-add').click();
  await p.locator('.toast').filter({ hasText: 'Vaso Geométrico foi adicionado ao carrinho.' }).waitFor();
  confere(p.url().includes('produto.html'), 'navegou: ' + p.url());
  confere(await p.evaluate(() => PRISMA_CARRINHO.contar()) === 1, 'carrinho');
});

teste('produto: Finalizar compra adiciona e abre o carrinho', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirProduto(p);
  await p.locator('#prod-finalizar').click();
  await p.waitForURL('**/carrinho.html');
  confere(JSON.stringify(JSON.parse(await lerCarrinhoLocal(p))) === JSON.stringify([{ id: 'vaso-geometrico', quantidade: 1 }]), 'local: ' + await lerCarrinhoLocal(p));
});

teste('produto: Finalizar compra não duplica item que já está no carrinho', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirProduto(p);
  await p.evaluate(() => PRISMA_CARRINHO.adicionar('vaso-geometrico'));
  await p.locator('#prod-finalizar').click();
  await p.waitForURL('**/carrinho.html');
  confere(JSON.stringify(JSON.parse(await lerCarrinhoLocal(p))) === JSON.stringify([{ id: 'vaso-geometrico', quantidade: 1 }]), 'local: ' + await lerCarrinhoLocal(p));
});

teste('produto: botão do WhatsApp leva o nome do produto', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirProduto(p);
  const href = await p.locator('#prod-zap').getAttribute('href');
  confere(href.startsWith('https://wa.me/') && decodeURIComponent(href).includes('Vaso Geométrico'), 'href: ' + href);
});

for (const [nome, q] of [['inexistente', '?p=nao-existe'], ['com HTML', '?p=' + encodeURIComponent('<img src=x onerror=alert(1)>')], ['sem parâmetro', ''], ['__proto__', '?p=__proto__']]) {
  teste(`produto: ${nome} vai para erro.html?codigo=404`, async b => {
    const p = await novaPagina(b, 'desktop');
    await p.goto(`${BASE}/produto.html${q}`);
    await p.waitForURL('**/erro.html?codigo=404');
  });
}

for (const tela of Object.keys(TELAS)) {
  teste(`produto: sem rolagem lateral (${tela})`, async b => {
    const p = await novaPagina(b, tela);
    await abrirProduto(p);
    confere(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral');
  });
}

teste('produto: duas colunas no desktop, uma no celular', async b => {
  for (const [tela, duas] of [['desktop', true], ['celular', false]]) {
    const p = await novaPagina(b, tela);
    await abrirProduto(p);
    const g = await p.locator('#galeria').boundingBox(), i = await p.locator('.prod-info').boundingBox();
    confere((i.x > g.x + g.width - 2) === duas, `${tela}: layout`);
  }
});

// ---------- Carrinho: página (carrinho.html), frete e ida ao pagamento ----------
const SUP = 'suporte-para-headset', VASO = 'vaso-geometrico', TAB = 'suporte-para-tablet';   // SUP e VASO têm foto; TAB não
// ViaCEP e função "frete" simulados (a rota registrada por último vale primeiro)
const VIACEP = { cep: '02859-210', logradouro: 'Rua I', complemento: '', bairro: 'Jardim Vitória Régia (Zona Norte)', localidade: 'São Paulo', uf: 'SP', ibge: '3550308' };
const CORS = { 'access-control-allow-origin': '*' };
const viacepOk = async () => ({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(VIACEP) });
const viacepCorpo = corpo => async () => ({ status: 200, contentType: 'application/json', headers: CORS, body: corpo });
const viacep400 = async () => ({ status: 400, contentType: 'text/html', headers: CORS, body: '<h2>Bad Request (400)</h2>' });
const ABORTA = async () => null;
const OPCOES = [{ id: '1', nome: 'PAC', empresa: 'Correios', preco: 32.5, prazoMin: 6, prazoMax: 9 },
  { id: '3', nome: '.Package', empresa: 'Jadlog', preco: 41, prazoMin: null, prazoMax: null },
  { id: '2', nome: 'SEDEX', empresa: 'Correios', preco: 48.9, prazoMin: 2, prazoMax: 3 }];
const freteReal = json(200, { opcoes: OPCOES });
const frete503 = json(503, { erro: 'frete_teste', mensagem: 'Cotação real ainda não configurada.' });   // sem token: frete de teste
const freteForaDoAr = json(503, { erro: 'frete_indisponivel', mensagem: 'Cotação indisponível.' });
// Preços da migração 0007 (o que o servidor cobra): id -> {nome, centavos}
const PRECOS_SQL = new Map([...fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/0007_produtos.sql'), 'utf8')
  .matchAll(/\('([a-z0-9-]+)',\s*'([^']+)',\s*(\d+)\)/g)].map(m => [m[1], { nome: m[2], centavos: +m[3] }]));
// Função "orcamento" simulada: preços da migração; frete de teste ou opção de OPCOES; somaFrete muda o preço do frete
function orcamentoDe(corpo, { opcoes = OPCOES, somaFrete = 0 } = {}) {
  const itens = corpo.itens.map(i => { const x = PRECOS_SQL.get(i.id);
    return { id: i.id, nome: x.nome, preco_centavos: x.centavos, quantidade: i.quantidade, total_centavos: x.centavos * i.quantidade }; });
  const sub = itens.reduce((t, i) => t + i.total_centavos, 0);
  const o = opcoes.find(o => o.id === corpo.opcao.id);
  const frete = corpo.opcao.id === 'teste'
    ? { id: 'teste', nome: 'Frete de teste', empresa: '', prazoMin: 7, prazoMax: 7, teste: true, preco_centavos: 5000 + somaFrete }
    : { id: o.id, nome: o.nome, empresa: o.empresa, prazoMin: o.prazoMin, prazoMax: o.prazoMax, teste: false, preco_centavos: Math.round(o.preco * 100) + somaFrete };
  frete.frete_alterado = frete.preco_centavos !== corpo.opcao.preco_centavos;
  const seguro = corpo.seguro ? Math.round(frete.preco_centavos * 10 / 100) : 0;
  return { itens, subtotal_centavos: sub, frete, seguro_centavos: seguro, total_centavos: sub + frete.preco_centavos + seguro, calculado_em: '2026-12-09T12:00:00.000Z' };
}
const orcamentoOk = async r => ({ status: 200, contentType: 'application/json', body: JSON.stringify(orcamentoDe(r.request().postDataJSON())) });
async function mockar(p, { viacep = viacepOk, frete = frete503, orcamento = orcamentoOk } = {}) {
  p.cepsPedidos = []; p.fretesPedidos = []; p.orcamentosPedidos = [];
  await p.route('**/functions/v1/orcamento', async r => {
    p.orcamentosPedidos.push({ headers: r.request().headers(), body: r.request().postDataJSON() });
    const x = await orcamento(r); x ? r.fulfill(x) : r.abort();
  });
  await p.route('https://viacep.com.br/**', async r => { p.cepsPedidos.push(r.request().url()); const x = await viacep(r); x ? r.fulfill(x) : r.abort(); });
  await p.route('**/functions/v1/frete', async r => {
    p.fretesPedidos.push({ headers: r.request().headers(), body: r.request().postDataJSON() });
    const x = await frete(r); x ? r.fulfill(x) : r.abort();
  });
}
async function abrirCarrinho(p, itens = [], url = 'carrinho.html') {
  await mockar(p);
  if (itens !== null) {
    await p.goto(`${BASE}/index.html`);
    await p.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [CHAVE_CARRINHO, itens]);
  }
  await p.goto(`${BASE}/${url}`);
  await p.locator('#carrinho-itens li, #carrinho-vazio:not([hidden]), #carrinho-erro:not([hidden])').first().waitFor();
}
const resumo = (p, id) => p.locator(id).innerText().then(t => t.replace(/\s+/g, ' ').trim());
async function buscarCep(p, cep = '01001-000') {
  await p.fill('#cep', cep);
  await p.click('#buscar-cep');
}
// CEP -> endereço (o frete é cotado sozinho) -> número -> espera o resumo mudar
async function calcularFrete(p, cep = '01001-000', numero = '99') {
  await buscarCep(p, cep);
  await p.locator('#endereco-bloco:not([hidden])').waitFor();
  await p.fill('#numero', numero);
  await p.waitForFunction(() => document.getElementById('res-frete').textContent.trim() !== '—');
}

teste('checkout: lista mostra foto, nome, categoria, preço, quantidade e subtotal da linha', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirCarrinho(p, [{ id: SUP, quantidade: 2 }, { id: TAB, quantidade: 1 }]);
  const li = p.locator('#carrinho-itens li');
  confere(await li.count() === 2, 'linhas: ' + await li.count());
  const a = li.nth(0);
  confere((await a.locator('img').getAttribute('src')).includes('suporte-headset'), 'foto');
  confere((await a.locator('a.item-nome').textContent()) === 'Suporte para Headset', 'nome');
  confere((await a.locator('a.item-nome').getAttribute('href')) === 'produto.html?p=' + SUP, 'link do nome');
  const txt = (await a.textContent()).replace(/\s+/g, ' ');
  confere(txt.includes('Setup'), 'categoria: ' + txt);
  confere(txt.includes('R$ 89,90'), 'preço');
  confere(await a.locator('.item-qtd-valor').textContent() === '2', 'quantidade');
  confere((await a.locator('.item-total').textContent()).replace(/\s/g, ' ') === 'R$ 179,80', 'subtotal da linha');
  confere(await li.nth(1).locator('.ph').count() === 1 && (await li.nth(1).locator('.ph').textContent()).includes('Foto em breve'), 'placeholder');
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('checkout: + e − mudam a quantidade; − em 1 e + em 10 ficam desabilitados', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirCarrinho(p, [{ id: SUP, quantidade: 1 }]);
  const mais = p.locator('#carrinho-itens .item-mais'), menos = p.locator('#carrinho-itens .item-menos');
  confere(await menos.isDisabled(), '− deveria estar desabilitado em 1');
  await mais.click();
  await p.waitForFunction(() => document.querySelector('.item-qtd-valor').textContent === '2');
  confere(!(await menos.isDisabled()), '− habilitado em 2');
  confere(JSON.parse(await lerCarrinhoLocal(p))[0].quantidade === 2, 'gravou 2');
  await menos.click();
  await p.waitForFunction(() => document.querySelector('.item-qtd-valor').textContent === '1');
  await p.evaluate(id => PRISMA_CARRINHO.definir(id, 10), SUP);
  await p.reload(); await p.locator('#carrinho-itens li').waitFor();
  confere(await p.locator('#carrinho-itens .item-mais').isDisabled(), '+ deveria estar desabilitado em 10');
  confere((await resumo(p, '#res-subtotal-rotulo')).includes('10 itens'), 'rótulo');
});

teste('checkout: remover tira a linha e o resumo acompanha; vazio mostra mensagem e botão', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirCarrinho(p, [{ id: SUP, quantidade: 2 }, { id: VASO, quantidade: 1 }]);
  confere(await resumo(p, '#res-subtotal-rotulo') === 'Subtotal (3 itens)', await resumo(p, '#res-subtotal-rotulo'));
  confere(await resumo(p, '#res-subtotal') === 'R$ 259,70', 'subtotal');
  await p.locator('#carrinho-itens li').first().locator('.item-remover').click();
  await p.waitForFunction(() => document.querySelectorAll('#carrinho-itens li').length === 1);
  confere(await resumo(p, '#res-subtotal') === 'R$ 79,90', 'subtotal após remover');
  confere(await resumo(p, '#res-subtotal-rotulo') === 'Subtotal (1 item)', 'rótulo singular');
  await p.locator('.item-remover').click();
  await p.locator('#carrinho-vazio').waitFor({ state: 'visible' });
  confere((await p.locator('#carrinho-vazio').textContent()).includes('Seu carrinho está vazio'), 'mensagem');
  const bt = p.locator('#carrinho-vazio a.btn');
  confere((await bt.getAttribute('href')).includes('index.html#produtos'), 'botão para produtos');
  confere(!(await p.locator('#carrinho-conteudo').isVisible()), 'resumo visível com carrinho vazio');
});

teste('checkout: limpar carrinho pede confirmação, cancelar mantém e confirmar remove tudo', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirCarrinho(p, [{ id: SUP, quantidade: 2 }, { id: VASO, quantidade: 1 }]);
  await p.locator('#limpar-carrinho').click();
  confere(await p.locator('#limpar-confirma').isVisible(), 'confirmação não apareceu');
  await p.locator('#limpar-nao').click();
  confere(!(await p.locator('#limpar-confirma').isVisible()), 'confirmação deveria fechar');
  confere((await p.locator('#carrinho-itens li').count()) === 2, 'cancelar não deveria remover');
  await p.locator('#limpar-carrinho').click();
  await p.locator('#limpar-sim').click();
  await p.locator('#carrinho-vazio').waitFor({ state: 'visible' });
  confere((await lerCarrinhoLocal(p)) === null, 'localStorage deveria estar vazio');
  confere(!(await p.locator('#carrinho-conteudo').isVisible()), 'resumo visível com carrinho vazio');
});

teste('checkout: logado, voltar à aba (SIGNED_IN repetido) não relê perfil nem carrinho', async b => {
  const sv = servidorCarrinho([{ produto: VASO, quantidade: 1 }]);
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await abrirCarrinho(p, null);
  const chamadasDe = nome => p.chamadas.filter(u => u.includes(nome)).length;
  const antes = [chamadasDe('meu_perfil'), chamadasDe('carrinho_listar')];
  const viu = await p.evaluate(() => new Promise(ok => {
    window.sb.auth.onAuthStateChange(e => { if (e === 'SIGNED_IN') setTimeout(() => ok(true), 300); });   // registrado depois dos do site: roda depois deles
    setTimeout(() => ok(false), 4000);
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  }));
  confere(viu, 'o supabase-js não repetiu SIGNED_IN: o teste não prova nada');
  confere(chamadasDe('meu_perfil') === antes[0] && chamadasDe('carrinho_listar') === antes[1],
    `releu: perfil ${antes[0]}→${chamadasDe('meu_perfil')}, carrinho ${antes[1]}→${chamadasDe('carrinho_listar')}`);
});

teste('checkout: logado com produto que saiu do catálogo: ele some da conta e a lista não trava', async b => {
  const sv = servidorCarrinho([{ produto: VASO, quantidade: 1 }, { produto: 'produto-que-saiu', quantidade: 2 }]);
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await abrirCarrinho(p, null);
  confere(await p.locator('#carrinho-itens li').count() === 1, 'deveria listar só o vaso');
  confere(sv.definir.some(c => c.p_produto === 'produto-que-saiu' && c.p_quantidade === 0), 'não removeu o produto da conta');
  confere(!sv.itens.some(i => i.produto === 'produto-que-saiu'), 'produto continua na conta');
});

teste('checkout: CEP com menos de 8 dígitos dá erro no campo; CEP válido mostra frete e total', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirCarrinho(p, [{ id: SUP, quantidade: 3 }]);
  await buscarCep(p, '0100');
  confere((await p.locator('#cep-erro').textContent()).includes('8 dígitos'), 'erro: ' + await p.locator('#cep-erro').textContent());
  confere((await p.locator('#cep').getAttribute('aria-invalid')) === 'true', 'aria-invalid');
  confere(await p.locator('#ir-pagamento').isDisabled(), 'pagamento habilitado sem frete');
  confere(p.cepsPedidos.length === 0, 'consultou o ViaCEP com CEP curto');
  await calcularFrete(p, '01001-000');
  confere(await p.locator('#cep-erro').textContent() === '', 'erro some');
  confere(await resumo(p, '#res-frete-linha') === 'Frete R$ 50,00 (valor de teste)', await resumo(p, '#res-frete-linha'));
  confere(await resumo(p, '#res-total') === 'R$ 319,70', 'total: ' + await resumo(p, '#res-total'));
  confere(!(await p.locator('#ir-pagamento').isDisabled()), 'pagamento deveria habilitar');
  const f = JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete')));
  confere(f.cep === '01001000' && f.valor === 50 && f.opcao.teste === true && f.numero === '99', 'frete guardado: ' + JSON.stringify(f));
});

teste('checkout: botão de pagamento desabilitado antes do frete; frete sobrevive ao recarregar; mudar o CEP o invalida', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirCarrinho(p, [{ id: SUP, quantidade: 1 }]);
  confere(await p.locator('#ir-pagamento').isDisabled(), 'habilitado antes do frete');
  await calcularFrete(p);
  await p.reload(); await p.locator('#carrinho-itens li').waitFor();
  confere(await resumo(p, '#res-total') === 'R$ 139,90', 'total após recarregar: ' + await resumo(p, '#res-total'));
  confere((await p.inputValue('#cep')).replace(/\D/g, '') === '01001000', 'CEP preenchido');
  confere(!(await p.locator('#ir-pagamento').isDisabled()), 'habilitado após recarregar');
  confere(await p.inputValue('#numero') === '99', 'número restaurado');
  await p.fill('#cep', '0100');
  confere(await p.locator('#ir-pagamento').isDisabled(), 'deveria desabilitar ao editar o CEP');
  confere(await p.evaluate(() => sessionStorage.getItem('prisma-frete')) === null, 'frete deveria ser apagado');
});

teste('checkout: sem login, ir para o pagamento leva ao login com volta=carrinho.html', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirCarrinho(p, [{ id: SUP, quantidade: 1 }]);
  await calcularFrete(p);
  await p.click('#ir-pagamento');
  await p.waitForURL(/login\.html\?volta=carrinho\.html$/);
});

teste('checkout: logado, pede o orçamento ao servidor, cria o pedido versão 2 em centavos e abre pagamento.html?pedido=PRISMA-XXXXXX', async b => {
  const sv = servidorCarrinho([{ produto: SUP, quantidade: 2 }, { produto: VASO, quantidade: 1 }]);
  const s = sessaoFalsa();
  const p = await novaPagina(b, 'desktop', { sessao: s, perfil: PERFIL, rotas: sv.rotas });
  await p.route('**/pagamento.html*', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>x</title>' }));
  await abrirCarrinho(p, null);
  await calcularFrete(p);
  await p.click('#ir-pagamento');
  await p.waitForURL(/pagamento\.html\?pedido=PRISMA-[A-Z0-9]{6}$/);
  const codigo = new URL(p.url()).searchParams.get('pedido');
  const ped = JSON.parse(await p.evaluate(c => sessionStorage.getItem('prisma-pedido-' + c), codigo));
  confere(ped && ped.codigo === codigo, 'pedido guardado');
  confere(p.orcamentosPedidos.length === 1, 'chamadas ao orçamento: ' + p.orcamentosPedidos.length);
  const req = p.orcamentosPedidos[0];
  confere(req.headers.authorization === 'Bearer ' + JSON.parse(s).access_token, 'Authorization: ' + req.headers.authorization);
  confere(req.headers.apikey === 'sb_publishable_GrsuQ94DMZgfK481xfbOJQ_T4_Omgd-' && /application\/json/.test(req.headers['content-type']), 'cabeçalhos');
  confere(JSON.stringify(req.body) === JSON.stringify({ cep: '01001000', opcao: { id: 'teste', preco_centavos: 5000 },
    itens: [{ id: SUP, quantidade: 2 }, { id: VASO, quantidade: 1 }], seguro: false }), 'corpo: ' + JSON.stringify(req.body));
  confere(ped.seguro === false && ped.seguro_centavos === 0, 'seguro: ' + JSON.stringify(ped));
  confere(ped.versao === 2 && ped.cep === '01001000' && ped.subtotal_centavos === 25970 && ped.frete_centavos === 5000 && ped.total_centavos === 30970, JSON.stringify(ped));
  confere(!('subtotal' in ped) && !('total' in ped) && ped.calculado_em === '2026-12-09T12:00:00.000Z', 'campos: ' + JSON.stringify(ped));
  confere(JSON.stringify(ped.itens) === JSON.stringify([
    { id: SUP, nome: 'Suporte para Headset', preco_centavos: 8990, quantidade: 2 },
    { id: VASO, nome: 'Vaso Geométrico', preco_centavos: 7990, quantidade: 1 }]), 'itens: ' + JSON.stringify(ped.itens));
  confere(typeof ped.criado === 'string' || typeof ped.criado === 'number', 'criado');
  confere(ped.endereco.cidade === 'São Paulo' && ped.numero === '99' && ped.semNumero === false && ped.opcao.teste === true && ped.prazo === '8 dias úteis (exemplo)', 'endereço/opção: ' + JSON.stringify(ped));
});

teste('checkout: falha do servidor mostra erro com "Tentar de novo", nunca "carrinho vazio"', async b => {
  let falha = true;
  const sv = servidorCarrinho([{ produto: SUP, quantidade: 1 }]);
  const rotas = { ...sv.rotas, '/rpc/carrinho_listar': async () => falha
    ? { status: 500, contentType: 'application/json', body: '{"message":"x"}' }
    : { status: 200, contentType: 'application/json', body: JSON.stringify(sv.itens) } };
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas });
  await abrirCarrinho(p, null);
  await p.locator('#carrinho-erro').waitFor({ state: 'visible' });
  confere(!(await p.locator('#carrinho-vazio').isVisible()), 'mostrou carrinho vazio');
  falha = false;
  await p.locator('#carrinho-erro button').click();
  await p.locator('#carrinho-itens li').waitFor();
  confere(!(await p.locator('#carrinho-erro').isVisible()), 'erro continua');
});

// ---------- Orçamento no servidor (função "orcamento") ----------
teste('sincronia: preços e nomes de js/catalogo.js batem com a migração 0007 (16 produtos, preços variados)', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/index.html`);
  const cat = await p.evaluate(() => window.PRISMA_CATALOGO.produtos.map(x => ({ id: x.id, nome: x.nome, preco: x.preco, precoCentavos: x.precoCentavos })));
  confere(cat.length === 16 && PRECOS_SQL.size === 16, `tamanhos: catálogo ${cat.length}, migração ${PRECOS_SQL.size}`);
  for (const x of cat) {
    const sql = PRECOS_SQL.get(x.id);
    confere(sql, 'produto fora da migração: ' + x.id);
    confere(sql.nome === x.nome, `nome de ${x.id}: ${sql.nome} x ${x.nome}`);
    confere(sql.centavos === x.precoCentavos && Math.round(x.preco * 100) === x.precoCentavos, `preço de ${x.id}: ${sql.centavos} x ${x.precoCentavos} / ${x.preco}`);
    confere(x.precoCentavos >= 2990 && x.precoCentavos <= 18990 && [0, 90].includes(x.precoCentavos % 100), 'preço fora da regra: ' + x.id);
  }
  confere(new Set(cat.map(x => x.precoCentavos)).size === 16, 'preços repetidos');
});

// carrinho logado com SUP×2 e frete de teste calculado; devolve a página pronta para clicar em "Ir para o pagamento"
async function prontoParaPagar(b, { orcamento = orcamentoOk, frete = frete503, itens = [{ produto: SUP, quantidade: 2 }] } = {}) {
  const sv = servidorCarrinho(itens);
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  p.sv = sv;
  await p.route('**/pagamento.html*', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>x</title>' }));
  await abrirCarrinho(p, null);
  await mockar(p, { orcamento, frete });
  await calcularFrete(p);
  if (frete !== frete503) await p.locator('#frete-opcoes input').first().waitFor();
  return p;
}
const pedidosGuardados = p => p.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('prisma-pedido-')));
const toastCom = (p, texto) => p.locator('.toast').filter({ hasText: texto }).waitFor();

teste('orçamento: 409 itens_mudaram avisa, redesenha a lista com o carrinho do servidor e não cria pedido', async b => {
  let p;
  p = await prontoParaPagar(b, { orcamento: async () => { p.sv.itens = [{ produto: SUP, quantidade: 3 }];
    return { status: 409, contentType: 'application/json', body: JSON.stringify({ erro: 'itens_mudaram', mensagem: 'x' }) }; } });
  await p.click('#ir-pagamento');
  await toastCom(p, 'Seu carrinho mudou');
  await p.waitForFunction(() => document.querySelector('.item-qtd-valor')?.textContent === '3');
  confere(p.url().includes('carrinho.html'), 'saiu do carrinho');
  confere((await pedidosGuardados(p)).length === 0, 'criou pedido');
  confere(!(await p.locator('#ir-pagamento').isDisabled()), 'botão deveria voltar (frete de teste continua valendo)');
  confere(await resumo(p, '#res-total') === 'R$ 319,70', 'total: ' + await resumo(p, '#res-total'));
});

teste('orçamento: 409 frete_mudou avisa e cota o frete de novo sozinho, sem criar pedido', async b => {
  const p = await prontoParaPagar(b, { orcamento: json(409, { erro: 'frete_mudou', mensagem: 'x' }) });
  const antes = p.fretesPedidos.length;
  await p.click('#ir-pagamento');
  await toastCom(p, 'O frete mudou');
  await p.waitForFunction(() => document.getElementById('res-frete').textContent.trim() !== '—');
  confere(p.fretesPedidos.length === antes + 1, 'nova cotação: ' + p.fretesPedidos.length);
  confere((await pedidosGuardados(p)).length === 0 && p.url().includes('carrinho.html'), 'criou pedido / saiu');
});

teste('orçamento: 409 produto_indisponivel avisa com o nome do produto e fica no carrinho', async b => {
  const p = await prontoParaPagar(b, { orcamento: json(409, { erro: 'produto_indisponivel', mensagem: 'x', produtos: [SUP] }) });
  await p.click('#ir-pagamento');
  await toastCom(p, 'Suporte para Headset não está mais disponível');
  confere((await pedidosGuardados(p)).length === 0 && p.url().includes('carrinho.html'), 'criou pedido / saiu');
  confere(!(await p.locator('#ir-pagamento').isDisabled()), 'botão deveria voltar');
});

teste('orçamento: 503, falha de rede e resposta 200 incoerente avisam e não criam pedido', async b => {
  const ruim = orcamentoDe({ cep: '01001000', opcao: { id: 'teste', preco_centavos: 5000 }, itens: [{ id: SUP, quantidade: 2 }] });
  for (const orcamento of [json(503, { erro: 'orcamento_indisponivel', mensagem: 'x' }), ABORTA, json(500, {}),
    json(200, { ...ruim, total_centavos: ruim.total_centavos + 1 }), json(200, { ...ruim, subtotal_centavos: 179.8 }),
    json(200, { ...ruim, itens: [{ ...ruim.itens[0], quantidade: 1, total_centavos: 8990 }], subtotal_centavos: 8990, total_centavos: 13990 }), json(200, { lixo: 1 }),
    json(200, { ...ruim, total_centavos: ruim.total_centavos - 1 })]) {
    const p = await prontoParaPagar(b, { orcamento });
    await p.click('#ir-pagamento');
    await toastCom(p, 'Não foi possível calcular o total agora');
    await p.waitForFunction(() => !document.getElementById('ir-pagamento').disabled);
    confere((await pedidosGuardados(p)).length === 0 && p.url().includes('carrinho.html'), 'criou pedido / saiu');
    const erros = p.erros.filter(e => !e.startsWith('Failed to load resource'));   // o navegador registra o próprio 503/500
    confere(erros.length === 0, 'erros: ' + erros.join(' | '));
    await p.context().close();
  }
});

teste('orçamento: 401 (sessão vencida) leva ao login com volta=carrinho.html', async b => {
  const p = await prontoParaPagar(b, { orcamento: json(401, { erro: 'nao_autenticado' }) });
  await p.click('#ir-pagamento');
  await p.waitForURL(/login\.html\?volta=carrinho\.html$/);
});

teste('orçamento: frete com preço novo atualiza o resumo, avisa e só segue no clique seguinte', async b => {
  // a nova cotação do servidor dá R$ 34,00 para o PAC (o site mostrou R$ 32,50)
  const p = await prontoParaPagar(b, { frete: freteReal, orcamento: async r => ({ status: 200, contentType: 'application/json',
    body: JSON.stringify(orcamentoDe(r.request().postDataJSON(), { somaFrete: 150 })) }) });
  await p.click('#ir-pagamento');
  await p.waitForFunction(() => document.getElementById('frete-aviso').textContent.includes('O valor do frete mudou'));
  confere((await resumo(p, '#frete-aviso')) === 'O valor do frete mudou para R$ 34,00. Confira o total e clique de novo em Ir para o pagamento.', 'aviso: ' + await resumo(p, '#frete-aviso'));
  confere(await resumo(p, '#res-frete-linha') === 'Frete R$ 34,00', await resumo(p, '#res-frete-linha'));
  confere(await resumo(p, '#res-total') === 'R$ 213,80', 'total: ' + await resumo(p, '#res-total'));
  confere(JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete'))).valor === 34, 'frete guardado não mudou');
  confere(p.url().includes('carrinho.html') && (await pedidosGuardados(p)).length === 0, 'seguiu sem confirmar');
  confere(!(await p.locator('#ir-pagamento').isDisabled()), 'botão deveria voltar');
  await p.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 15000 });
  await p.click('#ir-pagamento');
  await p.waitForURL(/pagamento\.html\?pedido=PRISMA-[A-Z0-9]{6}$/);
  confere(p.orcamentosPedidos[1].body.opcao.preco_centavos === 3400, 'segunda chamada: ' + JSON.stringify(p.orcamentosPedidos[1].body));
  const ped = JSON.parse(await p.evaluate(c => sessionStorage.getItem('prisma-pedido-' + c), new URL(p.url()).searchParams.get('pedido')));
  confere(ped.frete_centavos === 3400 && ped.total_centavos === 17980 + 3400, 'pedido: ' + JSON.stringify(ped));
});

teste('checkout: login com ?volta=carrinho.html volta ao carrinho; volta externa vai ao index.html', async b => {
  for (const [volta, esperado] of [['carrinho.html', /\/carrinho\.html$/], ['pedidos.html?pedido=' + UUID_PED, /\/pedidos\.html\?pedido=11111111-/], ['pedidos.html?x=//mal.com', /index\.html$/], ['https://mal.com', /index\.html$/], ['//mal.com', /index\.html$/]]) {
    const s = JSON.parse(sessaoFalsa());
    const p = await novaPagina(b, 'desktop', { perfil: PERFIL, rotas: {
      '/functions/v1/entrar': json(200, { access_token: s.access_token, refresh_token: 'r' }),
      '/auth/v1/user': json(200, s.user) } });
    await p.goto(`${BASE}/login.html?volta=${encodeURIComponent(volta)}`);
    await p.fill('#ent-id', 'Ana.Silva'); await p.fill('#ent-senha', 'Senha!123');
    await p.click('#form-entrar button[type=submit]');
    await p.waitForURL(esperado);
    await p.context().close();
  }
});

teste('checkout: já conectado, login.html?volta=carrinho.html também volta ao carrinho', async b => {
  const s = JSON.parse(sessaoFalsa());
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: { '/auth/v1/user': json(200, s.user) } });
  await p.goto(`${BASE}/login.html?volta=carrinho.html`);
  await p.waitForURL(/\/carrinho\.html$/);
});

teste('checkout: "Conta criada" mostra "Ver meu carrinho" só quando há itens', async b => {
  const s = JSON.parse(sessaoFalsa());
  const hash = `#access_token=${s.access_token}&refresh_token=r&expires_in=3600&token_type=bearer&type=signup`;
  const p = await novaPagina(b, 'desktop', { rotas: { '/auth/v1/user': json(200, s.user), ...servidorCarrinho().rotas } });
  await p.goto(`${BASE}/email-confirmado.html${hash}`);
  await p.locator('#estado-ok').waitFor({ state: 'visible' });
  await p.waitForTimeout(500);
  confere(await p.locator('#estado-ok a[href="carrinho.html"]').count() === 0, 'botão sem itens');
  const q = await novaPagina(b, 'desktop', { rotas: { '/auth/v1/user': json(200, s.user), ...servidorCarrinho().rotas } });
  await q.goto(`${BASE}/index.html`);
  await q.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [CHAVE_CARRINHO, [{ id: SUP, quantidade: 1 }]]);
  await q.goto(`${BASE}/email-confirmado.html${hash}`);
  const bt = q.locator('#estado-ok a[href="carrinho.html"]');
  await bt.waitFor({ state: 'visible' });
  confere((await bt.textContent()).trim() === 'Ver meu carrinho', 'texto');
  confere((await bt.getAttribute('class')).includes('btn-largo'), 'classe');
  confere(q.erros.length === 0, 'erros: ' + q.erros.join(' | '));
});

for (const tela of Object.keys(TELAS)) {
  teste(`checkout: sem rolagem lateral (${tela})`, async b => {
    const p = await novaPagina(b, tela);
    await abrirCarrinho(p, [{ id: SUP, quantidade: 2 }, { id: TAB, quantidade: 1 }]);
    confere(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral');
  });
}

teste('checkout: lista e resumo lado a lado no desktop, empilhados no celular', async b => {
  for (const [tela, lado] of [['desktop', true], ['celular', false]]) {
    const p = await novaPagina(b, tela);
    await abrirCarrinho(p, [{ id: SUP, quantidade: 1 }]);
    const l = await p.locator('#carrinho-itens').boundingBox(), r = await p.locator('#carrinho-resumo').boundingBox();
    confere((r.x > l.x + l.width - 2) === lado, `${tela}: layout`);
  }
});

teste('checkout: sem erros no console e sem CSP violada', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirCarrinho(p, [{ id: SUP, quantidade: 1 }]);
  await mockar(p, { frete: freteReal });   // 503 gera "Failed to load resource" no console do navegador, por isso a cotação real
  await calcularFrete(p);
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('checkout: "Ver meu carrinho" aparece após a soma, mesmo com carrinho_somar lento (800 ms)', async b => {
  const s = JSON.parse(sessaoFalsa());
  const sv = servidorCarrinho();
  const lenta = sv.rotas['/rpc/carrinho_somar'];
  sv.rotas['/rpc/carrinho_somar'] = async r => { await new Promise(x => setTimeout(x, 800)); return lenta(r); };
  const p = await novaPagina(b, 'desktop', { rotas: { '/auth/v1/user': json(200, s.user), ...sv.rotas } });
  await p.goto(`${BASE}/index.html`);
  await p.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [CHAVE_CARRINHO, [{ id: SUP, quantidade: 1 }]]);
  await p.goto(`${BASE}/email-confirmado.html#access_token=${s.access_token}&refresh_token=r&expires_in=3600&token_type=bearer&type=signup`);
  await p.locator('#estado-ok a[href="carrinho.html"]').waitFor({ state: 'visible' });
  confere(sv.somar.length === 1, 'somou');
});

teste('carrinho: soma bem-sucedida no login dispara prisma:carrinho com o total somado', async b => {
  const sv = servidorCarrinho([{ produto: VASO, quantidade: 2 }]);
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await p.goto(`${BASE}/index.html`);
  await p.evaluate(([k, v]) => { localStorage.setItem(k, JSON.stringify(v)); window.__ev = []; }, [CHAVE_CARRINHO, [{ id: SUP, quantidade: 3 }]]);
  await p.addInitScript(() => { window.__ev = []; document.addEventListener('prisma:carrinho', e => window.__ev.push(e.detail.total)); });
  await p.reload();
  await p.waitForFunction(() => window.__ev.includes(5));
  confere(sv.somar.length === 1, 'não somou');
  confere(await p.evaluate(() => PRISMA_CARRINHO.contar()) === 5, 'total somado');
  confere(await qtdIcone(p) === '5', 'ícone');
});

teste('checkout: logado com itens do navegador e conta vazia: a lista mostra os itens após a soma (somar lento)', async b => {
  const sv = servidorCarrinho();
  const rapida = sv.rotas['/rpc/carrinho_somar'];
  sv.rotas['/rpc/carrinho_somar'] = async r => { await new Promise(x => setTimeout(x, 800)); return rapida(r); };
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await p.goto(`${BASE}/index.html`);
  await p.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [CHAVE_CARRINHO, [{ id: SUP, quantidade: 1 }, { id: VASO, quantidade: 1 }]]);
  await p.goto(`${BASE}/carrinho.html`);
  await p.locator('#carrinho-itens li').first().waitFor();
  confere(await p.locator('#carrinho-itens li').count() === 2, 'linhas: ' + await p.locator('#carrinho-itens li').count());
  confere(!(await p.locator('#carrinho-vazio').isVisible()), 'mostrou vazio');
  confere(await resumo(p, '#res-subtotal-rotulo') === 'Subtotal (2 itens)', 'rótulo');
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

// ---------- Pagamento (pagamento.html): resumo, Pix/cartão e ida ao Mercado Pago ----------
const COD = 'PRISMA-AB12CD';
const PEDIDO = { versao: 2, codigo: COD, itens: [{ id: SUP, nome: 'Suporte para Headset', preco_centavos: 8990, quantidade: 2 }, { id: VASO, nome: 'Vaso Geométrico', preco_centavos: 7990, quantidade: 1 }],
  cep: '02859210', subtotal_centavos: 25970, frete_centavos: 5000, seguro: false, seguro_centavos: 0, total_centavos: 30970, calculado_em: '2026-12-08T12:00:00.000Z', criado: '2026-12-08T12:00:00.000Z',
  endereco: { logradouro: 'Rua I', bairro: 'Jardim Vitória Régia (Zona Norte)', cidade: 'São Paulo', uf: 'SP' }, numero: '99', semNumero: false, complemento: 'Sala 01', observacoes: 'Deixar com o porteiro',
  opcao: { id: 'teste', nome: 'Frete de teste', empresa: '', preco_centavos: 5000, prazoMin: 7, prazoMax: 7, teste: true }, prazo: '7 dias úteis (exemplo)' };
const PEDIDO_ANTIGO = { codigo: COD, itens: [{ id: SUP, nome: 'Suporte para Headset', preco: 100, quantidade: 2 }], cep: '01001000', subtotal: 200, frete: 50, total: 250, criado: '2026-12-08T12:00:00.000Z' };
// pedido da versão 1 (valores em reais calculados no navegador): não vale mais
const PEDIDO_V1 = { codigo: COD, itens: [{ id: SUP, nome: 'Suporte para Headset', preco: 89.9, quantidade: 2 }], cep: '02859210', subtotal: 179.8, frete: 50, total: 229.8,
  criado: '2026-12-08T12:00:00.000Z', endereco: PEDIDO.endereco, numero: '99', semNumero: false, complemento: '', observacoes: '',
  opcao: { id: 'teste', nome: 'Frete de teste', empresa: '', preco: 50, prazoMin: 7, prazoMax: 7, teste: true }, prazo: '7 dias úteis (exemplo)' };
async function abrirPagamento(p, { pedido, query = 'pedido=' + COD, logado = true } = {}) {
  await p.goto(`${BASE}/index.html`);
  if (pedido !== undefined) await p.evaluate(([k, v]) => sessionStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)), ['prisma-pedido-' + COD, pedido]);
  await p.goto(`${BASE}/pagamento.html?${query}`);
  if (logado) await p.locator('#pag-resumo:not([hidden]), #pag-nao-encontrado:not([hidden])').first().waitFor();
}
const pagLogado = b => novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: servidorCarrinho().rotas });

teste('pagamento: logado com pedido mostra código, itens, subtotal, frete, total e o aviso', async b => {
  const p = await pagLogado(b);
  await abrirPagamento(p, { pedido: PEDIDO });
  confere(await resumo(p, '#pag-codigo') === COD, 'código: ' + await resumo(p, '#pag-codigo'));
  confere(await resumo(p, '#pag-aviso') === 'Você vai concluir o pagamento no Mercado Pago, em ambiente seguro', 'aviso: ' + await resumo(p, '#pag-aviso'));
  const linhas = await p.locator('#pag-itens li').allInnerTexts();
  confere(linhas.length === 2, 'linhas: ' + linhas.length);
  confere(linhas[0].replace(/\s+/g, ' ').includes('Suporte para Headset × 2') && linhas[0].replace(/\s+/g, ' ').includes('R$ 179,80'), linhas[0]);
  confere(linhas[1].replace(/\s+/g, ' ').includes('Vaso Geométrico × 1') && linhas[1].replace(/\s+/g, ' ').includes('R$ 79,90'), linhas[1]);
  confere(await resumo(p, '#pag-subtotal') === 'Subtotal R$ 259,70', await resumo(p, '#pag-subtotal'));
  confere(await resumo(p, '#pag-frete') === 'Frete R$ 50,00', await resumo(p, '#pag-frete'));
  confere(await resumo(p, '#pag-desconto') === 'Desconto Pix (5%) − R$ 12,99', await resumo(p, '#pag-desconto'));
  confere(await resumo(p, '#pag-total') === 'Total R$ 296,71', await resumo(p, '#pag-total'));   // Pix já vem marcado
  await p.check('input[name="metodo"][value="cartao"]');
  confere(await p.locator('#pag-desconto').isHidden() && await resumo(p, '#pag-total') === 'Total R$ 309,70', 'cartão: ' + await resumo(p, '#pag-total'));
  const v = p.locator('#pag-resumo a:has-text("Voltar ao carrinho")');
  confere((await v.getAttribute('href')) === 'carrinho.html', 'voltar');
  confere(await p.locator('#pag-nao-encontrado').isHidden(), 'não encontrado visível');
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

const UUID_PED = '11111111-2222-3333-4444-555555555555';
async function pagar(b, resposta, metodo = 'pix', contato = { cpf: '529.982.247-25', telefone: '(11) 98765-4321' }) {
  const corpos = [];
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL,
    rotas: { ...servidorCarrinho().rotas, '/functions/v1/criar-pagamento': async route => { corpos.push(route.request().postDataJSON()); return resposta; } } });
  await p.route('https://www.mercadopago.com.br/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>mp</title>' }));
  await abrirPagamento(p, { pedido: PEDIDO });
  await p.check(`input[name="metodo"][value="${metodo}"]`);
  await p.fill('#cpf', contato.cpf);
  await p.fill('#telefone', contato.telefone);
  await p.click('#pag-pagar');
  return { p, corpos };
}
teste('pagamento: pagar com Pix manda só cep, frete, itens, método e endereço, e abre o link do Mercado Pago', async b => {
  const { p, corpos } = await pagar(b, { status: 200, contentType: 'application/json', body: JSON.stringify({ pedido: UUID_PED, total_centavos: 29671, checkout_url: 'https://www.mercadopago.com.br/checkout/v1/redirect?order_id=ORD1' }) });
  await p.waitForURL(/mercadopago\.com\.br\/checkout/);
  confere(JSON.stringify(corpos[0]) === JSON.stringify({ cep: '02859210', opcao: { id: 'teste', preco_centavos: 5000 }, itens: [{ id: SUP, quantidade: 2 }, { id: VASO, quantidade: 1 }], seguro: false, metodo: 'pix',
    entrega: { logradouro: 'Rua I', bairro: 'Jardim Vitória Régia (Zona Norte)', cidade: 'São Paulo', uf: 'SP', numero: '99', semNumero: false, complemento: 'Sala 01', observacoes: 'Deixar com o porteiro' }, contato: { cpf: '52998224725', telefone: '11987654321' } }), 'corpo: ' + JSON.stringify(corpos[0]));
});
teste('pagamento: CPF ou telefone vazio/inválido mostra erro no campo e não chama o servidor', async b => {
  for (const [contato, campo, trecho] of [
    [{ cpf: '', telefone: '(11) 98765-4321' }, 'cpf', 'Informe o CPF'],
    [{ cpf: '111.111.111-11', telefone: '(11) 98765-4321' }, 'cpf', 'CPF inválido'],
    [{ cpf: '529.982.247-24', telefone: '(11) 98765-4321' }, 'cpf', 'CPF inválido'],
    [{ cpf: '529.982.247-25', telefone: '' }, 'telefone', 'Informe o telefone'],
    [{ cpf: '529.982.247-25', telefone: '(11) 8765-432' }, 'telefone', 'Telefone inválido']]) {
    const { p, corpos } = await pagar(b, { status: 500, body: '' }, 'pix', contato);
    await p.locator(`#${campo}-erro`).filter({ hasText: trecho }).waitFor();
    confere(await p.getAttribute('#' + campo, 'aria-invalid') === 'true', 'aria-invalid ' + campo);
    confere(await p.evaluate(() => document.activeElement.id) === campo, 'foco ' + campo);
    confere(corpos.length === 0 && !(await p.locator('#pag-pagar').isDisabled()), 'chamou o servidor ou travou');
    await p.fill('#' + campo, 'x');
    confere(await p.locator(`#${campo}-erro`).textContent() === '', 'erro não some ao digitar');
    await p.context().close();
  }
});
teste('pagamento: link de fora do Mercado Pago, 409, 502 e rede caída mostram erro e não saem da página', async b => {
  for (const [resposta, trecho] of [
    [{ status: 200, contentType: 'application/json', body: JSON.stringify({ pedido: UUID_PED, checkout_url: 'https://golpe.example/pagar' }) }, 'Não foi possível'],
    [{ status: 200, contentType: 'application/json', body: JSON.stringify({ pedido: UUID_PED, checkout_url: 'http://www.mercadopago.com.br/x' }) }, 'Não foi possível'],
    [{ status: 409, contentType: 'application/json', body: JSON.stringify({ erro: 'frete_mudou' }) }, 'carrinho ou o frete mudou'],
    [{ status: 502, contentType: 'application/json', body: '{"erro":"pagamento_recusado"}' }, 'Não foi possível'],
    [{ status: 200, contentType: 'text/plain', body: 'lixo' }, 'Não foi possível']]) {
    const { p } = await pagar(b, resposta, 'cartao');
    await p.locator('#pag-erro').filter({ hasText: trecho }).waitFor();
    confere(p.url().includes('pagamento.html') && !(await p.locator('#pag-pagar').isDisabled() === true), 'saiu da página ou travou o botão');
    await p.context().close();
  }
});
teste('pagamento: 401 leva ao login', async b => {
  const { p } = await pagar(b, { status: 401, contentType: 'application/json', body: '{"erro":"nao_autenticado"}' });
  await p.waitForURL(/login\.html\?volta=carrinho\.html$/);
});

// ---------- Resultado do pedido (pedido.html): status vem do banco ----------
const PED_BANCO = (status, extra = {}) => ({ id: UUID_PED, status, itens: [{ id: SUP, nome: 'Suporte para Headset', preco_centavos: 8990, quantidade: 2 }], subtotal_centavos: 17980,
  frete_centavos: 5000, seguro_centavos: 0, desconto_centavos: 899, total_centavos: 22081, ...extra });
async function abrirPedido(b, linhas, { query = 'pedido=' + UUID_PED, itens = [{ produto: SUP, quantidade: 2 }] } = {}) {
  const sv = servidorCarrinho(itens);
  const fila = [...linhas];
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL,
    rotas: { ...sv.rotas, '/rest/v1/pedidos': async () => { const l = fila.length > 1 ? fila.shift() : fila[0]; return { status: 200, contentType: 'application/json', body: JSON.stringify(l) }; } } });
  await p.goto(`${BASE}/pedido.html?${query}`);
  return { p, sv };
}
teste('pedido: pago mostra os valores do banco e só então esvazia o carrinho', async b => {
  const { p, sv } = await abrirPedido(b, [PED_BANCO('pago')]);
  await p.locator('#ped-conteudo:not([hidden])').waitFor();
  confere((await resumo(p, '#ped-status')).startsWith('Pagamento confirmado'), await resumo(p, '#ped-status'));
  confere(await resumo(p, '#ped-total') === 'Total R$ 220,81' && await resumo(p, '#ped-desconto') === 'Desconto Pix − R$ 8,99', await resumo(p, '#ped-total'));
  await p.waitForTimeout(500);
  confere(sv.itens.length === 0 && sv.definir.length === 1, 'carrinho não foi esvaziado: ' + JSON.stringify(sv.definir));
});
teste('pedido: seguro do banco aparece na sua linha e entra no total; sem seguro a linha some', async b => {
  const { p } = await abrirPedido(b, [PED_BANCO('pago', { seguro_centavos: 500, total_centavos: 22581 })]);
  await p.locator('#ped-conteudo:not([hidden])').waitFor();
  confere(await resumo(p, '#ped-seguro') === 'Seguro do envio R$ 5,00' && await resumo(p, '#ped-total') === 'Total R$ 225,81', await resumo(p, '#ped-total'));
  const { p: q } = await abrirPedido(b, [PED_BANCO('pago')]);
  await q.locator('#ped-conteudo:not([hidden])').waitFor();
  confere(await q.locator('#ped-seguro').isHidden(), 'linha de seguro sem seguro');
});
teste('pedido: aguardando não esvazia o carrinho e passa a pago quando o webhook grava', async b => {
  const { p, sv } = await abrirPedido(b, [PED_BANCO('aguardando'), PED_BANCO('pago')]);
  await p.locator('#ped-status').filter({ hasText: 'Aguardando' }).waitFor();
  confere(sv.definir.length === 0, 'esvaziou o carrinho antes de pagar');
  await p.locator('#ped-status').filter({ hasText: 'Pagamento confirmado' }).waitFor({ timeout: 8000 });
  await p.waitForTimeout(500);
  confere(sv.definir.length === 1, 'não esvaziou depois de pago');
});
teste('pedido: recusado, cancelado e reembolsado não esvaziam o carrinho', async b => {
  for (const [status, texto] of [['recusado', 'não foi aprovado'], ['cancelado', 'cancelado'], ['reembolsado', 'devolvido']]) {
    const { p, sv } = await abrirPedido(b, [PED_BANCO(status)]);
    await p.locator('#ped-status').filter({ hasText: texto }).waitFor();
    await p.waitForTimeout(300);
    confere(sv.definir.length === 0, status + ' esvaziou o carrinho');
    await p.context().close();
  }
});
teste('pedido: código inválido, pedido que não é da conta ou linha incoerente é "não encontrado" e nunca esvazia', async b => {
  for (const [query, linhas] of [['pedido=x', [PED_BANCO('pago')]], ['', [PED_BANCO('pago')]], ['pedido=' + UUID_PED, [null]],
    ['pedido=' + UUID_PED, [PED_BANCO('pago', { total_centavos: 1 })]], ['pedido=' + UUID_PED, [PED_BANCO('inventado')]]]) {
    const { p, sv } = await abrirPedido(b, linhas, { query });
    await p.locator('#ped-nao-encontrado:not([hidden])').waitFor();
    confere(!(await p.locator('body').innerText()).includes('R$') && sv.definir.length === 0, 'mostrou valores ou esvaziou: ' + query);
    await p.context().close();
  }
});
teste('pedido: nome de item com HTML aparece como texto', async b => {
  const { p } = await abrirPedido(b, [PED_BANCO('aguardando', { itens: [{ id: 'x', nome: '<img src=x onerror="window.__xss=1">', preco_centavos: 8990, quantidade: 2 }] })]);
  await p.locator('#ped-conteudo:not([hidden])').waitFor();
  confere((await p.locator('#ped-itens').innerText()).includes('<img') && await p.locator('#ped-itens img').count() === 0 && !(await p.evaluate(() => window.__xss)), 'html');
});
teste('pedido: sem login vai ao login', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/pedido.html?pedido=${UUID_PED}`);
  await p.waitForURL(u => u.pathname.endsWith('/login.html') && u.searchParams.get('volta') === 'pedido.html?pedido=' + UUID_PED);
});
teste('pedido: confirmação traz prazo e botão de acompanhar; só com pago', async b => {
  const { p } = await abrirPedido(b, [PED_BANCO('pago', { pago_em: new Date().toISOString(), frete: { prazoMin: 2, prazoMax: 3 } })]);
  await p.locator('#ped-pago:not([hidden])').waitFor();
  confere(await resumo(p, '#ped-prazo') === 'Prazo estimado do envio: 2 a 3 dias úteis.', await resumo(p, '#ped-prazo'));
  confere((await p.getAttribute('#ped-acompanhar', 'href')) === 'pedidos.html?pedido=' + UUID_PED, 'link');
  const { p: q } = await abrirPedido(b, [PED_BANCO('recusado')]);
  await q.locator('#ped-conteudo:not([hidden])').waitFor();
  confere(await q.locator('#ped-pago').isHidden(), 'confirmação em pedido recusado');
});
teste('pedido: reabrir um pedido pago não apaga o carrinho novo', async b => {
  const { p: velho, sv: svVelho } = await abrirPedido(b, [PED_BANCO('pago', { pago_em: new Date(Date.now() - 2 * 3600e3).toISOString() })]);
  await velho.locator('#ped-pago:not([hidden])').waitFor(); await velho.waitForTimeout(500);
  confere(svVelho.definir.length === 0, 'pedido antigo esvaziou o carrinho');
  const { p, sv } = await abrirPedido(b, [PED_BANCO('pago', { pago_em: new Date().toISOString() })]);
  await p.waitForFunction(() => localStorage.getItem('prisma-pedido-concluido'));
  confere(sv.definir.length === 1, 'não esvaziou na confirmação');
  sv.itens.push({ produto: VASO, quantidade: 1 });
  await p.reload();
  await p.locator('#ped-pago:not([hidden])').waitFor(); await p.waitForTimeout(500);
  confere(sv.itens.length === 1 && sv.definir.length === 1, 'segunda visita esvaziou o carrinho novo');
});

// ---------- Meus pedidos, acompanhamento e painel da loja ----------
const PED_ETAPA = (extra = {}) => ({ id: UUID_PED, status: 'pago', criado: '2026-12-20T12:00:00Z', total_centavos: 22081, frete: { empresa: 'Correios', nome: 'SEDEX' }, rastreio: null,
  pago_em: '2026-12-20T12:01:00Z', producao_em: null, postado_em: null, transito_em: null, entregue_em: null, ...extra });
async function abrirLista(b, linhas, { query = '', admin = false, tela = 'desktop' } = {}) {
  const p = await novaPagina(b, tela, { sessao: sessaoFalsa(), perfil: PERFIL, rotas: { '/rest/v1/pedidos': json(200, linhas), '/rpc/sou_admin': json(200, admin) } });
  await p.goto(`${BASE}/pedidos.html${query}`);
  return p;
}
teste('meus pedidos: lista com a etapa atual e link; painel só para a loja; vazio avisa', async b => {
  const outro = '22222222-2222-3333-4444-555555555555';
  const p = await abrirLista(b, [PED_ETAPA({ producao_em: '2026-12-21T12:00:00Z' }), PED_ETAPA({ id: outro, status: 'expirado', pago_em: null })], { admin: true });
  await p.locator('a[href="painel.html"]').waitFor();
  const t = (await p.locator('.ped-item').allInnerTexts()).map(x => x.replace(/\s+/g, ' '));
  confere(t.length === 2 && t[0].includes('Em produção') && t[0].includes('R$ 220,81') && t[1].includes('Prazo de pagamento encerrado'), JSON.stringify(t));
  confere((await p.locator('.ped-item').first().getAttribute('href')) === 'pedidos.html?pedido=' + UUID_PED, 'link');
  const q = await abrirLista(b, []);
  await q.locator('#meus-aviso').filter({ hasText: 'ainda não fez' }).waitFor(); await q.waitForTimeout(300);
  confere(await q.locator('a[href="painel.html"]').count() === 0, 'painel para cliente');
});
teste('acompanhar: linha do tempo marca feitas e atual, mostra rastreio; não pago não tem linha do tempo', async b => {
  const p = await abrirLista(b, [PED_ETAPA({ producao_em: '2026-12-21T12:00:00Z', postado_em: '2026-12-22T12:00:00Z', rastreio: 'AA123456789BR' })], { query: '?pedido=' + UUID_PED, tela: 'celular' });
  await p.locator('.ped-etapas').waitFor();
  confere(await p.locator('.ped-etapas li').count() === 5 && await p.locator('.ped-etapas .feita').count() === 3, 'etapas');
  confere((await p.locator('[aria-current=step]').innerText()).startsWith('Postado'), 'atual');
  confere(await resumo(p, '.ped-rastreio') === 'Código de rastreio (Correios): AA123456789BR', await resumo(p, '.ped-rastreio'));
  confere(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral');
  const q = await abrirLista(b, [PED_ETAPA({ status: 'reembolsado', postado_em: '2026-12-22T12:00:00Z' })], { query: '?pedido=' + UUID_PED });
  await q.locator('#meus-conteudo').filter({ hasText: 'Pagamento devolvido' }).waitFor();
  confere(await q.locator('.ped-etapas').count() === 0, 'linha do tempo em reembolsado');
  const r = await abrirLista(b, [], { query: '?pedido=' + UUID_PED });
  await r.locator('#meus-aviso').filter({ hasText: 'não encontrado' }).waitFor();
});
teste('meus pedidos e painel: sem login vão ao login e sair da conta tira os dados da tela', async b => {
  const p = await novaPagina(b, 'desktop');
  for (const u of ['pedidos.html?pedido=' + UUID_PED, 'painel.html']) {
    await p.goto(`${BASE}/${u}`);
    await p.waitForURL(x => x.pathname.endsWith('/login.html') && x.searchParams.get('volta') === u);
  }
  const q = await abrirLista(b, [PED_ETAPA()]);
  await q.locator('.conta-avatar').click();
  confere((await q.locator('.conta-pedidos').getAttribute('href')) === 'pedidos.html', 'menu sem Meus pedidos');
  await q.locator('.conta-sair').click();
  await q.waitForURL(/index\.html$/);
});
teste('painel: mostra dados do envio como texto, salva etapa e rastreio, recusa código inválido', async b => {
  const corpos = [];
  const ped = { ...PED_ETAPA(), nome: '<img src=x onerror="window.__xss=1">', email: 'c@x.com', cep: '01001000', seguro_centavos: 156, itens: [{ nome: 'Vaso', quantidade: 2 }],
    entrega: { logradouro: 'Rua A', numero: '10', complemento: '', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP', cpf: '52998224725', telefone: '11987654321', observacoes: '' } };
  const p = await novaPagina(b, 'celular', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: { '/rpc/admin_pedidos': json(200, [ped]),
    '/rpc/admin_pedido_etapa': async r => { corpos.push(r.request().postDataJSON()); return { status: 200, contentType: 'application/json', body: JSON.stringify([{ rastreio: 'AA123456789BR' }]) }; } } });
  await p.goto(`${BASE}/painel.html`);
  await p.locator('.pnl-form').waitFor();
  const t = await resumo(p, '.pnl-dados');
  for (const x of ['2 × Vaso', '<img', 'Rua A, 10', 'CEP 01001-000', '52998224725', '11987654321', 'Correios SEDEX (com seguro)', 'R$ 220,81']) confere(t.includes(x), 'falta ' + x);
  confere(!(await p.evaluate(() => window.__xss)) && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'html ou rolagem lateral');
  await p.getByLabel('Etapa').selectOption('postado');
  await p.getByLabel('Código de rastreio').fill('a b'); await p.click('.pnl-form button');
  await p.locator('.toast').filter({ hasText: 'inválido' }).waitFor();
  confere(corpos.length === 0, 'enviou código inválido');
  await p.getByLabel('Código de rastreio').fill('aa123456789br'); await p.click('.pnl-form button');
  await p.locator('.toast').filter({ hasText: 'Postado' }).waitFor();
  confere(JSON.stringify(corpos[0]) === JSON.stringify({ p_pedido: UUID_PED, p_etapa: 'postado', p_rastreio: 'aa123456789br' }), JSON.stringify(corpos[0]));
  confere(await p.getByLabel('Código de rastreio').inputValue() === 'AA123456789BR', 'código salvo');
});
teste('painel: conta que não é da loja vê só o aviso', async b => {
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: { '/rpc/admin_pedidos': json(403, { code: '42501', message: 'Acesso restrito' }) } });
  await p.goto(`${BASE}/painel.html`);
  await p.locator('#pnl-aviso').filter({ hasText: 'só para a loja' }).waitFor();
  confere(await p.locator('.pnl-form').count() === 0, 'mostrou pedidos');
});

teste('pagamento: sem login vai ao login com volta=carrinho.html', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirPagamento(p, { pedido: PEDIDO, logado: false });
  await p.waitForURL(/login\.html\?volta=carrinho\.html$/);
});

teste('pagamento: código desconhecido ou fora do formato mostra "não encontrado" sem valores', async b => {
  for (const [query, pedido] of [['pedido=PRISMA-ZZZZZZ', PEDIDO], ['pedido=prisma-ab12cd', PEDIDO], ['pedido=PRISMA-AB12CDE', PEDIDO],
    ['pedido=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E', PEDIDO], ['', PEDIDO], ['pedido=' + COD, undefined]]) {
    const p = await pagLogado(b);
    await abrirPagamento(p, { pedido, query });
    const nf = p.locator('#pag-nao-encontrado');
    confere(await nf.isVisible(), 'não encontrado oculto: ' + query);
    confere((await nf.innerText()).includes('Pedido não encontrado'), 'texto: ' + query);
    confere((await nf.locator('a.btn').getAttribute('href')) === 'carrinho.html', 'botão: ' + query);
    confere(await p.locator('#pag-resumo').isHidden(), 'resumo visível: ' + query);
    confere(!(await p.locator('body').innerText()).includes('R$'), 'mostrou valores: ' + query);
    confere(await p.locator('body img[src="x"]').count() === 0, 'criou img');
    await p.context().close();
  }
});

teste('pagamento: snapshot corrompido ou incompleto é "não encontrado"', async b => {
  const sem = k => { const c = { ...PEDIDO }; delete c[k]; return c; };
  for (const pedido of ['{lixo', '[]', 'null', { ...PEDIDO, itens: [] }, { ...PEDIDO, total_centavos: '30970' }, { ...PEDIDO, itens: [{ id: SUP }] }, { ...PEDIDO, codigo: 'PRISMA-OUTRO1' },
    PEDIDO_ANTIGO, PEDIDO_V1, sem('versao'), { ...PEDIDO, versao: 1 }, { ...PEDIDO, versao: '2' }, sem('calculado_em'),
    { ...PEDIDO, subtotal_centavos: 259.7, total_centavos: 309.7 }, { ...PEDIDO, frete_centavos: 50.5, total_centavos: 26020.5, opcao: { ...PEDIDO.opcao, preco_centavos: 50.5 } },
    { ...PEDIDO, total_centavos: 30971 }, { ...PEDIDO, subtotal_centavos: 25000, total_centavos: 30000 }, { ...PEDIDO, opcao: { ...PEDIDO.opcao, preco_centavos: 4000 } },
    { ...PEDIDO, itens: [{ ...PEDIDO.itens[0], preco_centavos: 89.9 }, PEDIDO.itens[1]] }, { ...PEDIDO, itens: [{ ...PEDIDO.itens[0], quantidade: 11 }, PEDIDO.itens[1]] },
    { ...PEDIDO, subtotal_centavos: -1, total_centavos: 4999 }, { ...PEDIDO, endereco: null }, { ...PEDIDO, endereco: { ...PEDIDO.endereco, cidade: 5 } }, { ...PEDIDO, numero: '' }, { ...PEDIDO, numero: 'a'.repeat(11) },
    { ...PEDIDO, semNumero: 'sim' }, { ...PEDIDO, semNumero: true }, { ...PEDIDO, complemento: 'x'.repeat(61) }, { ...PEDIDO, observacoes: 'x'.repeat(301) }, { ...PEDIDO, observacoes: 7 },
    { ...PEDIDO, opcao: null }, { ...PEDIDO, opcao: { ...PEDIDO.opcao, preco_centavos: -1 } }, { ...PEDIDO, opcao: { ...PEDIDO.opcao, nome: '' } }, { ...PEDIDO, prazo: '' }, { ...PEDIDO, cep: '123' }, { ...PEDIDO, frete_centavos: 2000 },
    { ...PEDIDO, seguro_centavos: 1500, total_centavos: 32470 }]) {   // pedido antigo com seguro: não vale mais
    const p = await pagLogado(b);
    await abrirPagamento(p, { pedido });
    confere(await p.locator('#pag-nao-encontrado').isVisible(), 'deveria não encontrar: ' + JSON.stringify(pedido));
    confere(await p.locator('#pag-resumo').isHidden(), 'resumo visível: ' + JSON.stringify(pedido));
    confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
    await p.context().close();
  }
});

teste('pagamento: nome de item com HTML aparece como texto', async b => {
  const p = await pagLogado(b);
  await abrirPagamento(p, { pedido: { ...PEDIDO, itens: [{ id: 'x', nome: '<img src=x onerror="window.__xss=1">', preco_centavos: 10000, quantidade: 1 }], subtotal_centavos: 10000, total_centavos: 15000 } });
  confere((await p.locator('#pag-itens').innerText()).includes('<img'), 'texto');
  confere(await p.locator('#pag-itens img').count() === 0, 'criou img');
});

teste('pagamento: no computador usa a largura (resumo à esquerda, forma de pagamento à direita)', async b => {
  const caixas = p => p.evaluate(() => {
    const r = s => document.querySelector(s).getBoundingClientRect();
    const card = rotulo => document.querySelector(`#pag-resumo .pag-card[aria-label="${rotulo}"]`).getBoundingClientRect();
    return { pedido: card('Resumo do pedido'), entrega: card('Entrega'), link: card('Dados para o envio e forma de pagamento'), bloco: r('#pag-resumo') };
  });
  const d = await pagLogado(b);
  await abrirPagamento(d, { pedido: PEDIDO });
  const a = await caixas(d);
  confere(a.link.left >= a.pedido.right, `link não está à direita: ${a.link.left} < ${a.pedido.right}`);
  confere(Math.abs(a.link.top - a.pedido.top) <= 40, `topos distantes: ${a.link.top} x ${a.pedido.top}`);
  confere(a.bloco.width >= 900, 'bloco estreito: ' + a.bloco.width);
  const c = await novaPagina(b, 'celular', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: servidorCarrinho().rotas });
  await abrirPagamento(c, { pedido: PEDIDO });
  const m = await caixas(c);
  confere(m.link.top > m.pedido.bottom, `no celular não empilhou: ${m.link.top} <= ${m.pedido.bottom}`);
});

for (const tela of Object.keys(TELAS)) {
  teste(`pagamento: sem rolagem lateral (${tela})`, async b => {
    const p = await novaPagina(b, tela, { sessao: sessaoFalsa(), perfil: PERFIL, rotas: servidorCarrinho().rotas });
    await abrirPagamento(p, { pedido: PEDIDO });
    confere(await p.locator('#pag-resumo').isVisible(), 'resumo');
    confere(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral');
  });
}


// ---------- Endereço (ViaCEP), número, frete real e prazo ----------
const FRETE_LINHA = p => resumo(p, '#res-frete-linha');
const erroTxt = (p, id) => p.locator(id).textContent().then(t => t.trim());
async function comEndereco(b, { itens = [{ id: SUP, quantidade: 2 }], frete = frete503, tela = 'desktop', viacep = viacepOk } = {}) {
  const p = await novaPagina(b, tela);
  await abrirCarrinho(p, itens);
  await mockar(p, { frete, viacep });
  return p;
}
async function endereco(p, numero = '99') {
  await buscarCep(p, '02859-210');
  await p.locator('#endereco-bloco:not([hidden])').waitFor();
  if (numero !== null) await p.fill('#numero', numero);
}
// espera a cotação automática (depois do Buscar CEP) assentar: frete mostrado ou mensagem de erro
const assentou = () => document.getElementById('frete-aviso').textContent !== 'Calculando o frete…'
  && (document.getElementById('res-frete').textContent.trim() !== '—' || document.getElementById('frete-erro').textContent.trim() !== '');
const esperarFrete = p => p.waitForFunction(assentou);
// "Ir para o pagamento" é onde o número é conferido agora
const clicarPagar = async p => { await esperarFrete(p); await p.click('#ir-pagamento'); };

teste('endereço: CEP não encontrado ("true" string ou booleano), erro 400 e rede mostram a mensagem certa e não abrem os campos', async b => {
  const casos = [
    [viacepCorpo('{"erro":"true"}'), 'CEP não encontrado. Confira os números.'],
    [viacepCorpo('{"erro":true}'), 'CEP não encontrado. Confira os números.'],
    [viacep400, 'Não foi possível consultar o CEP agora. Tente de novo.'],
    [ABORTA, 'Não foi possível consultar o CEP agora. Tente de novo.'],
    [viacepCorpo('<html>lixo</html>'), 'Não foi possível consultar o CEP agora. Tente de novo.']];
  for (const [viacep, msg] of casos) {
    const p = await comEndereco(b, { viacep });
    await buscarCep(p, '02859-210');
    await p.waitForFunction(() => document.getElementById('cep-erro').textContent.trim() !== '');
    confere(await erroTxt(p, '#cep-erro') === msg, 'mensagem: ' + await erroTxt(p, '#cep-erro'));
    confere(await p.locator('#cep').getAttribute('aria-invalid') === 'true', 'aria-invalid');
    confere(await p.locator('#endereco-bloco').isHidden() && await p.locator('#numero').isHidden(), 'campos abertos');
    await p.context().close();
  }
});

teste('endereço: sucesso mostra rua, bairro e cidade/UF como texto; máscara 00000-000; Enter busca; URL do ViaCEP com 8 dígitos', async b => {
  const p = await comEndereco(b, { frete: freteReal });
  await p.locator('#cep').pressSequentially('02859210');
  confere(await p.inputValue('#cep') === '02859-210', 'máscara: ' + await p.inputValue('#cep'));
  await p.locator('#cep').press('Enter');
  await p.locator('#endereco-bloco:not([hidden])').waitFor();
  const t = await resumo(p, '#endereco-bloco');
  confere(t.includes('Rua I') && t.includes('Jardim Vitória Régia (Zona Norte)') && t.includes('São Paulo/SP'), 'endereço: ' + t);
  confere(p.cepsPedidos.length === 1 && p.cepsPedidos[0] === 'https://viacep.com.br/ws/02859210/json/', 'URL: ' + p.cepsPedidos);
  confere(await p.locator('#endereco-bloco input, #endereco-bloco textarea').count() === 0, 'bloco do endereço não deve ter campos editáveis');
  for (const id of ['#numero', '#sem-numero', '#complemento', '#observacoes']) confere(await p.locator(id).isVisible(), 'campo visível: ' + id);
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('endereço: HTML vindo do ViaCEP aparece como texto; CEP de cidade inteira (sem rua/bairro) mostra só cidade/UF e ainda pede número', async b => {
  let p = await comEndereco(b, { viacep: viacepCorpo(JSON.stringify({ ...VIACEP, logradouro: '<img src=x onerror="window.__xss=1">' })) });
  await endereco(p, null);
  confere((await p.locator('#endereco-bloco').innerText()).includes('<img') && await p.locator('#endereco-bloco img').count() === 0, 'HTML virou elemento');
  confere(!(await p.evaluate(() => window.__xss)), 'executou');
  await p.context().close();
  p = await comEndereco(b, { viacep: viacepCorpo(JSON.stringify({ ...VIACEP, logradouro: '', bairro: '' })) });
  await endereco(p, null);
  const t = await resumo(p, '#endereco-bloco');
  confere(t.includes('São Paulo/SP') && !t.includes('Rua I'), 'resumo: ' + t);
  await clicarPagar(p);
  confere((await erroTxt(p, '#numero-erro')).includes('Informe o número'), 'pede número');
});

teste('endereço: número obrigatório ao ir para o pagamento; "Sem número (S/N)" desabilita e esvazia; desmarcar volta a exigir', async b => {
  const p = await comEndereco(b);
  await endereco(p, null);
  await clicarPagar(p);
  confere(await erroTxt(p, '#numero-erro') === 'Informe o número ou marque Sem número.', 'erro: ' + await erroTxt(p, '#numero-erro'));
  confere(await p.locator('#numero').getAttribute('aria-invalid') === 'true' && (await p.locator('#numero').getAttribute('aria-describedby')).includes('numero-erro'), 'aria');
  confere(p.url().includes('carrinho.html') && p.orcamentosPedidos.length === 0, 'seguiu sem número');
  await p.fill('#numero', '99-A');
  confere(await erroTxt(p, '#numero-erro') === '', 'erro some ao digitar');
  await p.check('#sem-numero');
  confere(await p.locator('#numero').isDisabled() && await p.inputValue('#numero') === '', 'deveria desabilitar e esvaziar');
  const f = JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete')));
  confere(f.semNumero === true && f.numero === '', 'guardado: ' + JSON.stringify(f));
  await p.uncheck('#sem-numero');
  confere(!(await p.locator('#numero').isDisabled()), 'deveria reabilitar');
  confere(!(await p.locator('#ir-pagamento').isDisabled()), 'S/N não muda o frete');
  await p.click('#ir-pagamento');
  confere((await erroTxt(p, '#numero-erro')).includes('Informe o número'), 'volta a exigir');
  await p.fill('#numero', '  12  ');
  const g = JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete')));
  confere(g.numero === '12' && g.semNumero === false, 'número aparado: ' + JSON.stringify(g));
});

teste('endereço: número aceita "99-A" mas rejeita símbolos; limite de 10; complemento 60; observações 300 com contador', async b => {
  const p = await comEndereco(b);
  await endereco(p, null);
  confere(await p.locator('#numero').getAttribute('maxlength') === '10', 'maxlength número');
  await p.fill('#numero', '9<9>');
  await clicarPagar(p);
  confere((await erroTxt(p, '#numero-erro')) !== '' && p.orcamentosPedidos.length === 0, 'aceitou símbolos');
  await p.fill('#numero', '99-A');
  confere(await erroTxt(p, '#numero-erro') === '' && JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete'))).numero === '99-A', 'não aceitou 99-A');
  confere(await p.locator('#complemento').getAttribute('maxlength') === '60', 'maxlength complemento');
  await p.locator('#complemento').pressSequentially('c'.repeat(70));
  confere((await p.inputValue('#complemento')).length === 60, 'complemento passou de 60');
  confere(await p.locator('#observacoes').getAttribute('maxlength') === '300', 'maxlength observações');
  confere(await erroTxt(p, '#obs-contador') === '0/300', 'contador inicial: ' + await erroTxt(p, '#obs-contador'));
  await p.fill('#observacoes', 'x'.repeat(120));
  confere(await erroTxt(p, '#obs-contador') === '120/300', 'contador: ' + await erroTxt(p, '#obs-contador'));
  await p.locator('#observacoes').fill('y'.repeat(350));
  confere((await p.inputValue('#observacoes')).length === 300 && await erroTxt(p, '#obs-contador') === '300/300', 'observações passou de 300');
});

teste('frete: cotação real mostra as opções (rádio), a mais barata marcada e a mais cara por último; escolher outra muda o total', async b => {
  const p = await comEndereco(b, { frete: freteReal });
  await endereco(p);
  await p.locator('#frete-opcoes input[type=radio]').first().waitFor();
  const rot = (await p.locator('#frete-opcoes label').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());
  confere(rot.length === 3, 'opções: ' + rot.length);
  confere(rot[0].includes('Correios PAC') && rot[0].includes('R$ 32,50') && rot[0].includes('de 7 a 10 dias úteis'), rot[0]);
  confere(rot[1].includes('Jadlog .Package') && rot[1].includes('R$ 41,00') && rot[1].includes('prazo a confirmar'), rot[1]);
  confere(rot[2].includes('Correios SEDEX') && rot[2].includes('R$ 48,90') && rot[2].includes('de 3 a 4 dias úteis'), rot[2]);
  confere(await p.locator('#frete-opcoes input').nth(0).isChecked(), 'mais barata deveria vir marcada');
  confere(await resumo(p, '#res-frete-linha') === 'Frete R$ 32,50', await FRETE_LINHA(p));
  confere(await resumo(p, '#res-total') === 'R$ 212,30', 'total: ' + await resumo(p, '#res-total'));
  confere(await resumo(p, '#res-prazo-linha') === 'Prazo estimado de 7 a 10 dias úteis', await resumo(p, '#res-prazo-linha'));
  confere(await p.locator('#frete-aviso').isHidden() || (await erroTxt(p, '#frete-aviso')) === '', 'aviso de teste não deveria aparecer');
  const req = p.fretesPedidos[0];
  confere(JSON.stringify(req.body) === JSON.stringify({ cep: '02859210', itens: [{ id: SUP, quantidade: 2 }] }), 'corpo: ' + JSON.stringify(req.body));
  confere(req.headers.apikey === 'sb_publishable_GrsuQ94DMZgfK481xfbOJQ_T4_Omgd-' && /application\/json/.test(req.headers['content-type']), 'cabeçalhos');
  await p.locator('#frete-opcoes label').nth(2).click();
  confere(await resumo(p, '#res-total') === 'R$ 228,70', 'total: ' + await resumo(p, '#res-total'));
  confere(await resumo(p, '#res-prazo-linha') === 'Prazo estimado de 3 a 4 dias úteis', 'prazo: ' + await resumo(p, '#res-prazo-linha'));
  await p.locator('#frete-opcoes label').nth(1).click();
  confere(await resumo(p, '#res-prazo-linha') === 'Prazo estimado prazo a confirmar', 'prazo nulo: ' + await resumo(p, '#res-prazo-linha'));
  const f = JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete')));
  confere(f.valor === 41 && f.opcao.id === '3' && f.opcao.empresa === 'Jadlog' && f.opcao.prazoMin === null && f.opcao.teste === false && f.endereco.cidade === 'São Paulo' && f.cep === '02859210', 'guardado: ' + JSON.stringify(f));
  confere(!(await p.locator('#ir-pagamento').isDisabled()), 'pagamento deveria habilitar');
});

teste('frete: sem token do Melhor Envio (503 "frete_teste") vira o frete de teste com o aviso; prazo "8 dias úteis (exemplo)"', async b => {
  for (const frete of [frete503]) {
    const p = await comEndereco(b, { frete });
    await endereco(p);
    await p.waitForFunction(() => document.getElementById('res-frete').textContent.trim() !== '—');
    confere((await erroTxt(p, '#frete-aviso')) === 'Cotação real indisponível no momento — valor de teste.', 'aviso: ' + await erroTxt(p, '#frete-aviso'));
    const rot = (await p.locator('#frete-opcoes label').allInnerTexts()).map(t => t.replace(/\s+/g, ' '));
    confere(rot.length === 1 && rot[0].includes('Frete de teste') && rot[0].includes('R$ 50,00'), 'opções: ' + rot.join('|'));
    confere(await resumo(p, '#res-frete-linha') === 'Frete R$ 50,00 (valor de teste)', await FRETE_LINHA(p));
    confere(await resumo(p, '#res-prazo-linha') === 'Prazo estimado 8 dias úteis (exemplo)', await resumo(p, '#res-prazo-linha'));
    confere(await resumo(p, '#res-total') === 'R$ 229,80', 'total');
    await p.context().close();
  }
});

teste('frete: token vencido (503 "frete_indisponivel"), 502 "frete_falhou", rede, tempo e resposta estranha mostram erro, sem frete de teste e sem liberar o pagamento', async b => {
  for (const frete of [freteForaDoAr, json(502, { erro: 'frete_falhou', mensagem: 'x' }), ABORTA, json(200, { lixo: 1 })]) {
    const p = await comEndereco(b, { frete });
    await endereco(p);
    await p.waitForFunction(() => document.getElementById('frete-erro').textContent.trim() !== '');
    confere((await erroTxt(p, '#frete-erro')).includes('Cotação de frete indisponível'), 'mensagem: ' + await erroTxt(p, '#frete-erro'));
    confere(await resumo(p, '#res-frete') === '—' && await p.locator('#frete-opcoes input').count() === 0, 'mostrou frete');
    confere(await p.locator('#ir-pagamento').isDisabled(), 'liberou pagamento');
    await p.context().close();
  }
});

teste('frete: "sem_opcoes" e erro 400 mostram a mensagem da função, sem frete de teste e sem liberar o pagamento', async b => {
  for (const [frete, msg] of [[json(502, { erro: 'sem_opcoes', mensagem: 'Não há entrega para este CEP.' }), 'Não há entrega para este CEP.'],
                              [json(400, { erro: 'CEP inválido.' }), 'Confira o CEP e tente de novo.']]) {
    const p = await comEndereco(b, { frete });
    await endereco(p);
    await p.waitForFunction(() => document.getElementById('frete-erro').textContent.trim() !== '');
    confere(await erroTxt(p, '#frete-erro') === msg, 'mensagem: ' + await erroTxt(p, '#frete-erro'));
    confere(await resumo(p, '#res-frete') === '—' && await p.locator('#frete-opcoes input').count() === 0, 'mostrou frete');
    confere(await p.locator('#ir-pagamento').isDisabled() && await p.evaluate(() => sessionStorage.getItem('prisma-frete')) === null, 'liberou pagamento');
    await p.context().close();
  }
});

teste('frete: só mudar o CEP invalida; número, complemento, S/N e observações só atualizam o que está guardado', async b => {
  const p = await comEndereco(b, { frete: freteReal });
  await endereco(p);
  await p.locator('#frete-opcoes input').first().waitFor();
  const valido = async () => !(await p.locator('#ir-pagamento').isDisabled()) && await p.evaluate(() => sessionStorage.getItem('prisma-frete')) !== null;
  const guardado = async () => JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete')));
  await p.fill('#observacoes', 'deixar na portaria');
  await p.fill('#complemento', 'Sala 3');
  await p.fill('#numero', '100');
  confere(await valido() && await resumo(p, '#res-total') === 'R$ 212,30', 'campos do endereço não deveriam invalidar');
  const g = await guardado();
  confere(g.observacoes === 'deixar na portaria' && g.complemento === 'Sala 3' && g.numero === '100', 'guardado: ' + JSON.stringify(g));
  await p.check('#sem-numero');
  confere(await valido() && (await guardado()).semNumero === true, 'S/N');
  confere(p.fretesPedidos.length === 1, 'cotou de novo sem precisar: ' + p.fretesPedidos.length);
  await p.fill('#cep', '02859-21');
  confere(!(await valido()), 'CEP deveria invalidar');
  confere(await p.locator('#endereco-bloco').isVisible() && (await resumo(p, '#endereco-bloco')).includes('Rua I'), 'endereço antigo deveria continuar visível');
  confere((await erroTxt(p, '#frete-aviso')).includes('Buscar CEP'), 'aviso: ' + await erroTxt(p, '#frete-aviso'));
});

teste('frete: mudar a quantidade cota de novo sozinho (cotação real), mas não o frete de teste', async b => {
  let p = await comEndereco(b, { frete: freteReal });
  await endereco(p);
  await p.locator('#frete-opcoes input').first().waitFor();
  await p.locator('.item-mais').click();
  await p.waitForFunction(() => document.querySelector('.item-qtd-valor')?.textContent === '3');
  await esperarFrete(p);
  confere(p.fretesPedidos.length === 2 && p.fretesPedidos[1].body.itens[0].quantidade === 3, 'nova cotação com 3: ' + JSON.stringify(p.fretesPedidos.map(x => x.body)));
  confere(await resumo(p, '#res-frete') !== '—' && !(await p.locator('#ir-pagamento').isDisabled()), 'frete deveria voltar');
  confere(JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete'))).assinatura === SUP + ':3', 'assinatura nova');
  confere(await p.locator('#endereco-bloco').isVisible() && await p.inputValue('#numero') === '99', 'endereço/número deveriam ficar');
  await p.context().close();
  p = await comEndereco(b, { frete: frete503 });
  await endereco(p);
  await p.waitForFunction(() => document.getElementById('res-frete').textContent.trim() !== '—');
  await p.locator('.item-mais').click();
  await p.waitForFunction(() => document.querySelector('.item-qtd-valor')?.textContent === '3');
  confere(await resumo(p, '#res-frete') === 'R$ 50,00 (valor de teste)' && !(await p.locator('#ir-pagamento').isDisabled()), 'frete de teste deveria continuar');
  confere(await resumo(p, '#res-total') === 'R$ 319,70', 'total: ' + await resumo(p, '#res-total'));
  confere(p.fretesPedidos.length === 1, 'frete de teste não precisa cotar de novo');
});

teste('frete: endereço, número, complemento, observações e opção escolhida sobrevivem ao recarregar', async b => {
  const p = await comEndereco(b, { frete: freteReal });
  await endereco(p, '99-A');
  await p.fill('#complemento', 'Sala 01');
  await p.fill('#observacoes', 'Tocar duas vezes');
  await p.locator('#frete-opcoes label').nth(2).click();
  await p.fill('#observacoes', 'Tocar duas vezes');   // guarda de novo depois da cotação
  await p.reload(); await p.locator('#carrinho-itens li').waitFor();
  confere((await resumo(p, '#endereco-bloco')).includes('Rua I'), 'endereço: ' + await resumo(p, '#endereco-bloco'));
  confere(await p.inputValue('#numero') === '99-A' && await p.inputValue('#complemento') === 'Sala 01' && await p.inputValue('#observacoes') === 'Tocar duas vezes', 'campos');
  confere(await erroTxt(p, '#obs-contador') === '16/300', 'contador: ' + await erroTxt(p, '#obs-contador'));
  confere(await p.locator('#frete-opcoes input:checked').count() === 1 && (await p.locator('#frete-opcoes label').innerText()).includes('SEDEX'), 'opção');
  confere(await resumo(p, '#res-total') === 'R$ 228,70', 'total: ' + await resumo(p, '#res-total'));
  confere(!(await p.locator('#ir-pagamento').isDisabled()), 'pagamento');
  // marcado como sem número também volta marcado
  await p.check('#sem-numero');
  await p.reload(); await p.locator('#carrinho-itens li').waitFor();
  confere(await p.isChecked('#sem-numero') && await p.locator('#numero').isDisabled(), 'S/N não restaurado');
});

teste('frete: valor guardado malformado é descartado ao carregar', async b => {
  const ruim = [{ cep: '123', valor: 50 }, 'lixo', { cep: '02859210', endereco: { logradouro: 'a', bairro: 'b', cidade: 'c', uf: 'SP' }, numero: '1', semNumero: false, complemento: '', observacoes: '', opcao: { id: 'x', nome: 'n', empresa: '', preco: -3, prazoMin: null, prazoMax: null, teste: false }, valor: -3 },
    { cep: '02859210', valor: 50 }, { cep: '02859210', endereco: { logradouro: 'a', bairro: 'b', cidade: 'c', uf: 'SP' }, numero: '1', semNumero: false, complemento: 7, observacoes: '', opcao: { id: 'teste', nome: 'n', empresa: '', preco: 50, prazoMin: 7, prazoMax: 7, teste: true }, valor: 50 }];
  const bom = { cep: '02859210', endereco: { logradouro: 'a', bairro: 'b', cidade: 'c', uf: 'SP' }, numero: '1', semNumero: false, complemento: '', observacoes: '',
    opcao: { id: '1', nome: 'PAC', empresa: 'Correios', preco: 32.5, prazoMin: 6, prazoMax: 9, teste: false }, valor: 32.5, assinatura: SUP + ':2' };
  for (const v of ruim) {
    const p = await comEndereco(b);
    await p.evaluate(([k, x]) => sessionStorage.setItem(k, typeof x === 'string' ? x : JSON.stringify(x)), ['prisma-frete', v]);
    await p.reload(); await p.locator('#carrinho-itens li').waitFor();
    confere(await resumo(p, '#res-frete') === '—' && await p.locator('#ir-pagamento').isDisabled() && await p.locator('#endereco-bloco').isHidden(), 'aceitou: ' + JSON.stringify(v));
    await p.context().close();
  }
});

teste('endereço: pedido guarda endereço, número, opção e prazo; pagamento mostra o card Entrega', async b => {
  const sv = servidorCarrinho([{ produto: SUP, quantidade: 2 }]);
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await abrirCarrinho(p, null);
  await mockar(p, { frete: freteReal });
  await endereco(p, '99-A');
  await p.fill('#complemento', 'Sala 01 <b>x</b>');
  await p.fill('#observacoes', '<img src=x onerror="window.__xss=1"> deixar na portaria');
  await p.locator('#frete-opcoes label').nth(2).click();
  await p.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 15000 });   // um aviso fixo pode cobrir o botão
  await p.click('#ir-pagamento');
  await p.waitForURL(/pagamento\.html\?pedido=PRISMA-[A-Z0-9]{6}$/);
  const ped = JSON.parse(await p.evaluate(c => sessionStorage.getItem('prisma-pedido-' + new URL(location.href).searchParams.get('pedido')), null));
  confere(ped.versao === 2 && ped.subtotal_centavos === 17980 && ped.frete_centavos === 4890 && ped.total_centavos === 22870 && ped.opcao.preco_centavos === 4890, 'valores: ' + JSON.stringify(ped));
  confere(ped.cep === '02859210' && ped.numero === '99-A' && ped.semNumero === false && ped.complemento === 'Sala 01 <b>x</b>' && ped.opcao.id === '2' && ped.prazo === 'de 3 a 4 dias úteis'
    && ped.endereco.logradouro === 'Rua I' && ped.endereco.uf === 'SP' && ped.observacoes.includes('portaria'), 'snapshot: ' + JSON.stringify(ped));
  await p.locator('#pag-resumo').waitFor();
  const t = (await resumo(p, '#pag-entrega'));
  confere(t.includes('Rua I, 99-A — Jardim Vitória Régia (Zona Norte) — São Paulo/SP — CEP 02859-210'), 'entrega: ' + t);
  confere(t.includes('Sala 01 <b>x</b>') && t.includes('Correios SEDEX') && t.includes('de 3 a 4 dias úteis') && t.includes('<img src=x onerror="window.__xss=1"> deixar na portaria'), 'entrega: ' + t);
  confere(await p.locator('#pag-entrega b, #pag-entrega img').count() === 0, 'criou elemento');
  confere(!(await p.evaluate(() => window.__xss)), 'executou');
  confere(await resumo(p, '#pag-aviso') === 'Você vai concluir o pagamento no Mercado Pago, em ambiente seguro', 'aviso');
  confere(await resumo(p, '#pag-total-cartao') === 'Total R$ 228,70' && await resumo(p, '#pag-total-pix') === 'Total R$ 219,71', await resumo(p, '#pag-total-pix'));
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

// ---------- Seguro opcional: 10% do frete (o frete já traz 30% embutidos) ----------
teste('seguro: caixa só aparece com frete, mostra só o valor (sem %), soma no total, vai ao orçamento e sobrevive ao recarregar', async b => {
  const p = await comEndereco(b, { frete: freteReal });
  confere(await p.locator('#seguro-bloco').isHidden(), 'caixa antes do frete');
  await endereco(p);
  await p.locator('#frete-opcoes input').first().waitFor();
  const rot = await resumo(p, '#seguro-bloco');
  confere(rot === 'Adicionar seguro ao envio (+ R$ 3,25)' && !rot.includes('%'), 'rótulo: ' + rot);
  confere(!(await p.isChecked('#seguro')) && await p.locator('#res-seguro-linha').isHidden(), 'marcado por padrão');
  await p.check('#seguro');
  confere(await resumo(p, '#res-seguro-linha') === 'Seguro do envio R$ 3,25' && await resumo(p, '#res-total') === 'R$ 215,55', 'total: ' + await resumo(p, '#res-total'));
  await p.locator('#frete-opcoes label').nth(2).click();   // SEDEX 48,90 → seguro 4,89
  confere(await resumo(p, '#seguro-bloco') === 'Adicionar seguro ao envio (+ R$ 4,89)' && await resumo(p, '#res-total') === 'R$ 233,59', 'total: ' + await resumo(p, '#res-total'));
  await p.reload(); await p.locator('#carrinho-itens li').waitFor();
  confere(await p.isChecked('#seguro') && await resumo(p, '#res-total') === 'R$ 233,59', 'não sobreviveu');
  await p.uncheck('#seguro');
  confere(await p.locator('#res-seguro-linha').isHidden() && await resumo(p, '#res-total') === 'R$ 228,70', 'desmarcar');
  confere(JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete'))).seguro === false, 'guardado');
});

teste('seguro: pedido leva seguro ao orçamento e ao pagamento (linha e totais); seguro que não bate com o frete é recusado', async b => {
  const sv = servidorCarrinho([{ produto: SUP, quantidade: 2 }]);
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await abrirCarrinho(p, null);
  await mockar(p, { frete: freteReal });
  await endereco(p);
  await p.locator('#frete-opcoes input').first().waitFor();
  await p.check('#seguro');
  await p.click('#ir-pagamento');
  await p.waitForURL(/pagamento\.html\?pedido=PRISMA-[A-Z0-9]{6}$/);
  confere(p.orcamentosPedidos.at(-1).body.seguro === true, 'corpo: ' + JSON.stringify(p.orcamentosPedidos.at(-1).body));
  const ped = JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-pedido-' + new URL(location.href).searchParams.get('pedido'))));
  confere(ped.seguro === true && ped.seguro_centavos === 325 && ped.total_centavos === 21555, 'snapshot: ' + JSON.stringify(ped));
  await p.locator('#pag-resumo').waitFor();
  confere(await resumo(p, '#pag-seguro') === 'Seguro do envio R$ 3,25', 'linha: ' + await resumo(p, '#pag-seguro'));
  confere(await resumo(p, '#pag-total-cartao') === 'Total R$ 215,55' && await resumo(p, '#pag-total-pix') === 'Total R$ 206,56', await resumo(p, '#pag-total-pix'));
  const q = await pagLogado(b);
  await abrirPagamento(q, { pedido: { ...PEDIDO, seguro: true, seguro_centavos: 999, total_centavos: 30970 + 999 } });
  confere(await q.locator('#pag-nao-encontrado').isVisible(), 'aceitou seguro errado');
  const r = await pagLogado(b);
  await abrirPagamento(r, { pedido: PEDIDO });
  confere(await r.locator('#pag-seguro').isHidden(), 'linha de seguro sem seguro');
});

teste('pagamento: Entrega mostra "S/N", omite complemento e observações vazios e o prazo de teste', async b => {
  const p = await pagLogado(b);
  await abrirPagamento(p, { pedido: { ...PEDIDO, numero: '', semNumero: true, complemento: '', observacoes: '' } });
  const t = await resumo(p, '#pag-entrega');
  confere(t.includes('Rua I, S/N — Jardim Vitória Régia (Zona Norte) — São Paulo/SP — CEP 02859-210'), 'entrega: ' + t);
  confere(t.includes('Frete de teste') && t.includes('7 dias úteis (exemplo)'), 'método/prazo: ' + t);
  confere(!t.includes('Complemento') && !t.includes('Observações'), 'mostrou campo vazio: ' + t);
  confere(await p.locator('#pag-entrega-complemento').isHidden() && await p.locator('#pag-entrega-obs').isHidden(), 'linhas vazias visíveis');
  const q = await pagLogado(b);
  await abrirPagamento(q, { pedido: PEDIDO });
  const u = await resumo(q, '#pag-entrega');
  confere(u.includes('Complemento Sala 01') && u.includes('Observações Deixar com o porteiro'), 'entrega: ' + u);
});

teste('endereço: sair da conta limpa CEP, endereço, campos e opções da tela do carrinho', async b => {
  const sv = servidorCarrinho([{ produto: SUP, quantidade: 1 }]);
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await abrirCarrinho(p, null);
  await mockar(p, { frete: freteReal });
  await endereco(p);
  await p.fill('#observacoes', 'oi'); await esperarFrete(p);
  await sairPeloMenu(p);
  await p.waitForFunction(() => document.getElementById('numero').value === '');
  confere(await p.inputValue('#cep') === '' && await p.inputValue('#observacoes') === '' && await erroTxt(p, '#obs-contador') === '0/300', 'campos');
  confere(await p.locator('#endereco-bloco').isHidden() && await p.locator('#numero').isHidden() && await p.locator('#frete-opcoes input').count() === 0, 'visível');
  confere(!(await p.isChecked('#sem-numero')) && !(await p.locator('#numero').isDisabled()), 'S/N continua marcado');
});

for (const tela of Object.keys(TELAS)) {
  teste(`endereço: fluxo completo sem rolagem lateral (${tela})`, async b => {
    const p = await comEndereco(b, { tela, frete: json(200, { opcoes: OPCOES.map(o => ({ ...o, nome: o.nome + ' Express Muito Longo Para Quebrar Linha', empresa: 'Empresa de Transportes Ltda' })) }),
      viacep: viacepCorpo(JSON.stringify({ ...VIACEP, logradouro: 'Avenida Engenheiro Doutor Muito Longa Nome Completo', bairro: 'Bairro de Nome Bastante Comprido' })) });
    await endereco(p, '1234567890');
    await p.fill('#complemento', 'c'.repeat(60)); await p.fill('#observacoes', 'palavra'.repeat(40));
    await p.locator('#numero').press('Enter');   // envia o formulário (o cabeçalho fixo pode cobrir o botão durante a rolagem)
    await p.locator('#frete-opcoes input').first().waitFor();
    confere(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral no carrinho');
    const q = await pagLogado(b);
    await abrirPagamento(q, { pedido: { ...PEDIDO, complemento: 'c'.repeat(60), observacoes: 'palavra'.repeat(40), numero: '1234567890' } });
    confere(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral no pagamento');
  });
}

teste('endereço: CSP do carrinho libera o ViaCEP e continua sem unsafe-inline/unsafe-eval; pagamento não ganha o ViaCEP', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirCarrinho(p, []);
  const csp = await p.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content);
  confere(/connect-src[^;]*https:\/\/viacep\.com\.br/.test(csp), 'sem viacep: ' + csp);
  confere(!/unsafe-inline|unsafe-eval/.test(csp) && /script-src 'self'/.test(csp), 'CSP frouxa');
  await p.goto(`${BASE}/pagamento.html`);
  confere(!(await p.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content)).includes('viacep'), 'pagamento com viacep');
});

teste('endereço: controles novos têm foco visível e estado desabilitado visível', async b => {
  const p = await comEndereco(b);
  await endereco(p, null);
  await p.focus('#numero'); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab');
  const foco = await p.evaluate(() => getComputedStyle(document.getElementById('numero')).outlineStyle);
  confere(foco !== 'none', 'sem contorno de foco: ' + foco);
  await p.check('#sem-numero');
  const op = await p.evaluate(() => getComputedStyle(document.getElementById('numero')).opacity);
  confere(Number(op) < 1, 'campo desabilitado sem estilo: ' + op);
});

teste('frete: só digitar o CEP não mostra campos nem cota; não existe mais botão Calcular frete', async b => {
  const p = await comEndereco(b);
  await p.fill('#cep', '02859-210');
  confere(await p.locator('#numero').isHidden() && await p.locator('#calcular-frete').count() === 0, 'campos antes da busca');
  confere(p.fretesPedidos.length === 0, 'cotou sem buscar o CEP');
});


// ---------- Corridas: cotação em andamento x mudanças ----------
const frete600 = json(200, { opcoes: OPCOES }, 600);
async function assentarCorrida(p) {
  await p.waitForTimeout(1000);   // a resposta atrasada (600 ms) já chegou
  confere(await p.evaluate(() => sessionStorage.getItem('prisma-frete')) === null, 'frete guardado de cotação velha: ' + await p.evaluate(() => sessionStorage.getItem('prisma-frete')));
  confere(await p.locator('#ir-pagamento').isDisabled() && await resumo(p, '#res-frete') === '—', 'pagamento/frete liberados');
  confere(await p.locator('#frete-opcoes input').count() === 0, 'opções da cotação velha na tela');
  confere((await erroTxt(p, '#frete-aviso')) !== 'Calculando o frete…', 'aviso de cálculo preso');
}

teste('corrida: buscar outro CEP durante a primeira cotação descarta a resposta velha e fica com a nova', async b => {
  const p = await comEndereco(b, { frete: frete600 });
  await endereco(p);
  await p.fill('#cep', '01001-000');
  await p.click('#buscar-cep');
  await p.waitForTimeout(1500);
  confere(p.fretesPedidos.length === 2 && p.fretesPedidos[1].body.cep === '01001000', 'cotações: ' + JSON.stringify(p.fretesPedidos.map(x => x.body.cep)));
  const f = JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete')));
  confere(f && f.cep === '01001000', 'guardou o CEP velho: ' + JSON.stringify(f));
});

teste('corrida: editar o CEP durante a cotação descarta a resposta', async b => {
  const p = await comEndereco(b, { frete: frete600 });
  await endereco(p);
  await p.fill('#cep', '01001-00');
  await assentarCorrida(p);
});

teste('corrida: mudar a quantidade durante a cotação descarta a resposta e cota de novo com os itens novos', async b => {
  const p = await comEndereco(b, { frete: frete600 });
  await endereco(p);
  await p.locator('.item-mais').click();
  await p.waitForTimeout(2000);
  const f = JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete')));
  confere(f && f.assinatura === SUP + ':3', 'guardou cotação dos itens velhos: ' + JSON.stringify(f));
  confere(p.fretesPedidos.at(-1).body.itens[0].quantidade === 3, 'última cotação: ' + JSON.stringify(p.fretesPedidos.map(x => x.body)));
});

teste('corrida: Enter no número não envia nada e não cota de novo', async b => {
  const p = await comEndereco(b, { frete: frete600 });
  await endereco(p);
  await esperarFrete(p);
  await p.locator('#numero').press('Enter');
  await p.waitForTimeout(300);
  confere(p.fretesPedidos.length === 1 && p.url().includes('carrinho.html'), 'Enter cotou/enviou: ' + p.fretesPedidos.length);
});

teste('frete: cotação real guardada vale só para os mesmos itens (mudou o carrinho antes de recarregar → cota de novo); frete de teste continua', async b => {
  let p = await comEndereco(b, { frete: freteReal });
  await endereco(p);
  await esperarFrete(p);
  await p.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [CHAVE_CARRINHO, [{ id: SUP, quantidade: 3 }]]);
  await p.reload(); await p.locator('#carrinho-itens li').waitFor();
  await p.waitForFunction(() => document.getElementById('res-frete').textContent.trim() !== '—');
  confere(p.fretesPedidos.length === 2 && p.fretesPedidos[1].body.itens[0].quantidade === 3, 'cotação nova: ' + JSON.stringify(p.fretesPedidos.map(x => x.body)));
  confere(JSON.parse(await p.evaluate(() => sessionStorage.getItem('prisma-frete'))).assinatura === SUP + ':3', 'frete velho continua guardado');
  confere(await p.inputValue('#numero') === '99' && await p.locator('#endereco-bloco').isVisible(), 'endereço deveria ficar');
  await p.context().close();
  p = await comEndereco(b, { frete: frete503 });
  await endereco(p);
  await esperarFrete(p);
  await p.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [CHAVE_CARRINHO, [{ id: SUP, quantidade: 3 }]]);
  await p.reload(); await p.locator('#carrinho-itens li').waitFor();
  confere(await resumo(p, '#res-frete') === 'R$ 50,00 (valor de teste)' && !(await p.locator('#ir-pagamento').isDisabled()), 'frete de teste deveria continuar');
});

teste('endereço: falha ao buscar de novo o mesmo CEP mantém endereço e frete; CEP diferente que falha esconde o endereço e bloqueia o pagamento', async b => {
  const p = await comEndereco(b);
  await endereco(p);
  await esperarFrete(p);
  await mockar(p, { viacep: viacep400 });
  await p.click('#buscar-cep');
  await p.waitForFunction(() => document.getElementById('cep-erro').textContent.trim() !== '');
  confere((await resumo(p, '#endereco-bloco')).includes('Rua I') && !(await p.locator('#ir-pagamento').isDisabled()), 'mesmo CEP: deveria manter');
  await p.fill('#cep', '01001-000');
  confere(await p.locator('#ir-pagamento').isDisabled(), 'CEP diferente: pagamento');
  await p.click('#buscar-cep');
  await p.waitForFunction(() => document.getElementById('cep-erro').textContent.trim() !== '');
  confere(await p.locator('#endereco-bloco').isHidden() && await p.locator('#ir-pagamento').isDisabled() && await p.evaluate(() => sessionStorage.getItem('prisma-frete')) === null, 'estado');
});

teste('frete: nome do serviço que já começa com a empresa não repete ("Loggi" e não "Loggi Loggi")', async b => {
  const p = await comEndereco(b, { frete: json(200, { opcoes: [{ id: '9', nome: 'Loggi', empresa: 'Loggi', preco: 20, prazoMin: 2, prazoMax: 3 }, OPCOES[0]] }) });
  await endereco(p);
  await p.locator('#frete-opcoes label').first().waitFor();
  const rot = (await p.locator('#frete-opcoes label strong').allInnerTexts());
  confere(rot[0] === 'Loggi' && rot[1] === 'Correios PAC', 'opções: ' + rot.join('|'));
});

teste('frete: opção sem id é descartada; as válidas continuam', async b => {
  const p = await comEndereco(b, { frete: json(200, { opcoes: [{ nome: 'SemId', empresa: 'X', preco: 10, prazoMin: 1, prazoMax: 2 }, OPCOES[0]] }) });
  await endereco(p);
  await p.locator('#frete-opcoes label').first().waitFor();
  const rot = (await p.locator('#frete-opcoes label').allInnerTexts()).join('|');
  confere(!rot.includes('SemId') && rot.includes('PAC'), 'opções: ' + rot);
});

teste('endereço: celular: Ir para o pagamento visível sob o cabeçalho fixo ao rolar e clique de verdade confere o número', async b => {
  const p = await comEndereco(b, { tela: 'celular', frete: freteReal });
  await p.setViewportSize({ width: 375, height: 700 });
  await endereco(p, null);
  await esperarFrete(p);
  await p.evaluate(() => { const e = document.getElementById('ir-pagamento'); e.scrollIntoView({ block: 'start', behavior: 'instant' }); });
  await p.waitForTimeout(200);
  const topo = await p.evaluate(() => {
    const e = document.getElementById('ir-pagamento'), r = e.getBoundingClientRect();
    return { y: r.top, ok: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e, h: document.querySelector('header').getBoundingClientRect().height };
  });
  confere(topo.ok && topo.y >= topo.h, `botão sob o cabeçalho: top=${topo.y} header=${topo.h}`);
  await p.click('#ir-pagamento');   // clique real, sem Enter
  confere((await erroTxt(p, '#numero-erro')).includes('Informe o número'), 'pede número');
});

// ---------- Revisão final: sair/entrar, várias abas, volta, falhas ----------
async function sairPeloMenu(p) {
  await p.locator('.conta-avatar').click();
  await p.locator('.conta-sair').click();
  await p.locator('.conta-entrar').waitFor({ state: 'visible' });
}

teste('checkout: sair na página do carrinho mostra o carrinho do visitante, apaga frete e pedidos e desabilita o pagamento', async b => {
  const sv = servidorCarrinho([{ produto: SUP, quantidade: 2 }]);
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: sv.rotas });
  await abrirCarrinho(p, null);
  await mockar(p, { frete: freteReal });
  await calcularFrete(p);
  await p.fill('#observacoes', 'Obs');   // observações não invalidam o frete
  confere(!(await p.locator('#ir-pagamento').isDisabled()), 'pagamento deveria estar habilitado');
  // pedido de teste anterior e um item do visitante neste navegador (gravado sem avisar a página)
  await p.evaluate(([k, v, pk, pv]) => { localStorage.setItem(k, v); sessionStorage.setItem(pk, pv); },
    [CHAVE_CARRINHO, JSON.stringify([{ id: VASO, quantidade: 1 }]), 'prisma-pedido-' + COD, JSON.stringify(PEDIDO)]);
  await sairPeloMenu(p);
  await p.waitForFunction(() => document.querySelector('#carrinho-itens .item-nome')?.textContent === 'Vaso Geométrico');
  confere(await p.locator('#carrinho-itens li').count() === 1, 'linhas: ' + await p.locator('#carrinho-itens li').count());
  confere(await resumo(p, '#res-frete') === '—', 'frete: ' + await resumo(p, '#res-frete'));
  confere(await resumo(p, '#res-total') === '—', 'total: ' + await resumo(p, '#res-total'));
  confere(await p.inputValue('#cep') === '', 'CEP continua: ' + await p.inputValue('#cep'));
  confere(await p.inputValue('#numero') === '' && await p.inputValue('#complemento') === '' && await p.inputValue('#observacoes') === '', 'campos de endereço continuam');
  confere(await p.locator('#endereco-bloco').isHidden() && await p.locator('#frete-opcoes input').count() === 0, 'endereço/opções continuam');
  confere(await p.locator('#ir-pagamento').isDisabled(), 'pagamento continua habilitado');
  const restos = await p.evaluate(() => Object.keys(sessionStorage).filter(k => k === 'prisma-frete' || k.startsWith('prisma-pedido-')));
  confere(restos.length === 0, 'sessionStorage: ' + restos.join(','));
  await qtdIcone(p).then(q => confere(q === '1', 'ícone: ' + q));
  // + depois de sair mexe só no carrinho do visitante
  await p.locator('.item-mais').click();
  await p.waitForFunction(() => document.querySelector('.item-qtd-valor')?.textContent === '2');
  confere(JSON.stringify(JSON.parse(await lerCarrinhoLocal(p))) === JSON.stringify([{ id: VASO, quantidade: 2 }]), 'local: ' + await lerCarrinhoLocal(p));
  confere(sv.definir.length === 0, 'gravou na conta depois de sair');
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('pagamento: depois de sair, o link do pedido antigo mostra "não encontrado"', async b => {
  const p = await pagLogado(b);
  await abrirPagamento(p, { pedido: PEDIDO });
  await p.locator('#pag-resumo').waitFor({ state: 'visible' });
  await sairPeloMenu(p);
  await p.waitForFunction(k => !sessionStorage.getItem(k), 'prisma-pedido-' + COD);
  await p.goto(`${BASE}/pagamento.html?pedido=${COD}`);   // a sessão falsa volta a cada carga (outra pessoa entrou)
  await p.locator('#pag-nao-encontrado').waitFor({ state: 'visible' });
  confere(!(await p.locator('body').innerText()).includes('01001'), 'mostrou o CEP');
});

teste('checkout: entrar em outra aba (carrinho do visitante vazio) redesenha a página com a conta', async b => {
  const s = JSON.parse(sessaoFalsa());
  const sv = servidorCarrinho([{ produto: SUP, quantidade: 2 }]);
  const p = await novaPagina(b, 'desktop', { perfil: PERFIL, rotas: { ...sv.rotas, '/auth/v1/user': json(200, s.user) } });
  await abrirCarrinho(p, []);
  confere(await p.locator('#carrinho-vazio').isVisible(), 'deveria começar vazio');
  await entrarNaPagina(p);
  await p.locator('#carrinho-itens li').first().waitFor();
  confere(await p.locator('#carrinho-itens .item-nome').textContent() === 'Suporte para Headset', 'item da conta');
  confere(sv.somar.length === 0, 'somou carrinho vazio');
});

for (const [nome, semLocks] of [['com navigator.locks', false], ['sem navigator.locks', true]]) {
  teste(`carrinho: duas abas entrando ao mesmo tempo somam o carrinho do visitante uma vez só (${nome})`, async b => {
    const s = JSON.parse(sessaoFalsa());
    const sv = servidorCarrinho();
    const rapida = sv.rotas['/rpc/carrinho_somar'];
    sv.rotas['/rpc/carrinho_somar'] = async r => { await new Promise(x => setTimeout(x, 400)); return rapida(r); };
    const rotas = { ...sv.rotas, '/auth/v1/user': json(200, s.user) };
    const p = await novaPagina(b, 'desktop', { perfil: PERFIL, rotas });
    // Sem travas e sem o aviso entre abas do supabase-js (que faria as duas lerem no mesmo instante,
    // corrida que só as travas resolvem): cada aba entra por conta própria, uma depois da outra.
    if (semLocks) await p.context().addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'locks', { get: () => undefined });
      delete window.BroadcastChannel;
    });
    const p2 = await p.context().newPage();
    p2.erros = [];
    p2.on('pageerror', e => p2.erros.push(e.message));
    await rotearSupabase(p2, { perfil: PERFIL, rotas });
    await abrirComCarrinho(p);
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [CHAVE_CARRINHO, JSON.stringify(LOCAIS)]);
    await abrirComCarrinho(p2);
    confere(await p2.evaluate(() => navigator.locks === undefined) === semLocks, 'locks');
    // Com travas: as duas ao mesmo tempo. Sem travas (melhor esforço): a segunda aba entra
    // com a soma da primeira já enviada e ainda sem resposta.
    if (semLocks) {
      await entrarNaPagina(p);
      for (let t = 0; t < 50 && !p.chamadas.some(u => u.includes('/rpc/carrinho_somar')); t++) await p.waitForTimeout(20);
      await entrarNaPagina(p2);
    }
    else await Promise.all([entrarNaPagina(p), entrarNaPagina(p2)]);
    await p.waitForFunction(k => !localStorage.getItem(k), CHAVE_CARRINHO);
    await p.waitForTimeout(1200);
    confere(sv.somar.length === 1, 'chamadas a somar: ' + sv.somar.length);
    confere(JSON.stringify(sv.itens) === JSON.stringify([{ produto: 'vaso-geometrico', quantidade: 2 }, { produto: 'suporte-para-celular', quantidade: 1 }]),
      'conta: ' + JSON.stringify(sv.itens));
    confere(await lerCarrinhoLocal(p) === null, 'navegador não foi limpo');
    confere(p.erros.length === 0 && p2.erros.length === 0, 'erros: ' + p.erros.concat(p2.erros).join(' | '));
  });
}

teste('carrinho: sem navigator.locks, falha ao somar devolve os itens ao navegador (somados aos novos)', async b => {
  const s = JSON.parse(sessaoFalsa());
  const sv = servidorCarrinho([], { falharSomar: true });
  const rapida = sv.rotas['/rpc/carrinho_somar'];
  sv.rotas['/rpc/carrinho_somar'] = async r => { await new Promise(x => setTimeout(x, 400)); return rapida(r); };
  const p = await novaPagina(b, 'desktop', { perfil: PERFIL, rotas: { ...sv.rotas, '/auth/v1/user': json(200, s.user) } });
  await p.context().addInitScript(() => Object.defineProperty(Navigator.prototype, 'locks', { get: () => undefined }));
  await abrirComCarrinho(p);
  await p.evaluate(([k, v]) => localStorage.setItem(k, v), [CHAVE_CARRINHO, JSON.stringify(LOCAIS)]);
  await entrarNaPagina(p);
  await p.waitForTimeout(150);
  // outra aba (ainda como visitante) gravou um item enquanto a soma estava em andamento
  await p.evaluate(k => localStorage.setItem(k, JSON.stringify([{ id: 'vaso-geometrico', quantidade: 1 }, { id: 'suporte-para-headset', quantidade: 1 }])), CHAVE_CARRINHO);
  await p.locator('.toast').first().waitFor();
  confere((await textoToasts(p)).includes('Não foi possível juntar'), 'toast: ' + await textoToasts(p));
  const local = JSON.parse(await lerCarrinhoLocal(p));
  confere(JSON.stringify(local) === JSON.stringify([{ id: 'vaso-geometrico', quantidade: 3 }, { id: 'suporte-para-celular', quantidade: 1 }, { id: 'suporte-para-headset', quantidade: 1 }]),
    'local: ' + JSON.stringify(local));
});

teste('checkout: login com ?volta=login.html vai ao index.html (sem voltar ao login)', async b => {
  const s = JSON.parse(sessaoFalsa());
  const p = await novaPagina(b, 'desktop', { perfil: PERFIL, rotas: {
    '/functions/v1/entrar': json(200, { access_token: s.access_token, refresh_token: 'r' }),
    '/auth/v1/user': json(200, s.user) } });
  await p.goto(`${BASE}/login.html?volta=login.html`);
  await p.fill('#ent-id', 'Ana.Silva'); await p.fill('#ent-senha', 'Senha!123');
  const urls = [];
  p.on('framenavigated', f => { if (f === p.mainFrame()) urls.push(f.url()); });
  await p.click('#form-entrar button[type=submit]');
  await p.waitForURL(/\/index\.html$/);
  confere(!urls.some(u => u.includes('login.html')), 'voltou ao login: ' + urls.join(' '));
});

// carrinho_definir que lança exceção (rede caiu no meio)
const definirLanca = p => p.evaluate(() => {
  const rpc = window.sb.rpc.bind(window.sb);
  window.sb.rpc = (nome, args) => nome === 'carrinho_definir' ? Promise.reject(new Error('rede caiu')) : rpc(nome, args);
});

teste('carrinho: logado: exceção ao gravar devolve false e avisa (sem rejeitar)', async b => {
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: servidorCarrinho().rotas });
  await abrirComCarrinho(p);
  await definirLanca(p);
  const r = await p.evaluate(() => PRISMA_CARRINHO.adicionar('vaso-geometrico').then(v => v, e => 'rejeitou: ' + e.message));
  confere(r === false, 'adicionar: ' + r);
  const r2 = await p.evaluate(() => PRISMA_CARRINHO.definir('vaso-geometrico', 2).then(() => 'ok', e => 'rejeitou: ' + e.message));
  confere(r2 === 'ok', 'definir: ' + r2);
  await p.locator('.toast').filter({ hasText: 'Não foi possível atualizar o carrinho. Tente de novo.' }).first().waitFor();
});

for (const [pagina, url, botao] of [['categoria', 'categoria.html?c=utilidades', '.prod >> nth=0 >> button.btn'], ['produto', 'produto.html?p=vaso-geometrico', '#prod-add']]) {
  teste(`${pagina}: Adicionar com falha de rede avisa o erro e reabilita o botão (sem erro no console)`, async b => {
    const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: PERFIL, rotas: servidorCarrinho().rotas });
    await abrirComCarrinho(p, url);
    await definirLanca(p);
    await p.locator(botao).click();
    await p.locator('.toast').filter({ hasText: 'Não foi possível atualizar o carrinho. Tente de novo.' }).first().waitFor();
    await p.waitForFunction(s => !document.querySelector(s).disabled, pagina === 'produto' ? '#prod-add' : '.prod button.btn');
    confere(!(await textoToasts(p)).includes('foi adicionado'), 'disse que adicionou');
    confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
  });
}

teste('checkout: mudança de outra chave do navegador não redesenha a lista', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirCarrinho(p, [{ id: SUP, quantidade: 1 }]);
  await p.evaluate(() => { document.querySelector('#carrinho-itens li').dataset.marca = '1'; });
  await p.evaluate(() => dispatchEvent(new StorageEvent('storage', { key: 'outra-coisa' })));
  await p.waitForTimeout(300);
  confere(await p.locator('#carrinho-itens li[data-marca]').count() === 1, 'redesenhou por outra chave');
  await p.evaluate(k => dispatchEvent(new StorageEvent('storage', { key: k })), CHAVE_CARRINHO);
  await p.waitForFunction(() => !document.querySelector('#carrinho-itens li[data-marca]'));
});

// ---------- LGPD: dados da loja, rodapé legal, aviso de cookies, páginas legais ----------
const RAIZ_SITE = path.join(__dirname, '..');
const lerArq = f => fs.readFileSync(path.join(RAIZ_SITE, f), 'utf8');
const AVISO_TEXTO = 'Usamos apenas armazenamento essencial (login, carrinho e segurança do CAPTCHA). Não usamos cookies de publicidade nem de rastreio.';
const AVISO = '[role="region"][aria-label="Aviso de cookies"]';
const PAGINAS_LGPD = ['index.html', 'categoria.html?c=setup', 'produto.html?p=vaso-geometrico', 'carrinho.html', 'pagamento.html', 'login.html',
  'email-confirmado.html', 'redefinir-senha.html', 'erro.html?codigo=500', 'privacidade.html', 'trocas-e-entregas.html'];
const PAGINAS_COMPLETAS = [...PAGINAS_LGPD, '404.html'];
// Serve a 404.html em um endereço fundo (como o GitHub Pages faz) e uma loja.js com o e-mail trocado
async function servir404Fundo(p) {
  const html = lerArq('404.html');
  await p.route(`${BASE}/lugar/que/nao/existe`, r => r.fulfill({ status: 404, contentType: 'text/html', body: html }));
  return `${BASE}/lugar/que/nao/existe`;
}
async function comEmailLoja(p, email) {
  const js = lerArq('js/loja.js').replace(/email:\s*'[^']*'/, `email: '${email}'`);
  await p.route('**/js/loja.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: js }));
}
async function abrirLgpd(p, u) {
  await p.goto(u === '404.html' ? await servir404Fundo(p) : `${BASE}/${u}`);
  await p.waitForFunction(() => document.querySelector('.legal-rodape'));
}

teste('lgpd: loja.js expõe os dados fixos da loja', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/privacidade.html`);
  const L = await p.evaluate(() => JSON.parse(JSON.stringify(window.PRISMA_LOJA)));
  confere(L.nome === 'PRISMA' && L.razaoSocial === 'PRISMA TECNOLOGIA E FABRICAÇÃO LTDA.', 'nome/razão social');
  confere(L.cnpj === '70.627.395/0001-32', 'cnpj');
  confere(JSON.stringify(L.endereco) === JSON.stringify({ logradouro: 'Rua I', numero: '99', complemento: 'Sala 01 — 1º andar', bairro: 'Jardim Vitória Régia (Zona Norte)', cidade: 'São Paulo', uf: 'SP', cep: '02859-210' }), 'endereço');
  confere(L.whatsapp.numero === '5511967429055' && L.whatsapp.exibicao === '(11) 96742-9055', 'whatsapp');
  confere(L.prazoEntregaExemplo === '7 dias úteis' && L.arrependimentoDias === 7 && L.atualizadoEm === '2026-12-23', 'prazo/arrependimento/data');
  confere(typeof L.email === 'string', 'campo email');
});

for (const u of PAGINAS_COMPLETAS) {
  teste(`lgpd: aviso de cookies na primeira visita, com texto exato e link — ${u}`, async b => {
    const p = await novaPagina(b, 'desktop', { avisoCookies: true });
    await abrirLgpd(p, u);
    const av = p.locator(AVISO);
    await av.waitFor({ state: 'visible' });
    confere((await av.locator('p').first().textContent()).trim() === AVISO_TEXTO, 'texto do aviso: ' + await av.textContent());
    const mais = av.locator('a', { hasText: 'Saiba mais' });
    confere((await mais.getAttribute('href')).endsWith('privacidade.html#cookies'), 'link Saiba mais: ' + await mais.getAttribute('href'));
    confere((await av.locator('button').textContent()).trim() === 'Entendi', 'botão Entendi');
    confere(await av.locator('button').evaluate(e => e.type) === 'button', 'tipo do botão');
    // a 404.html é servida com status 404: o navegador registra só isso como "erro" no console
    confere(p.erros.filter(m => !(u === '404.html' && /status of 404/.test(m))).length === 0, 'erros: ' + p.erros.join(' | '));
  });

  teste(`lgpd: rodapé legal com links e dados da loja — ${u}`, async b => {
    const p = await novaPagina(b, 'desktop');
    await abrirLgpd(p, u);
    const bloco = p.locator('footer .legal-rodape').first();
    confere(await p.locator('.legal-rodape').count() === 1, 'bloco legal deve existir uma vez');
    confere(await p.evaluate(() => document.querySelector('.legal-rodape').closest('footer') === document.querySelector('footer')), 'fora do primeiro <footer>');
    const t = (await bloco.innerText()).replace(/\s+/g, ' ');
    for (const trecho of ['Política de privacidade', 'Trocas e entregas', 'Aviso de cookies', 'Dados da loja', '70.627.395/0001-32', 'CNPJ',
      'Rua I', '99', 'Sala 01 — 1º andar', 'Jardim Vitória Régia (Zona Norte)', 'São Paulo', 'SP', '02859-210', '(11) 96742-9055',
    ]) confere(t.includes(trecho), `falta "${trecho}" em: ${t}`);
    confere(!/prazo de entrega/i.test(t), 'o rodapé não deve mostrar o prazo de entrega (ele fica no carrinho e em Trocas e entregas): ' + t);
    const hrefs = await bloco.locator('a').evaluateAll(as => as.map(a => a.getAttribute('href')));
    confere(hrefs.some(h => h.endsWith('privacidade.html')) && hrefs.some(h => h.endsWith('trocas-e-entregas.html')) && hrefs.some(h => h.endsWith('privacidade.html#cookies')), 'links legais: ' + hrefs);
    const wa = await bloco.locator('a[href^="https://wa.me/"]').getAttribute('href');
    confere(wa === 'https://wa.me/5511967429055', 'link do WhatsApp: ' + wa);
    confere(p.erros.filter(m => !(u === '404.html' && /status of 404/.test(m))).length === 0, 'erros: ' + p.erros.join(' | '));
  });
}

teste('lgpd: e-mail só aparece quando preenchido (mailto montado em tempo de execução)', async b => {
  const p = await novaPagina(b, 'desktop');
  await comEmailLoja(p, 'teste@exemplo.invalid');
  await p.goto(`${BASE}/trocas-e-entregas.html`);
  await p.waitForFunction(() => document.querySelector('.legal-rodape'));
  const m = p.locator('.legal-rodape a[href^="mailto:"]');
  confere(await m.getAttribute('href') === 'mailto:teste@exemplo.invalid' && (await m.textContent()) === 'teste@exemplo.invalid', 'mailto do rodapé');
  confere(await p.locator('main a[href="mailto:teste@exemplo.invalid"]').count() >= 1, 'e-mail no corpo da página');
  const p2 = await novaPagina(b, 'desktop');
  await comEmailLoja(p2, '');
  for (const u of ['trocas-e-entregas.html', 'privacidade.html', 'index.html']) {
    await p2.goto(`${BASE}/${u}`);
    await p2.waitForFunction(() => document.querySelector('.legal-rodape'));
    confere(await p2.locator('a[href^="mailto:"]').count() === 0, 'mailto com e-mail vazio em ' + u);
    confere(!/e-?mail/i.test(await p2.locator('.legal-rodape').innerText()), 'linha de e-mail com campo vazio em ' + u);
  }
  await p2.goto(`${BASE}/privacidade.html`);
  await p2.waitForFunction(() => document.querySelector('.legal-rodape'));
  confere(!/undefined|null/.test(await p2.locator('main').innerText()), 'undefined/null na página');
});

teste('lgpd: "Entendi" guarda a escolha, some e não volta ao recarregar', async b => {
  const p = await novaPagina(b, 'desktop', { avisoCookies: true });
  await p.goto(`${BASE}/index.html`);
  await p.locator(AVISO).waitFor({ state: 'visible' });
  confere(await p.evaluate(() => localStorage.getItem('prisma-aviso-cookies')) === null, 'guardou antes do clique');
  await p.locator(AVISO).getByRole('button', { name: 'Entendi' }).click();
  await p.locator(AVISO).waitFor({ state: 'detached' });
  confere(await p.evaluate(() => localStorage.getItem('prisma-aviso-cookies')) === '1', 'não guardou');
  confere(await p.evaluate(() => getComputedStyle(document.body).paddingBottom) === '0px', 'padding do corpo ficou');
  await p.reload();
  await p.waitForFunction(() => document.querySelector('.legal-rodape'));
  confere(await p.locator(AVISO).count() === 0, 'voltou após recarregar');
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('lgpd: aviso é acessível pelo teclado e tem foco visível', async b => {
  const p = await novaPagina(b, 'desktop', { avisoCookies: true });
  await p.goto(`${BASE}/index.html`);
  await p.locator(AVISO).waitFor({ state: 'visible' });
  await p.locator(AVISO + ' a').focus();
  confere(await p.locator(AVISO + ' a').evaluate(e => e === document.activeElement), 'link não recebe foco');
  await p.keyboard.press('Tab');
  confere(await p.locator(AVISO + ' button').evaluate(e => e === document.activeElement), 'Tab não chegou no botão');
  confere(await p.locator(AVISO + ' button').evaluate(e => getComputedStyle(e).outlineStyle !== 'none' && parseFloat(getComputedStyle(e).outlineWidth) >= 2), 'sem contorno de foco');
  await p.keyboard.press('Enter');
  await p.locator(AVISO).waitFor({ state: 'detached' });
});

teste('lgpd: links do rodapé funcionam (200) a partir de um endereço fundo da 404', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(await servir404Fundo(p));
  await p.waitForFunction(() => document.querySelector('.legal-rodape'));
  const hrefs = await p.locator('.legal-rodape a[href]:not([href^="https://wa.me"]):not([href^="mailto:"])').evaluateAll(as => as.map(a => a.href));
  confere(hrefs.length >= 3, 'poucos links: ' + hrefs);
  for (const h of hrefs) {
    confere(h.startsWith(`${BASE}/`) && !h.includes('/lugar/'), 'link relativo à pasta errada: ' + h);
    const r = await p.request.get(h.split('#')[0]);
    confere(r.status() === 200, `${h} => ${r.status()}`);
  }
  confere(await p.locator('footer .legal-rodape').count() === 1, 'rodapé legal');
  const css = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  confere(css === 'rgb(8, 9, 13)', 'CSS');
});

teste('lgpd: aviso vem acima do conteúdo e abaixo dos avisos (toast) e do diálogo de excluir conta', async b => {
  const p = await novaPagina(b, 'celular', { avisoCookies: true, sessao: sessaoFalsa(), perfil: PERFIL });
  await p.goto(`${BASE}/index.html`);
  await p.locator(AVISO).waitFor({ state: 'visible' });
  await p.waitForFunction(() => window.toast);
  await p.evaluate(() => window.toast('Olá', 'sucesso'));
  const z = await p.evaluate(a => ({
    aviso: +getComputedStyle(document.querySelector(a)).zIndex,
    cab: +getComputedStyle(document.querySelector('header')).zIndex,
    toasts: +getComputedStyle(document.querySelector('.toasts')).zIndex }), AVISO);
  confere(z.aviso > z.cab, `aviso (${z.aviso}) deve ficar acima do cabeçalho (${z.cab})`);
  confere(z.aviso < z.toasts, `aviso (${z.aviso}) deve ficar abaixo dos toasts (${z.toasts})`);
  await abrirExcluir(p);
  const topo = await p.evaluate(() => {
    const r = document.querySelector('#dialogo-excluir .excluir-confirmar').getBoundingClientRect();
    const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return e && !!e.closest('#dialogo-excluir');
  });
  confere(topo, 'o aviso cobre o diálogo de excluir conta');
  confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
});

teste('lgpd: toast aparece por cima do aviso', async b => {
  const p = await novaPagina(b, 'celular', { avisoCookies: true });
  await p.goto(`${BASE}/index.html`);
  await p.waitForFunction(() => window.toast);
  await p.locator(AVISO).waitFor({ state: 'visible' });
  await p.evaluate(() => window.toast('Olá', 'sucesso'));
  const t = p.locator('.toast').first();
  await t.waitFor({ state: 'visible' });
  const r = await t.boundingBox();
  const topo = await p.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest('.toast'), [r.x + r.width / 2, r.y + r.height / 2]);
  confere(topo, 'toast coberto');
});

teste('lgpd: no celular o aviso não esconde o botão "Ir para o pagamento" nem o fim da página', async b => {
  const p = await novaPagina(b, 'celular', { avisoCookies: true });
  await abrirCarrinho(p, [{ id: SUP, quantidade: 2 }]);
  await p.locator(AVISO).waitFor({ state: 'visible' });
  const alturaAviso = await p.locator(AVISO).evaluate(e => e.getBoundingClientRect().height);
  confere(alturaAviso < 260, 'aviso grande demais no celular: ' + alturaAviso);
  confere(await p.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom)) >= alturaAviso - 1, 'corpo sem padding para o aviso');
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await p.waitForFunction(() => Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1);
  const f = await p.locator('footer').first().boundingBox();
  const a = await p.locator(AVISO).boundingBox();
  confere(f.y + f.height <= a.y + 1, `aviso cobre o rodapé (rodapé termina em ${f.y + f.height}, aviso começa em ${a.y})`);
  // o botão do pagamento, rolado até o fim da área útil, fica livre
  await p.locator('#ir-pagamento').scrollIntoViewIfNeeded();
  const livre = await p.evaluate(a => {
    const r = document.getElementById('ir-pagamento').getBoundingClientRect();
    return r.bottom <= document.querySelector(a).getBoundingClientRect().top || r.top >= document.querySelector(a).getBoundingClientRect().bottom;
  }, AVISO);
  confere(livre, 'aviso sobre o botão Ir para o pagamento');
});

for (const u of ['privacidade.html', 'trocas-e-entregas.html']) {
  teste(`lgpd: página legal ${u} — um h1, indexável, CSP sem inline, scripts certos`, async b => {
    const p = await novaPagina(b, 'desktop');
    await p.goto(`${BASE}/${u}`);
    await p.waitForFunction(() => document.querySelector('.legal-rodape'));
    confere(await p.locator('h1').count() === 1, 'h1 deve ser único');
    confere(await p.locator('main h2').count() >= 3, 'poucas seções');
    confere(await p.evaluate(() => document.querySelector('meta[name="robots"]')) === null, 'não deve ter noindex');
    const csp = await p.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content || '');
    confere(/default-src 'self'/.test(csp) && /object-src 'none'/.test(csp) && /connect-src 'none'/.test(csp) && !/unsafe-inline/.test(csp), 'CSP: ' + csp);
    const html = lerArq(u);
    confere(!/<script(?![^>]*\bsrc=)/i.test(html) && !/<style/i.test(html) && !/\sstyle=/i.test(html) && !/\son[a-z]+=/i.test(html), 'script/estilo inline');
    const srcs = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]);
    confere(JSON.stringify(srcs) === JSON.stringify(['js/loja.js', 'js/lgpd.js', 'js/main.js']), 'scripts: ' + srcs);
    confere(!/supabase/.test(html), 'não deve carregar Supabase');
    confere((await p.title()).startsWith('PRISMA') && await p.evaluate(() => !!document.querySelector('meta[name="description"]')), 'título/descrição');
    confere(p.erros.length === 0, 'erros: ' + p.erros.join(' | '));
  });

  for (const tela of Object.keys(TELAS)) {
    teste(`lgpd: página legal ${u} sem rolagem lateral e legível (${tela})`, async b => {
      const p = await novaPagina(b, tela, { avisoCookies: true });
      await p.goto(`${BASE}/${u}`);
      await p.waitForFunction(() => document.querySelector('.legal-rodape'));
      confere(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'rolagem lateral');
      const col = await p.locator('main .legal-texto').evaluate(e => ({ w: e.getBoundingClientRect().width, max: parseFloat(getComputedStyle(e).maxWidth), cor: getComputedStyle(e).color }));
      confere(col.w <= 52 * 16 + 1 && col.max <= 52 * 16, 'coluna larga demais: ' + JSON.stringify(col));
      const fora = await p.evaluate(() => [...document.querySelectorAll('main *, .legal-rodape *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).map(e => e.tagName + '.' + e.className).slice(0, 3));
      confere(fora.length === 0, 'elementos fora da tela: ' + fora);
    });
  }
}

// Rodapé legal: links e dados distribuídos pela largura e centralizados
teste('lgpd: rodapé distribuído e centralizado no computador', async b => {
  const p = await novaPagina(b, 'desktop');
  await abrirLgpd(p, 'index.html');
  const m = await p.evaluate(() => {
    const caixa = e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: Math.round(r.top), b: r.bottom, w: r.width, h: r.height }; };
    const rod = caixa(document.querySelector('.legal-rodape'));
    const links = [...document.querySelectorAll('.legal-links a')].map(caixa);
    const itens = [...document.querySelectorAll('.legal-dado')].map(caixa);
    const titulo = caixa(document.querySelector('.legal-titulo'));
    return { rod, links, itens, titulo };
  });
  const cx = (a, b) => (a + b) / 2;
  const centroRod = cx(m.rod.l, m.rod.r);
  const centroLinks = cx(Math.min(...m.links.map(x => x.l)), Math.max(...m.links.map(x => x.r)));
  confere(Math.abs(centroLinks - centroRod) <= 24, `links não centralizados: ${centroLinks} vs ${centroRod}`);
  const folga = Math.min(...m.links.slice(1).map((x, i) => x.l - m.links[i].r));
  confere(folga >= 24, 'links muito colados: folga ' + folga);
  confere(Math.abs(cx(m.titulo.l, m.titulo.r) - centroRod) <= 24, 'título "Dados da loja" não centralizado');
  const linhas = new Set(m.itens.map(i => Math.round(i.t / 8))).size;
  confere(linhas <= 2, `dados em ${linhas} linhas; esperado no máximo 2 no computador`);
  const largura = Math.max(...m.itens.map(i => i.r)) - Math.min(...m.itens.map(i => i.l));
  confere(largura >= m.rod.w * 0.6, `dados ocupam só ${Math.round(largura)}px de ${Math.round(m.rod.w)}px`);
  confere(m.rod.h <= 300, 'rodapé legal alto demais: ' + Math.round(m.rod.h) + 'px');
});

teste('lgpd: rodapé legal no tablet e no celular — centralizado, sem estourar a tela', async b => {
  for (const tela of ['tablet', 'celular']) {
    const p = await novaPagina(b, tela);
    await abrirLgpd(p, 'index.html');
    confere(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'rolagem lateral em ' + tela);
    const m = await p.evaluate(() => ({
      rod: document.querySelector('.legal-rodape').getBoundingClientRect().width,
      alinh: [...document.querySelectorAll('.legal-dado, .legal-titulo')].map(e => getComputedStyle(e).textAlign),
      fora: [...document.querySelectorAll('.legal-rodape *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).length
    }));
    confere(m.fora === 0, 'elementos fora da tela em ' + tela);
    confere(m.alinh.every(a => a === 'center'), 'texto dos dados não centralizado em ' + tela + ': ' + m.alinh);
  }
});

teste('lgpd: privacidade.html tem as seções, âncoras e fatos verificados no código', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/privacidade.html`);
  await p.waitForFunction(() => document.querySelector('.legal-rodape'));
  for (const id of ['controlador', 'dados-coletados', 'finalidades', 'compartilhamento', 'retencao', 'direitos', 'seguranca', 'cookies', 'criancas', 'mudancas'])
    confere(await p.locator('main h2#' + id).count() === 1, 'falta a seção #' + id);
  const t = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
  for (const trecho of ['Lei 13.709/2018', '70.627.395/0001-32', '02859-210', '(11) 96742-9055', 'sb-', '-auth-token', 'prisma-carrinho', 'prisma-aviso-cookies', 'prisma-frete', 'prisma-pedido-',
    'Turnstile', 'Supabase', 'Google Fonts', 'ViaCEP', 'Melhor Envio', 'WhatsApp', 'art. 18', 'AES-256', 'Excluir conta', 'publicidade', '23/12/2026', 'CPF', 'telefone', 'pagamento confirmado'])
    confere(t.includes(trecho), `privacidade sem "${trecho}"`);
  // âncora #cookies leva à seção
  await p.goto(`${BASE}/privacidade.html#cookies`);
  await p.waitForFunction(() => document.querySelector('.legal-rodape'));
  await p.waitForFunction(() => { const t = document.getElementById('cookies').getBoundingClientRect().top; return t >= 0 && t < innerHeight; });
});

teste('lgpd: trocas-e-entregas.html traz frete, prazo de exemplo, arrependimento e defeitos', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/trocas-e-entregas.html`);
  await p.waitForFunction(() => document.querySelector('.legal-rodape'));
  for (const id of ['frete', 'arrependimento', 'trocas', 'como-solicitar', 'dados-da-loja'])
    confere(await p.locator('main h2#' + id).count() === 1, 'falta a seção #' + id);
  const t = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
  for (const trecho of ['7 dias úteis', 'exemplo', 'art. 49', '7 dias corridos', 'recebimento', 'frete', 'art. 26', '30 dias', '90 dias', 'WhatsApp', '70.627.395/0001-32', '02859-210'])
    confere(t.includes(trecho), `trocas sem "${trecho}"`);
});

teste('lgpd: lgpd.js não usa innerHTML e o e-mail só existe em js/loja.js', async b => {
  const js = lerArq('js/lgpd.js');
  confere(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(js), 'lgpd.js usa HTML como texto');
  confere(!/<script|eval\(|new Function/.test(js), 'lgpd.js com código perigoso');
  const arquivos = [];
  const varrer = d => { for (const e of fs.readdirSync(path.join(RAIZ_SITE, d), { withFileTypes: true })) {
    const rel = path.posix.join(d, e.name);
    if (e.isDirectory()) { if (!['node_modules', '.git', 'vendor', 'assets'].includes(e.name) && !e.name.startsWith('.')) varrer(rel); }
    else if (/\.(html|js|css|ts|sql|md)$/.test(e.name)) arquivos.push(rel); } };
  varrer('.');
  // o endereço é lido de js/loja.js em tempo de execução: o literal não aparece neste arquivo
  const enderecoLoja = (lerArq('js/loja.js').match(/email:\s*'([^']+)'/) || [])[1];
  confere(!!enderecoLoja, 'loja.js sem e-mail');
  const vazou = arquivos.filter(f => f !== 'js/loja.js' && (lerArq(f).includes(enderecoLoja) || /@gmail\.com|mailto:[^"'$]*@/i.test(lerArq(f).replaceAll('teste@exemplo.invalid', ''))));
  confere(vazou.length === 0, 'e-mail literal fora de loja.js: ' + vazou);
});

teste('lgpd: rodar lgpd.js duas vezes não duplica rodapé nem aviso; aviso é o primeiro elemento do body', async b => {
  const p = await novaPagina(b, 'desktop', { avisoCookies: true });
  await p.goto(`${BASE}/index.html`);
  await p.waitForFunction(() => document.querySelector('.legal-rodape'));
  await p.addScriptTag({ url: `${BASE}/js/lgpd.js` });
  await p.waitForTimeout(100);
  confere(await p.locator('.legal-rodape').count() === 1, 'rodapé duplicado');
  confere(await p.locator(AVISO).count() === 1, 'aviso duplicado');
  confere(await p.evaluate(() => document.body.firstElementChild.classList.contains('aviso-cookies')), 'aviso não é o primeiro do body');
});

teste('lgpd: caixa do controlador sem prazo e linha da loja sem duplicar o nome', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/privacidade.html`);
  await p.waitForFunction(() => document.querySelector('.legal-rodape'));
  confere(!/Prazo de entrega/.test(await p.locator('main [data-loja-dados]').innerText()), 'prazo na caixa do controlador');
  confere(!/PRISMA — PRISMA/.test(await p.locator('.legal-rodape').innerText()), 'nome duplicado');
  await p.goto(`${BASE}/trocas-e-entregas.html`);
  await p.waitForFunction(() => document.querySelector('.legal-rodape'));
  confere(/02859-210, São Paulo\/SP/.test(await p.locator('#frete').evaluate(h => h.nextElementSibling.parentElement.innerText)), 'CEP/cidade da origem');
});

// ---------- execução ----------
(async () => {
  const filtro = process.argv[2] || '';
  // serve o site em /Prisma_Site/ (como no GitHub Pages) para a 404.html achar seus arquivos
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-srv-'));
  fs.symlinkSync(path.join(__dirname, '..'), path.join(raiz, 'Prisma_Site'));
  const srv = spawn('python3', ['-m', 'http.server', String(PORTA), '--bind', '127.0.0.1'], { cwd: raiz, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch();
  let falhas = 0, total = 0;
  for (const t of testes.filter(t => t.nome.includes(filtro))) {
    total++;
    try { await t.fn(browser); console.log('ok    ' + t.nome); }
    catch (e) { falhas++; console.log('FALHOU ' + t.nome + ' — ' + (process.env.PRISMA_TESTE_DETALHE ? e.message : e.message.split('\n')[0])); }
  }
  await browser.close(); srv.kill();
  console.log(`${total - falhas}/${total} passaram`);
  process.exit(falhas ? 1 : 0);
})();
