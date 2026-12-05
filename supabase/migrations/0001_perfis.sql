-- PRISMA — perfis de usuário, nome cifrado (AES-256) e limite de tentativas.
-- Regras: nenhuma tabela é acessível direto pela API; tudo passa por funções
-- com parâmetros (sem SQL montado com texto).

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Chave AES-256 (32 bytes aleatórios) guardada no Vault; nunca sai do banco.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'base64'), 'perfis_chave', 'Chave AES-256 do nome dos perfis')
where not exists (select 1 from vault.secrets where name = 'perfis_chave');

create or replace function private.chave() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'perfis_chave'
$$;

create or replace function private.cifrar(texto text) returns bytea
language sql stable security definer set search_path = '' as $$
  select extensions.pgp_sym_encrypt(texto, private.chave(), 'cipher-algo=aes256')
$$;

create or replace function private.decifrar(b bytea) returns text
language sql stable security definer set search_path = '' as $$
  select extensions.pgp_sym_decrypt(b, private.chave())
$$;

-- Perfis
create table public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  usuario text not null check (usuario ~ '^[a-z0-9._]{3,20}$'),
  nome_cifrado bytea not null,
  criado_em timestamptz not null default now()
);
create unique index perfis_usuario_unico on public.perfis (lower(usuario));

-- Tentativas de login com falha
create table public.tentativas_login (
  identificador text not null,
  em timestamptz not null default now()
);
create index tentativas_login_idx on public.tentativas_login (identificador, em);

alter table public.perfis enable row level security;
alter table public.tentativas_login enable row level security;
revoke all on public.perfis, public.tentativas_login from public, anon, authenticated;

-- Cria o perfil quando a conta é criada no Supabase Auth
create or replace function private.criar_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_nome text := btrim(coalesce(new.raw_user_meta_data->>'nome', ''));
begin
  if v_nome = '' or length(v_nome) > 80 then
    raise exception 'Nome inválido' using errcode = 'check_violation';
  end if;
  insert into public.perfis (id, usuario, nome_cifrado)
  values (new.id, lower(btrim(coalesce(new.raw_user_meta_data->>'usuario', ''))), private.cifrar(v_nome));
  return new;
end $$;

create trigger ao_criar_usuario after insert on auth.users
  for each row execute function private.criar_perfil();

-- Perfil de quem está logado (só o próprio)
create or replace function public.meu_perfil()
returns table (usuario text, nome text)
language sql stable security definer set search_path = '' as $$
  select p.usuario, private.decifrar(p.nome_cifrado)
  from public.perfis p where p.id = auth.uid()
$$;

-- Usuário/e-mail livres? (usado no aviso de cadastro)
create or replace function public.disponibilidade(p_usuario text, p_email text)
returns table (usuario_livre boolean, email_livre boolean)
language sql stable security definer set search_path = '' as $$
  select
    not exists (select 1 from public.perfis where lower(usuario) = lower(btrim(p_usuario))),
    not exists (select 1 from auth.users where lower(email) = lower(btrim(p_email)))
$$;

-- Funções internas do login (só o servidor usa)
create or replace function private.email_do_usuario(p_usuario text) returns text
language sql stable security definer set search_path = '' as $$
  select u.email::text from public.perfis p join auth.users u on u.id = p.id
  where lower(p.usuario) = lower(btrim(p_usuario))
$$;

create or replace function private.registrar_falha(p text) returns void
language sql security definer set search_path = '' as $$
  insert into public.tentativas_login (identificador) values (lower(btrim(p)));
  delete from public.tentativas_login where em < now() - interval '1 day';
$$;

create or replace function private.bloqueado(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) >= 5 from public.tentativas_login
  where identificador = lower(btrim(p)) and em > now() - interval '15 minutes'
$$;

create or replace function private.limpar_falhas(p text) returns void
language sql security definer set search_path = '' as $$
  delete from public.tentativas_login where identificador = lower(btrim(p));
$$;

-- Pontes para a Edge Function (só service_role)
create or replace function public.srv_email_do_usuario(p_usuario text) returns text
language sql stable security definer set search_path = '' as $$ select private.email_do_usuario(p_usuario) $$;
create or replace function public.srv_registrar_falha(p text) returns void
language sql security definer set search_path = '' as $$ select private.registrar_falha(p) $$;
create or replace function public.srv_bloqueado(p text) returns boolean
language sql stable security definer set search_path = '' as $$ select private.bloqueado(p) $$;
create or replace function public.srv_limpar_falhas(p text) returns void
language sql security definer set search_path = '' as $$ select private.limpar_falhas(p) $$;

-- Permissões: tira tudo de todo mundo e libera só o necessário
revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.meu_perfil(), public.disponibilidade(text, text),
  public.srv_email_do_usuario(text), public.srv_registrar_falha(text),
  public.srv_bloqueado(text), public.srv_limpar_falhas(text)
  from public, anon, authenticated;
grant execute on function public.meu_perfil() to authenticated;
grant execute on function public.disponibilidade(text, text) to anon, authenticated;
grant execute on function public.srv_email_do_usuario(text), public.srv_registrar_falha(text),
  public.srv_bloqueado(text), public.srv_limpar_falhas(text) to service_role;
