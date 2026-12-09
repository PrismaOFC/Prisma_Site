-- Produtos e preços no banco (fonte do preço cobrado) e orçamento do carrinho.
-- A tabela não é acessível pela API (RLS ligada, sem políticas, sem grants): só a função
-- carrinho_orcar() a lê, e só junta com o carrinho de quem está logado (auth.uid()).
-- Preços em CENTAVOS inteiros. Os mesmos valores estão em js/catalogo.js (o que o site mostra);
-- tests/ui.test.js confere que os dois batem. Mudou um preço? Nova migração + catalogo.js.
-- Sem chave estrangeira de carrinho_itens para produtos: um produto retirado do catálogo
-- continua no carrinho e aparece como indisponível no orçamento.

create table public.produtos (
  id text primary key check (id ~ '^[a-z0-9-]{1,60}$'),
  nome text not null check (length(nome) between 1 and 120),
  preco_centavos int not null check (preco_centavos between 1 and 10000000),
  ativo boolean not null default true,
  criado timestamptz not null default now()
);

alter table public.produtos enable row level security;
revoke all on public.produtos from public, anon, authenticated;

insert into public.produtos (id, nome, preco_centavos) values
  ('suporte-para-celular',   'Suporte para Celular',    3990),
  ('suporte-para-tablet',    'Suporte para Tablet',     5990),
  ('porta-chaves-de-parede', 'Porta-chaves de Parede',  3490),
  ('gancho-multiuso',        'Gancho Multiuso',         2990),
  ('organizador-hexagonal',  'Organizador Hexagonal',   4990),
  ('porta-cartoes',          'Porta-cartões',           3290),
  ('organizador-de-cabos',   'Organizador de Cabos',    4490),
  ('caixa-modular',          'Caixa Modular',           6990),
  ('vaso-geometrico',        'Vaso Geométrico',         7990),
  ('luminaria-facetada',     'Luminária Facetada',     18990),
  ('porta-velas',            'Porta-velas',             5490),
  ('escultura-low-poly',     'Escultura Low-poly',     12990),
  ('suporte-para-headset',   'Suporte para Headset',    8990),
  ('suporte-para-controle',  'Suporte para Controle',   6490),
  ('apoio-para-notebook',    'Apoio para Notebook',    11990),
  ('suporte-para-microfone', 'Suporte para Microfone',  9990);

-- Carrinho de quem está logado, na ordem em que os itens entraram, com nome e preço do banco.
-- disponivel = produto existe na tabela e está ativo (nome/preço nulos quando não existe).
-- Sem login → insufficient_privilege.
create or replace function public.carrinho_orcar()
returns table (produto text, nome text, preco_centavos int, quantidade int, disponivel boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = 'insufficient_privilege';
  end if;
  return query
    select c.produto, p.nome, p.preco_centavos, c.quantidade, coalesce(p.ativo, false)
    from public.carrinho_itens c
    left join public.produtos p on p.id = c.produto
    where c.usuario = auth.uid()
    order by c.criado, c.produto;
end $$;

revoke execute on function public.carrinho_orcar() from public, anon, authenticated;
grant execute on function public.carrinho_orcar() to authenticated;
