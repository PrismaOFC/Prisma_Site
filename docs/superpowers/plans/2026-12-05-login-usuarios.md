# Login e contas de usuário — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cadastro/login (usuário ou e-mail + senha, e-mail confirmado no cadastro) no site estático da PRISMA, com dados no Supabase e nome cifrado em AES-256 no banco.

**Architecture:** Supabase Auth guarda e-mail/senha (hash). `public.perfis` guarda usuário + nome cifrado (pgcrypto aes256, chave no Vault), acessível só por funções `security definer`. Edge Function `entrar` resolve usuário→e-mail no servidor. Site usa supabase-js via CDN.

**Tech Stack:** Supabase (Postgres 15+, pgcrypto, Vault, Edge Functions/Deno), supabase-js v2 (CDN ESM), HTML/CSS/JS puro, Playwright para testes de navegador.

**Spec:** `docs/superpowers/specs/2026-12-05-login-usuarios-design.md`

## Global Constraints
- Campos do cadastro: nome, usuário, e-mail, senha — nada mais.
- Usuário: 3–20 caracteres `^[a-z0-9._]{3,20}$` (gravado em minúsculas); único sem diferenciar maiúsculas. E-mail único.
- Senha: mínimo 8 caracteres.
- Erro de login sempre: "Usuário/e-mail ou senha incorretos."
- Limite: 5 falhas por identificador em 15 min → bloqueio até completar 15 min.
- Nenhuma chave secreta no site; só URL + chave publishable.
- Nenhum SQL dinâmico (`EXECUTE`/concatenação) em funções; tudo por parâmetros.
- Manter: tema escuro, `darkreader-lock`, menu mobile, fontes e cores da marca.
- Região do projeto: `sa-east-1`.

## Review Focus
- Usuário digitado com maiúsculas/espaços ("Ana.Silva ") → normalizado (trim + lower) no cadastro e no login. Teste na Task 2 (`usuario_normalizado`) e Task 5.
- Duplo clique em "Criar conta" → um só envio (botão desabilitado). Teste na Task 5.
- Link de confirmação aberto em outro aparelho / sessão expirada → cabeçalho mostra "Entrar" sem erro no console. Teste na Task 4.
- Toast com texto vindo do usuário (ex.: `<img onerror>`) → mostrado como texto, nunca HTML. Teste na Task 4.
- Conta criada mas e-mail não confirmado tentando entrar → mensagem "Confirme seu e-mail" (não a genérica). Teste na Task 3.

---

### Task 1: Projeto Supabase
**Files:** Create: `js/config.js`
**Produces:** `export const SUPABASE_URL`, `export const SUPABASE_KEY` (publishable).
- [ ] Ver custo (`get_cost`/`confirm_cost`) e criar projeto `prisma-site` em `sa-east-1` na organização do usuário.
- [ ] Esperar status `ACTIVE_HEALTHY`; pegar URL e chave publishable; gravar em `js/config.js`.
- [ ] Commit.

### Task 2: Esquema, criptografia, RLS e testes SQL
**Files:** Create: `supabase/migrations/0001_perfis.sql`, `supabase/tests/seguranca.sql`
**Produces (SQL):**
- `public.perfis(id uuid pk references auth.users on delete cascade, usuario text not null, nome_cifrado bytea not null, criado_em timestamptz default now())`, índice único `lower(usuario)`, check do formato.
- `public.tentativas_login(identificador text, em timestamptz default now())`.
- Vault secret `perfis_chave` (32 bytes aleatórios, base64).
- `private.cifrar(texto text) returns bytea` / `private.decifrar(b bytea) returns text` — `pgp_sym_encrypt(..., chave, 'cipher-algo=aes256')`.
- Trigger `after insert on auth.users` → insere perfil com `raw_user_meta_data->>'usuario'` (trim+lower) e `->>'nome'` cifrado; sem usuário/nome válido → exceção.
- `public.meu_perfil() returns table(usuario text, nome text)` — só `auth.uid()`; grant authenticated.
- `public.disponibilidade(p_usuario text, p_email text) returns table(usuario_livre bool, email_livre bool)`; grant anon, authenticated.
- `private.email_do_usuario(p_usuario text) returns text`, `private.registrar_falha(p text)`, `private.bloqueado(p text) returns bool`, `private.limpar_falhas(p text)` — só service_role.
- RLS ligado em `perfis` e `tentativas_login`, sem policies; `revoke all` de anon/authenticated nas tabelas; funções `security definer set search_path = ''`; `revoke execute ... from public`.
- [ ] Escrever `supabase/tests/seguranca.sql` (bloco que cria 2 usuários de teste em `auth.users`, simula papéis com `set local role` + `request.jwt.claims`, e `raise exception` em falha; termina com rollback). Casos:
  - anon: `select * from perfis` → erro de permissão; `meu_perfil()` → 0 linhas.
  - usuário A: `meu_perfil()` devolve só A; `select/update/delete` em perfis → erro.
  - `nome_cifrado` não contém o nome em texto; `decifrar` devolve o nome.
  - insert de usuário `Ana.Silva` quando existe `ana.silva` → falha; e-mail repetido → falha.
  - `usuario_normalizado`: metadata `" Ana.Silva "` grava `ana.silva`.
  - `disponibilidade('ana.silva','A@x.com')` → (false,false) com maiúsculas diferentes.
  - **SQL injection:** cargas `' OR 1=1 --`, `'; DROP TABLE public.perfis; --`, `admin'--`, `%' OR '%'='`, `\x00`, `ä̸́` em `disponibilidade`, `email_do_usuario` e metadata do cadastro → sem vazamento (retornos só booleanos/null), sem exceção de sintaxe, `perfis` ainda existe com mesma contagem.
  - Nenhuma função do schema usa `EXECUTE` (consulta em `pg_proc.prosrc`).
