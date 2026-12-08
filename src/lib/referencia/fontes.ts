/**
 * Nome de exibição das fontes oficiais. O código interno (gravado no banco e
 * usado nos endereços) continua o mesmo; só o rótulo mostrado ao usuário muda.
 * URBEL: catálogo da URBEL (Belo Horizonte), independente da SUDECAP.
 */
const EXIBICAO: Record<string, string> = { URBEL: "URBEL-BH" };

export const nomeFonte = (codigo: string): string => EXIBICAO[codigo] ?? codigo;
