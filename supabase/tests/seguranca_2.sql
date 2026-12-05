-- Testes das correções da revisão final (rodar inteiro; tudo é desfeito no fim).
begin;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values
 ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','velho_pendente@teste.com','x',null,'{"nome":"Velho","usuario":"velho_pendente"}',now()-interval '3 days',now()),
 ('00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','novo_pendente@teste.com','x',null,'{"nome":"Novo","usuario":"novo_pendente"}',now()-interval '1 hour',now()),
 ('00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','velho_ok@teste.com','x',now(),'{"nome":"Ok","usuario":"velho_ok"}',now()-interval '3 days',now());
do $$ declare r record; n int; i int; ids bigint[] := '{}'; begin
  -- reservar: 5 tentativas passam, a 6ª é bloqueada
  for i in 1..5 loop
    select * into r from private.reservar_tentativa('chave@x.com');
    if r.bloqueado then raise exception 'FALHOU: bloqueou cedo (%)', i; end if;
    ids := ids || r.tentativa;
  end loop;
  select * into r from private.reservar_tentativa('CHAVE@x.com ');
  if not r.bloqueado then raise exception 'FALHOU: 6a tentativa nao bloqueada'; end if;
  -- desfazer remove só a tentativa indicada
  perform private.desfazer_tentativa(ids[1]);
  select count(*) into n from public.tentativas_login where identificador = 'chave@x.com';
  if n <> 4 then raise exception 'FALHOU: desfazer (%)', n; end if;
  -- limpeza de contas não confirmadas antigas (> 48h)
  perform private.limpar_nao_confirmados();
  if exists (select 1 from auth.users where email = 'velho_pendente@teste.com') then raise exception 'FALHOU: pendente antigo ficou'; end if;
  if not exists (select 1 from auth.users where email = 'novo_pendente@teste.com') then raise exception 'FALHOU: pendente novo apagado'; end if;
  if not exists (select 1 from auth.users where email = 'velho_ok@teste.com') then raise exception 'FALHOU: confirmado apagado'; end if;
  if exists (select 1 from public.perfis where usuario = 'velho_pendente') then raise exception 'FALHOU: perfil do pendente ficou'; end if;
  -- agendamento existe
  if not exists (select 1 from cron.job where jobname = 'limpar-nao-confirmados') then raise exception 'FALHOU: agendamento'; end if;
  -- sem SQL dinâmico
  select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
   where s.nspname in ('public','private') and p.prosrc ~* '\mexecute\M';
  if n <> 0 then raise exception 'FALHOU: EXECUTE dinamico'; end if;
end $$;
set local role anon;
do $$ begin
  begin perform public.srv_reservar_tentativa('x'); raise exception 'FALHOU: anon reserva';
  exception when insufficient_privilege then null; end;
  begin perform public.srv_desfazer_tentativa(1); raise exception 'FALHOU: anon desfaz';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
