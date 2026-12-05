# Login e contas de usuário — PRISMA

## Intenção
Permitir que clientes criem conta e entrem no site da PRISMA, vendo o próprio
usuário no cabeçalho. É a base para, no futuro, compras direto no site (frete
fica para depois). Hoje: só conta, login e saudação.

## Objetivos
- Cadastro com **nome, nome de usuário, e-mail e senha** — nada além disso.
- Login com **nome de usuário OU e-mail** + senha.
- **Confirmação por e-mail no cadastro** (opção A): sem clicar no link, não entra.
- Nome de usuário e e-mail **únicos**; tentativa repetida mostra **toast**.
- Nome guardado com **AES-256 dentro do banco** (chave no Vault do Supabase).
- Nenhum usuário lê ou altera dados de outro (testado).
- Usuário logado aparece no cabeçalho (avatar com iniciais + menu Minha conta/Sair).

## Não-objetivos (agora)
Endereço, frete, compras, pedidos, login social, código por e-mail a cada login.

## Anti-objetivos
- Chave de criptografia visível no site, ou criptografia "de enfeite" no navegador.
- Revelar o e-mail de alguém a partir do nome de usuário.
- Quebrar o visual atual (tema escuro, gradientes, Dark Reader lock, menu mobile).

## Restrições
- Site estático no GitHub Pages (`prismaofc.github.io/Prisma_Site/`), HTML/CSS/JS puro.
- Supabase plano gratuito; projeto novo (a conta não tem nenhum).
- E-mail embutido do Supabase envia ~2 e-mails/hora: em produção é preciso SMTP
  próprio (ex.: Resend), configurado pelo dono no painel.

## Abordagens consideradas
- **A) Confirmação só no cadastro — ESCOLHIDA.** Padrão de lojas, simples, poucos e-mails.
- B) Código por e-mail em todo login: mais seguro, mas lento e esbarra no limite de e-mails.
- Criptografia AES no navegador: descartada — a chave ficaria pública.

## Como funciona

### Banco (Supabase / Postgres)
- `public.perfis`: `id` (= auth.users.id, PK, FK cascade), `usuario` (texto,
  único sem diferenciar maiúsculas, 3–20 caracteres `a-z 0-9 . _`),
  `nome_cifrado` (bytea, `pgp_sym_encrypt` com `cipher-algo=aes256`), `criado_em`.
- Chave AES em `vault.secrets` (nome `perfis_chave`); nunca sai do banco.
- Gatilho em `auth.users` (insert) cria o perfil a partir de `nome` e `usuario`
  enviados no cadastro; usuário repetido faz o cadastro falhar.
- RLS ligado em `perfis`; nenhum acesso direto da API (sem policies de select/
  insert/update/delete para anon/authenticated). Acesso só por funções:
  - `meu_perfil()` (authenticated): devolve `usuario` e `nome` decifrado de `auth.uid()`.
  - `disponibilidade(usuario, email)` (anon): devolve se cada um está livre — usado
    para o toast antes de cadastrar. (Revela se um e-mail tem conta; aceito para
    o aviso pedido.)
- Funções `security definer` com `search_path` fixo; `execute` revogado de `public`
  e concedido só a quem precisa.

### Login por nome de usuário
Edge Function `entrar` recebe `{identificador, senha}`; se não tiver `@`, acha o
e-mail pelo usuário no servidor; faz o login e devolve a sessão. Resposta de erro
é sempre a mesma ("usuário/e-mail ou senha incorretos") — não revela se a conta
existe. Conta sem e-mail confirmado recebe aviso para confirmar.
Limite de tentativas: 5 falhas por identificador em 15 min → bloqueio temporário
(tabela `tentativas_login`, acesso só pela função).

### Site
- `login.html`: abas **Entrar** / **Criar conta**, "Esqueci minha senha" (e-mail de
  redefinição) e tela de nova senha quando volta do link. Mostrar/ocultar senha,
  validação em tempo real, botões com estado de carregando, mensagens em toast.
- Após cadastrar: tela "Confira seu e-mail" com o endereço usado.
- Cabeçalho (index e categoria): botão **Entrar** ao lado de "Fale conosco";
  logado → avatar com iniciais + menu (Olá, nome · Sair). No celular, dentro do menu.
- `js/supabase.js` (cliente com URL e chave pública), `js/auth.js` (cabeçalho e
  sessão), `js/login.js`, `js/toast.js`; supabase-js via CDN.
- Toasts: canto inferior (celular) / superior direito (desktop), cores da marca,
  somem sozinhos, `aria-live`.

### Testes
- SQL com papéis simulados: anon não lê `perfis`; usuário A não lê/altera B;
  `meu_perfil()` só devolve o próprio; nome guardado não é legível sem a chave;
  usuário e e-mail repetidos são recusados (também com maiúsculas diferentes).
- **SQL injection:** todas as funções usam só parâmetros (nada de SQL montado com
  texto, sem `EXECUTE` dinâmico); o site fala com o banco só pela API do Supabase
  (parametrizada). Teste: enviar cargas maliciosas (`' OR 1=1 --`, `'; DROP TABLE perfis; --`,
  `admin'--`, unicode, etc.) em usuário, e-mail, nome e senha, pela API e pelas
  funções, e conferir que nada vaza, nada é alterado e as tabelas continuam intactas.
- Advisors de segurança do Supabase sem alertas.
- Navegador (Playwright): toasts de usuário/e-mail repetido, validações, layout
  em celular/tablet/desktop.

## Deixado para o construtor
Textos exatos, ícones, detalhes de animação do toast, nomes internos.

## Pendências do dono
- Configurar SMTP próprio no Supabase para produção.
- Conferir no painel a URL do site para os links de e-mail (se a ferramenta não permitir).
