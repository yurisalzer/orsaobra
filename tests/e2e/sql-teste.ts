// Executa no banco de TESTE os comandos SQL recebidos pela entrada padrão (usado pelos testes de navegador).
import { prisma } from "../db/ajuda";

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (!/\/[a-z0-9_]*_test(\?|$)/.test(url)) throw new Error("Recusado: só roda no banco de teste (*_test).");
  let sql = "";
  for await (const parte of process.stdin) sql += parte;
  await prisma.$transaction(sql.split(";").map((c) => c.trim()).filter(Boolean).map((c) => prisma.$executeRawUnsafe(c)));
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
