-- Correções da revisão final:
-- 1) Limite de tentativas atômico (trava por identificador) e com chave única
--    por conta (o servidor passa o e-mail resolvido), sem contar falhas do Supabase.
-- 2) Contas não confirmadas há mais de 48h são apagadas (libera e-mail/usuário).

create or replace function private.reservar_tentativa(p text)
returns table (bloqueado boolean, tentativa bigint)
language plpgsql security definer set search_path = '' as $$
declare
  v_id text := lower(btrim(p));
  v_tentativa bigint;
  v_total int;
begin
  perform pg_advisory_xact_lock(hashtext('tentativas:' || v_id));
  select count(*) into v_total from public.tentativas_login
   where identificador = v_id and em > now() - interval '15 minutes';
  if v_total >= 5 then
    return query select true, null::bigint;
    return;
  end if;
  insert into public.tentativas_login (identificador) values (v_id) returning id into v_tentativa;
  delete from public.tentativas_login where em < now() - interval '1 day';
  return query select false, v_tentativa;
end $$;

create or replace function private.desfazer_tentativa(p_id bigint) returns void
language sql security definer set search_path = '' as $$
  delete from public.tentativas_login where id = p_id;
$$;

create or replace function private.limpar_nao_confirmados() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users
   where email_confirmed_at is null and created_at < now() - interval '48 hours';
$$;

create or replace function public.srv_reservar_tentativa(p text)
returns table (bloqueado boolean, tentativa bigint)
language sql security definer set search_path = '' as $$ select * from private.reservar_tentativa(p) $$;
create or replace function public.srv_desfazer_tentativa(p_id bigint) returns void
language sql security definer set search_path = '' as $$ select private.desfazer_tentativa(p_id) $$;

-- Pontes antigas não são mais usadas pela Edge Function
drop function if exists public.srv_bloqueado(text);
drop function if exists public.srv_registrar_falha(text);

revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.srv_reservar_tentativa(text), public.srv_desfazer_tentativa(bigint) from public, anon, authenticated;
grant execute on function public.srv_reservar_tentativa(text), public.srv_desfazer_tentativa(bigint) to service_role;

-- Agendamento: a cada hora, apaga contas não confirmadas com mais de 48h
create extension if not exists pg_cron;
select cron.schedule('limpar-nao-confirmados', '17 * * * *', 'select private.limpar_nao_confirmados()');
