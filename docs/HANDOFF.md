# PRISMA — documento de passagem (handoff)

Escrito em 2026-12-09, no branch `claude/brave-rubin-rnkb08`.
Serve para duas pessoas:

- **o dono da loja** (não programador): ler as seções 1, 2, 4 e o checklist manual da seção 6;
- **o próximo engenheiro ou sessão do Claude** (que não lembra de nada desta sessão): ler tudo.

Regra deste documento: só está aqui o que foi conferido no repositório, no Supabase ou nos
relatórios das tarefas. O que não deu para conferir está marcado como **não verificado**.
Nenhum segredo, token ou e-mail pessoal aparece aqui.

---

## 1. Objetivo do projeto

### O que é a PRISMA
Loja de peças impressas em 3D (PLA): utilidades, organização, decoração e acessórios de setup.
Atende pessoas físicas, principalmente pelo WhatsApp hoje. Endereço e CEP de origem: São Paulo/SP
(dados em `js/loja.js`).

### Objetivo do site
- **Hoje:** vitrine (catálogo com 16 produtos, link do WhatsApp) **+ loja de teste**: conta de
  usuário, carrinho, endereço por CEP, frete e um pagamento **fictício**. Nada é cobrado.
- **Depois:** loja real, com frete cotado de verdade, pedido gravado no banco, pagamento real
  confirmado pelo servidor, nota fiscal e textos legais revisados.

### Fora do escopo por enquanto
- Cobrar dinheiro de verdade (Pix/cartão).
- Gravar pedidos ou endereços no banco (o endereço só fica na aba do navegador).
- Estoque, rastreio, notificações de pedido, painel administrativo.
- Analytics/rastreamento (por isso o aviso de cookies é só informativo).

### Hospedagem e tecnologia
| Peça | O que é | Onde |
|---|---|---|
| Site | HTML, CSS e JavaScript puros (sem framework, sem build) | GitHub Pages, servido em `/Prisma_Site/` (repositório `PrismaOFC/Prisma_Site`, branch `main`) |
| Contas, carrinho, funções | Supabase (Auth, Postgres, Edge Functions, Vault) | projeto `tulvfysmknfffsivxhty` |
| CAPTCHA | Cloudflare Turnstile (widget "PRISMA"), quase sempre invisível | só em `login.html` |
| Endereço pelo CEP | ViaCEP (chamado pelo navegador) | só em `carrinho.html` |
| Frete | Melhor Envio, chamado pela Edge Function `frete` (o token nunca vai ao navegador) | ainda **sem token** |
| E-mails de conta | SMTP próprio configurado no Supabase | painel do Supabase |

---

## 2. Estado atual

### 2.1 O que está pronto

Legenda: **Pronto** = funciona e foi testado de ponta a ponta ou no serviço real.
**Só simulação** = pronto no código, mas testado apenas com o Supabase/serviço simulado
(`page.route` nos testes) ou sem a parte externa real. **Não feito** = não existe.

| Área | Situação | Observação |
|---|---|---|
| Site público, menu, hambúrguer no celular, WhatsApp (wa.me) | Pronto | No ar em `main` |
| Login por usuário **ou** e-mail (função `entrar`) | Pronto | Testado no Supabase real (`tests/e2e.test.js`, `supabase/tests/entrar.sh`) |
| Cadastro, confirmação por e-mail, recuperação de senha | Pronto | Páginas `email-confirmado.html` e `redefinir-senha.html` |
| Excluir conta (apaga perfil, carrinho e sessões) | Pronto | Testado no real (e2e) e em SQL |
| Senha forte (8+, maiúscula, minúscula, número, símbolo) | Pronto | Exigida no servidor e conferida na tela (`js/senha.js`) |
| CAPTCHA (Turnstile) em entrar, criar conta e esqueci a senha | Só simulação (nos testes) | O widget real só abre no site publicado; quem testou de verdade foi o dono. **Não verificado** nesta sessão |
| E-mails: SMTP próprio, modelos escuros em pt-BR, aviso de senha alterada | Pronto (segundo as notas) | Modelos em `supabase/emails/`. Limite de 30 e-mails/hora (anotado; **não verificado** aqui) |
| Segurança do banco: RLS sem políticas + funções `security definer`, nome cifrado AES-256 (chave no Vault) | Pronto | `supabase/tests/seguranca*.sql`, `api.sh` |
| CSP e Referrer-Policy em todas as páginas | Pronto | Cada página tem a sua `<meta http-equiv="Content-Security-Policy">` |
| Limite de tentativas de login (5 em 15 min, por conta) | Pronto | Migrações 0001 e 0003 |
| Telas de erro (404 automático; 400, 401, 403, 408, 410, 429, 500, 502, 503, 504 via `erro.html?codigo=NNN`) | Pronto | GitHub Pages só serve o 404 sozinho; ver `docs/hospedagem-futura.md` |
| Catálogo (16 produtos, preços de R$ 29,90 a R$ 189,90), categoria, página do produto | Pronto | 12 produtos ainda **sem foto** ("Foto em breve"); descrições provisórias. Preços provisórios definidos na migração 0007 e iguais em `js/catalogo.js` |
| Preço, frete e total calculados no servidor (tabela `produtos` + função `orcamento`) | **Pronto e publicado** (migração 0007 aplicada; `orcamento` v1 e `frete` v3 no ar) | Testado: SQL, `frete.sh`, `orcamento.sh` sem login (401). **Não verificado**: fluxo completo logado contra a função real (só simulado nos testes de navegador) — fazer o checklist 6.2 depois do merge |
| Carrinho por usuário (visitante no navegador, logado na conta; soma ao entrar) | Pronto | Limites: 10 un. por produto, 50 produtos diferentes |
| Endereço pelo CEP (ViaCEP), número / "Sem número", complemento, observações | Só simulação nos testes automáticos | O ViaCEP real foi consultado na pesquisa; no site publicado **não verificado** (branch sem merge) |
| Frete (Edge Function `frete`) | No ar, **sem token do Melhor Envio** | Responde 503 e o site mostra **"Frete de teste" R$ 50,00** com o aviso "Cotação real indisponível no momento — valor de teste". **Nada foi testado contra a API real do Melhor Envio** |
| Seguro embutido no frete + seguro opcional | **Publicada** (frete, orcamento e criar-pagamento; migração `0011_pedidos_seguro`) | O frete mostrado e cobrado = preço do Melhor Envio **+ 30%** (`embutirSeguro` em `_shared/cotacao.ts`). No carrinho, a caixa "Adicionar seguro ao envio" soma **10% do frete** (`seguroDoFrete` em `_shared/orcamento.ts`; o site mostra só o valor). O `seguro` (boolean) vai no orçamento e no pagamento; o servidor recalcula `seguro_centavos`, grava no pedido e o total do banco confere `subtotal + frete + seguro − desconto`. No cartão o seguro vira um item "Seguro do envio" na order. |
| Frete calculado ao buscar o CEP | No site | Não há mais botão "Calcular frete": depois do "Buscar CEP" as opções aparecem sozinhas; mudar os itens cota de novo sozinho. Número, complemento e S/N não mudam o preço (a cotação usa só o CEP) e são conferidos ao clicar em "Ir para o pagamento". |
| Prazo de entrega | Só exemplo | "7 dias úteis (exemplo)" no frete de teste e em Trocas e entregas (não aparece no rodapé); com cotação real usa o prazo devolvido |
| Pagamento | Mercado Pago (Checkout Pro, API de Orders), **em produção desde 2026-12-18** | `pagamento.html` mostra o resumo e deixa escolher Pix (5% off nos produtos) ou cartão (até 6x, juros por conta do cliente); a função `criar-pagamento` recalcula tudo e devolve o link; `pedido.html` mostra o status do banco. Ver seção "Pagamento real" no fim |
| Páginas legais (`privacidade.html`, `trocas-e-entregas.html`) e "Dados da loja" no rodapé | Pronto como **modelo** | CNPJ (`70.627.395/0001-32`, já real) é definitivo; razão social `PRISMA TECNOLOGIA E FABRICAÇÃO LTDA.` definida; textos precisam de revisão jurídica |
| Aviso de cookies (informativo, "Entendi" / "Saiba mais") | Pronto | Não há cookies de rastreio; se um dia houver analytics, vira consentimento |
| Pedidos no banco, "meus pedidos", pagamento real, estoque, notificações | Não feito | Ver seção 4 |
| Domínio próprio | Não feito | Ver seção 4 |

