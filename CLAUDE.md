# Instruções do projeto

- Responder sempre em português.
- Nunca inventar preços, composições ou coeficientes.

## Backup antes de mexer no banco (obrigatório)

Antes de **qualquer etapa que altere o banco de produção** (migração, carga
ou correção de dados, mudança de estrutura), fazer um **backup novo e
completo** (código + banco) e enviá-lo ao **Google Drive** numa **pasta
nova**, seguindo `docs/BACKUP.md`.

- Nunca sobrescrever, renomear ou apagar backups anteriores.
- Só iniciar a etapa depois que o backup estiver conferido e enviado.
- Registrar o backup na tabela "Histórico" de `docs/BACKUP.md`.
- O deploy não aplica migrações: depois do backup, aplicar com
  `scripts/migrar-neon-http.ts`.
