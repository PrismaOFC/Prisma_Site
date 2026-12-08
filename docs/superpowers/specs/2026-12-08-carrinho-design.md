# Carrinho, página de produto e checkout de teste — design

## Intenção

A PRISMA hoje vende só pelo WhatsApp. O dono quer **testar o fluxo de uma loja online**
(como Shopee, Mercado Livre, Amazon) antes de abrir o site ao público: ver produto, adicionar
ao carrinho, conferir o que está comprando, calcular frete e chegar ao pagamento.
Frete e pagamento são **fictícios** nesta fase. O carrinho é **real e guardado por usuário**.

## Objetivos

1. Cada produto tem um **código próprio** (slug) e uma **página própria** (`produto.html?p=<slug>`)
   com galeria de fotos, nome, categoria, preço, descrição curta e longa, e os botões
   **Pedir pelo WhatsApp**, **Adicionar ao carrinho** e **Finalizar compra**.
2. Nos cards de `categoria.html`: preço visível, botões **Pedir pelo WhatsApp** e
   **Adicionar ao carrinho** lado a lado, e o card inteiro clicável levando à página do produto.
   Os 4 cards de Destaques do `index.html` também passam a levar à página do produto.
3. **Preço fixo R$ 100,00** em todos os produtos (um campo `preco` por produto, já pronto para
   preços diferentes no futuro).
4. Ao adicionar: toast **"(nome do produto) foi adicionado ao carrinho."**
5. **Carrinho por usuário (opção B escolhida pelo dono):**
   - Visitante sem login: carrinho no `localStorage` do navegador.
   - Logado: carrinho no Supabase, por conta. Abre igual em qualquer aparelho.
   - Ao entrar na conta, os itens do visitante são **somados** ao carrinho da conta e o
     `localStorage` é limpo.
   - Ao sair, o carrinho da conta fica guardado no Supabase e o navegador volta a vazio.
   - Excluir conta apaga o carrinho junto.
6. **Ícone de carrinho no cabeçalho** de todas as páginas do site, com a quantidade de itens.
7. **`carrinho.html`**: cada item com foto, nome, categoria, preço unitário, quantidade (− / +,
   de 1 a 10), subtotal da linha e remover. Resumo ao lado: subtotal com nº de itens,
   frete e **total**, para a pessoa não ter dúvida do que paga.
8. **Frete**: campo de CEP (máscara 00000-000, exige 8 dígitos). "Calcular" mostra
   **R$ 50,00** para qualquer CEP (valor de teste, avisado na tela) e soma ao total.
   Mudar o carrinho mantém o frete (é fixo); mudar o CEP exige calcular de novo.
9. **Pagamento**: o botão **Ir para o pagamento** só libera depois do frete calculado e
   exige login (sem login → `login.html?volta=carrinho.html`, e o login volta para o carrinho).
   Gera um **link fictício** `pagamento.html?pedido=PRISMA-XXXXXX` (6 caracteres aleatórios)
   que mostra o resumo do pedido (itens, subtotal, frete, total) e o aviso claro
   **"Pagamento de teste — nenhum valor será cobrado"**. Nada é cobrado nem gravado como pedido.
10. "Finalizar compra" na página do produto: adiciona o item se ainda não estiver no
    carrinho e abre `carrinho.html`.
11. Ideias para o site ir ao ar ao público, entregues ao dono no fim.

## Não-objetivos (nesta fase)

- Pagamento real, gateway, Pix, nota fiscal.
- Frete real (Correios/Melhor Envio) e prazo de entrega.
- Gravar pedidos no banco, estoque, painel administrativo.
- Preços diferentes por produto (o campo existe, todos valem 100).

## Anti-objetivos (seria fracasso mesmo funcionando)

- Alguém conseguir ler ou alterar o carrinho de outra conta.
- Qualquer tela sugerir que um pagamento de teste é real.
- Perder os itens do visitante quando ele entra na conta.
- Quebrar login, CAPTCHA, CSP ou as telas existentes.

## Restrições

- Site estático no GitHub Pages; scripts clássicos com `defer`, sem build.
- Supabase com o padrão do projeto: tabelas com RLS e **sem acesso direto**; tudo por
  funções `security definer`, `set search_path = ''`, parâmetros validados, sem SQL dinâmico.
- CSP atual (`script-src 'self'`, sem inline). Todo texto do catálogo entra por `textContent`.
- Testes Playwright em `tests/ui.test.js` (site servido em `/Prisma_Site/`, Supabase simulado).

## Abordagens consideradas

