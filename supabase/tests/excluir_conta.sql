-- Testes da exclusão de conta (rodar inteiro; tudo é desfeito no fim).
begin;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values
 ('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-000000000000','authenticated','authenticated','apagar@teste.com','x',now(),'{"nome":"Vai Sair","usuario":"vai_sair"}',now(),now()),
 ('00000000-0000-0000-0000-00000000bb02','00000000-0000-0000-0000-000000000000','authenticated','authenticated','fica@teste.com','x',now(),'{"nome":"Fica Aqui","usuario":"fica_aqui"}',now(),now());
insert into public.tentativas_login (identificador) values ('apagar@teste.com'), ('fica@teste.com');

-- anon não pode excluir ninguém
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$ begin
  begin perform public.excluir_minha_conta(); raise exception 'FALHOU: anon excluiu';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- usuário A exclui a PRÓPRIA conta
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000aa01"}',true);
select public.excluir_minha_conta();
reset role;

do $$ declare r record; begin
  if exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000aa01') then raise exception 'FALHOU: conta ficou'; end if;
  if exists (select 1 from public.perfis where usuario = 'vai_sair') then raise exception 'FALHOU: perfil ficou'; end if;
  if exists (select 1 from public.tentativas_login where identificador = 'apagar@teste.com') then raise exception 'FALHOU: tentativas ficaram'; end if;
  -- a outra conta continua intacta
  if not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000bb02') then raise exception 'FALHOU: apagou outra conta'; end if;
  if not exists (select 1 from public.perfis where usuario = 'fica_aqui') then raise exception 'FALHOU: apagou outro perfil'; end if;
  if not exists (select 1 from public.tentativas_login where identificador = 'fica@teste.com') then raise exception 'FALHOU: apagou tentativas de outro'; end if;
  -- e-mail e usuário ficam livres de novo
  select * into r from public.disponibilidade('vai_sair', 'apagar@teste.com');
  if not (r.usuario_livre and r.email_livre) then raise exception 'FALHOU: nao liberou usuario/email'; end if;
end $$;

-- recriar conta com o mesmo e-mail e usuário funciona
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-00000000cc03','00000000-0000-0000-0000-000000000000','authenticated','authenticated','apagar@teste.com','x','{"nome":"Voltou","usuario":"vai_sair"}',now(),now());

-- sem SQL dinâmico
do $$ declare n int; begin
  select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
   where s.nspname in ('public','private') and p.prosrc ~* '\mexecute\M';
  if n <> 0 then raise exception 'FALHOU: EXECUTE dinamico'; end if;
end $$;

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
