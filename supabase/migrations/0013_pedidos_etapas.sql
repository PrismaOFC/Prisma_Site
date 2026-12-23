-- Acompanhamento do pedido: pago → em produção → postado → em trânsito → entregue.
-- Cada etapa guarda a data em que foi marcada (null = ainda não chegou lá); a etapa atual é a última preenchida.
-- "pago" é o próprio status (pago_em). Quem marca é só a loja, pelo painel (painel.html), com as funções abaixo.
alter table public.pedidos
  add column producao_em timestamptz,
  add column postado_em  timestamptz,
  add column transito_em timestamptz,
  add column entregue_em timestamptz,
  add column rastreio text check (rastreio ~ '^[A-Z0-9-]{5,40}$');

-- Contas da loja. Fica no esquema private (fora da API); incluir alguém só pelo SQL do Supabase:
--   insert into private.administradores select id from auth.users where email = '<e-mail da conta>';
create table private.administradores (usuario uuid primary key references auth.users(id) on delete cascade);
alter table private.administradores enable row level security;
revoke all on private.administradores from public, anon, authenticated;

create function public.sou_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.administradores where usuario = auth.uid())
$$;

-- Pedidos pagos com o que a loja precisa para produzir e enviar: não entregues primeiro (mais antigos no topo).
-- shortcut: até 200 pedidos por vez, paginar quando a loja passar disso.
create function public.admin_pedidos()
returns table (id uuid, nome text, email text, itens jsonb, cep text, entrega jsonb, frete jsonb, seguro_centavos int, total_centavos int,
  pago_em timestamptz, producao_em timestamptz, postado_em timestamptz, transito_em timestamptz, entregue_em timestamptz, rastreio text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.sou_admin() then raise exception 'Acesso restrito' using errcode = 'insufficient_privilege'; end if;
  return query
    select p.id, private.decifrar(f.nome_cifrado), u.email::text, p.itens, p.cep, p.entrega, p.frete, p.seguro_centavos, p.total_centavos,
      p.pago_em, p.producao_em, p.postado_em, p.transito_em, p.entregue_em, p.rastreio
    from public.pedidos p
    left join auth.users u on u.id = p.usuario
    left join public.perfis f on f.id = p.usuario
    where p.status = 'pago'
    order by p.entregue_em desc nulls first, p.pago_em
    limit 200;
end $$;

-- Marca a etapa: as anteriores sem data ganham a de agora; as seguintes são limpas (serve para corrigir um engano).
create function public.admin_pedido_etapa(p_pedido uuid, p_etapa text, p_rastreio text)
returns table (producao_em timestamptz, postado_em timestamptz, transito_em timestamptz, entregue_em timestamptz, rastreio text)
language plpgsql security definer set search_path = '' as $$
declare
  n int := array_position(array['pago','producao','postado','transito','entregue'], p_etapa);
begin
  if not public.sou_admin() then raise exception 'Acesso restrito' using errcode = 'insufficient_privilege'; end if;
  if n is null then raise exception 'Etapa inválida' using errcode = 'check_violation'; end if;
  return query
    update public.pedidos p set
      producao_em = case when n >= 2 then coalesce(p.producao_em, now()) end,
      postado_em  = case when n >= 3 then coalesce(p.postado_em,  now()) end,
      transito_em = case when n >= 4 then coalesce(p.transito_em, now()) end,
      entregue_em = case when n >= 5 then coalesce(p.entregue_em, now()) end,
      rastreio = nullif(upper(btrim(p_rastreio)), ''),
      atualizado = now()
    where p.id = p_pedido and p.status = 'pago'
    returning p.producao_em, p.postado_em, p.transito_em, p.entregue_em, p.rastreio;
  if not found then raise exception 'Pedido não encontrado' using errcode = 'no_data_found'; end if;
end $$;

revoke execute on function public.sou_admin(), public.admin_pedidos(), public.admin_pedido_etapa(uuid, text, text) from public, anon, authenticated;
grant execute on function public.sou_admin(), public.admin_pedidos(), public.admin_pedido_etapa(uuid, text, text) to authenticated;
