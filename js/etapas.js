/* Etapas do pedido pago, na ordem (usadas por pedidos.js e painel.js).
   "campo" é a coluna da tabela pedidos com a data da etapa; a etapa atual é a última com data. */
window.PRISMA_ETAPAS = Object.freeze([
  { id: 'pago', campo: 'pago_em', nome: 'Pagamento confirmado' },
  { id: 'producao', campo: 'producao_em', nome: 'Em produção' },
  { id: 'postado', campo: 'postado_em', nome: 'Postado' },
  { id: 'transito', campo: 'transito_em', nome: 'Em trânsito' },
  { id: 'entregue', campo: 'entregue_em', nome: 'Entregue' },
]);
window.PRISMA_ETAPA_ATUAL = p => window.PRISMA_ETAPAS.findLast(e => p[e.campo]) || window.PRISMA_ETAPAS[0];
