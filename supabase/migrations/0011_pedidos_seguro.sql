-- Seguro opcional do envio (10% do valor do frete, cobrado pela loja), escolhido no carrinho.
-- Pedidos sem seguro ficam com 0; o total passa a somar o seguro.
alter table public.pedidos
  add column seguro_centavos int not null default 0 check (seguro_centavos >= 0);

alter table public.pedidos drop constraint pedidos_check;
alter table public.pedidos add constraint pedidos_total_confere
  check (total_centavos = subtotal_centavos + frete_centavos + seguro_centavos - desconto_centavos);
