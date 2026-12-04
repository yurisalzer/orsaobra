"""
Gera amostras reduzidas (dados reais) do pacote DER-ES para os testes.
Uso: python3 -I scripts/gerar-fixtures-deres.py <pasta com os 3 XLSX extraídos> tests/fixtures/deres
Mantém o cabeçalho oficial de cada planilha (órgão, título, tabela, data-base),
os blocos completos das composições escolhidas e das que elas usam (até dois
níveis), as linhas desses serviços na planilha orçamentária com os títulos de
grupo, e os insumos usados pelas composições, com as categorias.
"""
import glob, os, re, sys, openpyxl

origem, destino = sys.argv[1], sys.argv[2]
ESCOLHIDOS = ["010201", "010512", "071101", "050212", "990223"]
SECOES = ("Equipamento", "Mão-de-obra", "Itens de incidência", "Material", "Serviços", "Itens de transporte")

def cod(v):
    if v is None: return None
    s = re.sub(r'^="|"$|^\'|^"', "", str(v).strip())
    return s or None

def arquivo(parte):
    return [f for f in glob.glob(os.path.join(origem, "*.xlsx")) if parte in f][0]

def linhas(f):
    wb = openpyxl.load_workbook(f, read_only=True)
    ws = wb.active
    return ws.title, [tuple(r) for r in ws.iter_rows(values_only=True)]

def gravar(f, titulo, rows):
    os.makedirs(destino, exist_ok=True)
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = titulo
    for r in rows:
        ws.append(list(r))
        for cel in ws[ws.max_row]:  # códigos ="010201" são texto no original, não fórmula
            if isinstance(cel.value, str) and cel.value.startswith("="): cel.data_type = "s"
    nome = os.path.basename(f).replace("#U00c7", "Ç").replace("#U00d5", "Õ")
    wb.save(os.path.join(destino, nome))

# composições
fc = arquivo("composicoes"); tc, rc = linhas(fc)
inicios = [i for i, r in enumerate(rc) if r[0] == "Planilha:\xa0"] + [len(rc)]
blocos = {}
for a, b in zip(inicios, inicios[1:]):
    blocos[str(rc[a + 1][1]).split(" - ")[0].strip()] = (a, b)

def itens(c):
    a, b = blocos[c]; sec = None
    for r in rc[a:b]:
        if r[0] in SECOES: sec = r[0]; continue
        if isinstance(r[0], str) and r[0].startswith("("): sec = None; continue
        if sec and any(x is not None for x in r): yield sec, r

escolhidos = list(ESCOLHIDOS)
for _ in range(2):
    for c in list(escolhidos):
        for sec, r in itens(c):
            x = cod(r[5]) if sec == "Serviços" else None
            if x and x in blocos and x not in escolhidos: escolhidos.append(x)
saida = rc[:inicios[0]]
for c in sorted(escolhidos, key=lambda c: blocos[c][0]):
    a, b = blocos[c]; saida += rc[a:b]
gravar(fc, tc, saida)

insumos, servicos = set(), set(escolhidos)
for c in escolhidos:
    for sec, r in itens(c):
        if sec in ("Equipamento", "Mão-de-obra"): insumos.add(cod(r[3]))
        elif sec == "Material": insumos.add(cod(r[5]))
        elif sec == "Serviços": servicos.add(cod(r[5]))
insumos.add("210101")

def com_grupos(rows, inicio, manter):
    out = []
    for r in rows[inicio:]:
        c = cod(r[0])
        if c is None or not re.fullmatch(r"\d+", c or ""):
            out.append(r); continue  # categorias, cabeçalhos, linhas vazias
        if c in manter or (len(c) < 6 and any(m.startswith(c) for m in manter)): out.append(r)
    # tira linhas vazias repetidas
    return [r for k, r in enumerate(out) if any(x is not None for x in r) or (k and any(x is not None for x in out[k - 1]))]

fs = arquivo("servicos"); ts, rs = linhas(fs)
cab = next(i for i, r in enumerate(rs) if r[0] == "Item") + 1
gravar(fs, ts, rs[:cab] + com_grupos(rs, cab, servicos))

fi = arquivo("insumos"); ti, ri = linhas(fi)
cab = next(i for i, r in enumerate(ri) if isinstance(r[0], str) and r[0].startswith("Categoria"))
gravar(fi, ti, ri[:cab] + com_grupos(ri, cab, insumos))
print("composições:", len(escolhidos), "serviços:", len(servicos), "insumos:", len(insumos))
