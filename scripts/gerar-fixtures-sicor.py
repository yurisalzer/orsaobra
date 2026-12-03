"""
Gera amostras reduzidas (dados reais) do pacote SICOR-MG para os testes.
Uso: python3 -I scripts/gerar-fixtures-sicor.py <pasta com os XLSX extraídos> tests/fixtures/sicor
Mantém nomes oficiais, a aba "Relatório" com o cabeçalho (região, mês), os
títulos de grupo e os blocos completos das composições escolhidas e das
composições auxiliares que elas usam (até dois níveis).
"""
import os, re, sys, openpyxl

origem, destino = sys.argv[1], sys.argv[2]
ESCOLHIDOS = ["ED-13279", "ED-19753", "ED-19754", "RO-00206", "CO-27336", "RO-00616"]
COD = re.compile(r"^(ED|RO|CO)-\d+$")

def linhas(nome):
    wb = openpyxl.load_workbook(os.path.join(origem, nome), read_only=True, data_only=True)
    return [tuple(r) for r in wb["Relatório"].iter_rows(values_only=True)]

def gravar(nome, rows):
    os.makedirs(destino, exist_ok=True)
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Relatório"
    for r in rows: ws.append(list(r))
    wb.save(os.path.join(destino, nome))

def blocos(rows):
    """código → (início, fim) de cada bloco, do título "RELATÓRIO…" até antes do próximo."""
    inicios = [i for i, r in enumerate(rows) if isinstance(r[0], str) and r[0].startswith("RELATÓRIO DE COMPOSIÇÃO")]
    out = {}
    for k, i in enumerate(inicios):
        fim = inicios[k + 1] if k + 1 < len(inicios) else len(rows)
        for j in range(i, fim):
            r = rows[j][0]
            if isinstance(r, str) and r.startswith("Serviço:"):
                out[re.match(r"Serviço:\s*(\S+)", r).group(1)] = (i, fim)
                break
    return out

for reg in ["SEM", "COM"]:
    nc = f"202607_LESTE_{reg}_DESONERACAO_XLS_COMPOSICAO.xlsx"
    ns = f"202607_LESTE_{reg}_DESONERACAO_XLS_SERVICOS.xlsx"
    rc = linhas(nc); bc = blocos(rc)
    escolhidos = list(ESCOLHIDOS)
    for _ in range(2):  # auxiliares usados (dois níveis)
        for c in list(escolhidos):
            i, f = bc[c]
            for r in rc[i:f]:
                m = re.match(r"^((?:ED|RO|CO)-\d+) ", r[0]) if isinstance(r[0], str) else None
                if m and m.group(1) in bc and m.group(1) not in escolhidos: escolhidos.append(m.group(1))
    saida = rc[:31]
    for c in sorted(escolhidos, key=lambda c: bc[c][0]):
        i, f = bc[c]; saida += rc[i:f]
    gravar(nc, saida)
    rs = linhas(ns)
    cab = next(i for i, r in enumerate(rs) if r[0] == "CÓDIGO")
    saida, grupo = list(rs[:cab + 1]), None
    for r in rs[cab + 1:]:
        if isinstance(r[0], (int, float)): grupo = r; continue
        if isinstance(r[0], str) and r[0] in ESCOLHIDOS:
            if grupo: saida.append(grupo); grupo = None
            saida.append(r)
    gravar(ns, saida)
    print(reg, "composições:", len(escolhidos), sorted(escolhidos))
