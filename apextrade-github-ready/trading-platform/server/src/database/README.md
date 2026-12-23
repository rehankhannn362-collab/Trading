# SQLite persistence

ApexTrade uses the built-in `node:sqlite` API and stores its database at
`server/data/apextrade.sqlite` by default. Set `DATABASE_PATH` to use another
location (useful for tests and deployments).

The database enables foreign keys, WAL journaling, and a 5-second busy timeout.
Schema changes are versioned in `schema_migrations` and applied at startup.

The initial schema provides:
- `users`: unique normalized email, password salt/hash, and account identity.
- `sessions`: hashed bearer-token lookup, expiry, and cascading user deletion.
- `account_states`: a JSON snapshot per isolated demo account.

The market simulator remains shared and is intentionally not persisted.
Keep the database file and its WAL/SHM companions out of version control.
