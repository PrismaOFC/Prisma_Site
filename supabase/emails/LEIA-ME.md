# E-mails da PRISMA (Supabase Auth)

Cole no painel do Supabase em **Authentication → Emails → Templates**:

| Template | Assunto | Corpo (HTML) |
|---|---|---|
| Confirm signup | `Confirme sua conta na PRISMA` | `confirmar-conta.html` |
| Reset password | `Redefina sua senha da PRISMA` | `redefinir-senha.html` |

Também no painel, **Authentication → URL Configuration**:

- **Site URL**: `https://prismaofc.github.io/Prisma_Site/`
- **Redirect URLs** (uma por linha):
  - `https://prismaofc.github.io/Prisma_Site/email-confirmado.html`
  - `https://prismaofc.github.io/Prisma_Site/redefinir-senha.html`
  - `https://prismaofc.github.io/Prisma_Site/login.html`

Sem isso o Supabase ignora o endereço pedido pelo site e manda para `localhost:3000`.

## Aviso de senha alterada

Ativado em **Authentication → Emails → Security notifications → Password changed**:

- Assunto: `Sua senha da PRISMA foi alterada`
- Corpo: `senha-alterada.html`

## Regras de senha no servidor

**Authentication → Sign In / Providers → Email**: mínimo de 8 caracteres e
"Lowercase, uppercase letters, digits and symbols". O `js/senha.js` segue
exatamente as mesmas regras (A-Z, a-z, 0-9 e os símbolos aceitos pelo Supabase).
