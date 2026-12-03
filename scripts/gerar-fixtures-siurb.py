"""
Gera amostras reduzidas (dados reais) do pacote SIURB-SP para os testes.
Uso: python3 -I scripts/gerar-fixtures-siurb.py <pasta com as planilhas extraídas> tests/fixtures/siurb
Mantém as 4 linhas de cabeçalho (secretaria, título com regime e data-base,
colunas), os títulos de grupo dos serviços escolhidos, os blocos completos
das composições escolhidas e os insumos/mão de obra/equipamentos que usam.
Grava em XLSX (o adaptador reconhece as planilhas pelo conteúdo).
"""
import glob, os, sys, openpyxl, xlrd

origem, destino = sys.argv[1], sys.argv[2]
EDIF = ["1001001", "1001002", "2001001"]
INFRA = ["1009000", "2001001", "3016001", "3016002"]
AUX = ["10501"]

def rows(padrao):
    p = glob.glob(os.path.join(origem, padrao))[0]
    if p.endswith(".xlsx"):
        return [list(r) for r in openpyxl.load_workbook(p, read_only=True, data_only=True).worksheets[0].iter_rows(values_only=True)]
    sh = xlrd.open_workbook(p).sheet_by_index(0)
    return [[sh.cell_value(r, c) for c in range(sh.ncols)] for r in range(sh.nrows)]

def cod(v):
    if isinstance(v, float) and v.is_integer(): return str(int(v))
    return str(v).strip() if v not in (None, "") else None

def gravar(nome, linhas):
    os.makedirs(destino, exist_ok=True)
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Planilha"
    for l in linhas: ws.append([None if v == "" else v for v in l])
    wb.save(os.path.join(destino, nome))

usados = set()
def composicoes(padrao, nome, escolhidos):
    rs = rows(padrao); out = rs[:4]; dentro = False
    for r in rs[4:]:
        c = cod(r[0])
        if c: dentro = c in escolhidos
        if dentro:
            out.append(r)
            if not c and cod(r[2]): usados.add(cod(r[2]))
    gravar(nome, out)

def tabela(padrao, nome, escolhidos, cab=3):
    rs = rows(padrao); out = rs[:cab]; titulo = []
    for r in rs[cab:]:
        c = cod(r[0])
        if not c: continue
        if r[3] in ("", None, ".") and r[2] in ("", None, "."): titulo.append(r); continue
        if c in escolhidos:
            out += titulo; titulo = []; out.append(r)
    gravar(nome, out)

composicoes("*Comp Custos Unit EDIF*", "SEM Des Comp Custos Unit EDIF.xlsx", EDIF)
composicoes("*Comp Custos Unit  INFRA*", "SEM Des Comp Custos Unit INFRA.xlsx", INFRA)
composicoes("*Auxiliares*", "SEM Des Composicoes Auxiliares.xlsx", AUX)
tabela("*Custos Unit EDIF*", "SEM Des Custos Unit EDIF.xlsx", EDIF)
tabela("*Custos Unit INFRA*", "SEM Des Custos Unit INFRA.xlsx", INFRA)
tabela("*Insumos*", "SEM Des Insumos.xlsx", usados | set(AUX))
tabela("*Horista*", "SEM Des Mobra Horista.xlsx", usados, cab=4)
tabela("*Mensalista*", "SEM Des Mobra Mensalista.xlsx", usados, cab=4)
tabela("*Equip - Custos*", "SEM Des Equip Custos Unit.xlsx", usados, cab=4)
print("insumos usados:", sorted(usados))
