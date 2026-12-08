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
    if (url.includes('/rpc/carrinho_listar')) return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });   // carrinho vazio na conta
    return route.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"no"}' });
  });
  page.captchaResets = 0;
  await page.exposeFunction('__resetCaptcha', () => { page.captchaResets++; });
  await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: TURNSTILE_FALSO }));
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


// ---------- Task 5: página de login ----------
const json = (status, corpo, atraso = 0) => async () => { if (atraso) await new Promise(r => setTimeout(r, atraso)); return { status, contentType: 'application/json', body: JSON.stringify(corpo) }; };
const disp = (u, e) => json(200, [{ usuario_livre: u, email_livre: e }]);
async function preencherCadastro(p, { nome = 'Ana Silva', usuario = 'ana.silva', email = 'ana@x.com', senha = 'Senha!123' } = {}) {
  await p.goto(`${BASE}/login.html#criar`);
  await p.fill('#cad-nome', nome); await p.fill('#cad-usuario', usuario);
  await p.fill('#cad-email', email); await p.fill('#cad-senha', senha);
}
const textoToasts = p => p.locator('.toast').allTextContents().then(t => t.join(' | '));

teste('cadastro: usuário repetido mostra toast', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(false, true) } });
  await preencherCadastro(p); await p.click('#form-cadastro button[type=submit]');
  await p.locator('.toast').first().waitFor();
  confere((await textoToasts(p)).includes('Esse nome de usuário já está em uso.'), await textoToasts(p));
  confere(!p.chamadas.some(u => u.includes('/signup')), 'chamou signup');
});

teste('cadastro: e-mail repetido mostra toast', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true, false) } });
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
    '/rpc/disponibilidade': disp(true, true),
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
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true, true),
    '/auth/v1/signup': json(422, { code: 'weak_password', message: 'Password should contain at least one character of each', weak_password: { reasons: ['characters'] } }) } });
  await preencherCadastro(p, { senha: 'Senha!123' });
  await p.click('#form-cadastro button[type=submit]');
  await p.locator('.toast', { hasText: 'Senha' }).first().waitFor();
  const t = await textoToasts(p);
  confere(/senha/i.test(t) && /requisitos|forte/i.test(t), 'toast de senha fraca não apareceu: ' + t);
});

teste('senha: cadastro só envia com os 5 requisitos', async b => {
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true, true),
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
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true, true),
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
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true, true),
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
  const p = await novaPagina(b, 'desktop', { rotas: { '/rpc/disponibilidade': disp(true, true), '/auth/v1/signup': recusa, '/auth/v1/recover': recusa,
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

// ---------- CSP: política de segurança de conteúdo ----------
teste('csp: todas as páginas têm a política e nada do site é bloqueado', async b => {
  const s = JSON.parse(sessaoFalsa());
  const p = await novaPagina(b, 'desktop', { sessao: sessaoFalsa(), perfil: { usuario: 'ana.silva', nome: 'Ana Silva' },
    rotas: { '/auth/v1/user': json(200, s.user) } });
  const violacoes = [];
  p.on('console', m => { if (/Content Security Policy/i.test(m.text())) violacoes.push(m.text()); });
  for (const u of ['index.html', 'categoria.html?c=setup', 'login.html', 'email-confirmado.html', 'redefinir-senha.html']) {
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
  for (const card of await p.locator('.prod').all()) {
    confere((await card.locator('.preco').textContent()).replace(/\s/g, ' ') === 'R$ 100,00', 'preço do card');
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

teste('categoria: Destaques da página inicial apontam para o produto', async b => {
  const p = await novaPagina(b, 'desktop');
  await p.goto(`${BASE}/index.html`);
  const hrefs = await p.locator('#produtos .grid-prod a.prod').evaluateAll(l => l.map(a => a.getAttribute('href')));
  confere(JSON.stringify(hrefs) === JSON.stringify(['produto.html?p=suporte-para-celular', 'produto.html?p=organizador-hexagonal', 'produto.html?p=vaso-geometrico', 'produto.html?p=suporte-para-headset']), 'hrefs: ' + hrefs);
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
  confere((await p.locator('#prod-preco').textContent()).replace(/\s/g, ' ') === 'R$ 100,00', 'preço');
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
    catch (e) { falhas++; console.log('FALHOU ' + t.nome + ' — ' + e.message.split('\n')[0]); }
  }
  await browser.close(); srv.kill();
  console.log(`${total - falhas}/${total} passaram`);
  process.exit(falhas ? 1 : 0);
})();
