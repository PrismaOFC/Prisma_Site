#!/usr/bin/env bash
# Ataques diretos à API pública do Supabase com a chave pública (o que qualquer visitante tem).
set -u
U="https://tulvfysmknfffsivxhty.supabase.co"; K="sb_publishable_GrsuQ94DMZgfK481xfbOJQ_T4_Omgd-"
falhas=0
req() { curl -s -o /tmp/api_resp -w "%{http_code}" "$@" -H "apikey: $K" -H "Content-Type: application/json"; }
nega() { # nome, status recebido — tem que ser 401/403/404/406 (negado)
  if [[ "$2" =~ ^(401|403|404|406)$ ]]; then echo "ok   $1 ($2)"; else echo "FALHOU $1 ($2: $(head -c 200 /tmp/api_resp))"; falhas=$((falhas+1)); fi; }
nega "ler tabela perfis"             "$(req "$U/rest/v1/perfis?select=*")"
nega "ler tentativas_login"          "$(req "$U/rest/v1/tentativas_login?select=*")"
nega "inserir em perfis"             "$(req -X POST "$U/rest/v1/perfis" --data '{"usuario":"hack","nome_cifrado":"\\x00"}')"
nega "apagar perfis"                 "$(req -X DELETE "$U/rest/v1/perfis?usuario=neq.x")"
nega "rpc srv_email_do_usuario"      "$(req -X POST "$U/rest/v1/rpc/srv_email_do_usuario" --data '{"p_usuario":"teste_ok"}')"
nega "rpc srv_limpar_falhas"         "$(req -X POST "$U/rest/v1/rpc/srv_limpar_falhas" --data '{"p":"x"}')"
nega "rpc meu_perfil sem login"      "$(req -X POST "$U/rest/v1/rpc/meu_perfil" --data '{}')"
nega "ler tabela produtos"           "$(req "$U/rest/v1/produtos?select=*")"
nega "mudar preço em produtos"      "$(req -X PATCH "$U/rest/v1/produtos?id=eq.vaso-geometrico" --data '{"preco_centavos":1}')"
nega "rpc carrinho_orcar sem login" "$(req -X POST "$U/rest/v1/rpc/carrinho_orcar" --data '{}')"
nega "rpc private.chave (schema)"    "$(req -X POST "$U/rest/v1/rpc/chave" -H "Content-Profile: private" --data '{}')"
# injection pela API: só pode responder booleanos, sem erro de SQL
for carga in "' OR 1=1 --" "teste_ok' --" "x'); DROP TABLE perfis; --" "%"; do
  body=$(python3 -c 'import json,sys;print(json.dumps({"p_usuario":sys.argv[1],"p_email":sys.argv[1]}))' "$carga")
  s=$(req -X POST "$U/rest/v1/rpc/disponibilidade" --data "$body")
  if [[ "$s" == "200" ]] && grep -q '"usuario_livre":true,"email_livre":true' /tmp/api_resp; then echo "ok   injection disponibilidade: $carga"; else echo "FALHOU injection: $carga ($s $(cat /tmp/api_resp))"; falhas=$((falhas+1)); fi
done
s=$(req -X POST "$U/rest/v1/rpc/disponibilidade" --data '{"p_usuario":"TESTE_OK","p_email":"x@y.com"}')
grep -q '"usuario_livre":false' /tmp/api_resp && echo "ok   disponibilidade acha usuário existente" || { echo "FALHOU disponibilidade ($s $(cat /tmp/api_resp))"; falhas=$((falhas+1)); }
echo "falhas: $falhas"; exit $falhas
