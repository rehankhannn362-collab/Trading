# SQLite persistence and recovery

ApexTrade uses Node.js's built-in node:sqlite API and stores its database at
server/data/apextrade.sqlite by default. Set DATABASE_PATH to use another
location (useful for tests and deployments).

The database enables foreign keys, WAL journaling, and a 5-second busy timeout.
Schema changes are versioned in schema_migrations and applied at startup.

The schema provides:
- users: unique normalized email, password salt/hash, and account identity.
- sessions: hashed bearer-token lookup, expiry, and cascading user deletion.
- account_states: a JSON snapshot per isolated demo account.

The market simulator remains shared and is intentionally not persisted.
Keep the database file and its WAL/SHM companions out of version control.

## Create a backup

From the trading-platform directory:

    npm run db:backup

The command uses SQLite's online backup API, validates the completed backup
with PRAGMA integrity_check and required-table checks, and stores it in
server/data/backups by default. The newest 10 generated backups are retained.
Change the retention count with:

    npm run db:backup -- --keep 20

The command does not delete unrelated files in the backup directory.

## Restore a backup

Stop every running ApexTrade server process before restoring. Then run:

    npm run db:restore -- "server/data/backups/apextrade-....sqlite"

The restore process:
1. Validates the source backup before touching the live database.
2. Copies it to a temporary file beside the live database and validates the copy.
3. Checkpoints and closes the CLI's live database connection.
4. Moves the previous database and any WAL/SHM sidecars to a uniquely named
   .pre-restore file set.
5. Atomically renames the validated temporary database into place.

The previous database is preserved so the operator can roll back manually.
If validation fails, the live database is left untouched. A restore must be
performed while the application is stopped; the CLI cannot safely coordinate
with a separate server process that is still running.

Use DATABASE_PATH consistently for both the server and maintenance commands.
