-- Endereço de entrega do pedido (cópia do que a pessoa confirmou no carrinho; o CEP fica em "cep").
-- Quem grava é só criar-pagamento (chave de serviço), que valida os campos. Sem isso um pedido pago não teria para onde ir.
-- A tabela ainda não tem vendas; se tiver linhas, esta migração falha de propósito (preencher antes de aplicar).
alter table public.pedidos add column entrega jsonb not null check (jsonb_typeof(entrega) = 'object');
