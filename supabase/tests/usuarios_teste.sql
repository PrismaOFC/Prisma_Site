-- Cria usuários de teste para entrar.sh (senha: Senha!123). Limpeza no fim do arquivo.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
  v.email, extensions.crypt('Senha!123', extensions.gen_salt('bf')), v.conf,
  '{"provider":"email","providers":["email"]}', jsonb_build_object('nome', v.nome, 'usuario', v.usuario),
  now(), now(), '', '', '', ''
from (values ('teste_ok@prisma.test','Teste Ok','teste_ok', now()),
             ('teste_pendente@prisma.test','Teste Pendente','teste_pendente', null::timestamptz),
             ('teste_bloq@prisma.test','Teste Bloq','teste_bloq', now()),
             ('teste_mix@prisma.test','Teste Mix','teste_mix', now())) v(email,nome,usuario,conf);
insert into auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
select gen_random_uuid(), u.id, u.id::text, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now()
from auth.users u where u.email like '%@prisma.test';

-- LIMPEZA OBRIGATÓRIA (rodar logo depois dos testes — a senha acima é pública):
-- delete from auth.users where email like '%@prisma.test';
-- delete from public.tentativas_login where identificador like 'teste_%' or identificador like '%prisma.test';
