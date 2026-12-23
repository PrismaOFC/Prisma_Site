-- Testes do painel da loja (rodar inteiro; tudo é desfeito no fim).
begin;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values
 ('00000000-0000-0000-0000-0000000da001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','pnl_a@prisma.test','x',now(),'{"nome":"Cliente A","usuario":"pnl_a"}',now(),now()),
 ('00000000-0000-0000-0000-0000000db002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','pnl_b@prisma.test','x',now(),'{"nome":"Loja B","usuario":"pnl_b"}',now(),now());
insert into private.administradores values ('00000000-0000-0000-0000-0000000db002');
insert into public.pedidos (id, usuario, status, pago_em, itens, cep, frete, subtotal_centavos, frete_centavos, total_centavos, entrega) values
 ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-0000000da001','pago',now(),'[]','01001000','{}',1000,100,1100,'{"cidade":"São Paulo"}'),
 ('00000000-0000-0000-0000-00000000e002','00000000-0000-0000-0000-0000000da001','aguardando',null,'[]','01001000','{}',1000,100,1100,'{"cidade":"São Paulo"}');

-- anon não executa; cliente comum não lista nem marca, e não enxerga a tabela de administradores
set local role anon;
do $$ begin
  begin perform public.sou_admin(); raise exception 'FALHOU: anon executou'; exception when insufficient_privilege then null; end;
  begin perform public.admin_pedidos(); raise exception 'FALHOU: anon listou'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000da001"}',true);
do $$ begin
  if public.sou_admin() then raise exception 'FALHOU: cliente é admin'; end if;
  begin perform public.admin_pedidos(); raise exception 'FALHOU: cliente listou'; exception when insufficient_privilege then null; end;
  begin perform public.admin_pedido_etapa('00000000-0000-0000-0000-00000000e001','entregue',''); raise exception 'FALHOU: cliente marcou'; exception when insufficient_privilege then null; end;
  begin perform 1 from private.administradores; raise exception 'FALHOU: cliente leu administradores'; exception when insufficient_privilege then null; end;
  begin update public.pedidos set entregue_em = now(); raise exception 'FALHOU: cliente gravou etapa'; exception when insufficient_privilege then null; end;
end $$;

-- a loja lista só pagos, com o nome decifrado, e marca/corrige etapas
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000db002"}',true);
do $$ declare r record; begin
  if not public.sou_admin() then raise exception 'FALHOU: loja não é admin'; end if;
  select * into r from public.admin_pedidos() where id = '00000000-0000-0000-0000-00000000e001';
  if r.nome is distinct from 'Cliente A' or r.email is distinct from 'pnl_a@prisma.test' then raise exception 'FALHOU: dados do cliente'; end if;
  if exists (select 1 from public.admin_pedidos() where id = '00000000-0000-0000-0000-00000000e002') then raise exception 'FALHOU: listou não pago'; end if;
  select * into r from public.admin_pedido_etapa('00000000-0000-0000-0000-00000000e001','postado',' aa123456789br ');
  if r.producao_em is null or r.postado_em is null or r.transito_em is not null or r.rastreio <> 'AA123456789BR' then raise exception 'FALHOU: postado %', r; end if;
  select * into r from public.admin_pedido_etapa('00000000-0000-0000-0000-00000000e001','producao','');
  if r.producao_em is null or r.postado_em is not null or r.rastreio is not null then raise exception 'FALHOU: voltar etapa %', r; end if;
  begin perform public.admin_pedido_etapa('00000000-0000-0000-0000-00000000e001','voando',''); raise exception 'FALHOU: etapa inventada'; exception when check_violation then null; end;
  begin perform public.admin_pedido_etapa('00000000-0000-0000-0000-00000000e001','postado','<b>x</b>'); raise exception 'FALHOU: rastreio inválido'; exception when check_violation then null; end;
  begin perform public.admin_pedido_etapa('00000000-0000-0000-0000-00000000e002','producao',''); raise exception 'FALHOU: marcou não pago'; exception when no_data_found then null; end;
end $$;
reset role;
select 'painel: OK' as resultado;
rollback;