### 2.2 O que está no ar e o que está só neste branch

- **No ar (`main`)**: tudo até o merge do **PR #11** (`fe97366`): login, e-mails, segurança, CAPTCHA,
  telas de erro, catálogo, carrinho com frete fixo de teste, pagamento fictício.
- **Só neste branch (`claude/brave-rubin-rnkb08`)**: 9 commits depois do PR #11.
  **O branch ainda não tem PR aberto.** Até o merge, o site publicado não tem endereço por CEP,
  opções de frete, páginas legais nem aviso de cookies.

| Commit | O que fez |
|---|---|
| `325c15e` | Docs: pesquisa das APIs ViaCEP e Melhor Envio |
| `d20ca24` | Plano: endereço com ViaCEP, frete real, LGPD e dados da loja |
| `934052b` | Edge Function `frete` com cotação no Melhor Envio |
| `a560548` | Plano: e-mail de contato confirmado pelo dono |
| `7619e4a` | Frete: caixa padrão 15×10×16 cm e medidas em cm inteiros |
| `b6dd560` | Carrinho: endereço por CEP, número/complemento/observações, opções de frete e prazo |
| `490ffef` | Carrinho: corrige corridas da cotação, itens da cotação real e rolagem sob o cabeçalho |
| `2e950ab` | Dados da loja, privacidade, trocas, rodapé legal e aviso de cookies |
| `907aec2` | Correções dos textos legais e do aviso de cookies após revisão |
| (vários) | Ajustes de rodapé, carrinho ("Limpar carrinho") e documentação |
| `f903181` | Funções: lógica comum em `supabase/functions/_shared/` e Edge Function `orcamento` |
| `a25c406` | Banco: tabela `produtos` com preços em centavos e `carrinho_orcar` (migração 0007) |
| (seguintes) | Site: preços variados, orçamento no servidor ao ir para o pagamento, pedido versão 2; docs |

Observação: a função `frete` **já está publicada** no Supabase mesmo sem o merge (ela não depende
do site). Só o site publicado ainda não a chama.

### 2.3 O que está vivo no Supabase (conferido em 2026-12-09)

| Peça | Estado |
|---|---|
| Migrações aplicadas | 0001 `perfis`, 0002 `tentativas_login_pk`, 0003 `correcoes_revisao`, 0004 `excluir_conta`, 0005 `carrinho`, 0006 `carrinho_ordem`, 0007 `produtos`, 0008 `disponibilidade_sem_email` |
| Edge Function `entrar` | versão 3, ACTIVE, `verify_jwt=false` |
| Edge Function `frete` | versão 9, ACTIVE, `verify_jwt=false`; token pessoal do Melhor Envio configurado (vale até 10/12/2027: trocar o segredo `MELHOR_ENVIO_TOKEN` antes); cotação real testada contra a API (`COM_TOKEN=1 bash supabase/tests/frete.sh` → `falhas: 0`). Já soma os 30% de seguro ao frete |
| Edge Function `orcamento` | versão 7, ACTIVE, `verify_jwt=true` (publicada com os 30% embutidos no frete); `bash supabase/tests/orcamento.sh` passou sem login (CORS, 401, JWT forjado). Com login ainda **não testado**: o captcha do Supabase barra o login de teste (testar entrando pelo site com uma conta real) |
| Configurações de Auth (Site URL, Redirect URLs, regras de senha, CAPTCHA, SMTP, modelos) | Alteradas pelo painel/API em sessões anteriores. **Não reli a configuração** nesta revisão; os valores esperados estão em `supabase/emails/LEIA-ME.md` |

### 2.4 O que vive só nos painéis (nunca no repositório)

Estes valores **nunca** podem ser escritos em arquivos do site, em commits ou em mensagens:

- **Supabase → Edge Functions → Secrets**: `MELHOR_ENVIO_TOKEN`, `MELHOR_ENVIO_CONTATO`,
  `MELHOR_ENVIO_SANDBOX` (ainda não criados) e os segredos padrão do Supabase.
- **Supabase → Authentication → SMTP**: senha de app do provedor de e-mail.
- **Supabase → Authentication → CAPTCHA**: chave **secreta** do Turnstile.
- **Supabase Vault**: chave de cifragem do nome (AES-256).
- Tokens pessoais (`sbp_…` do Supabase, Cloudflare): o dono revogou os que foram usados nas sessões.

O que é público por natureza e está no repositório: URL do Supabase e chave `sb_publishable_…`
(`js/config.js`), site key do Turnstile (`js/config.js`).

---

## 3. Erros e acertos

### 3.1 O que deu errado

