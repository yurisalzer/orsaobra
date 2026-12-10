import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { executorPg, type Executor } from "@/lib/banco/executor";
import { MODELOS, type Permissao } from "@/lib/auth/permissoes";
import { dataPorExtenso, painelInicio, quandoAtualizado } from "@/lib/inicio";
import { criarObra, criarOrcamento } from "@/lib/orcamento/servico";
import { prisma } from "./ajuda";
import { carregarAmostras } from "./carga";
import { ORGANIZACAO_PADRAO_ID as ORG } from "@/lib/organizacoes/padrao";

let ex: Executor;
let admin: string;
let revisoes: Record<string, string>;

beforeAll(async () => {
  ex = await executorPg(process.env.DATABASE_URL!);
  ({ usuarioId: admin, revisoes } = await carregarAmostras(ex));
});
afterAll(async () => { await ex.encerrar?.(); await prisma.$disconnect(); });

describe("página inicial", () => {
  it("indicadores, bases vigentes e trabalhos recentes só do que o usuário pode abrir", async () => {
    const ana = (await prisma.usuario.create({ data: { email: "ana@t.com", nome: "Ana", senhaHash: "x" } })).id;
    const perm = MODELOS[1].permissoes as Permissao[];
    const obra = await criarObra(ex, { nome: "Escola" }, admin, ORG);
    await criarOrcamento(ex, { obraId: obra, titulo: "Do administrador", bases: [{ baseRevisaoId: revisoes.EMOP, regime: "SEM_DESONERACAO" }] }, admin);
    await criarOrcamento(ex, { obraId: obra, titulo: "Da Ana", bases: [{ baseRevisaoId: revisoes.EMOP, regime: "SEM_DESONERACAO" }] }, ana);

    const pa = await painelInicio(ex, { id: admin, permissoes: MODELOS[2].permissoes, organizacaoId: ORG });
    expect(pa.indicadores).toMatchObject({ obras: 1, orcamentosEmElaboracao: 2, orcamentosFechados: 0, contratosVigentes: 0, medicoesAbertas: 0 });
    expect(pa.recentes.map((r) => r.titulo).sort()).toEqual(["Da Ana", "Do administrador"]);
    expect(pa.recentes[0]).toMatchObject({ tipo: "ORCAMENTO", situacao: "EM_ELABORACAO", href: expect.stringMatching(/^\/orcamentos\/revisao\//) });
    expect(pa.vigentes.map((b) => b.fonte).sort()).toEqual(["EMOP", "SINAPI"]);
    expect(pa.basesPublicadas).toBe(2);

    const pn = await painelInicio(ex, { id: ana, permissoes: perm, organizacaoId: ORG });
    expect(pn.recentes.map((r) => r.titulo)).toEqual(["Da Ana"]);
    expect(pn.pendentes).toEqual([]); // não é administrador
  });

  it("datas no fuso de Brasília", () => {
    const agora = new Date("2026-12-07T15:00:00Z");
    expect(dataPorExtenso(agora)).toBe("Segunda-feira, 7 de dezembro de 2026");
    expect(quandoAtualizado("2026-12-07T13:05:00Z", agora)).toBe("hoje, 10:05");
    expect(quandoAtualizado("2026-12-06T13:05:00Z", agora)).toBe("ontem");
    expect(quandoAtualizado("2026-11-20T13:05:00Z", agora)).toBe("20/11/2026");
  });
});
