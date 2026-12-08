-- Testes do carrinho (rodar inteiro; tudo é desfeito no fim e os usuários de teste são apagados).
begin;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values
 ('00000000-0000-0000-0000-0000000ca001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','carrinho_a@prisma.test','x',now(),'{"nome":"Carrinho A","usuario":"carrinho_a"}',now(),now()),
 ('00000000-0000-0000-0000-0000000cb002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','carrinho_b@prisma.test','x',now(),'{"nome":"Carrinho B","usuario":"carrinho_b"}',now(),now());

-- anon não executa nenhuma função nem lê a tabela
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$ begin
  begin perform public.carrinho_listar(); raise exception 'FALHOU: anon listou';
  exception when insufficient_privilege then null; end;
  begin perform public.carrinho_definir('a', 1); raise exception 'FALHOU: anon definiu';
  exception when insufficient_privilege then null; end;
  begin perform public.carrinho_somar('[{"produto":"a","quantidade":1}]'); raise exception 'FALHOU: anon somou';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.carrinho_itens; raise exception 'FALHOU: anon leu a tabela';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- usuário A
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000ca001"}',true);
do $$ declare n int; q int; s text; begin
  perform public.carrinho_definir('a', 3);
  perform public.carrinho_definir('b', 2);
  select count(*) into n from public.carrinho_listar();
  if n <> 2 then raise exception 'FALHOU: A deveria ter 2 itens, tem %', n; end if;

  -- tabela não é acessível direto, nem para quem está logado
  begin perform 1 from public.carrinho_itens; raise exception 'FALHOU: authenticated leu a tabela';
  exception when insufficient_privilege then null; end;
  begin insert into public.carrinho_itens (usuario, produto, quantidade) values (auth.uid(), 'z', 1);
    raise exception 'FALHOU: authenticated inseriu na tabela';
  exception when insufficient_privilege then null; end;

  -- entradas inválidas em definir → 22023
  begin perform public.carrinho_definir('a', 11); raise exception 'FALHOU: aceitou 11';
  exception when invalid_parameter_value then null; end;
  begin perform public.carrinho_definir('a', -1); raise exception 'FALHOU: aceitou -1';
  exception when invalid_parameter_value then null; end;
  begin perform public.carrinho_definir('a', null); raise exception 'FALHOU: aceitou quantidade nula';
  exception when invalid_parameter_value then null; end;
  begin perform public.carrinho_definir('''; drop table x;--', 1); raise exception 'FALHOU: aceitou slug malicioso';
  exception when invalid_parameter_value then null; end;
  begin perform public.carrinho_definir('Maiuscula', 1); raise exception 'FALHOU: aceitou slug com maiúscula';
  exception when invalid_parameter_value then null; end;
  begin perform public.carrinho_definir(repeat('a', 61), 1); raise exception 'FALHOU: aceitou slug de 61';
  exception when invalid_parameter_value then null; end;
  begin perform public.carrinho_definir(null, 1); raise exception 'FALHOU: aceitou slug nulo';
  exception when invalid_parameter_value then null; end;
  select l.quantidade into q from public.carrinho_listar() l where l.produto = 'a';
  if q <> 3 then raise exception 'FALHOU: entrada inválida mudou a quantidade (%)', q; end if;

  -- definir troca a quantidade (upsert)
  perform public.carrinho_definir('b', 5);
  select l.quantidade into q from public.carrinho_listar() l where l.produto = 'b';
  if q <> 5 then raise exception 'FALHOU: upsert não trocou (%)', q; end if;

  -- somar: 9 sobre 3 dá 10 (teto)
  perform public.carrinho_somar('[{"produto":"a","quantidade":9}]');
  select l.quantidade into q from public.carrinho_listar() l where l.produto = 'a';
  if q <> 10 then raise exception 'FALHOU: somar deveria dar 10, deu %', q; end if;

  -- somar: soma com o existente e cria novo
  perform public.carrinho_somar('[{"produto":"b","quantidade":2},{"produto":"c","quantidade":4}]');
  select l.quantidade into q from public.carrinho_listar() l where l.produto = 'b';
  if q <> 7 then raise exception 'FALHOU: somar b deveria dar 7, deu %', q; end if;
  select l.quantidade into q from public.carrinho_listar() l where l.produto = 'c';
  if q <> 4 then raise exception 'FALHOU: somar c deveria dar 4, deu %', q; end if;

  -- somar ignora entradas inválidas sem falhar o resto
  perform public.carrinho_somar('[{"produto":"X!","quantidade":1},{"produto":"d"},{"produto":"e","quantidade":"2"},
    {"produto":"f","quantidade":1.5},{"produto":"g","quantidade":0},{"produto":"h","quantidade":-3},
    5, null, "texto", [1], {"produto":1,"quantidade":1}, {"produto":"''; drop table x;--","quantidade":1},
    {"produto":"i","quantidade":1e400}, {"produto":"j","quantidade":2}]');
  select count(*) into n from public.carrinho_listar() l where l.produto in ('d','e','f','g','h');
  if n <> 0 then raise exception 'FALHOU: somar gravou entrada inválida'; end if;
  select l.quantidade into q from public.carrinho_listar() l where l.produto = 'i';
  if q is distinct from 10 then raise exception 'FALHOU: número enorme deveria virar 10 (%)', q; end if;
  select l.quantidade into q from public.carrinho_listar() l where l.produto = 'j';
  if q is distinct from 2 then raise exception 'FALHOU: somar perdeu a entrada válida (%)', q; end if;

  -- somar: quantidade acima de 10 numa entrada vira 10
  perform public.carrinho_somar('[{"produto":"k","quantidade":25}]');
  select l.quantidade into q from public.carrinho_listar() l where l.produto = 'k';
  if q <> 10 then raise exception 'FALHOU: somar k deveria dar 10, deu %', q; end if;

  -- somar com algo que não é lista → 22023
  begin perform public.carrinho_somar('{"produto":"a","quantidade":1}'); raise exception 'FALHOU: aceitou objeto';
  exception when invalid_parameter_value then null; end;
  begin perform public.carrinho_somar(null); raise exception 'FALHOU: aceitou nulo';
  exception when invalid_parameter_value then null; end;

  -- definir 0 apaga
  perform public.carrinho_definir('c', 0);
  if exists (select 1 from public.carrinho_listar() l where l.produto = 'c') then raise exception 'FALHOU: 0 não apagou'; end if;
  perform public.carrinho_definir('nao-existe', 0); -- apagar o que não existe não é erro

  -- mudar a quantidade não muda a posição (y-2 entrou antes de y-1 e continua antes)
  perform public.carrinho_definir('y-2', 1);
  perform public.carrinho_definir('y-1', 1);
  perform public.carrinho_definir('y-2', 3);
  perform public.carrinho_somar('[{"produto":"y-2","quantidade":1}]');
  select string_agg(l.produto, ',') into s from public.carrinho_listar() l where l.produto like 'y-%';
  if s is distinct from 'y-2,y-1' then raise exception 'FALHOU: mudar quantidade mudou a posição (%)', s; end if;

  -- itens de uma mesma chamada de somar voltam na ordem enviada
  perform public.carrinho_somar('[{"produto":"z-3","quantidade":1},{"produto":"z-1","quantidade":1},{"produto":"z-2","quantidade":1}]');
  select string_agg(l.produto, ',') into s from public.carrinho_listar() l where l.produto like 'z-%';
  if s is distinct from 'z-3,z-1,z-2' then raise exception 'FALHOU: somar não manteve a ordem enviada (%)', s; end if;

  perform public.carrinho_definir('y-1', 0); perform public.carrinho_definir('y-2', 0);
  perform public.carrinho_definir('z-1', 0); perform public.carrinho_definir('z-2', 0); perform public.carrinho_definir('z-3', 0);
end $$;
reset role;

-- ordem por "criado" (ajusta direto como dono: k passa a ser o mais antigo)
update public.carrinho_itens set criado = now() - interval '1 hour'
 where usuario = '00000000-0000-0000-0000-0000000ca001' and produto = 'k';
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000ca001"}',true);
do $$ declare p text; begin
  select l.produto into p from public.carrinho_listar() l limit 1;
  if p <> 'k' then raise exception 'FALHOU: ordem por criado (primeiro = %)', p; end if;
end $$;
reset role;

-- usuário B não vê nem mexe nos itens de A
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000cb002"}',true);
do $$ declare n int; q int; begin
  select count(*) into n from public.carrinho_listar();
  if n <> 0 then raise exception 'FALHOU: B viu % itens de A', n; end if;
  perform public.carrinho_definir('a', 0);  -- tentar apagar "a" só afeta o carrinho de B

  -- limite de 50 produtos diferentes
  for i in 1..50 loop perform public.carrinho_definir('p-' || i, 1); end loop;
  begin perform public.carrinho_definir('p-51', 1); raise exception 'FALHOU: aceitou 51º produto';
  exception when program_limit_exceeded then null; end;
  perform public.carrinho_definir('p-1', 4); -- mudar um que já existe continua valendo
  perform public.carrinho_somar('[{"produto":"p-52","quantidade":1},{"produto":"p-2","quantidade":3}]');
  select count(*) into n from public.carrinho_listar();
  if n <> 50 then raise exception 'FALHOU: somar passou de 50 produtos (%)', n; end if;
  select l.quantidade into q from public.carrinho_listar() l where l.produto = 'p-2';
  if q <> 4 then raise exception 'FALHOU: somar no limite não somou o existente (%)', q; end if;
end $$;
reset role;

-- conferências como dono
do $$ declare n int; begin
  select count(*) into n from public.carrinho_itens where usuario = '00000000-0000-0000-0000-0000000ca001';
  if n <> 5 then raise exception 'FALHOU: A deveria ter 5 itens (a,b,i,j,k), tem %', n; end if;
  if not exists (select 1 from public.carrinho_itens where usuario = '00000000-0000-0000-0000-0000000ca001' and produto = 'a')
    then raise exception 'FALHOU: B apagou item de A'; end if;

  -- RLS ligada, sem políticas, sem grants
  if not (select relrowsecurity from pg_class where oid = 'public.carrinho_itens'::regclass) then raise exception 'FALHOU: RLS desligada'; end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'carrinho_itens') then raise exception 'FALHOU: tem política'; end if;
  if has_table_privilege('anon', 'public.carrinho_itens', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.carrinho_itens', 'select,insert,update,delete')
    then raise exception 'FALHOU: tabela com grant'; end if;
  if has_function_privilege('anon', 'public.carrinho_listar()', 'execute')
     or has_function_privilege('anon', 'public.carrinho_definir(text, int)', 'execute')
     or has_function_privilege('anon', 'public.carrinho_somar(jsonb)', 'execute')
    then raise exception 'FALHOU: anon pode executar'; end if;

  -- excluir o usuário remove as linhas dele (e só dele)
  delete from auth.users where id = '00000000-0000-0000-0000-0000000ca001';
  if exists (select 1 from public.carrinho_itens where usuario = '00000000-0000-0000-0000-0000000ca001') then raise exception 'FALHOU: itens de A ficaram'; end if;
  select count(*) into n from public.carrinho_itens where usuario = '00000000-0000-0000-0000-0000000cb002';
  if n <> 50 then raise exception 'FALHOU: apagou itens de B (%)', n; end if;
end $$;

-- sem SQL dinâmico
do $$ declare n int; begin
  select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
   where s.nspname in ('public','private') and p.prosrc ~* '\mexecute\M';
  if n <> 0 then raise exception 'FALHOU: EXECUTE dinamico'; end if;
end $$;

-- limpeza obrigatória dos usuários de teste
delete from auth.users where email like '%@prisma.test';

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