| O que deu errado | Causa | Como foi resolvido | Lição |
|---|---|---|---|
| Links dos e-mails iam para `localhost:3000` | Site URL padrão do Supabase | Site URL e Redirect URLs corrigidos (painel/API) | Conferir URL Configuration ao criar o projeto e ao trocar de domínio |
| Token do Supabase recusado ("JWT failed verification") | Foi colada uma chave do projeto, não o token pessoal | Usar o token pessoal `sbp_…` da conta | Chave do projeto ≠ token de gerenciamento |
| Cloudflare respondia "Authentication error" | Token sem a permissão Turnstile·Edit | Permissão adicionada | Ler o escopo do token antes de culpar o código |
| Supabase recusou editar modelos de e-mail | Plano grátis só permite com SMTP próprio | Configurar SMTP primeiro | Ordem: SMTP → modelos |
| Cores estragadas com Dark Reader | Extensão forçava modo escuro | `color-scheme` + `darkreader-lock` | Testar com extensões comuns |
| Til do "ã" parecia acento grave | Desenho da fonte Orbitron | Títulos de erro em Montserrat | Conferir acentos em toda fonte de título |
| Testes com transição de cor falhavam às vezes | Espera por tempo fixo | Esperar estado observável | Nada de `waitForTimeout` em teste |
| Item do carrinho mudava de posição ao clicar +/− | Ordem por "atualizado" | Coluna `criado` imutável (migração 0006) | Ordem de lista precisa de campo estável |
| Carrinho aparecia "vazio" logo após entrar | Lia antes de terminar a soma do visitante | `itens()` espera a soma inicial | Leituras devem esperar a sincronização |
| Soma duplicada com várias abas abertas | Cada aba somava | `navigator.locks` (`prisma-carrinho-somar`) | Pensar em várias abas |
| Sair da conta deixava frete/pedido na aba | Faltava limpeza | `aoSair` limpa `prisma-frete` e `prisma-pedido-*` | Dados de compra são da sessão |
| Cotação antiga aplicada a endereço já trocado (achado na revisão) | Corrida entre resposta lenta e edição do CEP/número/quantidade | `cancelarCotacao()` + descarte se os dados mudaram; `assinatura` dos itens guardada no frete real | Toda chamada assíncrona precisa de descarte de resposta velha |
| Caixa padrão menor que o mínimo dos Correios (achado na revisão) | Comprimento 15 cm (mínimo 16) | 15×10×16 e cm arredondados para cima (`7619e4a`) | Validar medidas contra as regras da transportadora |
| Cabeçalho fixo cobria o campo em foco | Header `position: fixed` | `scroll-padding-top` (96 px; 84 px no celular) | Testar formulário no celular |
| Resumo do carrinho fixo (sticky) escondia o botão de pagamento | Bloco ficou alto demais | Deixou de ser sticky | — |
| Ambiente recusou gravar o e-mail de contato | Regra de privacidade da sessão | O dono informou e autorizou; o endereço fica **só** em `js/loja.js` e um teste garante isso | Dado pessoal em um único lugar |
| Falha intermitente no teste "endereço: pedido guarda endereço, número, opção e prazo…" | Carga na suíte completa (**causa exata não verificada**) | Passou isolado (6/6 segundo as notas) e na repetição da suíte | Se voltar a falhar, investigar antes de ignorar |

### 3.2 O que funcionou

- **Processo**: brainstorming → design → plano → um implementador por tarefa → revisão por tarefa →
  revisão final do branch. As revisões acharam problemas reais (corridas do frete, medida mínima
  dos Correios, textos legais incompletos).
- **TDD**: teste falhando antes do código (RED/GREEN registrado nos relatórios).
- **Simulação com `page.route`**: os testes de navegador não criam contas nem dependem de rede.
- **Site servido em `/Prisma_Site/` nos testes**, igual ao GitHub Pages: pega erros de caminho.
- **Funções do banco parametrizadas + testes de ataque** (SQL injection, acesso sem login).
- **Fallback honesto do frete**: sem token o site continua funcionando e avisa que é valor de teste.
- **Dados da loja em um só lugar** (`js/loja.js`).
- **Divisão de modelos pedida pelo dono (regra permanente de trabalho):**
  - **Haiku (subagente):** pesquisa na internet, ler e resumir arquivos, buscas no código e outras
    tarefas simples; também qualquer tarefa em que ele entregue exatamente o pedido gastando poucos
    tokens (melhor custo-benefício).
  - **Opus (subagente):** planejamento e tarefas complexas — planejar uma página ou funcionalidade nova,
    integrações externas (banco de dados, CAPTCHA, APIs), bugs insistentes e revisões.
  - **Sonnet (sessão principal):** ajustes de interface e mudanças pontuais, coordenar os subagentes e
    conferir o resultado antes de entregar ao dono.
  - Para ajustes pequenos (uma ou poucas linhas) não chamar subagente: custa mais do que fazer direto.

### 3.3 Pontos pequenos deixados para depois (dos relatórios)

- Ao recarregar o carrinho, só a opção de frete escolhida aparece (não a lista toda).
- Campo número aceita letras, dígitos, `-`, `/` e espaço (até 10).
- Falha na busca de outro CEP esconde o endereço anterior e invalida o frete.
- O texto de privacidade cita o envio de e-mails pelo provedor configurado; se o provedor mudar,
  atualizar `privacidade.html`.
- `index.ts` das funções só é checado pelo deploy (não há Deno local); nesta sessão `frete` e `orcamento`
  passaram também no `tsc --strict` com uma declaração mínima de `Deno`.

---

## 4. Próximos passos

Quem: **Dono** = faz no painel/contas dele. **Eng.** = engenheiro ou sessão do Claude.

### 4.1 Antes de abrir ao público (bloqueadores)

| # | O quê | Quem | Primeira ação |
|---|---|---|---|
| 1 | Merge deste branch e teste no site publicado | Dono (aprova) + Eng. (abre o PR) | Eng. abre o PR de `claude/brave-rubin-rnkb08` para `main`; após o merge, o dono faz o checklist da seção 6.2 |
| 2 | Configurar o Melhor Envio | Dono | Seguir `supabase/functions/frete/LEIA-ME.md`. Resumo: criar app OAuth (escopo `shipping-calculate`), gerar o token, criar os segredos `MELHOR_ENVIO_TOKEN` e `MELHOR_ENVIO_CONTATO` (o e-mail técnico do User-Agent é **escolha do dono**, só no segredo), opcional `MELHOR_ENVIO_SANDBOX=1` para testar. Depois: `COM_TOKEN=1 bash supabase/tests/frete.sh` |
| 3 | Medidas e peso reais por produto | Dono (mede) + Eng. (grava) | Medir caixa e peso de cada peça; Eng. preenche `MEDIDAS_POR_ID` em `supabase/functions/_shared/cotacao.ts` e publica **as duas** funções (`frete` e `orcamento`) |
| 4 | CEP de origem e prazo reais | Dono + Eng. | Confirmar CEP de saída (`ORIGEM_CEP` em `_shared/cotacao.ts`, endereço em `js/loja.js`); trocar o "7 dias úteis (exemplo)" pelo prazo de produção + envio |
| 5 | ~~Renovação do token do Melhor Envio~~ **Não se aplica** | Dono | O token configurado é **pessoal** (vale até 10/12/2027) e não tem refresh_token: não dá para renovar sozinho. Faltando menos de 30 dias, o e-mail de "novo pedido pago" da loja traz um aviso (`avisoTokenFrete` em `_shared/email.ts`). Gerar outro token no Melhor Envio e trocar o segredo `MELHOR_ENVIO_TOKEN` |
| 6 | Limite de requisições por IP na função `frete` | Eng. | Hoje só limita o tamanho da entrada; criar contador por IP (tabela + função como em `tentativas_login`) |
| 7 | ~~Preço, frete e total calculados no servidor~~ **Feito e publicado** | — | Migração 0007 aplicada; `orcamento` v1 e `frete` v3 no ar. Preços são provisórios (dono confirma os reais; mudar preço = nova migração + `js/catalogo.js` no mesmo commit). Limite conhecido: o resumo do pagamento ainda vem do `sessionStorage` (ver regra de segurança abaixo) |
| 8 | Pedidos gravados no banco + "meus pedidos" | Eng. | Migração `0009_pedidos` com RLS e funções no mesmo padrão do carrinho; o pedido deve ser gravado com os valores do orçamento do servidor (`_shared/orcamento.ts`), nunca com os do navegador. `pagamento.html` deve passar a ler o pedido **do banco**, não mais de `sessionStorage` |
| 9 | Pagamento real com confirmação por webhook | Dono (escolhe e abre conta) + Eng. | Escolher Mercado Pago, Asaas, PagBank ou Stripe; Eng. cria função de webhook com assinatura verificada e processamento idempotente. Tela de "obrigado" não prova pagamento. A cobrança é criada **no servidor** com o valor gravado no pedido |

