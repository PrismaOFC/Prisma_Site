// Ponta a ponta contra o Supabase REAL (rodar: node tests/e2e.test.js).
// Pré-requisito: usuários de teste de supabase/tests/usuarios_teste.sql (senha Senha!123).
// Não cria contas reais (não envia e-mails).
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const PORTA = 8768, BASE = `http://127.0.0.1:${PORTA}`;
const confere = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORTA), '--bind', '127.0.0.1'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  const erros = []; p.on('pageerror', e => erros.push(e.message));
  const toasts = () => p.locator('.toast').allTextContents().then(t => t.join(' | '));
  let falhas = 0;
  const passo = async (nome, fn) => { try { await p.goto('about:blank'); await fn(); console.log('ok    ' + nome); } catch (e) { falhas++; console.log('FALHOU ' + nome + ' — ' + e.message.split('\n')[0]); } };

  await passo('cadastro com usuário existente mostra toast (real)', async () => {
    await p.goto(`${BASE}/login.html#criar`);
    await p.fill('#cad-nome', 'Outra Pessoa'); await p.fill('#cad-usuario', 'teste_ok');
    await p.fill('#cad-email', 'nova.pessoa@prisma.test'); await p.fill('#cad-senha', 'Senha!12345');
    await p.click('#form-cadastro button[type=submit]');
    await p.locator('.toast').first().waitFor();
    confere((await toasts()).includes('Esse nome de usuário já está em uso.'), await toasts());
  });

  await passo('cadastro com e-mail existente mostra toast (real)', async () => {
    await p.goto(`${BASE}/login.html#criar`);
    await p.fill('#cad-nome', 'Outra Pessoa'); await p.fill('#cad-usuario', 'usuario_livre_e2e');
    await p.fill('#cad-email', 'TESTE_OK@prisma.test'); await p.fill('#cad-senha', 'Senha!12345');
    await p.click('#form-cadastro button[type=submit]');
    await p.locator('.toast').first().waitFor();
    confere((await toasts()).includes('Já existe uma conta com esse e-mail.'), await toasts());
  });

  await passo('senha errada mostra erro genérico (real)', async () => {
    await p.goto(`${BASE}/login.html`);
    await p.fill('#ent-id', 'teste_ok'); await p.fill('#ent-senha', 'senhaErrada1');
    await p.click('#form-entrar button[type=submit]');
    await p.locator('.toast', { hasText: 'Usuário/e-mail ou senha incorretos.' }).waitFor();
  });

  await passo('conta não confirmada não entra (real)', async () => {
    await p.goto(`${BASE}/login.html`);
    await p.fill('#ent-id', 'teste_pendente'); await p.fill('#ent-senha', 'Senha!123');
    await p.click('#form-entrar button[type=submit]');
    await p.locator('.toast').first().waitFor();
    confere((await toasts()).includes('Confirme seu e-mail'), await toasts());
  });

  await passo('login por nome de usuário mostra nome decifrado no cabeçalho (real)', async () => {
    await p.goto(`${BASE}/login.html`);
    await p.fill('#ent-id', 'Teste_OK'); await p.fill('#ent-senha', 'Senha!123');
    await p.click('#form-entrar button[type=submit]');
    await p.waitForURL(/index\.html/);
    const av = p.locator('.conta-avatar'); await av.waitFor({ state: 'visible' });
    confere((await av.textContent()).trim() === 'TO', 'iniciais ' + await av.textContent());
    await av.click();
    confere((await p.locator('.conta-menu').textContent()).includes('Olá, Teste Ok'), 'nome decifrado');
    // com sessão de teste_ok, a API continua negando a tabela crua
    const r = await p.evaluate(async () => { const { data, error } = await window.sb.from('perfis').select('*'); return { data, erro: error && error.code }; });
    confere(r.erro && !r.data, 'logado leu a tabela perfis: ' + JSON.stringify(r));
    await p.locator('.conta-sair').click();
    await p.locator('.conta-entrar').waitFor({ state: 'visible' });
  });

  await passo('login por e-mail (real)', async () => {
    await p.goto(`${BASE}/login.html`);
    await p.fill('#ent-id', 'teste_ok@prisma.test'); await p.fill('#ent-senha', 'Senha!123');
    await p.click('#form-entrar button[type=submit]');
    await p.waitForURL(/index\.html/);
    await p.locator('.conta-avatar').waitFor({ state: 'visible' });
  });


  await passo('excluir conta pela tela apaga e libera e-mail e usuário (real)', async () => {
    await p.goto(`${BASE}/index.html`);
    await p.evaluate(() => localStorage.clear());   // começa deslogado
    await p.goto(`${BASE}/login.html`);
    await p.fill('#ent-id', 'teste_bloq'); await p.fill('#ent-senha', 'Senha!123');
    await p.click('#form-entrar button[type=submit]');
    await p.waitForURL(/index\.html/);
    await p.locator('.conta-avatar').click();
    await p.locator('.conta-excluir').click();
    await p.locator('#dialogo-excluir .excluir-confirmar').click();
    await p.locator('.toast', { hasText: 'Sua conta foi excluída' }).waitFor();
    await p.locator('.conta-entrar').waitFor({ state: 'visible' });
    const r = await p.evaluate(async () => (await window.sb.rpc('disponibilidade', { p_usuario: 'teste_bloq', p_email: 'teste_bloq@prisma.test' })).data[0]);
    confere(r.usuario_livre && r.email_livre, 'não liberou: ' + JSON.stringify(r));
    // a conta excluída não entra mais
    await p.goto(`${BASE}/login.html`);
    await p.fill('#ent-id', 'teste_bloq@prisma.test'); await p.fill('#ent-senha', 'Senha!123');
    await p.click('#form-entrar button[type=submit]');
    await p.locator('.toast', { hasText: 'Usuário/e-mail ou senha incorretos.' }).waitFor();
  });

  confere(true); if (erros.length) { console.log('erros de página: ' + erros.join(' | ')); falhas++; }
  await browser.close(); srv.kill();
  console.log(falhas ? `falhas: ${falhas}` : 'TODOS OS TESTES PASSARAM');
  process.exit(falhas ? 1 : 0);
})();
