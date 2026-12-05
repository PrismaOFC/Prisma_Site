// Testes de navegador do login (rodar: node tests/ui.test.js [filtro]).
// Sobe um servidor local e simula o Supabase com page.route — não cria contas reais.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const PORTA = 8765, BASE = `http://127.0.0.1:${PORTA}`;
const SB = 'https://tulvfysmknfffsivxhty.supabase.co';
const CHAVE_SESSAO = 'sb-tulvfysmknfffsivxhty-auth-token';
const TELAS = { celular: { width: 390, height: 844 }, tablet: { width: 768, height: 1024 }, desktop: { width: 1400, height: 900 } };
const testes = [];
const teste = (nome, fn) => testes.push({ nome, fn });
const confere = (cond, msg) => { if (!cond) throw new Error(msg); };

// Sessão falsa (não expira) para simular alguém logado
function sessaoFalsa() {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', role: 'authenticated', exp })}.x`;
  return JSON.stringify({ access_token: jwt, refresh_token: 'r', expires_at: exp, expires_in: 3600, token_type: 'bearer',
    user: { id: 'u1', email: 'ana@x.com', aud: 'authenticated', role: 'authenticated' } });
}

async function novaPagina(browser, tela, { sessao, perfil, rotas = {} } = {}) {
  const ctx = await browser.newContext({ viewport: TELAS[tela] });
  ctx.setDefaultTimeout(5000);
  const page = await ctx.newPage();
  page.erros = [];
  page.on('pageerror', e => page.erros.push(e.message));
  page.on('console', m => { if (m.type() === 'error') page.erros.push(m.text()); });
  page.chamadas = [];
  await page.route(`${SB}/**`, async route => {
    const url = route.request().url();
    page.chamadas.push(url);
    for (const [trecho, resp] of Object.entries(rotas)) {
      if (url.includes(trecho)) return route.fulfill(typeof resp === 'function' ? await resp(route) : resp);
    }
    if (url.includes('/rpc/meu_perfil')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(perfil ? [perfil] : []) });
    if (url.includes('/auth/v1/logout')) return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"no"}' });
  });
  if (sessao) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [CHAVE_SESSAO, sessao]);
  return page;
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

// ---------- execução ----------
(async () => {
  const filtro = process.argv[2] || '';
  const srv = spawn('python3', ['-m', 'http.server', String(PORTA), '--bind', '127.0.0.1'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const browser = await chromium.launch();
  let falhas = 0, total = 0;
  for (const t of testes.filter(t => t.nome.includes(filtro))) {
    total++;
    try { await t.fn(browser); console.log('ok    ' + t.nome); }
    catch (e) { falhas++; console.log('FALHOU ' + t.nome + ' — ' + e.message.split('\n')[0]); }
  }
  await browser.close(); srv.kill();
  console.log(`${total - falhas}/${total} passaram`);
  process.exit(falhas ? 1 : 0);
})();
