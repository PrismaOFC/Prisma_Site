/* Cliente do Supabase usado pelo site (window.sb).
   Depende de js/vendor/supabase.js e js/config.js carregados antes. */
window.sb = window.supabase.createClient(window.PRISMA_SUPABASE.url, window.PRISMA_SUPABASE.chave, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
