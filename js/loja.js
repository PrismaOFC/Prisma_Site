/* =====================================================================
   PRISMA — Dados fixos da loja (um só lugar)
   Lidos por js/lgpd.js (rodapé, páginas legais). Para mudar um dado da loja,
   mude só aqui. CNPJ e razão social ainda são provisórios: trocar antes do lançamento.
   Se "email" ficar vazio, nenhuma página mostra linha nem link de e-mail.
   Carregado com "defer", ANTES de js/lgpd.js.
   ===================================================================== */
window.PRISMA_LOJA = Object.freeze({
  nome: 'PRISMA',
  razaoSocial: 'PRISMA (razão social a preencher)',
  cnpj: 'XX.XXX.XXX/XXX1-XX',
  endereco: Object.freeze({
    logradouro: 'Rua I',
    numero: '99',
    complemento: 'Sala 01 — 1º andar',
    bairro: 'Jardim Vitória Régia (Zona Norte)',
    cidade: 'São Paulo',
    uf: 'SP',
    cep: '02859-210'
  }),
  whatsapp: Object.freeze({ numero: '5511967429055', exibicao: '(11) 96742-9055' }),
  email: 'prismaoficial43@gmail.com',
  prazoEntregaExemplo: '7 dias úteis',
  arrependimentoDias: 7,
  atualizadoEm: '2026-12-09'
});
