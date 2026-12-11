# Mapa do site PRISMA

Gerado à mão a partir dos `<script>` de cada página e das migrations/funções. Atualize se mudar.

## Páginas → scripts (ordem de carga)

Base em todas: `loja.js lgpd.js main.js`.
Com Supabase: `vendor/supabase.js config.js supabase.js toast.js` (+ `auth.js` onde há sessão visível).

| Página | Scripts próprios |
|---|---|
| index | auth, catalogo, carrinho |
| categoria | catalogo, categoria, auth, carrinho |
| produto | auth, catalogo, carrinho, produto |
| carrinho | auth, catalogo, carrinho, **carrinho-pagina** |
| pagamento | auth, catalogo, carrinho, **pagamento** |
| login | captcha, senha, login |
| redefinir-senha | senha, redefinir |
| email-confirmado | catalogo, carrinho, confirmado |
| erro, privacidade, trocas-e-entregas, 404 | só a base |

## Fluxo do pedido

```mermaid
flowchart LR
  P[produto.html] -->|add| C[carrinho.js]
  C -->|RPC carrinho_listar/definir| DB[(Supabase: carrinho, produtos)]
  CP[carrinho-pagina.js] -->|CEP| V[ViaCEP]
  CP -->|POST| F[função frete] -->|cotação| ME[Melhor Envio]
  CP -->|POST + seguro true/false| O[função orcamento]
  O -->|carrinho_orcar| DB
  O -->|recota frete| ME
  O -->|subtotal + frete + seguro 30%| CP
  CP -->|sessionStorage prisma-frete| PG[pagamento.js]
  PG -->|pedido v2 fictício| FIM[confirmação]
```

## Login

```mermaid
flowchart LR
  L[login.js] -->|captcha Turnstile| CAP[captcha.js]
  L -->|RPC disponibilidade p_usuario| DB[(Supabase)]
  L -->|signUp| AU[Supabase Auth]
  L -->|entrar| E[função entrar] --> AU
  A[auth.js] -->|onAuthStateChange| AU
  C[carrinho.js] -->|onAuthStateChange| AU
```

## Supabase

- Migrations: 0001 perfis · 0002 tentativas_login · 0003 correções · 0004 excluir_conta · 0005 carrinho · 0006 carrinho_ordem · 0007 produtos · 0008 disponibilidade_sem_email
- Funções (`supabase/functions`): `entrar` (sem JWT), `frete` (sem JWT), `orcamento` (com JWT); código comum em `_shared/` (cotacao, melhor-envio, orcamento, cors)
- Testes: `tests/ui.test.js` (mocks), `tests/frete.test.mjs`, `tests/e2e.test.js` (real), `supabase/tests/*`
