/**
 * Backup completo do banco de produção (Neon), com conferência.
 *
 * Funciona mesmo com a porta 5432 bloqueada: lê a produção pelo WebSocket do
 * Neon (porta 443), numa única transação somente leitura (todas as tabelas no
 * mesmo instante), grava num PostgreSQL 18 local montado com as MESMAS
 * migrações aplicadas na produção e gera o arquivo com pg_dump 18.
 *
 * Conferências (qualquer divergência aborta com erro):
 *   1. estrutura local == produção (colunas, restrições, índices, gatilhos,
 *      funções, tipos, sequências, extensões, views);
 *   2. assinatura de cada linha de cada tabela local == produção;
 *   3. o .dump é restaurado num banco novo e a assinatura confere de novo.
 *
 * Saída (numa pasta NOVA, nunca sobrescreve): o .dump, as partes de 6,5 MB
 * (limite de envio ao Google Drive pelo conector), SHA256SUMS.txt e LEIA-ME.txt.
 *
 * Uso (ver docs/BACKUP.md):
 *   PROD_DATABASE_URL="postgresql://...neon.tech/neondb?sslmode=require" \
 *   BACKUP_LOCAL_URL="postgresql://bk:bk@localhost:5433/postgres" \
 *   npx tsx scripts/backup-producao.ts <pasta-de-saída> [rótulo]
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";
import type { PoolClient } from "@neondatabase/serverless";
import { poolNeon } from "./neon-conexao";

const PG_BIN = process.env.PG18_BIN ?? "/usr/lib/postgresql/18/bin";
const PARTE = 6_500_000;
const SCHEMAS = "('public','staging')"; // neon_auth é do próprio Neon: fica de fora

type Consulta = { query: (sql: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

const FP = `
select 'col' k, table_schema||'.'||table_name||'.'||column_name||':'||data_type||':'||coalesce(udt_name,'')||':'||is_nullable||':'||coalesce(column_default,'') v from information_schema.columns where table_schema in ${SCHEMAS}
union all select 'con', n.nspname||'.'||cl.relname||':'||c.conname||':'||pg_get_constraintdef(c.oid) from pg_constraint c join pg_class cl on cl.oid=c.conrelid join pg_namespace n on n.oid=cl.relnamespace where n.nspname in ${SCHEMAS}
union all select 'idx', schemaname||'.'||indexname||':'||indexdef from pg_indexes where schemaname in ${SCHEMAS}
union all select 'trg', n.nspname||'.'||cl.relname||':'||t.tgname||':'||pg_get_triggerdef(t.oid) from pg_trigger t join pg_class cl on cl.oid=t.tgrelid join pg_namespace n on n.oid=cl.relnamespace where not t.tgisinternal and n.nspname in ${SCHEMAS}
union all select 'fun', n.nspname||'.'||p.proname||':'||md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ${SCHEMAS}
union all select 'typ', n.nspname||'.'||t.typname||':'||coalesce((select string_agg(enumlabel,',' order by enumsortorder) from pg_enum e where e.enumtypid=t.oid),'') from pg_type t join pg_namespace n on n.oid=t.typnamespace where n.nspname in ${SCHEMAS} and t.typtype in ('e','d')
union all select 'seq', schemaname||'.'||sequencename from pg_sequences where schemaname in ${SCHEMAS}
union all select 'ext', extname from pg_extension where extname <> 'pg_session_jwt'
union all select 'viw', schemaname||'.'||viewname||':'||md5(definition) from pg_views where schemaname in ${SCHEMAS}
order by 1,2`;

const TABELAS = `select n.nspname s, c.relname t from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where c.relkind in ('r','p') and n.nspname in ${SCHEMAS} order by 1,2`;

const nomeTab = (r: Record<string, unknown>) => `"${r.s}"."${r.t}"`;

async function estrutura(c: Consulta): Promise<string> {
  return (await c.query(FP)).rows.map((r) => `${r.k} ${r.v}`).join("\n");
}

async function assinatura(c: Consulta): Promise<{ texto: string; tabelas: number; linhas: number }> {
  const out: string[] = []; let linhas = 0;
  const ts = (await c.query(TABELAS)).rows;
  for (const t of ts) {
    const q = (await c.query(`select count(*)::bigint n, coalesce(sum(('x'||substr(md5(row_to_json(x)::text),1,15))::bit(60)::bigint),0)::text h from ${nomeTab(t)} x`)).rows[0];
    out.push(`${t.s}.${t.t} ${q.n} ${q.h}`); linhas += Number(q.n);
  }
  return { texto: out.join("\n"), tabelas: ts.length, linhas };
}

function falhar(msg: string, a?: string, b?: string): never {
  if (a !== undefined && b !== undefined) {
    const la = a.split("\n"), lb = new Set(b.split("\n"));
    console.error(la.filter((x) => !lb.has(x)).slice(0, 20).join("\n"));
  }
  throw new Error(msg);
}

async function local(url: string, banco: string): Promise<Client> {
  const u = new URL(url); u.pathname = "/" + banco;
  const c = new Client({ connectionString: u.toString() }); await c.connect(); return c;
}

async function main() {
  const [saidaBase, rotulo = "backup"] = process.argv.slice(2);
  const prodUrl = process.env.PROD_DATABASE_URL;
  const localUrl = process.env.BACKUP_LOCAL_URL;
  if (!saidaBase || !prodUrl || !localUrl) throw new Error("Uso: PROD_DATABASE_URL=... BACKUP_LOCAL_URL=... tsx scripts/backup-producao.ts <pasta> [rótulo]");

  const pool = poolNeon(prodUrl);
  const p: PoolClient = await pool.connect();
  const admin = new Client({ connectionString: localUrl }); await admin.connect();

  // 1. Instante e migrações da produção (uma transação só de leitura para tudo).
  await p.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const instante: Date = (await p.query("select now() agora")).rows[0].agora;
  const carimbo = instante.toISOString().replace(/[-:]/g, "").slice(0, 13) + "Z"; // 20261210T1027Z
  const saida = path.join(saidaBase, `${carimbo}-${rotulo}`);
  if (fs.existsSync(saida)) throw new Error(`Pasta já existe, não sobrescrevo: ${saida}`);
  fs.mkdirSync(saida, { recursive: true });
  const migracoes = (await p.query("select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null order by 1")).rows.map((r) => String(r.migration_name));
  console.log(`instante: ${instante.toISOString()} | migrações na produção: ${migracoes.length}`);

  // 2. Banco local novo com as mesmas migrações.
  const banco = `bk_${carimbo.toLowerCase()}`, restaurado = `${banco}_rest`;
  for (const b of [banco, restaurado]) await admin.query(`DROP DATABASE IF EXISTS ${b}`);
  await admin.query(`CREATE DATABASE ${banco}`);
  const l = await local(localUrl, banco);
  await l.query(`CREATE TABLE "_prisma_migrations" ("id" VARCHAR(36) PRIMARY KEY NOT NULL, "checksum" VARCHAR(64) NOT NULL, "finished_at" TIMESTAMPTZ, "migration_name" VARCHAR(255) NOT NULL, "logs" TEXT, "rolled_back_at" TIMESTAMPTZ, "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(), "applied_steps_count" INTEGER NOT NULL DEFAULT 0)`);
  for (const m of migracoes) await l.query(fs.readFileSync(path.join("prisma", "migrations", m, "migration.sql"), "utf8"));

  const [ep, el] = [await estrutura(p), await estrutura(l)];
  if (ep !== el) falhar("Estrutura local diferente da produção", ep, el);
  const itens = ep.split("\n").length;
  console.log(`estrutura idêntica: ${itens} itens`);

  // 3. Cópia dos dados (sem gatilhos/FK durante a carga; texto JSON sem perda de precisão).
  const tabelas = (await p.query(TABELAS)).rows;
  await l.query("BEGIN"); await l.query("SET LOCAL session_replication_role = replica");
  await l.query("TRUNCATE " + tabelas.map(nomeTab).join(", "));
  for (const t of tabelas) {
    await p.query(`DECLARE cur NO SCROLL CURSOR FOR SELECT row_to_json(x)::text j FROM ${nomeTab(t)} x`);
    for (;;) {
      const f = await p.query("FETCH 3000 FROM cur"); if (!f.rows.length) break;
      await l.query(`INSERT INTO ${nomeTab(t)} SELECT * FROM json_populate_recordset(null::${nomeTab(t)}, $1::json)`, ["[" + f.rows.map((x) => x.j).join(",") + "]"]);
    }
    await p.query("CLOSE cur");
  }
  for (const s of (await p.query(`select schemaname||'.'||sequencename q from pg_sequences where schemaname in ${SCHEMAS}`)).rows) {
    const v = (await p.query(`select last_value, is_called from ${s.q}`)).rows[0];
    await l.query("select setval($1, $2, $3)", [s.q, v.last_value, v.is_called]);
  }
  await l.query("COMMIT");

  const ap = await assinatura(p); await p.query("COMMIT"); p.release(); await pool.end();
  const al = await assinatura(l); await l.end();
  if (ap.texto !== al.texto) falhar("Dados locais diferentes da produção", ap.texto, al.texto);
  console.log(`dados idênticos: ${ap.tabelas} tabelas, ${ap.linhas} linhas`);

  // 4. pg_dump 18 e teste de restauração.
  const nome = `orsaobra-banco-producao-${carimbo}.dump`;
  const arq = path.join(saida, nome);
  const u = new URL(localUrl); u.pathname = "/" + banco;
  execFileSync(path.join(PG_BIN, "pg_dump"), [u.toString(), "-Fc", "-Z", "9", "--no-owner", "--no-privileges", "-f", arq]);
  await admin.query(`CREATE DATABASE ${restaurado}`);
  u.pathname = "/" + restaurado;
  execFileSync(path.join(PG_BIN, "pg_restore"), ["-d", u.toString(), "--no-owner", "--exit-on-error", arq]);
  const r = await local(localUrl, restaurado); const ar = await assinatura(r); await r.end();
  if (ar.texto !== ap.texto) falhar("Restauração do .dump diferente da produção", ap.texto, ar.texto);
  console.log("restauração do .dump confere com a produção");
  for (const b of [banco, restaurado]) await admin.query(`DROP DATABASE ${b}`);
  await admin.end();

  // 5. Partes para o Drive + SHA-256 + LEIA-ME.
  const buf = fs.readFileSync(arq);
  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const somas = [`${sha(buf)}  ${nome}  (arquivo juntado)`];
  const partes: string[] = [];
  for (let i = 0, n = 0; i < buf.length; i += PARTE, n++) {
    const pn = `${nome}.parte${String(n).padStart(2, "0")}`; const pb = buf.subarray(i, i + PARTE);
    fs.writeFileSync(path.join(saida, pn), pb); partes.push(pn); somas.push(`${sha(pb)}  ${pn}`);
  }
  fs.writeFileSync(path.join(saida, "SHA256SUMS.txt"), somas.join("\n") + "\n");
  fs.writeFileSync(path.join(saida, "LEIA-ME.txt"), [
    `BACKUP DO BANCO DE PRODUÇÃO — Orçamento de Obras (${rotulo})`,
    `Instante dos dados: ${instante.toISOString()} (UTC)`,
    `Migrações aplicadas na produção: ${migracoes.length} (última: ${migracoes.at(-1)})`,
    `Conteúdo: schemas public e staging, ${ap.tabelas} tabelas, ${ap.linhas} linhas. Fora: neon_auth (do próprio Neon).`,
    "",
    `Arquivo: ${nome} (${buf.length} bytes, pg_dump custom, PostgreSQL 18), dividido em ${partes.length} partes.`,
    `Juntar (Linux/Mac):  cat ${nome}.parte* > ${nome}`,
    `Juntar (Windows):    copy /b ${partes.join("+")} ${nome}`,
    `Restaurar num banco VAZIO:  pg_restore --no-owner -d "postgresql://USUARIO:SENHA@HOST/BANCO" ${nome}`,
    "",
    `Conferido: estrutura idêntica à produção (${itens} itens); assinatura de todas as linhas idêntica;`,
    "o .dump foi restaurado num banco novo e conferiu de novo.",
    "",
    "SHA-256:", ...somas, "",
  ].join("\n"));
  console.log(`pronto: ${saida} (${partes.length} partes)`);
}

main().catch((e) => { console.error("ERRO:", e instanceof Error ? e.message : e); process.exit(1); });
