/**
 * Gera fixtures pequenas da SUDECAP-BH a partir das planilhas oficiais 07/2026
 * (pacote completo: tabelas de construção e de insumos, relatórios de
 * composições de construção, de custo horário e de consultoria). Recorte:
 * serviços 01.01.13 e 01.01.20, as composições que eles usam (inclusive as de
 * custo horário de equipamentos) e os insumos delas, exceto um (componente sem
 * preço); e a composição 42.02.08, publicada igual nos relatórios de construção
 * e de consultoria. Valores copiados sem alteração.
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
fs.rmSync(DEST, { recursive: true, force: true });
fs.mkdirSync(DEST, { recursive: true });
const ler = (...nomes) => {
  const n = nomes.find((x) => fs.existsSync(path.join(ORIG, x)));
  if (!n) throw new Error(`não encontrei ${nomes.join(" / ")}`);
  return XLSX.utils.sheet_to_json(XLSX.read(fs.readFileSync(path.join(ORIG, n))).Sheets.Sheet, { header: 1, raw: true, defval: null });
};
const gravar = (n, linhas) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), "Sheet");
  XLSX.writeFile(wb, path.join(DEST, n), { bookType: "biff8" });
};
const blocosDe = (linhas) => {
  const b = new Map();
  for (let i = 3, atual = null; i < linhas.length; i++) {
    const r = linhas[i];
    if (r[0]) { atual = r[7] ? String(r[0]) : null; if (atual) b.set(atual, [r]); continue; }
    if (atual && r[1]) b.get(atual).push(r);
  }
  return b;
};

const rel = { construcao: ler("2026.07-composicoes-construcao.xls"), horario: ler("2026.07-composicoes-custo-horario.xls"), consultoria: ler("2026.07-composicoes-consultoria.xls") };
const blocos = { construcao: blocosDe(rel.construcao), horario: blocosDe(rel.horario), consultoria: blocosDe(rel.consultoria) };
const escolhidas = { construcao: new Set(), horario: new Set() };
const pilha = ["01.01.13", "01.01.20", "42.02.08"];
while (pilha.length) {
  const c = pilha.pop();
  const onde = blocos.construcao.has(c) ? "construcao" : blocos.horario.has(c) ? "horario" : null;
  if (!onde || escolhidas[onde].has(c)) continue;
  escolhidas[onde].add(c);
  for (const r of blocos[onde].get(c).slice(1)) pilha.push(String(r[1]));
}
const todos = [...escolhidas.construcao, ...escolhidas.horario];
const componentes = new Set(todos.flatMap((c) => (blocos.construcao.get(c) ?? blocos.horario.get(c)).slice(1).map((r) => String(r[1]))));
const FORA = "83.25.55"; // ventilador de mesa: fica fora das tabelas
const precisos = new Set([...todos, ...componentes].filter((c) => c !== FORA));

const recortarTabela = (linhas, manter) => {
  const usados = new Set([...manter].flatMap((c) => [c.slice(0, 2), c.slice(0, 5)]));
  return [...linhas.slice(0, 4), ...linhas.slice(4).filter((r) => r[0] && (manter.has(String(r[0])) || (!r[3] && usados.has(String(r[0])))))];
};
for (const reg of ["onerada", "desonerada"]) {
  gravar(`2026.07-tabela-de-construcao-${reg}.xls`, recortarTabela(ler(`2026.07-tabela-de-construcao-${reg}.xls`, `2026.07-construcao-${reg}.xls`), precisos));
  gravar(`2026.07-tabela-de-insumos-${reg}.xls`, recortarTabela(ler(`2026.07-tabela-de-insumos-${reg}.xls`, `2026.07-insumos-${reg}.xls`), precisos));
}
const relatorio = (cab, onde, codigos) => [...cab.slice(0, 3), ...[...codigos].sort().flatMap((c) => [...blocos[onde].get(c), Array(10).fill(null)])];
gravar("2026.07-composicoes-construcao.xls", relatorio(rel.construcao, "construcao", escolhidas.construcao));
gravar("2026.07-composicoes-custo-horario.xls", relatorio(rel.horario, "horario", escolhidas.horario));
// consultoria: a 42.02.08 (igual à de construção) e uma só de consultoria — o relatório não é usado
gravar("2026.07-composicoes-consultoria.xls", relatorio(rel.consultoria, "consultoria", ["42.02.08", "61.11.01"]));
console.log("construção", [...escolhidas.construcao].sort().join(" "), "| custo horário", [...escolhidas.horario].sort().join(" "), "| componentes", componentes.size);
