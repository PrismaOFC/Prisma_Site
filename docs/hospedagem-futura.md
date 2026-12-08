# Ideia guardada: telas de erro quando mudarmos de hospedagem

Hoje o site roda no **GitHub Pages**, que só deixa personalizar o **404** (arquivo `404.html`
na raiz). Os outros códigos (400, 401, 403, 408, 410, 429, 500, 502, 503, 504) nunca chegam
ao visitante por lá, então só dá para abrir as telas de propósito, por `erro.html?codigo=503`.

Já está pronto e vale para qualquer hospedagem:

- `erro.html?codigo=XXX` mostra a tela do código (textos em `js/erro.js`, visual em
  `css/style.css`, seção 18). Código desconhecido cai no 404.
- `404.html` é a mesma tela fixa em 404, com caminhos absolutos (`/Prisma_Site/...`) porque
  a hospedagem a serve em qualquer profundidade de endereço.

## Quando migrar (Cloudflare Pages, Netlify, Vercel, servidor próprio...)

1. **Ajustar a raiz**: em `404.html` trocar `/Prisma_Site/` por `/` (domínio próprio) ou pela
   nova pasta. É o `data-raiz` do `<body>` e os caminhos de `css/`, `js/`, `assets/`.
2. **Ligar cada código à tela** na configuração da hospedagem, apontando para
   `erro.html?codigo=NNN`:
   - **Nginx**: `error_page 503 /erro.html?codigo=503;` (um por código).
   - **Netlify**: `_redirects` com `/*  /erro.html?codigo=404  404`.
   - **Vercel**: `vercel.json` com `rewrites`/`routes` para os códigos que a plataforma deixar.
   - **Cloudflare**: *Custom Error Pages* (planos pagos) para 5xx e 1xxx; o 404 do Pages usa
     o `404.html`.
3. **Códigos que o servidor da hospedagem devolve** (500, 502, 503, 504) só aparecem se o
   servidor for nosso. Em plataformas gerenciadas, os 5xx costumam ser da própria plataforma.
4. **CSP**: as páginas de erro usam `connect-src 'none'` e nenhum script de fora; manter assim.
5. Conferir `tests/ui.test.js` (grupo "erro:"), que serve o site em `/Prisma_Site/` para
   simular o GitHub Pages: ajustar o caminho de teste se a pasta mudar.
