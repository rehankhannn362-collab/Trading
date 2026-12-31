import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { backupDatabase, database, getDatabasePath } from './database.js';

const DEFAULT_RETENTION = 10;
const BACKUP_PATTERN = /^apextrade-\d{8}T\d{9}Z-[0-9a-f-]{36}\.sqlite$/;
const REQUIRED_COLUMNS = {
  account_states: ['account_id', 'state_json', 'updated_at'],
  schema_migrations: ['version', 'applied_at'],
  sessions: ['token_hash', 'user_id', 'expires_at', 'created_at'],
  users: ['id', 'email', 'password_salt', 'password_hash', 'account_id', 'created_at']
};

function validateRetention(keep) {
  if (!Number.isInteger(keep) || keep < 1 || keep > 100) {
    throw new RangeError('Backup retention must be an integer between 1 and 100');
  }
}

function validateBackupFile(filePath) {
  const resolvedPath = resolve(filePath);
  if (!existsSync(resolvedPath) || !statSync(resolvedPath).isFile()) {
    throw new Error('Backup file does not exist or is not a regular file');
  }

  const candidate = new DatabaseSync(resolvedPath, { readOnly: true });
  try {
    const integrityResults = candidate.prepare('PRAGMA integrity_check').all();
    if (integrityResults.length === 0 || integrityResults.some(
      row => row.integrity_check !== 'ok'
    )) {
      throw new Error('Backup failed SQLite integrity_check');
    }

    const tables = new Set(candidate.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table'"
    ).all().map(row => row.name));
    const missingTables = Object.keys(REQUIRED_COLUMNS).filter(name => !tables.has(name));
    if (missingTables.length > 0) {
      throw new Error(`Backup is missing required tables: ${missingTables.join(', ')}`);
    }

    const migration = candidate.prepare(
      'SELECT version FROM schema_migrations WHERE version = 1'
    ).get();
    if (!migration) {
      throw new Error('Backup is missing the required database schema migration');
    }

    for (const [table, requiredColumns] of Object.entries(REQUIRED_COLUMNS)) {
      const columns = new Set(candidate.prepare(`PRAGMA table_info(${table})`)
        .all().map(column => column.name));
      const missingColumns = requiredColumns.filter(column => !columns.has(column));
      if (missingColumns.length > 0) {
        throw new Error(
          `Backup table ${table} is missing required columns: ${missingColumns.join(', ')}`
        );
      }
    }
  } finally {
    candidate.close();
  }

  return resolvedPath;
}

export function pruneBackups(directory, keep = DEFAULT_RETENTION) {
  validateRetention(keep);
  if (!existsSync(directory)) return [];

  const backups = readdirSync(directory)
    .filter(name => BACKUP_PATTERN.test(name))
    .map(name => {
      const path = join(directory, name);
      const stats = statSync(path);
      return stats.isFile() ? { path, name, modified: stats.mtimeMs } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.modified - a.modified || b.name.localeCompare(a.name));

  const removed = backups.slice(keep);
  for (const backup of removed) rmSync(backup.path, { force: true });
  return removed.map(backup => backup.path);
}

export async function createBackup({
  sourceDatabase = database,
  databasePath = getDatabasePath(),
  backupDirectory = join(dirname(databasePath), 'backups'),
  keep = DEFAULT_RETENTION
} = {}) {
  validateRetention(keep);
  mkdirSync(backupDirectory, { recursive: true });

  const timestamp = new Date().toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.(\d{3})Z$/, '$1Z');
  const destination = join(
    backupDirectory,
    `apextrade-${timestamp}-${randomUUID()}.sqlite`
  );

  const result = await backupDatabase(sourceDatabase, destination);
  validateBackupFile(destination);
  const removed = pruneBackups(backupDirectory, keep);

  return { ...result, removed, retained: keep };
}

function closeDefaultDatabase() {
  const checkpoint = database.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
  if (checkpoint?.busy) {
    throw new Error('The live database is busy; stop the server before restoring');
  }
  database.close();
}

export function restoreBackup({
  backupPath,
  databasePath = getDatabasePath(),
  closeDatabaseConnection = closeDefaultDatabase
} = {}) {
  if (typeof backupPath !== 'string' || backupPath.trim() === '') {
    throw new TypeError('Provide the path to a SQLite backup file');
  }

  const destination = resolve(databasePath);
  const source = validateBackupFile(backupPath);
  if (source === destination) {
    throw new Error('The backup path cannot be the live database path');
  }

  mkdirSync(dirname(destination), { recursive: true });
  const temporaryPath = `${destination}.${randomUUID()}.restore.tmp`;
  const safetyPath = `${destination}.pre-restore-${Date.now()}-${randomUUID()}`;
  const sidecars = ['-wal', '-shm'];
  const movedSidecars = [];
  let movedLiveDatabase = false;

  try {
    copyFileSync(source, temporaryPath);
    validateBackupFile(temporaryPath);

    closeDatabaseConnection();

    for (const suffix of sidecars) {
      const sidecar = `${destination}${suffix}`;
      if (existsSync(sidecar)) {
        const safetySidecar = `${safetyPath}${suffix}`;
        renameSync(sidecar, safetySidecar);
        movedSidecars.push({ original: sidecar, safety: safetySidecar });
      }
    }

    if (existsSync(destination)) {
      renameSync(destination, safetyPath);
      movedLiveDatabase = true;
    }

    renameSync(temporaryPath, destination);
    return {
      databasePath: destination,
      safetyBackupPath: movedLiveDatabase ? safetyPath : null
    };
  } catch (error) {
    rmSync(temporaryPath, { force: true });
    if (movedLiveDatabase && !existsSync(destination) && existsSync(safetyPath)) {
      renameSync(safetyPath, destination);
    }
    for (const sidecar of movedSidecars.reverse()) {
      if (existsSync(sidecar.safety) && !existsSync(sidecar.original)) {
        renameSync(sidecar.safety, sidecar.original);
      }
    }
    throw error;
  }
}

async function runCli(args) {
  const [command, ...rest] = args;

  if (command === 'create') {
    const keepIndex = rest.indexOf('--keep');
    let keep = DEFAULT_RETENTION;
    if (keepIndex !== -1) {
      const value = rest[keepIndex + 1];
      keep = Number(value);
      if (!value || !Number.isInteger(keep)) {
        throw new Error('Usage: npm run db:backup -- --keep <count>');
      }
    }

    const result = await createBackup({ keep });
    console.log(`Backup created: ${result.path}`);
    console.log(`Pages copied: ${result.pagesCopied}`);
    if (result.removed.length > 0) {
      console.log(`Old backups removed: ${result.removed.length}`);
    }
    return;
  }

  if (command === 'restore') {
    const backupPath = rest[0];
    if (!backupPath) {
      throw new Error('Usage: npm run db:restore -- <backup-file>');
    }
    const result = restoreBackup({ backupPath });
    console.log(`Database restored: ${result.databasePath}`);
    if (result.safetyBackupPath) {
      console.log(`Previous database preserved at: ${result.safetyBackupPath}`);
    }
    return;
  }

  throw new Error(
    'Usage: node src/database/backup-cli.js create [--keep <count>] | restore <backup-file>'
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCli(process.argv.slice(2)).catch(error => {
    console.error(`Database maintenance failed: ${error.message}`);
    process.exitCode = 1;
  });
}
