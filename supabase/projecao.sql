-- Flag PROJEÇÃO na tabela `lancamentos`.
-- Executar uma vez no Supabase: Dashboard → SQL Editor → colar e rodar.
--
-- Lançamentos com projecao = true são parcelas futuras geradas pelo app a
-- partir das parcelas já lançadas. O app as cria, atualiza e remove sozinho
-- (por exemplo, quando a fatura real com aquela parcela é importada).

alter table public.lancamentos
  add column if not exists projecao boolean not null default false;

create index if not exists lancamentos_projecao_idx
  on public.lancamentos (projecao)
  where projecao;

-- Conferência: deve mostrar a coluna com default false
select column_name, data_type, column_default, is_nullable
from information_schema.columns
where table_schema = 'public' and table_name = 'lancamentos' and column_name = 'projecao';
