-- Chave primária na tabela de tentativas (recomendação de desempenho do Supabase)
alter table public.tentativas_login add column id bigint generated always as identity primary key;
