-- Carrinho: a lista segue a ordem em que os produtos entraram.
-- Mudar a quantidade não muda a posição do item (antes "atualizado" ia para
-- now() a cada mudança e o item pulava para o fim da lista).
-- clock_timestamp() (e não now()) para que itens gravados numa mesma chamada
-- de carrinho_somar fiquem na ordem em que foram enviados.

alter table public.carrinho_itens rename column atualizado to criado;
alter table public.carrinho_itens alter column criado set default clock_timestamp();

-- Itens do carrinho de quem está logado, na ordem em que entraram.
create or replace function public.carrinho_listar()
returns table (produto text, quantidade int)
language sql stable security definer set search_path = '' as $$
  select c.produto, c.quantidade
  from public.carrinho_itens c
  where c.usuario = auth.uid()
  order by c.criado, c.produto
$$;

-- Define a quantidade de um produto: 0 tira do carrinho; 1 a 10 grava.
create or replace function public.carrinho_definir(p_produto text, p_quantidade int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := auth.uid();
begin
  if v_id is null then
    raise exception 'Não autenticado' using errcode = 'insufficient_privilege';
  end if;
  if p_produto is null or p_produto !~ '^[a-z0-9-]{1,60}$' then
    raise exception 'Produto inválido' using errcode = 'invalid_parameter_value';
  end if;
  if p_quantidade is null or p_quantidade < 0 or p_quantidade > 10 then
    raise exception 'Quantidade inválida' using errcode = 'invalid_parameter_value';
  end if;

  if p_quantidade = 0 then
    delete from public.carrinho_itens where usuario = v_id and produto = p_produto;
    return;
  end if;

  -- trava por conta: duas chamadas ao mesmo tempo não passam do limite de 50
  perform pg_advisory_xact_lock(hashtext('carrinho:' || v_id::text));
  if not exists (select 1 from public.carrinho_itens where usuario = v_id and produto = p_produto)
     and (select count(*) from public.carrinho_itens where usuario = v_id) >= 50 then
    raise exception 'Limite de 50 produtos no carrinho' using errcode = 'program_limit_exceeded';
  end if;

  insert into public.carrinho_itens (usuario, produto, quantidade)
  values (v_id, p_produto, p_quantidade)
  on conflict (usuario, produto) do update
    set quantidade = excluded.quantidade;
end $$;

-- Soma uma lista [{"produto":"x","quantidade":2}, ...] ao carrinho (usada ao
-- entrar na conta com itens do navegador). Cada produto fica com no máximo 10;
-- entradas inválidas são ignoradas; só as 50 primeiras entradas são lidas;
-- produtos novos além do limite de 50 são ignorados.
create or replace function public.carrinho_somar(p_itens jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := auth.uid();
  v_item jsonb;
  v_produto text;
  v_qtd numeric;
begin
  if v_id is null then
    raise exception 'Não autenticado' using errcode = 'insufficient_privilege';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' then
    raise exception 'Lista inválida' using errcode = 'invalid_parameter_value';
  end if;

  perform pg_advisory_xact_lock(hashtext('carrinho:' || v_id::text));

  for v_item in select e from jsonb_array_elements(p_itens) with ordinality as t(e, i) where t.i <= 50 order by t.i loop
    continue when jsonb_typeof(v_item) is distinct from 'object'
      or jsonb_typeof(v_item->'produto') is distinct from 'string'
      or jsonb_typeof(v_item->'quantidade') is distinct from 'number';
    v_produto := v_item->>'produto';
    v_qtd := (v_item->>'quantidade')::numeric;
    continue when v_produto !~ '^[a-z0-9-]{1,60}$' or v_qtd < 1 or v_qtd <> trunc(v_qtd);

    continue when not exists (select 1 from public.carrinho_itens where usuario = v_id and produto = v_produto)
      and (select count(*) from public.carrinho_itens where usuario = v_id) >= 50;

    insert into public.carrinho_itens (usuario, produto, quantidade)
    values (v_id, v_produto, least(v_qtd, 10)::int)
    on conflict (usuario, produto) do update
      set quantidade = least(public.carrinho_itens.quantidade + excluded.quantidade, 10);
  end loop;
end $$;

-- Permissões (iguais às da 0005): só quem está logado executa.
revoke execute on function public.carrinho_listar(), public.carrinho_definir(text, int),
  public.carrinho_somar(jsonb) from public, anon, authenticated;
grant execute on function public.carrinho_listar(), public.carrinho_definir(text, int),
  public.carrinho_somar(jsonb) to authenticated;
