-- Multiorganização — etapa 2 (isolamento).
-- O servidor passa a gravar a organização dona de cada registro; o banco deixa
-- de supor a organização padrão (Macaé) e recusa registro sem dono.
ALTER TABLE obra ALTER COLUMN organizacao_id DROP DEFAULT;
ALTER TABLE empresa ALTER COLUMN organizacao_id DROP DEFAULT;
ALTER TABLE item_proprio ALTER COLUMN organizacao_id DROP DEFAULT;
ALTER TABLE bdi_perfil ALTER COLUMN organizacao_id DROP DEFAULT;
ALTER TABLE cabecalho_relatorio ALTER COLUMN organizacao_id DROP DEFAULT;

-- Cabeçalhos: nome único e um só padrão POR ORGANIZAÇÃO.
DROP INDEX cabecalho_relatorio_nome_key;
CREATE UNIQUE INDEX cabecalho_relatorio_nome_key ON cabecalho_relatorio (organizacao_id, lower(nome));
DROP INDEX cabecalho_relatorio_um_padrao;
CREATE UNIQUE INDEX cabecalho_relatorio_um_padrao ON cabecalho_relatorio (organizacao_id) WHERE padrao;

-- Número do contrato: único POR ORGANIZAÇÃO (a da obra). O contrato não tem a
-- coluna da organização, por isso a regra fica num gatilho (com trava, para
-- duas gravações simultâneas não passarem juntas).
DROP INDEX contrato_numero_key;
CREATE INDEX contrato_numero_idx ON contrato (lower(numero));
CREATE FUNCTION contrato_numero_unico() RETURNS trigger AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('contrato_numero_unico'));
  IF EXISTS (
    SELECT 1 FROM contrato c JOIN obra o ON o.id = c.obra_id
     WHERE c.id <> NEW.id AND lower(c.numero) = lower(NEW.numero)
       AND o.organizacao_id = (SELECT organizacao_id FROM obra WHERE id = NEW.obra_id)
  ) THEN
    RAISE EXCEPTION 'Já existe o contrato nº %.', NEW.numero USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
CREATE TRIGGER contrato_numero_unico BEFORE INSERT OR UPDATE OF numero, obra_id ON contrato
  FOR EACH ROW EXECUTE FUNCTION contrato_numero_unico();
