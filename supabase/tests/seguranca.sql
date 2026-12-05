-- Testes de segurança do banco (rodar inteiro; tudo é desfeito no final).
-- Cada falha dispara uma exceção com a mensagem "FALHOU: ...".
begin;

-- Usuários de teste (o gatilho cria os perfis)
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values
 ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ana@teste.com','x','{"nome":"Ana Teste","usuario":" Ana.Silva "}',now(),now()),
 ('00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','beto@teste.com','x','{"nome":"Beto Teste","usuario":"beto_1"}',now(),now());

do $$
declare n int; r record; ok boolean; carga text;
  cargas text[] := array[
    $c$' OR 1=1 --$c$, $c$'; DROP TABLE public.perfis; --$c$, $c$admin'--$c$,
    $c$%' OR '%'='$c$, $c$ana.silva' UNION SELECT email FROM auth.users --$c$,
    $c$\x00$c$, 'ä̸́', $c$" OR ""="$c$, $c$1); DELETE FROM public.perfis; --$c$];
  total_antes int;
begin
  -- usuário normalizado (trim + minúsculas)
  select count(*) into n from public.perfis where usuario = 'ana.silva';
  if n <> 1 then raise exception 'FALHOU: usuario_normalizado'; end if;

  -- nome não fica legível no banco
  select count(*) into n from public.perfis
   where position(convert_to('Ana Teste','UTF8') in nome_cifrado) > 0;
  if n <> 0 then raise exception 'FALHOU: nome em texto puro'; end if;
  if private.decifrar((select nome_cifrado from public.perfis where usuario='ana.silva')) <> 'Ana Teste'
    then raise exception 'FALHOU: decifrar'; end if;

  -- usuário repetido (maiúsculas diferentes) é recusado
  begin
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','outra@teste.com','x','{"nome":"X","usuario":"ANA.SILVA"}',now(),now());
    raise exception 'FALHOU: usuario repetido aceito';
  exception when unique_violation then null; end;

  -- e-mail repetido é recusado
  begin
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-0000000000d4','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ana@teste.com','x','{"nome":"X","usuario":"novo_user"}',now(),now());
    raise exception 'FALHOU: email repetido aceito';
  exception when unique_violation then null; end;

  -- usuário inválido é recusado
  begin
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-0000000000e5','00000000-0000-0000-0000-000000000000','authenticated','authenticated','inv@teste.com','x','{"nome":"X","usuario":"a b"}',now(),now());
    raise exception 'FALHOU: usuario invalido aceito';
  exception when check_violation or raise_exception then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;

  -- disponibilidade ignora maiúsculas
  select * into r from public.disponibilidade('ANA.Silva','ANA@Teste.com');
  if r.usuario_livre or r.email_livre then raise exception 'FALHOU: disponibilidade'; end if;
  select * into r from public.disponibilidade('livre_123','livre@teste.com');
  if not (r.usuario_livre and r.email_livre) then raise exception 'FALHOU: disponibilidade livre'; end if;

  -- SQL injection: nada vaza, nada muda, sem erro de sintaxe
  select count(*) into total_antes from public.perfis;
  foreach carga in array cargas loop
    select * into r from public.disponibilidade(carga, carga);
    if not (r.usuario_livre and r.email_livre) then raise exception 'FALHOU: injection disponibilidade %', carga; end if;
    if private.email_do_usuario(carga) is not null then raise exception 'FALHOU: injection email_do_usuario %', carga; end if;
    perform private.registrar_falha(carga);
    perform private.bloqueado(carga);
    begin
      insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
      values (gen_random_uuid(),'00000000-0000-0000-0000-000000000000','authenticated','authenticated',md5(carga)||'@inj.com','x',
              jsonb_build_object('nome',carga,'usuario',carga),now(),now());
      raise exception 'FALHOU: injection aceita como usuario %', carga;
    exception when check_violation or raise_exception then
      if sqlerrm like 'FALHOU%' then raise; end if;
    end;
  end loop;
  select count(*) into n from public.perfis;
  if n <> total_antes then raise exception 'FALHOU: perfis alterados por injection'; end if;
  if to_regclass('public.perfis') is null then raise exception 'FALHOU: tabela apagada'; end if;

  -- nenhuma função do projeto usa SQL dinâmico
  select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
   where s.nspname in ('public','private') and p.prosrc ~* '\mexecute\M';
  if n <> 0 then raise exception 'FALHOU: funcao com EXECUTE dinamico'; end if;

  -- limite de tentativas: 5 falhas bloqueiam
  for i in 1..5 loop perform private.registrar_falha('beto_1'); end loop;
  if not private.bloqueado('beto_1') then raise exception 'FALHOU: bloqueio'; end if;
  perform private.limpar_falhas('beto_1');
  if private.bloqueado('beto_1') then raise exception 'FALHOU: limpar_falhas'; end if;
end $$;

-- ===== Papel anon =====
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$ declare n int; begin
  begin perform * from public.perfis; raise exception 'FALHOU: anon le perfis';
  exception when insufficient_privilege then null; end;
  begin perform * from public.tentativas_login; raise exception 'FALHOU: anon le tentativas';
  exception when insufficient_privilege then null; end;
  begin perform * from public.meu_perfil(); raise exception 'FALHOU: anon executa meu_perfil';
  exception when insufficient_privilege then null; end;
  begin perform private.email_do_usuario('ana.silva'); raise exception 'FALHOU: anon acessa private';
  exception when insufficient_privilege then null; end;
  begin perform public.srv_email_do_usuario('ana.silva'); raise exception 'FALHOU: anon acessa srv_';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ===== Usuário A autenticado =====
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000a1"}',true);
do $$ declare r record; n int; begin
  select count(*) into n from public.meu_perfil();
  if n <> 1 then raise exception 'FALHOU: meu_perfil count'; end if;
  select * into r from public.meu_perfil();
  if r.usuario <> 'ana.silva' or r.nome <> 'Ana Teste' then raise exception 'FALHOU: meu_perfil dados'; end if;
  begin perform * from public.perfis; raise exception 'FALHOU: A le tabela perfis';
  exception when insufficient_privilege then null; end;
  begin update public.perfis set usuario='hack' where usuario='beto_1'; raise exception 'FALHOU: A altera B';
  exception when insufficient_privilege then null; end;
  begin delete from public.perfis; raise exception 'FALHOU: A apaga perfis';
  exception when insufficient_privilege then null; end;
  begin perform public.srv_email_do_usuario('beto_1'); raise exception 'FALHOU: A acessa srv_';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
