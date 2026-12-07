-- Controle de acesso à tabela `lancamentos`.
-- Executar uma vez no Supabase: Dashboard → SQL Editor → colar e rodar.
--
-- Os e-mails autorizados ficam na tabela `usuarios_permitidos` (não neste
-- arquivo, que é público). Para liberar alguém:
--   insert into public.usuarios_permitidos (email) values ('pessoa@exemplo.com');
-- e convidar a pessoa em Authentication → Users → Invite user.

-- 1. Lista de e-mails autorizados (invisível pela API: RLS ligado e sem políticas)
create table if not exists public.usuarios_permitidos (
  email text primary key check (email = lower(email))
);
alter table public.usuarios_permitidos enable row level security;
revoke all on public.usuarios_permitidos from anon, authenticated;

-- 2. Função que verifica se o usuário logado está na lista
create or replace function public.usuario_permitido()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.usuarios_permitidos
    where email = lower(auth.jwt() ->> 'email')
  );
$$;
revoke execute on function public.usuario_permitido() from public, anon;
grant execute on function public.usuario_permitido() to authenticated;

-- 3. RLS na tabela de lançamentos
alter table public.lancamentos enable row level security;

-- Remove TODAS as políticas existentes em `lancamentos` (inclusive as que
-- liberavam acesso anônimo) antes de criar a nova.
do $$
declare p record;
begin
  for p in select policyname from pg_policies
           where schemaname = 'public' and tablename = 'lancamentos'
  loop
    execute format('drop policy %I on public.lancamentos', p.policyname);
  end loop;
end $$;

create policy "familia acessa lancamentos" on public.lancamentos
  for all to authenticated
  using ((select public.usuario_permitido()))
  with check ((select public.usuario_permitido()));

revoke all on public.lancamentos from anon;

-- 4. Conferência: deve listar só a política acima
select policyname, roles, cmd from pg_policies
where schemaname = 'public' and tablename = 'lancamentos';
