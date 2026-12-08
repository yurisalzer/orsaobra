/**
 * Nome de exibição das fontes oficiais. O código interno (gravado no banco e
 * usado nos endereços) continua o mesmo; só o rótulo mostrado ao usuário muda.
 * URBEL e SUDECAP: catálogos independentes da Prefeitura de Belo Horizonte.
 */
const EXIBICAO: Record<string, string> = { URBEL: "URBEL-BH", SUDECAP: "SUDECAP-BH" };

export const nomeFonte = (codigo: string): string => EXIBICAO[codigo] ?? codigo;