**Regra de segurança (antes de cobrar de verdade):** hoje o preço mostrado no navegador (catálogo e carrinho) e o pedido guardado em `sessionStorage` podem ser editados pela própria pessoa; isso só muda o que ela vê, porque nada é cobrado. Enquanto os itens 8 e 9 não estiverem prontos, o pagamento deve continuar **fictício**. Com pagamento real: (a) o valor cobrado vem sempre do banco (tabela `produtos` via `orcamento`), nunca de dado enviado pelo navegador; (b) o pedido é gravado no servidor e `pagamento.html` lê dele; (c) o pagamento só é dado como confirmado pelo webhook do provedor.
| 10 | CNPJ, razão social, MEI e nota fiscal | Dono | `cnpj` e `razaoSocial` já preenchidos em `js/loja.js`; confirmar regras de nota com a Sefaz/Portal do Empreendedor |
| 11 | Revisão jurídica dos textos | Dono (com profissional) | Revisar `privacidade.html` e `trocas-e-entregas.html` (são modelo) |

Checklist legal e de pagamento mais completo: `docs/ideias-lancamento.md` (itens 1, 2, 4, 5, 13 e 14
são bloqueadores).

### 4.2 Logo depois da abertura

| O quê | Quem | Primeira ação |
|---|---|---|
| Estoque (reservar no pedido, baixar no pagamento) | Eng. | Coluna de estoque na tabela `public.produtos` (migração 0007) |
| Notificações de pedido (enviado, entregue) | Eng. | "Pagamento confirmado" já sai por e-mail (webhook v7, ver seção de pagamento); enviado/entregue dependem do envio automático pelo Melhor Envio |
| Fotos dos 12 produtos sem foto | Dono | Enviar as fotos; Eng. coloca em `assets/` e na lista `fotos` de `js/catalogo.js` |
| Backups | Dono + Eng. | Ver opções de backup do plano do Supabase; exportar pedidos/clientes periodicamente |
| Bloquear senhas vazadas | Dono | Só existe no plano Pro do Supabase (Authentication → senhas vazadas) |

### 4.3 Depois

| O quê | Quem | Primeira ação / o que muda |
|---|---|---|
| Domínio próprio | Dono (compra) + Eng. | Mudam: `404.html` (`data-raiz` e caminhos `/Prisma_Site/` → `/`), Site URL e Redirect URLs no Supabase (`supabase/emails/LEIA-ME.md`), CORS das funções (lista `ORIGENS` em `entrar/index.ts` e em `_shared/http.ts`, usada por `frete` e `orcamento`; hoje só `https://prismaofc.github.io` e localhost), arquivo `CNAME` no repositório, testes que servem em `/Prisma_Site/`. A CSP usa `'self'` e não precisa mudar para o domínio do site; muda só se entrar um serviço novo. Ver `docs/hospedagem-futura.md` |
| Analytics | Dono decide | Se usar, o aviso de cookies vira consentimento (aceitar e recusar com o mesmo destaque) **antes** de carregar qualquer script; atualizar `privacidade.html` e a CSP |
| Google Search Console, perfil da empresa | Dono | Itens 18–19 de `docs/ideias-lancamento.md` |

---

## 5. Arquivos

### 5.1 Páginas HTML (raiz)

| Arquivo | Para que serve |
|---|---|
| `index.html` | Página inicial; destaques levam à categoria |
| `categoria.html` | Grade de uma categoria (`?c=setup`) |
| `produto.html` | Página do produto (`?p=vaso-geometrico`) |
| `carrinho.html` | Itens, CEP/endereço, frete, ida ao pagamento (exige login para finalizar) |
| `pagamento.html` | Resumo do pedido, escolha Pix/cartão e ida ao Mercado Pago |
| `pedido.html` | Para onde o Mercado Pago devolve a pessoa: status lido do banco; esvazia o carrinho só se `pago` |
| `login.html` | Entrar, criar conta, esqueci a senha (CAPTCHA) |
| `email-confirmado.html` | Destino do link de confirmação |
| `redefinir-senha.html` | Destino do link de recuperação |
| `privacidade.html` | Política de privacidade (modelo) |
| `trocas-e-entregas.html` | Frete, prazo, arrependimento, trocas (modelo) |
| `erro.html` | Tela de erro por `?codigo=NNN` |
| `404.html` | 404 do GitHub Pages; caminhos absolutos `/Prisma_Site/…` e `data-raiz="/Prisma_Site/"` |

### 5.2 JavaScript (`js/`)

