#!/usr/bin/env bash
# Testes da Edge Function "entrar". Pré-requisito: usuários de teste criados
# com supabase/tests/usuarios_teste.sql (e removidos depois com o bloco de limpeza).
set -u
URL="https://tulvfysmknfffsivxhty.supabase.co/functions/v1/entrar"
KEY="sb_publishable_GrsuQ94DMZgfK481xfbOJQ_T4_Omgd-"
falhas=0
chama() { curl -s -o /tmp/entrar_resp -w "%{http_code}" -X POST "$URL" -H "apikey: $KEY" -H "Content-Type: application/json" --data "$1"; }
espera() { # nome, json, status esperado, texto esperado na resposta
  local s; s=$(chama "$2")
  if [[ "$s" == "$3" ]] && grep -q -- "$4" /tmp/entrar_resp; then echo "ok   $1"; else echo "FALHOU $1 (status $s: $(cat /tmp/entrar_resp))"; falhas=$((falhas+1)); fi
}
G='Usuário/e-mail ou senha incorretos.'
espera "inexistente → 401"       '{"identificador":"ninguem_aqui","senha":"Senha!123"}' 401 "$G"
espera "senha errada → 401"      '{"identificador":"teste_ok","senha":"errada123"}' 401 "$G"
espera "injection → 401"         '{"identificador":"'"'"' OR 1=1 --","senha":"'"'"' OR '"'"'1'"'"'='"'"'1"}' 401 "$G"
espera "injection email → 401"   '{"identificador":"x'"'"'--@a.com","senha":"a"}' 401 "$G"
espera "json inválido → 400"     'nao-e-json' 400 "erro"
espera "não confirmado → 403"    '{"identificador":"teste_pendente","senha":"Senha!123"}' 403 "Confirme seu e-mail"
espera "usuário (maiúsc.) → 200" '{"identificador":" Teste_OK ","senha":"Senha!123"}' 200 "access_token"
espera "e-mail → 200"            '{"identificador":"teste_ok@prisma.test","senha":"Senha!123"}' 200 "access_token"
for i in 1 2 3 4 5; do chama '{"identificador":"teste_bloq","senha":"errada"}' >/dev/null; done
espera "6ª tentativa → 429"      '{"identificador":"teste_bloq","senha":"Senha!123"}' 429 "Muitas tentativas"
# usuário e e-mail da mesma conta dividem o contador (3 + 2 falhas → 6ª bloqueia)
for i in 1 2 3; do chama '{"identificador":"teste_mix","senha":"errada"}' >/dev/null; done
for i in 1 2; do chama '{"identificador":"teste_mix@prisma.test","senha":"errada"}' >/dev/null; done
espera "contador compartilhado → 429" '{"identificador":"TESTE_MIX@prisma.test","senha":"Senha!123"}' 429 "Muitas tentativas"
# tentativas em paralelo não furam o limite
for i in $(seq 1 8); do curl -s -o /dev/null -X POST "$URL" -H "apikey: $KEY" -H "Content-Type: application/json" --data '{"identificador":"teste_ok@prisma.test","senha":"errada"}' & done; wait
espera "paralelo respeita limite → 429" '{"identificador":"teste_ok","senha":"Senha!123"}' 429 "Muitas tentativas"
s=$(curl -s -o /dev/null -w "%{http_code}" -X OPTIONS "$URL" -H "Origin: https://prismaofc.github.io" -H "Access-Control-Request-Method: POST")
[[ "$s" == "200" || "$s" == "204" ]] && echo "ok   CORS preflight" || { echo "FALHOU CORS preflight ($s)"; falhas=$((falhas+1)); }
echo "falhas: $falhas"; exit $falhas