- [ ] Rodar testes antes da migração → falham (tabela inexistente).
- [ ] Aplicar migração (`apply_migration`), rodar testes → passam.
- [ ] `get_advisors` security → sem alertas novos.
- [ ] Commit.

### Task 3: Edge Function `entrar`
**Files:** Create: `supabase/functions/entrar/index.ts`, `supabase/tests/entrar.sh`
**Consumes:** funções `private.*` da Task 2 (via RPC com service role, expostas por wrappers `public.srv_*` com grant só a service_role).
**Produces:** `POST /functions/v1/entrar {identificador, senha}` → 200 `{access_token, refresh_token}` | 401 `{erro:"Usuário/e-mail ou senha incorretos."}` | 403 `{erro:"Confirme seu e-mail antes de entrar."}` | 429 `{erro:"Muitas tentativas. Tente de novo em alguns minutos."}`. CORS liberado para `https://prismaofc.github.io` e `http://localhost`.
- [ ] Testes em `entrar.sh` (curl): identificador inexistente → 401; senha errada → 401 (mesma mensagem); 6ª falha → 429; injection em identificador → 401; e-mail não confirmado → 403; login por usuário e por e-mail confirmados → 200.
- [ ] Implementar (trim+lower; sem `@` → `srv_email_do_usuario`; `signInWithPassword` com cliente anon; falha → `srv_registrar_falha`; sucesso → `srv_limpar_falhas`).
- [ ] Deploy (`deploy_edge_function`, verify_jwt false), rodar testes → passam.
- [ ] Commit.

### Task 4: Toast, cliente e cabeçalho logado
**Files:** Create: `js/toast.js`, `js/supabase.js`, `js/auth.js`, `tests/ui.spec.js`; Modify: `index.html`, `categoria.html` (header + scripts module), `css/style.css` (seções novas 14 Toast, 15 Conta).
**Produces:** `toast(msg: string, tipo: 'sucesso'|'erro'|'info' = 'info')` (usa `textContent`, `aria-live=polite`, some em 5 s); `supabase` (client); `iniciarCabecalho()`.
- [ ] Testes Playwright: toast com `<img src=x onerror=alert(1)>` aparece como texto e não cria `<img>`; deslogado → link "Entrar" para `login.html`; sessão inválida no storage → "Entrar" e sem erro no console; logado (mock de `meu_perfil`) → avatar com iniciais e menu "Sair".
- [ ] Implementar; no celular "Entrar"/conta ficam dentro do menu ☰.
- [ ] Testes passam em 390px, 768px, 1400px. Commit.

### Task 5: Página de login
**Files:** Create: `login.html`, `js/login.js`; Modify: `css/style.css` (seção 16 Login), `tests/ui.spec.js`.
**Consumes:** `toast`, `supabase`, `SUPABASE_URL`.
- Abas Entrar / Criar conta; "Esqueci minha senha" (`resetPasswordForEmail`, redirect `login.html#nova-senha`); tela nova senha (`updateUser`); tela "Confira seu e-mail" após cadastro; mostrar/ocultar senha; validação ao digitar.
- Cadastro: `disponibilidade` → toasts "Esse nome de usuário já está em uso." / "Já existe uma conta com esse e-mail."; depois `signUp({email, password, options:{data:{nome, usuario}, emailRedirectTo}})`.
- Entrar: `fetch` em `/functions/v1/entrar` → `supabase.auth.setSession` → `index.html`.
- [ ] Testes Playwright (rede do Supabase mockada com `page.route`): usuário repetido → toast; e-mail repetido → toast; usuário inválido (`a b`) → erro no campo; senha < 8 → erro; duplo clique em Criar conta → 1 requisição; 401 → toast genérico; sucesso → tela "Confira seu e-mail".
- [ ] Implementar; testes passam em 390/768/1400px. Commit.

### Task 6: Verificação final
- [ ] Teste real ponta a ponta contra o projeto (se a rede permitir): criar conta com e-mail de teste, ver toast de duplicado, confirmar via SQL de teste, entrar por usuário. Remover usuário de teste.
- [ ] `get_advisors` security e performance; screenshots finais; push; abrir PR com pendências (SMTP, Site URL/Redirect URLs no painel).
