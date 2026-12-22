-- Testes de pedidos (rodar inteiro; tudo é desfeito no fim).
begin;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
values
 ('00000000-0000-0000-0000-0000000da001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ped_a@prisma.test','x',now(),'{"nome":"Ped A","usuario":"ped_a"}',now(),now()),
 ('00000000-0000-0000-0000-0000000db002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','ped_b@prisma.test','x',now(),'{"nome":"Ped B","usuario":"ped_b"}',now(),now());
insert into public.pedidos (usuario, itens, cep, frete, subtotal_centavos, frete_centavos, desconto_centavos, total_centavos, entrega) values
 ('00000000-0000-0000-0000-0000000da001','[]','01001000','{}',10000,1500,500,11000,'{"cidade":"São Paulo"}'),
 ('00000000-0000-0000-0000-0000000db002','[]','01001000','{}',5000,1000,0,6000,'{"cidade":"São Paulo"}');

-- total que não bate com as parcelas é recusado
do $$ begin
  begin insert into public.pedidos (itens, cep, frete, subtotal_centavos, frete_centavos, total_centavos, entrega)
    values ('[]','01001000','{}',1000,100,999,'{"cidade":"São Paulo"}'); raise exception 'FALHOU: aceitou total errado';
  exception when check_violation then null; end;
  begin insert into public.pedidos (itens, cep, frete, subtotal_centavos, frete_centavos, total_centavos, status, entrega)
    values ('[]','01001000','{}',1000,100,1100,'inventado','{"cidade":"São Paulo"}'); raise exception 'FALHOU: aceitou status inválido';
  exception when check_violation then null; end;
  -- seguro entra no total; seguro negativo ou total sem o seguro são recusados
  begin insert into public.pedidos (itens, cep, frete, subtotal_centavos, frete_centavos, seguro_centavos, total_centavos, entrega)
    values ('[]','01001000','{}',1000,100,100,1100,'{"cidade":"São Paulo"}'); raise exception 'FALHOU: aceitou total sem o seguro';
  exception when check_violation then null; end;
  begin insert into public.pedidos (itens, cep, frete, subtotal_centavos, frete_centavos, seguro_centavos, total_centavos, entrega)
    values ('[]','01001000','{}',1000,100,-100,1000,'{"cidade":"São Paulo"}'); raise exception 'FALHOU: aceitou seguro negativo';
  exception when check_violation then null; end;
end $$;
insert into public.pedidos (usuario, itens, cep, frete, subtotal_centavos, frete_centavos, seguro_centavos, desconto_centavos, total_centavos, entrega)
  values ('00000000-0000-0000-0000-0000000db002','[]','01001000','{}',1000,100,100,50,1150,'{"cidade":"São Paulo"}');

-- anon não lê nada
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$ begin
  begin perform 1 from public.pedidos; raise exception 'FALHOU: anon leu pedidos';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- A vê só o seu; não escreve; não toca nos eventos
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000da001"}',true);
do $$ declare n int; begin
  select count(*) into n from public.pedidos;
  if n <> 1 then raise exception 'FALHOU: A deveria ver 1 pedido, vê %', n; end if;
  begin update public.pedidos set status = 'pago'; raise exception 'FALHOU: authenticated atualizou';
  exception when insufficient_privilege then null; end;
  begin insert into public.pedidos (itens, cep, frete, subtotal_centavos, frete_centavos, total_centavos, entrega)
    values ('[]','01001000','{}',1000,100,1100,'{"cidade":"São Paulo"}'); raise exception 'FALHOU: authenticated inseriu';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.pedido_eventos; raise exception 'FALHOU: authenticated leu eventos';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- chave de evento repetida é recusada (idempotência do webhook)
insert into public.pedido_eventos (chave, corpo) values ('k1', '{}');
do $$ begin
  begin insert into public.pedido_eventos (chave, corpo) values ('k1', '{}'); raise exception 'FALHOU: evento repetido';
  exception when unique_violation then null; end;
end $$;

-- apagar a conta mantém o pedido, sem dono
delete from auth.users where id = '00000000-0000-0000-0000-0000000da001';
do $$ declare n int; begin
  select count(*) into n from public.pedidos where usuario is null;
  if n <> 1 then raise exception 'FALHOU: pedido deveria ficar sem dono, achou %', n; end if;
end $$;

select 'pedidos: OK' as resultado;
rollback;
