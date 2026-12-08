/* Conexão do site com o Supabase.
   Estes valores são PÚBLICOS por natureza (todo site com Supabase os expõe):
   a chave "publishable" só permite o que as regras do banco deixam. */
window.PRISMA_SUPABASE = {
  url: 'https://tulvfysmknfffsivxhty.supabase.co',
  chave: 'sb_publishable_GrsuQ94DMZgfK481xfbOJQ_T4_Omgd-',
  captcha: '0x4AAAAAAGmBoJm1VaKDgSos',   // Site Key do Cloudflare Turnstile (pública)
};
