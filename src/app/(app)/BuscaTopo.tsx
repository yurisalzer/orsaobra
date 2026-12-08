import { nomeFonte } from "@/lib/referencia/fontes";

/**
 * Busca de insumos e composições no topo de todas as páginas: leva à Consulta
 * de preços (todas as bases publicadas ou só a escolhida).
 */
export function BuscaTopo({ fontes }: { fontes: { codigo: string; nome: string }[] }) {
  return (
    <form action="/consulta" role="search"
      className="flex min-w-0 flex-1 items-center rounded-lg border border-slate-300 bg-slate-50 py-1 pl-3 pr-1 lg:max-w-3xl">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 flex-none text-slate-500" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input name="q" aria-label="Pesquisa rápida de insumo ou composição" placeholder="Pesquisar insumo ou composição — código ou descrição"
        className="min-w-0 flex-1 bg-transparent px-2 py-1 text-sm outline-none placeholder:text-slate-400" />
      <select name="fonte" aria-label="Base da pesquisa rápida" defaultValue=""
        className="hidden w-40 flex-none truncate border-l border-slate-200 bg-transparent px-2 text-sm text-slate-600 outline-none sm:block">
        <option value="">Todas as bases</option>
        {fontes.map((f) => <option key={f.codigo} value={f.codigo}>{f.codigo === nomeFonte(f.codigo) ? f.nome.split(" — ")[0] : nomeFonte(f.codigo)}</option>)}
      </select>
      <button type="submit" className="flex-none rounded-md bg-marca-600 px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">Pesquisar</button>
    </form>
  );
}
