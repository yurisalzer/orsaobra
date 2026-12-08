/**
 * Gera fixtures pequenas da SUDECAP-BH a partir das planilhas oficiais 07/2026
 * (recorte: serviços 01.01.13 e 01.01.20, as composições que eles usam e os
 * insumos delas, exceto um, para testar componente sem preço). Valores copiados
 * sem alteração.
 * Uso: node scripts/gerar-fixtures-sudecap.mjs <pasta com os XLS oficiais>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
XLSX.set_fs(fs);
const ORIG = process.argv[2];
const DEST = path.join(__dirname, "../tests/fixtures/sudecap");
fs.mkdirSync(DEST, { recursive: true });
const ler = (n) => XLSX.utils.sheet_to_json(XLSX.read(fs.readFileSync(path.join(ORIG, n))).Sheets.Sheet, { header: 1, raw: true, defval: null });
const gravar = (n, linhas) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), "Sheet");
  XLSX.writeFile(wb, path.join(DEST, n), { bookType: "biff8" });
};

// composições: blocos dos serviços escolhidos e das composições usadas por eles
const cpu = ler("2026.07-composicoes-construcao.xls");
const blocos = new Map();
for (let i = 3, atual = null; i < cpu.length; i++) {
  const r = cpu[i];
  if (r[0]) { atual = r[7] ? String(r[0]) : null; if (atual) blocos.set(atual, [r]); continue; }
  if (atual && r[1]) blocos.get(atual).push(r);
}
const servicos = new Set();
const pilha = ["01.01.13", "01.01.20"];
while (pilha.length) {
  const c = pilha.pop();
  if (servicos.has(c)) continue;
  servicos.add(c);
  for (const r of (blocos.get(c) ?? []).slice(1)) if (blocos.has(String(r[1]))) pilha.push(String(r[1]));
}
const componentes = new Set([...servicos].flatMap((c) => blocos.get(c).slice(1).map((r) => String(r[1]))));
const FORA = "83.25.55"; // ventilador de mesa: fica fora da tabela de insumos
// componentes procurados nas duas tabelas (custos horários de equipamento "50.xx" ficam na de construção)
const precisos = new Set([...servicos, ...componentes].filter((c) => c !== FORA));

const recortarTabela = (n, manter) => {
  const l = ler(n);
  const usados = new Set([...manter].flatMap((c) => [c.slice(0, 2), c.slice(0, 5)]));
  return [...l.slice(0, 4), ...l.slice(4).filter((r) => r[0] && (manter.has(String(r[0])) || (!r[3] && usados.has(String(r[0])))))];
};
for (const reg of ["onerada", "desonerada"]) {
  gravar(`2026.07-tabela-de-construcao-${reg}.xls`, recortarTabela(`2026.07-construcao-${reg}.xls`, precisos));
  gravar(`2026.07-tabela-de-insumos-${reg}.xls`, recortarTabela(`2026.07-insumos-${reg}.xls`, precisos));
}
const ordem = [...servicos].sort();
gravar("2026.07-composicoes-construcao.xls", [...cpu.slice(0, 3), ...ordem.flatMap((c) => [...blocos.get(c), Array(10).fill(null)])]);
console.log("serviços", ordem.join(" "), "| componentes", componentes.size, "| fora", FORA, componentes.has(FORA));
