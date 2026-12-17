-- Pedidos pagos pelo Mercado Pago. Quem grava é só o servidor (Edge Functions com a chave de serviço):
-- criar-pagamento insere o pedido com valores recalculados no banco; webhook-pagamento muda o status
-- depois de reconsultar o pagamento na API do Mercado Pago. O navegador nunca escreve aqui.
-- A pessoa logada só LÊ os próprios pedidos (RLS). Valores em CENTAVOS inteiros.
-- O id do pedido é o "external_reference" enviado ao Mercado Pago.
-- Apagar a conta NÃO apaga o pedido (registro de venda): usuario vira null e o pedido some da leitura.

create table public.pedidos (
  id uuid primary key default gen_random_uuid(),
  usuario uuid references auth.users(id) on delete set null,
  status text not null default 'aguardando'
    check (status in ('aguardando', 'pago', 'recusado', 'cancelado', 'expirado', 'reembolsado')),
  itens jsonb not null,                     -- cópia de produto/nome/preço/quantidade no momento da compra
  cep text not null check (cep ~ '^[0-9]{8}$'),
  frete jsonb not null,                     -- opção escolhida (id, nome, empresa, prazo)
  subtotal_centavos int not null check (subtotal_centavos > 0),
  frete_centavos int not null check (frete_centavos >= 0),
  desconto_centavos int not null default 0 check (desconto_centavos >= 0),   -- 5% no Pix, sobre os produtos
  total_centavos int not null check (total_centavos > 0),
  check (total_centavos = subtotal_centavos + frete_centavos - desconto_centavos),
  metodo text,                              -- pix, cartão... só preenchido pelo webhook
  mp_order_id text unique,
  mp_payment_id text unique,
  criado timestamptz not null default now(),
  atualizado timestamptz not null default now(),
  pago_em timestamptz
);

create index pedidos_usuario_idx on public.pedidos (usuario, criado desc);

alter table public.pedidos enable row level security;
revoke all on public.pedidos from public, anon, authenticated;
grant select on public.pedidos to authenticated;
create policy pedidos_ler_proprios on public.pedidos for select to authenticated using (usuario = (select auth.uid()));

-- Cada notificação do Mercado Pago entra uma vez (chave única = idempotência: reenvio não repete efeito).
create table public.pedido_eventos (
  id bigint generated always as identity primary key,
  chave text not null unique,               -- id da notificação/ação enviada pelo Mercado Pago
  pedido uuid references public.pedidos(id) on delete set null,
  corpo jsonb not null,
  criado timestamptz not null default now()
);

alter table public.pedido_eventos enable row level security;
revoke all on public.pedido_eventos from public, anon, authenticated;