| Arquivo | Para que serve | Expõe / usa |
|---|---|---|
| `js/vendor/supabase.js` | Biblioteca supabase-js (cópia local) | `window.supabase` |
| `js/config.js` | URL, chave pública do Supabase e site key do Turnstile | `window.PRISMA_SUPABASE` |
| `js/supabase.js` | Cria o cliente | `window.sb` |
| `js/toast.js` | Avisos rápidos | `window.toast` |
| `js/auth.js` | "Entrar"/avatar no cabeçalho, menu da conta, excluir conta | RPC `meu_perfil`, `excluir_minha_conta` |
| `js/catalogo.js` | Fonte de produtos e categorias **para mostrar** (o preço cobrado vem do banco; os dois precisam ser iguais) | `window.PRISMA_CATALOGO` (`preco` em reais e `precoCentavos`) |
| `js/carrinho.js` | Estado do carrinho e ícone; soma ao entrar; limpeza ao sair | `window.PRISMA_CARRINHO`; RPC `carrinho_listar`, `carrinho_definir`, `carrinho_somar` |
| `js/carrinho-pagina.js` | Página do carrinho: ViaCEP (8 s), função `frete` (10 s), fallback de teste; ao ir para o pagamento chama a função `orcamento` (10 s) e grava o pedido de teste com os valores do servidor | `sessionStorage` `prisma-frete`, `prisma-pedido-<cód>` |
| `js/pagamento.js` | Lê e valida o resumo (versão 2, centavos), escolhe Pix/cartão e chama `criar-pagamento` (só aceita link https do Mercado Pago) | `prisma-pedido-<cód>` |
| `js/pedido.js` | Lê `pedidos` da conta (RLS), repete a consulta a cada 4 s enquanto `aguardando`, esvazia o carrinho ao `pago` | — |
| `js/categoria.js`, `js/produto.js` | Montam as páginas a partir do catálogo | `PRISMA_CATALOGO`, `PRISMA_CARRINHO` |
| `js/login.js` | Abas, cadastro, entrar (função `entrar`), recuperação | RPC `disponibilidade(p_usuario)` (só usuário; e-mail repetido vem do `signUp`, migração `0008`, evita enumerar e-mails); `PRISMA_SENHA`, `PRISMA_CAPTCHA` |
| `js/senha.js` | Regras de senha forte e checklist | `window.PRISMA_SENHA` |
| `js/captcha.js` | Widgets do Turnstile | `window.PRISMA_CAPTCHA` |
| `js/confirmado.js`, `js/redefinir.js` | Páginas dos links de e-mail | — |
| `js/erro.js` | Textos e montagem das telas de erro | lê `body[data-raiz]` e `data-codigo` |
| `js/loja.js` | **Dados fixos da loja** (nome, CNPJ, endereço, WhatsApp, e-mail de contato, prazo de exemplo) | `window.PRISMA_LOJA` |
| `js/lgpd.js` | Rodapé legal, "Dados da loja", aviso de cookies | `PRISMA_LOJA`; `localStorage` `prisma-aviso-cookies` |
| `js/main.js` | Comportamentos comuns (menu, animações) | — |

### 5.3 Contratos entre arquivos (importante)

- **Ordem de carga dos scripts** (todos com `defer`, nesta ordem):
  `vendor/supabase.js` → `config.js` → `supabase.js` → `toast.js` → `auth.js` →
  `catalogo.js` → `carrinho.js` → script da página (`carrinho-pagina.js`, `produto.js`,
  `pagamento.js`…) → `loja.js` → `lgpd.js` → `main.js`.
  Exceções: em `categoria.html`, `catalogo.js` e `categoria.js` vêm primeiro; `login.html` usa
  `captcha.js` → `senha.js` → `login.js`; páginas de erro e legais só carregam
  (`erro.js`) `loja.js`, `lgpd.js`, `main.js`. `main.js` é sempre o último.
- **`data-raiz`** no `<body>`: `""` em `erro.html` e nas páginas legais; `"/Prisma_Site/"` em
  `404.html`. `erro.js` e `lgpd.js` montam links a partir dele.
- **`localStorage`**: `prisma-carrinho` (carrinho do visitante), `prisma-aviso-cookies` (`"1"` =
  aviso visto), `sb-tulvfysmknfffsivxhty-auth-token` (sessão do Supabase, criada pela biblioteca).
- **`sessionStorage`**: `prisma-frete` (CEP, endereço, número, sem número, complemento,
  observações, opção escolhida, valor, `assinatura` dos itens — `null` no frete de teste);
  `prisma-pedido-<código>` (foto do pedido lida por `pagamento.html`: `versao: 2`, valores em **centavos
  inteiros** vindos da função `orcamento` — `itens[].preco_centavos`, `subtotal_centavos`, `frete_centavos`,
  `total_centavos`, `opcao.preco_centavos`, `calculado_em`; `total_centavos` = subtotal + frete (o frete já inclui os 30% de seguro);
  pedidos antigos sem `versao: 2` ou com `seguro_centavos` aparecem como
  "não encontrado"). Ambos limpos ao sair da conta.
- **Trava entre abas**: `navigator.locks` com o nome `prisma-carrinho-somar`.
- **RPCs públicas**: `meu_perfil`, `disponibilidade`, `excluir_minha_conta`, `carrinho_listar`,
  `carrinho_definir`, `carrinho_somar`, `carrinho_orcar` (só para quem está logado; usada pela função
  `orcamento` com o token da pessoa). As `srv_*` só para `service_role` (usadas pela função
  `entrar`).
- **Funções HTTP**: `POST /functions/v1/entrar` e `POST /functions/v1/frete`
  (`{cep, itens:[{id, quantidade}]}` → `{opcoes:[{id,nome,empresa,preco,prazoMin,prazoMax}]}`; cotação sempre sem valor
  declarado (`insurance_value` 0), com +30% somados a cada preço; campos extras, inclusive `seguro`, são ignorados;
  sem token → `503 {erro:"frete_teste"}`; sem opção → `502 {erro:"sem_opcoes"}`) e
  `POST /functions/v1/orcamento` (exige `Authorization: Bearer <access_token>` + `apikey`;
  `{cep, opcao:{id, preco_centavos}, itens:[{id, quantidade}]}` → `200 {itens:[{id,nome,preco_centavos,quantidade,total_centavos}],
  subtotal_centavos, frete:{id,nome,empresa,prazoMin,prazoMax,teste,preco_centavos,frete_alterado}, total_centavos, calculado_em}`
  (total = subtotal + frete recotado, que já inclui os 30%; um `seguro` enviado é ignorado);
  `409 {erro:"itens_mudaram"|"produto_indisponivel"|"frete_mudou"}`; `401` sem login; `503` banco/frete indisponível;
  sem token do Melhor Envio só aceita a opção `teste` (5000 centavos); com token recota e nunca aceita `teste`).
  No site: 409 itens_mudaram recarrega a lista e avisa; frete_mudou invalida o frete; produto_indisponivel
  avisa o nome; `frete_alterado` atualiza o frete e pede um novo clique; 401 vai ao login; 503/rede/resposta
  incoerente → aviso "Não foi possível calcular o total agora".
- **Preços**: o valor cobrado está em `public.produtos.preco_centavos` (migração 0007). `js/catalogo.js`
  repete os mesmos valores só para mostrar; um teste de `tests/ui.test.js` ("sincronia") falha se divergirem.
  Mudar preço = nova migração (`update public.produtos …`) + `js/catalogo.js` no mesmo commit.
