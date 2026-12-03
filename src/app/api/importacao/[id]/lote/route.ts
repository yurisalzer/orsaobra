import { z } from "zod";
import { temPermissao, usuarioAtual } from "@/lib/auth/sessao";
import { executor } from "@/lib/banco/servidor";
import { ErroImportacao, gravarLoteTexto, LIMITE_TEXTO_LOTE } from "@/lib/importacao/servico";

export const dynamic = "force-dynamic";

const resposta = (status: number, corpo: { ok: boolean; erro?: string; codigo?: string; gravados?: number }) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

/**
 * Recebe um lote da importação (JSON gerado no navegador) e o grava no
 * staging sem convertê-lo aqui: o texto vai direto ao banco. Substitui a
 * ação de servidor para os lotes, cuja decodificação estourava o limite de
 * processamento por requisição do Worker na Cloudflare.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await usuarioAtual();
  if (!u) return resposta(401, { ok: false, erro: "Sessão expirada: entre novamente." });
  if (!temPermissao(u, "IMPORTACAO")) return resposta(403, { ok: false, erro: "Você não tem permissão para importar bases." });
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return resposta(404, { ok: false, erro: "Importação não encontrada." });
  const texto = await req.text();
  if (texto.length > LIMITE_TEXTO_LOTE) return resposta(413, { ok: false, erro: "Lote grande demais.", codigo: "LOTE" });
  try {
    const r = await gravarLoteTexto(await executor(), id, texto);
    // resumo nos registros do servidor (diagnóstico): tamanho do lote e registros gravados
    console.log(`lote importação ${id}: ${texto.length} bytes, ${r.gravados}/${r.esperados} registros`);
    return resposta(200, { ok: true, gravados: r.gravados });
  } catch (e) {
    if (e instanceof ErroImportacao) return resposta(422, { ok: false, erro: e.message, codigo: e.codigo });
    const msg = (e as Error).message ?? "";
    console.error(`lote importação ${id}: ${texto.length} bytes, início ${JSON.stringify(texto.slice(0, 60))}: ${msg}`);
    if (/não está recebendo dados|Lote inválido|Lote gravado pela metade|Lote grande demais/.test(msg)) return resposta(422, { ok: false, erro: msg.replace(/^.*?ERROR:\s*/, "") });
    console.error(e);
    return resposta(500, { ok: false, erro: "Falha ao gravar o lote." });
  }
}
