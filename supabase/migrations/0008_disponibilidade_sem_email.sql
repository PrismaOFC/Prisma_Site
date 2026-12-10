-- Fecha a enumeração de e-mails: a função pública só diz se o usuário está livre.
-- E-mail repetido continua detectado pelo signUp (identities vazio).
drop function public.disponibilidade(text, text);

create function public.disponibilidade(p_usuario text)
returns table (usuario_livre boolean)
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.perfis where lower(usuario) = lower(btrim(p_usuario)))
$$;

revoke execute on function public.disponibilidade(text) from public;
grant execute on function public.disponibilidade(text) to anon, authenticated;