- **E-mail de contato (regra de privacidade)**: nenhum e-mail pessoal fica fora de `js/loja.js` (campo
  `email`) — nem em funções (`supabase/functions/**`), migrações, testes, docs ou URLs; o contato técnico do
  Melhor Envio fica só no segredo `MELHOR_ENVIO_CONTATO`; um teste de `tests/ui.test.js` varre o repositório (inclusive `docs/` e
  `tests/`) e falha se ele aparecer fora de lá. Se o campo ficar vazio, nenhuma página mostra e-mail.
- **ID de produto** (`js/catalogo.js`) vai na URL, no carrinho e no frete: não mudar o id de um
  produto existente.
- **CSP**: cada página tem a sua. `connect-src` com ViaCEP só em `carrinho.html`; páginas de erro e
  legais usam `connect-src 'none'`; Turnstile só em `login.html`. Serviço novo = editar a CSP da
  página.

### 5.4 Estilo e imagens

| Arquivo | Para que serve |
|---|---|
| `css/style.css` | Todo o visual, dividido em seções numeradas (18 = erro, 19 = carrinho no cabeçalho, 20 = páginas legais e aviso de cookies) |
| `assets/` | Logo, símbolo e as 4 fotos de produto existentes |

### 5.5 Supabase

| Arquivo | Para que serve |
|---|---|
| `supabase/migrations/0001_perfis.sql` | Perfis com nome cifrado, tentativas de login, funções base |
| `supabase/migrations/0002_tentativas_login_pk.sql` | Chave primária em `tentativas_login` |
| `supabase/migrations/0003_correcoes_revisao.sql` | Limite de tentativas atômico, limpeza de contas não confirmadas |
| `supabase/migrations/0004_excluir_conta.sql` | `excluir_minha_conta` |
| `supabase/migrations/0005_carrinho.sql` | Tabela `carrinho_itens` e funções `carrinho_*` |
| `supabase/migrations/0006_carrinho_ordem.sql` | Coluna `criado` (ordem estável) |
| `supabase/migrations/0007_produtos.sql` | Tabela `produtos` (preço em centavos, `ativo`; RLS sem políticas) com os 16 produtos e função `carrinho_orcar()` |
| `supabase/functions/entrar/index.ts` | Login por usuário ou e-mail, limite de tentativas, repassa o CAPTCHA |
| `supabase/functions/frete/index.ts` | Cotação para o carrinho (HTTP; usa `_shared/`) |
| `supabase/config.toml` | `verify_jwt` de cada função (entrar/frete `false`, orcamento `true`); o CLI lê, o painel/MCP precisa ser conferido à mão |
| `supabase/functions/orcamento/index.ts` | Orçamento no servidor (`verify_jwt=true`): lê o carrinho com `carrinho_orcar`, recota o frete, devolve itens/subtotal/frete/total em centavos |
| `supabase/functions/_shared/cotacao.ts` | Lógica pura do frete: validação, medidas (`MEDIDAS_PADRAO` 15×10×16 cm, 0,3 kg), `MEDIDAS_POR_ID`, `ORIGEM_CEP`, `montarPedido` (sem valor declarado), leitura da resposta |
| `supabase/functions/_shared/orcamento.ts` | Lógica pura do orçamento: `validarOrcamento`, `conferirCarrinho`, `orcar` (centavos; 409s), o frete cotado já traz os 30% (`embutirSeguro`, em `cotacao.ts`); seguro opcional = 10% do frete (`seguroDoFrete`) |
| `supabase/functions/_shared/melhor-envio.ts` | Chamada ao Melhor Envio (token só nos segredos) |
| `supabase/functions/_shared/http.ts` | CORS (`ORIGENS`), leitura do corpo com limite de 10 KB, JSON obrigatório (415) |
| `supabase/functions/frete/LEIA-ME.md` | Como ativar o frete real |
| `supabase/emails/LEIA-ME.md` | Onde colar modelos, Site URL, Redirect URLs, regras de senha |
| `supabase/emails/*.html` | Modelos: confirmar conta, redefinir senha, senha alterada |
| `supabase/tests/` | Testes do banco e das funções (seção 6) |

### 5.6 Testes e documentação

| Arquivo | Para que serve |
|---|---|
| `tests/ui.test.js` | Testes de navegador (Playwright) com Supabase simulado |
| `tests/frete.test.mjs` | Lógica pura do frete e do orçamento (`_shared/`), sem rede |
| `tests/e2e.test.js` | Ponta a ponta contra o Supabase **real** |
| `docs/HANDOFF.md` | Este documento |
| `docs/ideias-lancamento.md` | Checklist legal, pagamento, frete, marketing e operação |
| `docs/hospedagem-futura.md` | Telas de erro e o que mudar ao trocar de hospedagem |
| `docs/pesquisa-apis-cep-frete.md` | Fatos das APIs ViaCEP e Melhor Envio (com o que não foi confirmado) |
| `docs/superpowers/specs/` | Designs: login (2026-12-05) e carrinho (2026-12-08) |
| `docs/superpowers/plans/` | Planos: login, carrinho, e endereço/frete/LGPD (2026-12-09) |

### 5.7 Fora do Git

- `.superpowers/` está ignorado (por `.git/info/exclude`, não por `.gitignore`): relatórios e diffs
  dos implementadores (`.superpowers/sdd/frete`, `endereco`, `lgpd`). Existe só nesta máquina; o
  essencial foi resumido aqui.

---

## 6. Como testar

### 6.1 Testes automáticos (engenheiro)

Pré-requisitos: Node 22+, Playwright com Chromium, Python 3 (servidor local), `curl`.

| Comando | O que faz | Tempo / resultado esperado |
|---|---|---|
| `node tests/ui.test.js` | Sobe um servidor local em `/Prisma_Site/` (porta 8765), simula Supabase, Turnstile, ViaCEP e frete com `page.route`, testa celular, tablet e desktop. Não cria contas | ~4 min; **230 testes** passando |
| `node tests/ui.test.js frete` | Igual, só os testes cujo nome contém o filtro (`carrinho`, `endereço`, `orçamento`, `sincronia`, `lgpd`, `erro`…) | segundos |
| `node --experimental-strip-types tests/frete.test.mjs` | Lógica pura da cotação e do orçamento (`_shared/cotacao.ts`, `_shared/orcamento.ts`) | 80/80 ok |
| `bash supabase/tests/frete.sh` | Chama a função `frete` publicada: validação, 405/413/415, CORS e "sem token → 503" | `falhas: 0`. Com token configurado: `COM_TOKEN=1 bash supabase/tests/frete.sh` |
| `bash supabase/tests/orcamento.sh` | Chama a função `orcamento` **publicada**: CORS e 401 sem login / token forjado. Com `TOKEN=<access_token de um usuário de teste>`: 400/405/413/415 e 409 `itens_mudaram` | `falhas: 0` (antes de publicar dá 404) |
| `bash supabase/tests/api.sh` | Ataques diretos à API pública com a chave pública (tudo deve ser negado, inclusive ler/alterar `produtos` e chamar `carrinho_orcar` sem login) | `falhas: 0`. A última checagem ("disponibilidade acha usuário existente") precisa do `teste_ok` de `usuarios_teste.sql`; sem ele falha só essa |
| `bash supabase/tests/entrar.sh` | Testa a função `entrar`. **Antes**: rodar `supabase/tests/usuarios_teste.sql`; **depois**: a limpeza | `falhas: 0` |
| `node tests/e2e.test.js` | Navegador contra o Supabase **real**: cadastro duplicado, senha errada, conta não confirmada, login por usuário e por e-mail, excluir conta (apaga `teste_bloq`). Precisa dos usuários de `usuarios_teste.sql`; não envia e-mails | `falhas: 0` |

