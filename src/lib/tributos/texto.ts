/** Maiúsculas sem acentos e com espaços simples, para comparar classes publicadas. */
export function normalizar(s: string | null | undefined): string {
  return (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
}
