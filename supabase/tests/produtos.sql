-- Testes da tabela de produtos e de carrinho_orcar (rodar inteiro; tudo é desfeito no fim).
-- Os preços aqui precisam bater com js/catalogo.js (o teste "sincronia" de tests/ui.test.js
-- compara a migração 0007 com o catálogo).
begin;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values
 ('00000000-0000-0000-0000-0000000da001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','orcar_a@prisma.test','x',now(),'{"nome":"Orcar A","usuario":"orcar_a"}',now(),now()),
 ('00000000-0000-0000-0000-0000000db002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','orcar_b@prisma.test','x',now(),'{"nome":"Orcar B","usuario":"orcar_b"}',now(),now());

-- catálogo: 16 produtos ativos, preços em centavos entre R$ 29,90 e R$ 189,90, terminando em 90 ou 00, todos diferentes
do $$ declare n int; begin
  select count(*) into n from public.produtos where ativo;
  if n <> 16 then raise exception 'FALHOU: deveria ter 16 produtos ativos, tem %', n; end if;
  if exists (select 1 from public.produtos where preco_centavos < 2990 or preco_centavos > 18990 or preco_centavos % 100 not in (0, 90))
    then raise exception 'FALHOU: preço fora da regra'; end if;
  select count(distinct preco_centavos) into n from public.produtos;
  if n <> 16 then raise exception 'FALHOU: preços repetidos (% distintos)', n; end if;
  if (select preco_centavos from public.produtos where id = 'suporte-para-headset') <> 8990
     or (select preco_centavos from public.produtos where id = 'vaso-geometrico') <> 7990
     or (select nome from public.produtos where id = 'vaso-geometrico') <> 'Vaso Geométrico'
    then raise exception 'FALHOU: preço/nome de referência'; end if;

  -- restrições da tabela
  begin insert into public.produtos (id, nome, preco_centavos) values ('Maiuscula', 'x', 100); raise exception 'FALHOU: aceitou id com maiúscula';
  exception when check_violation then null; end;
  begin insert into public.produtos (id, nome, preco_centavos) values ('x', 'x', 0); raise exception 'FALHOU: aceitou preço 0';
  exception when check_violation then null; end;
  begin insert into public.produtos (id, nome, preco_centavos) values ('x', 'x', 10000001); raise exception 'FALHOU: aceitou preço acima do limite';
  exception when check_violation then null; end;
  begin insert into public.produtos (id, nome, preco_centavos) values ('x', '', 100); raise exception 'FALHOU: aceitou nome vazio';
  exception when check_violation then null; end;
end $$;

-- RLS ligada, sem políticas, sem grants; função só para authenticated
do $$ begin
  if not (select relrowsecurity from pg_class where oid = 'public.produtos'::regclass) then raise exception 'FALHOU: RLS desligada'; end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'produtos') then raise exception 'FALHOU: tem política'; end if;
  if has_table_privilege('anon', 'public.produtos', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.produtos', 'select,insert,update,delete')
    then raise exception 'FALHOU: tabela com grant'; end if;
  if has_function_privilege('anon', 'public.carrinho_orcar()', 'execute') then raise exception 'FALHOU: anon pode executar carrinho_orcar'; end if;
  if not has_function_privilege('authenticated', 'public.carrinho_orcar()', 'execute') then raise exception 'FALHOU: authenticated não executa carrinho_orcar'; end if;
  if not (select prosecdef from pg_proc where oid = 'public.carrinho_orcar()'::regprocedure) then raise exception 'FALHOU: carrinho_orcar sem security definer'; end if;
  if not exists (select 1 from pg_proc where oid = 'public.carrinho_orcar()'::regprocedure and proconfig @> array['search_path=""'])
    then raise exception 'FALHOU: carrinho_orcar sem search_path vazio'; end if;
end $$;

-- anon: nem tabela nem função
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$ begin
  begin perform 1 from public.produtos; raise exception 'FALHOU: anon leu produtos';
  exception when insufficient_privilege then null; end;
  begin perform public.carrinho_orcar(); raise exception 'FALHOU: anon orçou';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- authenticated sem "sub" (sem login de verdade) → insufficient_privilege
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated"}',true);
do $$ begin
  begin perform public.carrinho_orcar(); raise exception 'FALHOU: orçou sem usuário';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.produtos; raise exception 'FALHOU: authenticated leu produtos';
  exception when insufficient_privilege then null; end;
  begin update public.produtos set preco_centavos = 1; raise exception 'FALHOU: authenticated mudou preço';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- usuário B tem um item (não pode aparecer para A)
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000db002"}',true);
select public.carrinho_definir('porta-velas', 4);
reset role;

-- usuário A: ordem de entrada, preço/nome do banco, produto desconhecido indisponível
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000da001"}',true);
do $$ declare n int; r record; ordem text; begin
  select count(*) into n from public.carrinho_orcar();
  if n <> 0 then raise exception 'FALHOU: carrinho vazio deveria orçar 0 linhas, orçou %', n; end if;

  perform public.carrinho_definir('vaso-geometrico', 1);
  perform public.carrinho_definir('produto-que-nao-existe', 2);
  perform public.carrinho_definir('suporte-para-headset', 2);
  perform public.carrinho_definir('vaso-geometrico', 3);   -- mudar a quantidade não muda a ordem

  select string_agg(produto, ',' order by ord) into ordem from public.carrinho_orcar() with ordinality as t(produto, nome, preco_centavos, quantidade, disponivel, ord);
  if ordem <> 'vaso-geometrico,produto-que-nao-existe,suporte-para-headset' then raise exception 'FALHOU: ordem %', ordem; end if;

  select * into r from public.carrinho_orcar() o where o.produto = 'vaso-geometrico';
  if r.nome <> 'Vaso Geométrico' or r.preco_centavos <> 7990 or r.quantidade <> 3 or not r.disponivel then raise exception 'FALHOU: linha do vaso %', r; end if;
  select * into r from public.carrinho_orcar() o where o.produto = 'suporte-para-headset';
  if r.preco_centavos <> 8990 or r.quantidade <> 2 or not r.disponivel then raise exception 'FALHOU: linha do headset %', r; end if;
  select * into r from public.carrinho_orcar() o where o.produto = 'produto-que-nao-existe';
  if r.disponivel or r.nome is not null or r.preco_centavos is not null or r.quantidade <> 2 then raise exception 'FALHOU: produto desconhecido %', r; end if;
  if exists (select 1 from public.carrinho_orcar() o where o.produto = 'porta-velas') then raise exception 'FALHOU: A viu item de B'; end if;
end $$;
reset role;

-- produto desativado continua na lista, mas indisponível
update public.produtos set ativo = false where id = 'suporte-para-headset';
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000da001"}',true);
do $$ declare r record; begin
  select * into r from public.carrinho_orcar() o where o.produto = 'suporte-para-headset';
  if r.disponivel then raise exception 'FALHOU: produto inativo disponível'; end if;
end $$;
reset role;

-- limpeza obrigatória dos usuários de teste
delete from auth.users where email like '%@prisma.test';

select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
