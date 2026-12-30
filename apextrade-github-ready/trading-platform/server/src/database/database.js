import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { backup, DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

const DEFAULT_DATABASE_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../data/apextrade.sqlite');

export function getDatabasePath({ path } = {}) {
  const configuredPath = path || process.env.DATABASE_PATH ||
    (process.env.NODE_TEST_CONTEXT
      ? `${DEFAULT_DATABASE_PATH}.${process.pid}.test`
      : DEFAULT_DATABASE_PATH);
  return resolve(configuredPath);
}

function createDatabasePath(path) {
  const resolvedPath = getDatabasePath({ path });
  mkdirSync(dirname(resolvedPath), { recursive: true });
  return resolvedPath;
}

/**
 * Opens the application's SQLite database and applies schema migrations.
 *
 * The built-in node:sqlite API is available in the Node 22 runtime used by CI.
 * Keeping database access synchronous also keeps the existing in-memory
 * trading services' request lifecycle deterministic.
 */
export function createDatabase({ path } = {}) {
  // Node's test runner starts test files in separate processes. Give each
  // worker its own default database so parallel imports cannot contend on
  // WAL setup or migrations. Explicit paths remain untouched for persistence
  // and restart tests.
  const database = new DatabaseSync(createDatabasePath(path));

  database.exec('PRAGMA busy_timeout = 5000');
  database.exec('PRAGMA foreign_keys = ON');
  database.exec('PRAGMA journal_mode = WAL');

  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);

  const migrations = [
    {
      version: 1,
      sql: `
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL COLLATE NOCASE UNIQUE,
          password_salt TEXT NOT NULL,
          password_hash BLOB NOT NULL,
          account_id TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL
        );

        CREATE TABLE sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX sessions_user_id_idx ON sessions(user_id);
        CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);

        CREATE TABLE account_states (
          account_id TEXT PRIMARY KEY,
          state_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `
    }
  ];

  for (const migration of migrations) {
    const applied = database.prepare(
      'SELECT version FROM schema_migrations WHERE version = ?'
    ).get(migration.version);

    if (applied) continue;

    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(migration.sql);
      database.prepare(
        'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)'
      ).run(migration.version, new Date().toISOString());
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      database.close();
      throw error;
    }
  }

  return database;
}

/**
 * Create a consistent SQLite backup using Node's online backup API.
 * The backup is written to a temporary file and renamed into place only
 * after SQLite reports that the copy completed successfully.
 */
export async function backupDatabase(database, destinationPath) {
  if (!database || typeof database.prepare !== 'function') {
    throw new TypeError('An open SQLite database connection is required');
  }
  if (typeof destinationPath !== 'string' || destinationPath.trim() === '') {
    throw new TypeError('A backup destination path is required');
  }

  const destination = resolve(destinationPath);
  mkdirSync(dirname(destination), { recursive: true });
  const temporaryPath = resolve(dirname(destination), `.backup-${randomUUID()}.tmp`);

  try {
    const pagesCopied = await backup(database, temporaryPath);
    renameSync(temporaryPath, destination);
    return { path: destination, pagesCopied };
  } catch (error) {
    rmSync(temporaryPath, { force: true });
    throw error;
  }
}

export const database = createDatabase();