Testes SQL (rodar o arquivo inteiro no **SQL Editor** do Supabase ou pela ferramenta de SQL do
Supabase; cada falha levanta exceção "FALHOU: …"):

- `supabase/tests/seguranca.sql`, `supabase/tests/seguranca_2.sql`, `supabase/tests/excluir_conta.sql`,
  `supabase/tests/carrinho.sql`, `supabase/tests/produtos.sql`: criam usuários de teste dentro de uma
  transação e desfazem tudo no fim.
- `supabase/tests/usuarios_teste.sql`: cria usuários `@prisma.test` com senha **pública**
  (`Senha!123`) para `entrar.sh` e `e2e.test.js`. **Limpeza obrigatória logo depois** (está no fim
  do arquivo):
  `delete from auth.users where email like '%@prisma.test';` e
  `delete from public.tentativas_login where identificador like 'teste_%' or identificador like '%prisma.test';`

Nota: numa execução da suíte completa houve 1 falha intermitente em "endereço: pedido guarda
endereço, número, opção e prazo; pagamento mostra o card Entrega"; passou isolado e na repetição.
Se repetir, investigar.

### 6.2 Checklist manual do dono (depois do merge, no site publicado)

Use uma janela anônima e o celular também.

1. Sem entrar na conta, adicione 2 produtos ao carrinho. O ícone do carrinho mostra a quantidade.
2. Entre na conta (por usuário e depois por e-mail). O carrinho deve **somar** os itens do
   visitante aos que já estavam na conta, sem duplicar.
3. No carrinho, digite o CEP **02859-210** e clique em "Buscar CEP": deve aparecer **Rua I**,
   Jardim Vitória Régia, São Paulo/SP.
4. Tente calcular o frete sem número: deve pedir o número. Marque **"Sem número"**: o campo fica
   desabilitado e o cálculo segue. Teste também complemento e observações.
5. Frete: sem o token do Melhor Envio deve aparecer **"Frete de teste" R$ 50,00** com o aviso
   "Cotação real indisponível no momento — valor de teste". Com o token configurado, devem aparecer
   opções reais (a mais barata marcada) e o prazo.
6. Troque o CEP ou a quantidade depois de calcular: o frete deve ser recalculado/invalidado e o
   botão de pagamento só volta quando houver frete válido.
7. Vá ao pagamento (com a função `orcamento` publicada): o resumo mostra itens com os preços do catálogo,
   frete, total e o card **Entrega** com endereço, observações e prazo. O aviso "Pagamento de teste"
   aparece e nada é cobrado. Se a função não estiver publicada, aparece "Não foi possível calcular o total
   agora" e o pagamento não abre.
8. Saia da conta: o carrinho do cabeçalho zera e voltar ao carrinho não mostra o endereço/frete
   anteriores.
9. Aviso de cookies: aparece na primeira visita; "Entendi" some com ele e ele não volta ao recarregar;
   "Saiba mais" abre a política de privacidade.
10. Rodapé de todas as páginas: links "Política de privacidade", "Trocas e entregas" e "Aviso de cookies", e o bloco "Dados da loja" (nome,
    CNPJ provisório, endereço, WhatsApp, e-mail). Abra as duas páginas legais e leia.
11. Abra um endereço que não existe (ex.: `.../Prisma_Site/nao-existe`): deve aparecer a tela 404 da
    PRISMA com o visual do site. Teste também `erro.html?codigo=503`.
12. Crie uma conta nova com um e-mail seu: o **e-mail de confirmação** deve chegar com o visual da
    PRISMA e o link deve abrir `email-confirmado.html` (não `localhost`). Teste "Esqueci a senha".
13. **CAPTCHA**: entrar, criar conta e esqueci a senha devem funcionar normalmente (o widget quase
    sempre fica invisível). Se aparecer erro de verificação, olhar as chaves do Turnstile no
    Supabase e na Cloudflare.
14. Exclua a conta de teste pelo menu da conta e confirme que não consegue mais entrar.

### 6.3 Limites do ambiente do Claude (nuvem)

- O sandbox bloqueia hosts por padrão. Foram liberados `viacep.com.br` e `docs.melhorenvio.com.br`;
  o Supabase responde normalmente.
- **GitHub Pages e Cloudflare não abrem a partir da sessão na nuvem**: o site publicado e o CAPTCHA
  real só podem ser testados pelo dono.
- Não há Deno local: o TypeScript das funções só é checado no deploy do Supabase.
- Nenhuma chamada real ao Melhor Envio foi feita (sem token).


## Pagamento real (Mercado Pago) — estado em 2026-12-18

**Feito, no repositório e publicado:** migrações `0009_pedidos` (tabelas `pedidos` e `pedido_eventos`, RLS: a pessoa só lê os próprios pedidos; só o servidor grava) e `0010_pedidos_entrega` (coluna `entrega jsonb not null`, validada por `validarEntrega`) aplicadas e testadas (`supabase/tests/pedidos.sql`); funções `criar-pagamento` (`verify_jwt` ligado) e `webhook-pagamento` (`verify_jwt` desligado, a segurança é a assinatura); páginas `pagamento.html` e `pedido.html`; textos de privacidade e de trocas atualizados. Testes: `tests/pagamento.test.mjs`, `tests/webhook.test.mjs`, `tests/ui.test.js`.

**Verificado no sandbox em 2026-12-17:** pedido com cartão de teste (titular APRO) aprovado; o webhook recebeu o aviso com assinatura válida e o pedido virou `pago` com o valor certo. Uma tentativa recusada antes ficou registrada em `pedido_eventos` sem mudar o pedido (`transaction_attempt_failed` → `waiting_retry`).

**Como funciona:** `criar-pagamento` recalcula carrinho, preço, frete e desconto no servidor, grava o pedido `aguardando` e cria a order (`POST /v1/orders`, `X-Idempotency-Key` = id do pedido, `external_reference` = id do pedido). Pix = 5% sobre os produtos (a API de Orders não tem desconto por método; por isso a escolha é feita no site) e só mostra Pix; cartão = até 6x, juros por conta do cliente. O pedido só vira `pago` no `webhook-pagamento`: confere `x-signature` (HMAC-SHA256 de `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`, aceita ts em s ou ms, janela de 5 min), relê a order na API e exige `processed/accredited`, BRL e valor **igual** ao do banco. Pedido pago nunca volta atrás (só `reembolsado`).

