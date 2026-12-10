# Função `frete` — como ativar a cotação real (Melhor Envio)

Enquanto o token não estiver configurado, a função responde `503 {"erro":"frete_teste"}`
e o site usa o frete de teste (R$ 50,00, "valor de teste"). Nada é cobrado nem enviado ao Melhor Envio.

## 1. Criar o aplicativo e o token no Melhor Envio
1. Entre na sua conta do Melhor Envio (produção: melhorenvio.com.br). **Sandbox é outra conta e outro
   aplicativo** (sandbox.melhorenvio.com.br, só Correios/Jadlog, valores fictícios) — para testar, crie
   tudo lá também.
2. Na área de aplicativos/integrações da conta (o nome exato do menu não foi conferido), crie um aplicativo (OAuth 2.0) e autorize-o com o escopo
   **`shipping-calculate`** (Cotação de fretes).
3. Faça o fluxo de autorização e guarde o **access_token** gerado.

## 2. Colocar os segredos no Supabase
Painel do Supabase → *Edge Functions* → *Secrets* (Manage secrets) → adicionar:

| Nome | Valor |
|---|---|
| `MELHOR_ENVIO_TOKEN` | o access_token (sem a palavra "Bearer") |
| `MELHOR_ENVIO_CONTATO` | o e-mail de contato técnico que vai no `User-Agent` (o Melhor Envio exige). Você escolhe qual. |
| `MELHOR_ENVIO_SANDBOX` | opcional: `1` para usar o sandbox. Sem ele (ou outro valor), usa produção. |

Não é preciso publicar a função de novo: ela lê os segredos a cada chamada.
O e-mail e o token **nunca** devem ser escritos nos arquivos do site.

## 3. Conferir
`bash supabase/tests/frete.sh` — sem token espera 503; com token rode `COM_TOKEN=1 bash supabase/tests/frete.sh`
(espera 200 com opções, ou 502 se não houver opção para o CEP).
Erros do Melhor Envio aparecem em *Edge Functions → frete → Logs* (sem o token e sem a resposta crua).

## Atenção
- **O token vence**: o access_token do OAuth dura **30 dias** (o refresh_token, 45). A renovação
  automática ainda **não** foi feita: antes de vencer, gere um novo e troque o segredo
  `MELHOR_ENVIO_TOKEN`. Token vencido → o Melhor Envio recusa, a função responde `503 {"erro":"frete_indisponivel"}` e o site mostra "Cotação de frete indisponível" (não o frete de teste, que a `orcamento` recusaria com o token ativo).
- **Seguro é opcional** (caixa "Adicionar seguro ao envio" no carrinho, desmarcada por padrão). O site manda só
  `"seguro": true|false` (ausente = `false`; outro tipo → 400). Sem seguro, `insurance_value` = 0. Com seguro, a função lê
  os preços em `public.produtos` com a service role (`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`, que o Supabase já
  injeta nas Edge Functions; nenhum segredo novo) e usa como `insurance_value` o preço unitário em reais de cada produto
  — o valor declarado é a soma dos produtos. Produto que não está na tabela ou falha ao ler o banco → `503 {"erro":"frete_indisponivel"}`
  (nunca usa um valor vindo do navegador). Na `orcamento` os preços vêm de `carrinho_orcar` (mesmo valor).
  Com seguro o preço do frete muda: o site exige um novo cálculo quando a caixa muda (no frete de teste o valor não muda).
- **Medidas e pesos são provisórios**: todo produto conta como caixa 15×10×16 cm (largura×altura×comprimento; o mínimo dos Correios é 11×2×16), 0,3 kg.
  Para trocar, edite o topo de `supabase/functions/_shared/cotacao.ts` (`MEDIDAS_PADRAO` para todos,
  `MEDIDAS_POR_ID` para um produto específico) e publique de novo as funções `frete` **e** `orcamento`
  (as duas usam as mesmas medidas; se ficarem diferentes, o orçamento acusa frete alterado). As medidas em cm são arredondadas para cima (ex.: 12,3 → 13).
- Origem do frete: CEP 02859-210 (`ORIGEM_CEP` em `_shared/cotacao.ts`).
- A função `orcamento` usa os mesmos segredos: com token ela recota no Melhor Envio ao ir para o pagamento
  e recusa o frete de teste; sem token só aceita o frete de teste.
- Pendência: limite de requisições por IP (hoje a função só limita o tamanho da entrada).