- **A) Exigir login para usar o carrinho**: mais simples, mas faz o visitante desistir.
- **B) Carrinho do visitante no navegador + conta no Supabase, juntando ao entrar** — **escolhida
  pelo dono**, é como as grandes lojas fazem.
- C) Só `localStorage`: não atende "guardado por usuário". Descartada.

Para o banco: **funções RPC** (padrão já usado no projeto) em vez de liberar a tabela com
políticas RLS — mantém um só jeito de acessar dados e valida tudo no servidor.

## Como fica (decisões)

**Catálogo** — novo `js/catalogo.js` (`window.PRISMA_CATALOGO`), fonte única usada por
categoria, produto, carrinho e pagamento: categorias (como hoje) e produtos com
`id` (slug), `categoria`, `nome`, `desc` (curta), `descricao` (longa), `preco: 100`,
`fotos` (lista; vazia = placeholders "Foto em breve"). Funções `produto(id)`,
`daCategoria(c)`, `formatarPreco(v)` (`R$ 100,00`, `Intl.NumberFormat('pt-BR')`).

**Banco** — migração `0005_carrinho.sql`:
- `public.carrinho_itens(usuario uuid references auth.users on delete cascade,
  produto text check (produto ~ '^[a-z0-9-]{1,60}$'), quantidade int check (1..10),
  atualizado timestamptz default now(), primary key (usuario, produto))`, RLS ligada, sem políticas.
- `carrinho_listar()` → linhas do `auth.uid()`.
- `carrinho_definir(p_produto text, p_quantidade int)` → quantidade 0 remove; limite de
  50 produtos diferentes por conta.
- `carrinho_somar(p_itens jsonb)` → junta o carrinho do visitante (soma quantidades, teto 10).
- Execução só para `authenticated`. O banco não conhece os produtos: o site ignora códigos
  que não existem no catálogo.

**Cliente** — novo `js/carrinho.js` (`window.PRISMA_CARRINHO`): `itens()`, `adicionar(id, qtd)`,
`definir(id, qtd)`, `remover(id)`, `contar()`, evento `prisma:carrinho` para atualizar o
cabeçalho. Escolhe `localStorage` ou RPC conforme a sessão; no `SIGNED_IN` chama
`carrinho_somar` e limpa o local.

**Páginas novas** `produto.html`, `carrinho.html`, `pagamento.html` no visual atual
(cabeçalho/rodapé do site, cards escuros, botões com degradê). Card clicável sem HTML
inválido: link no título que cobre o card, botões por cima.

**Segurança** — preço e total são calculados no navegador **apenas porque é teste**.
Antes de cobrar de verdade, preços e total precisam vir do servidor (registrado nas ideias).

## Decisões tomadas na revisão (chamadas do Claude, o dono pode mudar)

1. **Pedido de teste**: ao clicar em "Ir para o pagamento", o site tira uma "foto" do pedido
   (itens, CEP, subtotal, frete, total) e guarda no `sessionStorage` com o código
   `PRISMA-XXXXXX`. `pagamento.html` mostra essa foto, exige login e, com código
   desconhecido (ou aberto em outro aparelho), mostra "Pedido de teste não encontrado" com
   botão para o carrinho. **O carrinho não é esvaziado** (é teste, para repetir o fluxo).
2. **CEP e frete** ficam no `sessionStorage`: sobrevivem a recarregar e à ida ao login;
   somem ao fechar a aba ou ao sair da conta.
3. **Voltar ao carrinho depois do login**: só no "Entrar" (`?volta=`, aceita apenas páginas
   do próprio site). Quem cria conta confirma pelo e-mail; ao abrir o link já fica logado,
   os itens do visitante são somados à conta, e a tela "Conta criada" ganha o botão
   **"Ver meu carrinho"** quando há itens.
4. **Ícone do carrinho** nas páginas com o cabeçalho completo: `index.html`, `categoria.html`,
   `produto.html`, `carrinho.html`, `pagamento.html`. Login, e-mail, redefinir senha e telas
   de erro ficam sem ícone (CSP e layout próprios).
5. **Migração**: o Claude aplica `0005_carrinho.sql` no Supabase antes do merge, pelo
   conector do Supabase, e testa as funções com usuários de teste. Se a função falhar
   (rede, erro), o site avisa por toast e **não apaga** os itens do visitante.

## Deixado para quem constrói

Layout exato da galeria e do resumo, textos das descrições longas (provisórios, curtos),
ícone do carrinho, comportamento em celular (seguir os padrões responsivos atuais).
