-- Exclusão da própria conta. Só apaga a conta de quem está logado (auth.uid()).
-- Apagar de auth.users remove em cascata o perfil, sessões e identidades;
-- as tentativas de login da conta são apagadas aqui. E-mail e usuário ficam livres.
create or replace function public.excluir_minha_conta() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := auth.uid();
  v_email text;
  v_usuario text;
begin
  if v_id is null then
    raise exception 'Não autenticado' using errcode = 'insufficient_privilege';
  end if;
  select lower(u.email), p.usuario into v_email, v_usuario
    from auth.users u left join public.perfis p on p.id = u.id where u.id = v_id;
  delete from public.tentativas_login where identificador in (v_email, v_usuario);
  delete from auth.users where id = v_id;
end $$;

revoke execute on function public.excluir_minha_conta() from public, anon, authenticated;
grant execute on function public.excluir_minha_conta() to authenticated;
