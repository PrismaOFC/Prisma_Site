#!/usr/bin/env bash
# Testes da Edge Function "frete" (validação, método, CORS e "sem token").
# Enquanto o dono não configurar MELHOR_ENVIO_TOKEN, a entrada válida deve dar 503.
# Depois de configurado, rode com COM_TOKEN=1 para esperar 200/502 em vez de 503.
set -u
URL="https://tulvfysmknfffsivxhty.supabase.co/functions/v1/frete"
KEY="sb_publishable_GrsuQ94DMZgfK481xfbOJQ_T4_Omgd-"
RESP=$(mktemp); trap 'rm -f "$RESP"' EXIT
falhas=0
chama() { curl -s -o "$RESP" -w "%{http_code}" -X POST "$URL" -H "apikey: $KEY" -H "Content-Type: ${2:-application/json}" --data "$1"; }
espera() { # nome, corpo, status esperado, texto esperado na resposta [, content-type]
  local s; s=$(chama "$2" "${5:-application/json}")
  if [[ "$s" == "$3" ]] && grep -q -- "$4" "$RESP"; then echo "ok   $1"; else echo "FALHOU $1 (status $s: $(cat "$RESP"))"; falhas=$((falhas+1)); fi
}
OK_ITENS='[{"id":"camiseta-prisma","quantidade":2}]'
espera "json inválido → 400"         'nao-e-json' 400 '"erro"'
espera "content-type texto → 415"    '{"cep":"01018020","itens":'"$OK_ITENS"'}' 415 '"erro"' 'text/plain'
espera "cep curto → 400"             '{"cep":"0101802","itens":'"$OK_ITENS"'}' 400 'CEP inválido'
espera "cep com letras → 400"        '{"cep":"0101802a","itens":'"$OK_ITENS"'}' 400 'CEP inválido'
espera "cep número → 400"            '{"cep":1018020,"itens":'"$OK_ITENS"'}' 400 'CEP inválido'
espera "itens vazio → 400"           '{"cep":"01018020","itens":[]}' 400 '"erro"'
espera "sem itens → 400"             '{"cep":"01018020"}' 400 '"erro"'
espera "quantidade 11 → 400"         '{"cep":"01018020","itens":[{"id":"a","quantidade":11}]}' 400 'Quantidade inválida'
espera "quantidade string → 400"     '{"cep":"01018020","itens":[{"id":"a","quantidade":"2"}]}' 400 'Quantidade inválida'
espera "id com aspas → 400"          '{"cep":"01018020","itens":[{"id":"a'"'"' OR 1=1","quantidade":1}]}' 400 'Produto inválido'
grande=$(printf '{"cep":"01018020","itens":%s,"x":"%s"}' "$OK_ITENS" "$(head -c 12000 /dev/zero | tr '\0' a)")
espera "corpo > 10 KB → 413"         "$grande" 413 '"erro"'
s=$(curl -s -o "$RESP" -w "%{http_code}" "$URL" -H "apikey: $KEY")
[[ "$s" == "405" ]] && echo "ok   GET → 405" || { echo "FALHOU GET → 405 ($s)"; falhas=$((falhas+1)); }
s=$(curl -s -D "$RESP.h" -o /dev/null -w "%{http_code}" -X OPTIONS "$URL" -H "Origin: https://prismaofc.github.io" -H "Access-Control-Request-Method: POST")
if [[ "$s" == "204" ]] && grep -qi '^access-control-allow-origin: https://prismaofc.github.io' "$RESP.h"; then echo "ok   CORS preflight → 204"; else echo "FALHOU CORS preflight ($s)"; falhas=$((falhas+1)); fi
s=$(curl -s -D "$RESP.h" -o /dev/null -w "%{http_code}" -X OPTIONS "$URL" -H "Origin: https://malicioso.example" -H "Access-Control-Request-Method: POST")
if ! grep -qi '^access-control-allow-origin: https://malicioso.example' "$RESP.h"; then echo "ok   CORS não libera outra origem"; else echo "FALHOU CORS outra origem"; falhas=$((falhas+1)); fi
rm -f "$RESP.h"
# Seguro (só depois de publicar a versão com seguro opcional): o navegador manda só seguro:true|false;
# o valor declarado sai de public.produtos. Tipo errado → 400; produto que não está no banco → 503 (nunca usa valor do navegador).
espera "seguro string → 400"         '{"cep":"01018020","itens":'"$OK_ITENS"',"seguro":"sim"}' 400 'seguro'
espera "seguro null → 400"           '{"cep":"01018020","itens":'"$OK_ITENS"',"seguro":null}' 400 'seguro'
espera "seguro c/ produto fora do banco → 503" '{"cep":"01018020","itens":[{"id":"nao-existe-xyz","quantidade":1}],"seguro":true}' 503 'frete_indisponivel'
VALIDO='{"cep":"01018-020","itens":'"$OK_ITENS"'}'
if [[ "${COM_TOKEN:-0}" == "1" ]]; then
  s=$(chama "$VALIDO"); [[ "$s" == "200" || "$s" == "502" ]] && echo "ok   válido com token → $s ($(cat "$RESP"))" || { echo "FALHOU válido com token ($s: $(cat "$RESP"))"; falhas=$((falhas+1)); }
else
  espera "válido sem token → 503"    "$VALIDO" 503 'frete_teste'
  espera "seguro c/ produto do banco sem token → 503" '{"cep":"01018020","itens":[{"id":"vaso-geometrico","quantidade":2}],"seguro":true}' 503 'frete_teste'
fi
echo "falhas: $falhas"; exit $falhas
