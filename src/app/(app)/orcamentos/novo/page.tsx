import { exigirUsuario } from "@/lib/auth/sessao";
import { executor } from "@/lib/banco/servidor";
import { basesDisponiveis, rotuloBase } from "@/lib/referencia/bases";
import { listarPerfis } from "@/lib/orcamento/bdi";
import { listarCabecalhos } from "@/lib/relatorios/cabecalhos";
import { FormNovo } from "./FormNovo";

export const dynamic = "force-dynamic";

export default async function Novo() {
  const u = await exigirUsuario("ORCAMENTOS_EDITAR");
  const ex = await executor();
  const [obras, bases, perfis, cabecalhos] = await Promise.all([
    ex.consulta<{ id: string; nome: string }>(`SELECT id, nome FROM obra WHERE organizacao_id = $1 ORDER BY nome`, [u.organizacaoId]),
    basesDisponiveis(ex),
    listarPerfis(ex, true, u.organizacaoId),
    listarCabecalhos(ex, u.organizacaoId, true),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Novo orçamento</h1>
      <FormNovo
        obras={obras}
        bases={bases.filter((b) => b.publicada).map((b) => ({ revisaoId: b.revisaoId, fonte: b.fonte, rotulo: rotuloBase(b), regimes: b.regimes }))}
        perfis={perfis.map((p) => ({ id: p.id, nome: p.nome, bdi: p.bdiAplicado }))}
        cabecalhos={cabecalhos.map((c) => ({ id: c.id, nome: c.nome, padrao: c.padrao }))}
      />
    </div>
  );
}
