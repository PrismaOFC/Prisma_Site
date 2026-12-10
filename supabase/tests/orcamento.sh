#!/usr/bin/env bash
# Testes da Edge Function "orcamento" PUBLICADA (verify_jwt = true).
# Sem login: tudo que não é preflight deve dar 401 (o gateway barra antes da função).
# Com login: TOKEN=<access_token de um usuário de teste> bash supabase/tests/orcamento.sh
#   (ex.: entre com teste_ok de usuarios_teste.sql; apague os usuários de teste depois).
#   Com TOKEN o script valida 405/413/415/400 e o 409 itens_mudaram (carrinho diferente do enviado).
set -u
URL="https://tulvfysmknfffsivxhty.supabase.co/functions/v1/orcamento"
KEY="sb_publishable_GrsuQ94DMZgfK481xfbOJQ_T4_Omgd-"
RESP=$(mktemp); trap 'rm -f "$RESP" "$RESP.h"' EXIT
falhas=0
AUTH=(); [[ -n "${TOKEN:-}" ]] && AUTH=(-H "Authorization: Bearer $TOKEN")
chama() { curl -s -o "$RESP" -w "%{http_code}" -X POST "$URL" -H "apikey: $KEY" "${AUTH[@]}" -H "Content-Type: ${2:-application/json}" --data "$1"; }
espera() { # nome, corpo, status esperado, texto esperado na resposta [, content-type]
  local s; s=$(chama "$2" "${5:-application/json}")
  if [[ "$s" == "$3" ]] && grep -q -- "$4" "$RESP"; then echo "ok   $1"; else echo "FALHOU $1 (status $s: $(head -c 300 "$RESP"))"; falhas=$((falhas+1)); fi
}
ITENS='[{"id":"vaso-geometrico","quantidade":1}]'
TESTE='{"id":"teste","preco_centavos":5000}'
VALIDO='{"cep":"02859-210","opcao":'"$TESTE"',"itens":'"$ITENS"'}'

s=$(curl -s -D "$RESP.h" -o /dev/null -w "%{http_code}" -X OPTIONS "$URL" -H "Origin: https://prismaofc.github.io" -H "Access-Control-Request-Method: POST")
if [[ "$s" == "204" || "$s" == "200" ]] && grep -qi '^access-control-allow-origin: https://prismaofc.github.io' "$RESP.h"; then echo "ok   CORS preflight → $s"; else echo "FALHOU CORS preflight ($s)"; falhas=$((falhas+1)); fi
s=$(curl -s -D "$RESP.h" -o /dev/null -w "%{http_code}" -X OPTIONS "$URL" -H "Origin: https://malicioso.example" -H "Access-Control-Request-Method: POST")
if ! grep -qi '^access-control-allow-origin: https://malicioso.example' "$RESP.h"; then echo "ok   CORS não libera outra origem"; else echo "FALHOU CORS outra origem"; falhas=$((falhas+1)); fi

if [[ -z "${TOKEN:-}" ]]; then
  s=$(chama "$VALIDO"); [[ "$s" == "401" ]] && echo "ok   sem login → 401" || { echo "FALHOU sem login → 401 ($s: $(cat "$RESP"))"; falhas=$((falhas+1)); }
  s=$(curl -s -o "$RESP" -w "%{http_code}" -X POST "$URL" -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" --data "$VALIDO")
  [[ "$s" == "401" ]] && echo "ok   chave pública como token → 401" || { echo "FALHOU chave pública como token ($s: $(cat "$RESP"))"; falhas=$((falhas+1)); }
  s=$(curl -s -o "$RESP" -w "%{http_code}" -X POST "$URL" -H "apikey: $KEY" -H "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.assinatura-falsa" -H "Content-Type: application/json" --data "$VALIDO")
  [[ "$s" == "401" ]] && echo "ok   JWT forjado → 401" || { echo "FALHOU JWT forjado ($s: $(cat "$RESP"))"; falhas=$((falhas+1)); }
else
  espera "json inválido → 400"          'nao-e-json' 400 '"erro"'
  espera "content-type texto → 415"     "$VALIDO" 415 '"erro"' 'text/plain'
  espera "cep curto → 400"              '{"cep":"0101802","opcao":'"$TESTE"',"itens":'"$ITENS"'}' 400 'CEP inválido'
  espera "sem opção → 400"              '{"cep":"02859210","itens":'"$ITENS"'}' 400 'frete inválida'
  espera "preço da opção em reais → 400" '{"cep":"02859210","opcao":{"id":"teste","preco_centavos":50.5},"itens":'"$ITENS"'}' 400 'frete inválida'
  # seguro: só boolean (o valor, 30% do frete, é calculado no servidor)
  espera "seguro string → 400"          '{"cep":"02859210","opcao":'"$TESTE"',"itens":'"$ITENS"',"seguro":"sim"}' 400 'seguro'
  espera "produto repetido → 400"       '{"cep":"02859210","opcao":'"$TESTE"',"itens":[{"id":"a","quantidade":1},{"id":"a","quantidade":1}]}' 400 'repetido'
  espera "id com aspas → 400"           '{"cep":"02859210","opcao":'"$TESTE"',"itens":[{"id":"a'"'"' OR 1=1","quantidade":1}]}' 400 'Produto inválido'
  grande=$(printf '{"cep":"02859210","opcao":%s,"itens":%s,"x":"%s"}' "$TESTE" "$ITENS" "$(head -c 12000 /dev/zero | tr '\0' a)")
  espera "corpo > 10 KB → 413"          "$grande" 413 '"erro"'
  s=$(curl -s -o "$RESP" -w "%{http_code}" "$URL" -H "apikey: $KEY" "${AUTH[@]}")
  [[ "$s" == "405" ]] && echo "ok   GET → 405" || { echo "FALHOU GET → 405 ($s)"; falhas=$((falhas+1)); }
  # o carrinho do usuário de teste não tem 7 unidades de um produto inexistente
  espera "carrinho diferente → 409"     '{"cep":"02859210","opcao":'"$TESTE"',"itens":[{"id":"nao-existe-xyz","quantidade":7}]}' 409 'itens_mudaram'
fi
echo "falhas: $falhas"; exit $falhas