**O que o Mercado Pago aceita (aprendido na prática):**
- Na criação da order, `config.payment_method.installments.interest_free` (range ou list) é recusado com `invalid installment_type`; `installments.available` e `installments_cost` são recusados como propriedades desconhecidas (só aparecem na resposta). Parcelas sem juros, se a loja quiser, só pelo painel do Mercado Pago; aí ajustar o texto do cartão em `pagamento.html`.
- Teste do Checkout Pro: credenciais de teste, comprador **sem login** em janela anônima. Não usar conta compradora de teste nem e-mail dela no `payer`: dá "Uma das partes … é de teste".
- Pix **não pode ser testado** no Checkout Pro (a order é criada, mas o checkout diz "meios de pagamento não disponíveis"). Só em produção, e a conta precisa de chave Pix cadastrada.

**Segredos (Supabase > Edge Functions > Secrets):** `MP_ACCESS_TOKEN` (de TESTE) e `MP_WEBHOOK_SECRET` (criados). `MP_EMAIL_PAGADOR_TESTE` não é mais lido pelo código; pode apagar.

**Em produção desde 2026-12-18:** token de produção, webhook de produção (tópico Order) e `MP_WEBHOOK_SECRET` novo; chave Pix cadastrada; recebimento em 30 dias. Pedidos e eventos de teste apagados do banco antes da virada. Primeira compra real (Pix, R$ 39,96) virou `pago` pelo webhook com assinatura válida (avisos `waiting_transfer` e depois `processed/accredited`); não foi estornada.

**Ainda não verificado em produção:**
1. Cartão (nenhuma compra real de cartão ainda).
2. Estorno: se o aviso real de reembolso marca o pedido como `reembolsado`.
3. **Envio não é automático**: o site só cota o frete (`/api/v2/me/shipment/calculate`); nada compra etiqueta nem chama a transportadora. Hoje o dono cria o envio à mão no Melhor Envio com os dados do pedido pago (`entrega`, `cep`, `itens`, `frete`). Para automatizar depois: quando o webhook marcar `pago`, pôr o envio no carrinho do Melhor Envio (`/api/v2/me/cart`) e, se quiser, comprar a etiqueta. Precisa de token com mais escopos (cart-write, shipping-checkout etc.), saldo na carteira do Melhor Envio e nome completo, CPF e telefone do destinatário (conferir se o site já guarda).
4. Pedido `aguardando` que nunca é pago hoje não expira sozinho no banco (a order expira em 24 h no Mercado Pago, mas nada atualiza a linha); decidir se vale um job de limpeza.

## Melhorias de 2026-12-22 (depois do seguro opcional)

| O quê | Estado | Detalhes |
|---|---|---|
| Pedido "aguardando" expira | **Aplicado** (migração `0012_pedidos_expirar`) | Job `expirar-pedidos` do pg_cron, de hora em hora (minuto 23): `aguardando` com mais de 24 h vira `expirado`. O webhook (v7) ainda aceita **pago** num pedido expirado (dinheiro recebido nunca se perde); recusado/cancelado não. |
| Índice `pedido_eventos_pedido_idx` | **Aplicado** (mesma migração) | Pedido do consultor de desempenho do Supabase (chave estrangeira sem índice). |
| Aviso 409 do servidor | **Publicado** (orcamento e criar-pagamento) | "O frete mudou. Confira as opções e o total." (o site já mostrava esse texto por conta própria). |
| CPF e telefone no pagamento | **Publicado** | Campos em `pagamento.html`, validados no site e em `criar-pagamento` (`cpfValido`, `telefoneValido` em `_shared/pagamento.ts`). Vão só dígitos, gravados dentro de `pedidos.entrega` (`cpf`, `telefone`); não vão ao Mercado Pago. Privacidade atualizada. |
| E-mail de pagamento confirmado | **Publicado e funcionando** (segredos criados) | O webhook manda, depois de responder ao Mercado Pago, um e-mail ao cliente (resumo, sem CPF) e um à loja (com CPF e telefone), pelo Gmail (smtp.gmail.com:465). Segredos: `SMTP_USUARIO` (o Gmail da loja), `SMTP_SENHA` (a mesma senha de app usada no SMTP do Auth) e, opcional, `EMAIL_LOJA`. Sem eles nada é enviado e o log diz "SMTP não configurado". Só a notificação que de fato muda o status manda e-mail (reenvio não duplica). **Testado em produção em 22/12/2026**: compra real no Pix (R$ 39,96, não estornada) virou `pago`, gravou CPF e telefone, e os dois e-mails chegaram. |
| Seguro opcional na página de trocas e entregas | **No site** | Item "Seguro do envio (opcional)" em `trocas-e-entregas.html`; data das páginas legais: 22/12/2026. |
| Conexões com o banco (pool) | Conferido, nada a mudar | O site e as funções só falam com o banco por HTTP (PostgREST/Auth), que já usa um pool próprio; o pooler do Supabase (PgBouncer) está ativo. Nenhum código abre conexão Postgres direta. `max_connections` = 60, 14 em uso na conferência. |
| Guardado para depois | — | Envio automático pelo Melhor Envio; medidas/pesos reais, parcelas sem juros e senhas vazadas (painel). |

## Acompanhamento do pedido e painel da loja (2026-12-23)

| O quê | Detalhes |
|---|---|
| Banco (migração `0013_pedidos_etapas`, **aplicada**) | Colunas `producao_em`, `postado_em`, `transito_em`, `entregue_em` (datas; a etapa atual é a última preenchida) e `rastreio` em `pedidos`. Contas da loja em `private.administradores` (fora da API). Funções `sou_admin`, `admin_pedidos`, `admin_pedido_etapa`: conferem a conta no banco. Teste: `supabase/tests/painel.sql` → `painel: OK`. |
| Confirmação (`pedido.html`) | Destaque "Pagamento confirmado", prazo e botão "Acompanhar pedido". O carrinho só é esvaziado uma vez e na primeira hora após o pagamento (antes, reabrir a página apagava um carrinho novo). |
| Meus pedidos (`pedidos.html`, `js/pedidos.js`) | Lista da conta; com `?pedido=<uuid>` mostra a linha do tempo e o rastreio. Link no menu da conta. |
| Painel (`painel.html`, `js/painel.js`) | Pedidos pagos com nome, endereço, CPF e telefone; etapa e rastreio são marcados à mão. Voltar a etapa limpa as datas seguintes. Quem é da loja vê o link em "Meus pedidos". Dar acesso a outra conta: `insert` em `private.administradores` pelo SQL do Supabase. |
| Não feito | E-mail de "postado", link direto para a transportadora, etapas automáticas pelo Melhor Envio (as colunas já servem). |
