-- Contagens usadas para conferir o backup: roda na produção (no mesmo
-- instante do pg_dump) e no banco restaurado; as duas saídas têm de ser iguais.
-- Fica de fora o que é do próprio Neon (schemas neon_auth e auth, extensão
-- pg_session_jwt), que também fica fora do pg_dump.
SELECT linha FROM (
  SELECT 'tabela|' || format('%s.%s', table_schema, table_name) || '|' ||
         (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text AS linha
    FROM information_schema.tables
   WHERE table_schema IN ('public', 'staging') AND table_type = 'BASE TABLE'
  UNION ALL
  SELECT 'estrutura|indices|' || count(*) FROM pg_indexes WHERE schemaname IN ('public', 'staging')
  UNION ALL
  SELECT 'estrutura|restricoes|' || count(*)
    FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
   WHERE n.nspname IN ('public', 'staging')
  UNION ALL
  SELECT 'estrutura|gatilhos|' || count(*)
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname IN ('public', 'staging') AND NOT t.tgisinternal
  UNION ALL
  SELECT 'estrutura|funcoes|' || count(*)
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname IN ('public', 'staging')
     AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
  UNION ALL
  SELECT 'estrutura|views|' || count(*) FROM pg_views WHERE schemaname IN ('public', 'staging')
  UNION ALL
  SELECT 'estrutura|sequencias|' || count(*) FROM pg_sequences WHERE schemaname IN ('public', 'staging')
  UNION ALL
  SELECT 'estrutura|extensoes|' || coalesce(string_agg(extname, ',' ORDER BY extname), '')
    FROM pg_extension WHERE extname NOT IN ('plpgsql', 'pg_session_jwt')
  UNION ALL
  SELECT 'migracoes|' || count(*) FROM public._prisma_migrations WHERE finished_at IS NOT NULL
) x
ORDER BY linha;
