import type { Adaptador } from "../tipos";
import { adaptadorEmopDbf } from "./emop-dbf";
import { adaptadorEmopXlsx } from "./emop-xlsx";
import { adaptadorScoXlsx } from "./sco-xlsx";
import { adaptadorSicorXlsx } from "./sicor-xlsx";
import { adaptadorSudecapXls, adaptadorUrbelXls } from "./pbh-xls";
import { adaptadorSiurbXls } from "./siurb-xls";
import { adaptadorDerEsXlsx } from "./deres-xlsx";
import { adaptadorSicroXlsx } from "./sicro-xlsx";
import { adaptadorSinapiXlsx2025 } from "./sinapi-xlsx-2025";

/**
 * Adaptadores disponíveis. Quando a fonte mudar o layout, crie um novo
 * adaptador (com nova versão) e adicione aqui — os antigos continuam
 * servindo para reimportar competências antigas.
 */
export const ADAPTADORES: Adaptador[] = [adaptadorSinapiXlsx2025, adaptadorEmopDbf, adaptadorEmopXlsx, adaptadorSicroXlsx, adaptadorScoXlsx, adaptadorSicorXlsx, adaptadorUrbelXls, adaptadorSudecapXls, adaptadorSiurbXls, adaptadorDerEsXlsx];

export function adaptadorPorId(id: string): Adaptador | undefined {
  return ADAPTADORES.find((a) => a.id === id);
}
