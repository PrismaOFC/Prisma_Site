# Checklist de lançamento - PRISMA

Pesquisa feita com buscas rápidas. Fontes marcadas como "(blog)" são secundárias. Taxas e prazos mudam: conferir nas tabelas oficiais antes de decidir.

## 1. Legal

1. **Política de privacidade** com finalidade, dados coletados, compartilhamento e prazo de guarda. Base: LGPD. https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/L13709.htm
2. **Banner de cookies**: aceitar e recusar com o mesmo destaque; cookies essenciais não dependem de consentimento; opção de revogar. https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/processo-guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf
3. **Direitos do titular e canal de contato**: publicar e-mail ou formulário para pedidos (acesso, correção, exclusão). Pode ser o encarregado ou, para agente de pequeno porte, um canal de comunicação. https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados
4. **Dados obrigatórios no site** (nome, CNPJ, endereço, contato eletrônico, preço, frete, pagamento, prazo de entrega). Decreto 7.962/2013. https://www.planalto.gov.br/CCivil_03/_Ato2011-2014/2013/Decreto/D7962.htm
5. **Arrependimento de 7 dias** para compra online, com devolução de todo o valor pago, inclusive frete (CDC art. 49). Botão visível na própria loja. https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm
6. **Trocas e defeitos**: publicar política escrita. Os prazos de vício estão no CDC. https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm
7. **MEI e nota fiscal**: a dispensa de nota para pessoa física varia por estado e tipo de produto. Confirmar com a Sefaz e o Portal do Empreendedor antes de vender. https://www.mercadopago.com.br/blog/como-emitir-nota-fiscal-mei (blog)

## 2. Pagamentos

8. **Pix**: as fontes divergem. Mercado Pago cerca de 0,99%, Asaas R$ 0,99 por transação, Stripe 1,19%. Conferir nas tabelas oficiais. https://www.mercadopago.com.br/blog/taxas-checkout-o-que-e-cobrado (blog)
9. **Mercado Pago**: Pix e cartão, com checkout pronto ou API. https://www.mercadopago.com.br/blog/integrar-pix-checkout-ecommerce (blog)
10. **Asaas**: cobranças via API sem mensalidade, com tabela de taxas pública. https://blog.asaas.com/formas-de-pagamento-para-loja-virtual/ (blog)
11. **PagBank**: checkout hospedado ou transparente. Taxa de Pix não confirmada. https://www.idinheiro.com.br/negocios/plataformas-pagamento-online/ (blog)
12. **Stripe Brasil**: Pix com integração documentada, mas taxas mais altas nas fontes. https://docs.stripe.com/payments/pix
13. **Total calculado no servidor**: preço, desconto e frete vêm do banco, nunca do navegador. Hoje o total é enviado pelo cliente, o que é um risco. https://marmelab.com/blog/2025/12/08/supabase-edge-function-transaction-rls (blog)
14. **Confirmar pagamento por webhook** com assinatura verificada, status aprovado e processamento idempotente. Trocar o link falso por isso antes de abrir. Tela de "obrigado" não prova pagamento. Mesma fonte do item 13.

## 3. Frete e endereço

15. **Melhor Envio API**: uso gratuito, sandbox para testes e cotação por CEP. https://melhorenvio.com.br/blog/frete-e-logistica/api-de-frete/ (blog)
16. **Correios API Busca CEP**: exige contrato comercial e credenciais. Para loja sem contrato, usar Melhor Envio ou Frenet. https://www.correios.com.br/atendimento/developers/manuais/manual-api-busca-cep
17. **ViaCEP** para preencher endereço pelo CEP: GET sem autenticação, retorno com `erro: true` para CEP inexistente. Confirmar no site oficial. https://www.gov.br/conecta/catalogo/apis/cep-codigo-de-enderecamento-postal

## 4. Confiança e marketing

18. **Domínio próprio** e **Google Search Console**: verificar a propriedade e enviar o sitemap. https://support.google.com/webmasters/answer/10267942?hl=pt-BR
19. **Google Business Profile**: cadastrar a loja e vincular o site. Documentação oficial não encontrada na busca. https://developers.google.com/search/docs/appearance/establish-business-details?hl=pt-br
20. **Instagram Shopping**: Brasil é elegível, mas o checkout nativo é descrito de formas diferentes. Tratar como vitrine e confirmar na Meta. https://www.mercadopago.com.br/blog/instagram-shopping-integracao-checkout-mercado-pago (blog)
21. **Avaliações e WhatsApp Business**: não pesquisado. Sugestão geral: pedir avaliação após entrega e usar WhatsApp para dúvidas.

## 5. Operação

22. **Notificações** de pedido aprovado, envio e entrega por e-mail ou WhatsApp. Não pesquisado.
23. **Página de status do pedido** com código de rastreio dos Correios. Não pesquisado.
24. **Estoque**: reservar ao criar o pedido e baixar só após pagamento aprovado. Não pesquisado.
25. **Analytics**: escolher ferramenta com consentimento via banner (item 2), ou medição sem cookies. Ver guia da ANPD do item 2.
26. **Backups**: exportar pedidos e clientes periodicamente e ativar backup do banco. Não pesquisado.

Pendências antes do público: itens 1, 2, 4, 5, 13 e 14 são bloqueadores.

## Pendências anotadas do site atual

- **CEP do carrinho**: hoje só confere se tem 8 dígitos (`js/carrinho-pagina.js`) e o frete é fixo de teste (R$ 50,00).
  1. Validar e buscar o endereço com o **ViaCEP** (liberar `viacep.com.br` no CSP `connect-src`; mostrar rua, bairro, cidade e UF; pedir número e complemento).
  2. Frete real pelo **Melhor Envio**, chamado por uma Edge Function do Supabase (chave fora do navegador). Precisa do CEP de origem e do peso/medidas de cada produto (ou padrão por categoria).
