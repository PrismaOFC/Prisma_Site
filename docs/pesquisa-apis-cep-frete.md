# Pesquisa: API Melhor Envio (cotação de fretes) e ViaCEP

Data da coleta: 2026-12-09. Fontes lidas via curl (.md). Itens não confirmados estão marcados como NÃO CONFIRMADO.

## 1. Cotação por produtos: POST /api/v2/me/shipment/calculate
Fonte: https://docs.melhorenvio.com.br/reference/calculo-de-fretes-por-produtos.md (e https://docs.melhorenvio.com.br/docs/cotacao-de-fretes.md)

Request (exemplo oficial):
```json
{"from":{"postal_code":"96020360"},"to":{"postal_code":"01018020"},
 "products":[{"id":"Produto A","width":11,"height":17,"length":11,"weight":1,"insurance_value":10.1,"quantity":1}],
 "options":{"receipt":false,"own_hand":false},"services":"1,2,18"}
```
- Obrigatórios: `from.postal_code`, `to.postal_code`, `products[]` (cada item exige `id`, `width`, `height`, `length`, `weight`, `insurance_value`, `quantity`).
- Unidades: dimensões em cm (inteiros), peso em kg, `insurance_value` em BRL com 2 casas decimais. O seguro total é `insurance_value x quantity`.
- `options.receipt` (aviso de recebimento) e `options.own_hand` (mão própria) são opcionais.
- `services` é string de IDs separados por vírgula (exemplo "1,2,18"); é opcional na doc, mas não está explícito no schema.
- Alternativa por pacotes: o texto da doc usa `volumes[]` com `width, height, length, weight, insurance`. O bloco OpenAPI usa `volumes` com chaves `heigth` e `lenght` (grafia errada no schema) e, no exemplo "pacote", um objeto `package` (singular). Inconsistente; NÃO CONFIRMADO qual é aceito.

Resposta 200 (array de serviços):
```json
{"id":1,"name":"PAC","price":"37.79","custom_price":"37.79","discount":"2.09","currency":"R$",
 "delivery_time":9,"delivery_range":{"min":8,"max":9},
 "custom_delivery_time":9,"custom_delivery_range":{"min":8,"max":9},
 "packages":[{"price":"37.79","discount":"2.09","format":"box","dimensions":{"height":2,"width":11,"length":16},
   "weight":"0.10","insurance_value":"50.00","products":[{"id":"pequeno","quantity":1}]}],
 "additional_services":{"receipt":true,"own_hand":true,"collect":false},
 "company":{"id":1,"name":"Correios","picture":"..."}}
```
- Preço: `price` e `discount` são strings; `custom_price` é o valor com customização do usuário. A doc manda usar `custom_price` e `custom_delivery_time` (com ranges `custom_delivery_range`).
- Prazo: `delivery_time` (int, dias) e `delivery_range` {min,max}.
- Empresa: `company` {id, name, picture}.
- Erro de validação 422: `{"message":"The given data was invalid.","errors":{"from.postal_code":["O campo from.postal code é obrigatório."],...}}`.
- Serviço/região não atendida: a doc só diz que "a API vai retornar uma mensagem de erro informando qual trecho não é atendido por determinado serviço e transportadora" (https://docs.melhorenvio.com.br/docs/transportadoras-responsaveis-pelos-envios.md). Formato exato NÃO CONFIRMADO.

## 2. Autenticação, token, scopes
- OAuth 2.0 (https://docs.melhorenvio.com.br/docs/autenticacao-1.md; https://docs.melhorenvio.com.br/reference/fluxo-de-autorizacao.md). Não há menção a "personal access token" nas páginas lidas: NÃO CONFIRMADO se existe token pessoal.
- Autorização: redirect do navegador para `{url}/oauth/authorize?client_id=...&redirect_uri=...&response_type=code&state=...&scope=...`; scopes separados por espaço. Scope de cotação: `shipping-calculate` ("Cotação de fretes").
- Depois, POST server-to-server para trocar o `code` por `access_token`.
- Validade: access_token 30 dias; refresh_token 45 dias (docs/permissao-autorizacao.md, reference/faq.md). Erro `Unauthenticated` deve disparar refresh e repetir a requisição.
- `Client invalid` ocorre se o callback do app for diferente do `redirect_uri` (reference/fluxo-de-autorizacao.md).
- Sandbox: a doc diz que o app precisa ser criado no sandbox separadamente (reference/faq.md).

## 3. Headers obrigatórios
Fonte: https://docs.melhorenvio.com.br/reference/faq.md e /reference/introducao-api-melhor-envio.md
- `Authorization: Bearer {token}`
- `User-Agent: Aplicação (email para contato técnico)` — ex.: "Melhor Envio (exemplo@melhorenvio.com.br)" no texto da intro. Obrigatório.
- `Accept: application/json` e `Content-Type: application/json` (exceto rotas OAuth).
- Todas as requisições em HTTPS.

## 4. Hosts
- Produção: https://melhorenvio.com.br
- Sandbox: https://sandbox.melhorenvio.com.br (fonte: intro e OpenAPI). Contas e apps são separados entre os ambientes.
- Sandbox limitado a Correios e Jadlog; saldo fictício de R$ 10.000,00; aprovação de pagamento em 5 min (docs/sandbox.md).

## 5. Rate limit
- "250 requisições por minuto para cada usuário autenticado. Para requisições sem autenticação, o limite é feito por IP." (reference/faq.md)

## 6. Limites de peso e dimensões (por serviço)
Fonte: https://docs.melhorenvio.com.br/reference/listar-servicos.md (campo `restrictions`, exemplo de resposta; valores de sandbox, podem variar). Formato "box":
- PAC (id 1, Correios): peso 0,001–30 kg; largura 11–105; altura 2–105; comprimento 16–105; soma das dimensões máx. 200 cm; seguro 0–3000.
- SEDEX (id 2, Correios): mesmos limites de peso/dimensões; seguro 0–10000.
- .Package (id 3, Jadlog): peso 0,001–120 kg; largura 1–105; altura 1–100; comprimento 1–181; soma máx. 386; seguro 0–29900.
- .Com (id 4, Jadlog): igual ao .Package.
- Mini Envios (id 17, Correios): peso 0–0,3 kg; largura 11–16; altura 1–2; comprimento 16–24; soma máx. 42; seguro 0–100.
- Formatos "letter" (máx. 0,5 kg) e "roll" também aparecem para Correios.
- Limites de Correios min/max para cotação em geral (não por serviço): NÃO CONFIRMADO além da tabela acima.

## 7. ViaCEP
- `curl -s https://viacep.com.br/ws/99999999/json/` -> HTTP 200, corpo `{ "erro": "true" }`. `erro` é STRING "true", não booleano.
- `/ws/123/json/` -> HTTP 400, corpo HTML "ViaCEP 400 ... Http 400 Verifique a URL {Bad Request}" (não JSON).
- `/ws/abcdefgh/json/` -> HTTP 400, mesmo corpo HTML.
- CORS, `curl -i -H "Origin: https://prismaofc.github.io" https://viacep.com.br/ws/02859210/json/`: HTTP 200, `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET`, `Access-Control-Allow-Headers: Content-Type, X-Request-With, X-Requested-By`, `Cache-Control: max-age=3600`. Corpo começa com `"cep": "02859-210"`.

## Não confirmado
- Formato exato do erro de trecho não atendido na cotação.
- Se existe token pessoal além do OAuth.
- Limites gerais de peso/medida fora da tabela por serviço (sandbox).
- Qual campo de pacote é aceito (`volumes` vs `package`, e grafia `heigth`/`lenght`).
