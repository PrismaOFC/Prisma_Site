-- 1) Índice na chave estrangeira pedido_eventos.pedido (sugestão do Supabase: apagar/ler eventos de um pedido sem varrer a tabela).
-- 2) Pedido 'aguardando' há mais de 24 h vira 'expirado', de hora em hora (pg_cron, já instalado).
--    O webhook ainda aceita "pago" num pedido expirado (o dinheiro recebido nunca se perde); recusado/cancelado não.
create index if not exists pedido_eventos_pedido_idx on public.pedido_eventos (pedido);

select cron.schedule('expirar-pedidos', '23 * * * *', $$
  update public.pedidos set status = 'expirado', atualizado = now()
  where status = 'aguardando' and criado < now() - interval '24 hours'
$$);
