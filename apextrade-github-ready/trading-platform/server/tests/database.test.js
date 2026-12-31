import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createBackup, restoreBackup } from '../src/database/backup-cli.js';
import { backupDatabase, createDatabase } from '../src/database/database.js';
import { AccountRegistry } from '../src/services/accountRegistry.js';
import { AuthService } from '../src/services/authService.js';
import { PortfolioService } from '../src/services/portfolioService.js';
import { MatchingEngine } from '../src/engine/matchingEngine.js';
import { OrderBookManager } from '../src/engine/orderBook.js';

function temporaryDatabase(t) {
  const directory = mkdtempSync(join(tmpdir(), 'apextrade-sqlite-'));
  const path = join(directory, 'apextrade.sqlite');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { path, database: createDatabase({ path }) };
}

test('SQLite migrations are applied once and enable foreign keys', t => {
  const { path, database } = temporaryDatabase(t);
  assert.equal(database.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.equal(database.prepare('SELECT version FROM schema_migrations').all().length, 1);
  database.close();

  const reopened = createDatabase({ path });
  assert.equal(reopened.prepare('SELECT version FROM schema_migrations').all().length, 1);
  reopened.close();
});

test('users, sessions, and account state survive database and service recreation', async t => {
  const { path, database } = temporaryDatabase(t);
  const registry = new AccountRegistry({
    database,
    defaultPortfolio: new PortfolioService(),
    orderBook: new OrderBookManager()
  });
  const auth = new AuthService({ database, accountRegistry: registry });
  const session = await auth.register({
    email: 'persist@example.com',
    password: 'a-strong-demo-password'
  });

  const account = registry.requireAccount(session.user.accountId);
  account.portfolioService.balances.USDT = 4321.25;
  account.portfolioService.positions = [{
    id: 'position-persisted',
    symbol: 'BTC/USDT',
    side: 'LONG',
    entryPrice: 65000,
    quantity: 0.01,
    leverage: 2,
    margin: 325,
    entryFees: 0,
    liquidationPrice: 33000,
    takeProfit: null,
    stopLoss: null,
    openedAt: 123456
  }];
  account.matchingEngine.orderHistory = [{ id: 'order-persisted', status: 'FILLED' }];
  const openOrder = {
    id: 'open-order-persisted',
    symbol: 'BTC/USDT',
    side: 'BUY',
    type: 'LIMIT',
    price: 60000,
    quantity: 0.01,
    filled: 0,
    status: 'OPEN',
    leverage: 1,
    createdAt: 123457
  };
  account.matchingEngine.openOrders.set(openOrder.id, openOrder);
  registry.orderBook.addUserOrder(openOrder);
  registry.persistAccount(account);
  database.close();

  const reopenedDatabase = createDatabase({ path });
  const reopenedRegistry = new AccountRegistry({
    database: reopenedDatabase,
    defaultPortfolio: new PortfolioService(),
    orderBook: new OrderBookManager()
  });
  const reopenedAuth = new AuthService({
    database: reopenedDatabase,
    accountRegistry: reopenedRegistry
  });

  assert.equal(reopenedAuth.authenticate(session.token).email, 'persist@example.com');
  const restoredAccount = reopenedRegistry.requireAccount(session.user.accountId);
  assert.equal(restoredAccount.portfolioService.getBalances().USDT, 4321.25);
  assert.equal(restoredAccount.portfolioService.positions[0].id, 'position-persisted');
  assert.equal(restoredAccount.matchingEngine.orderHistory[0].id, 'order-persisted');
  assert.equal(restoredAccount.matchingEngine.getOpenOrders()[0].id, 'open-order-persisted');
  assert.equal(reopenedRegistry.orderBook.userOrders.has('open-order-persisted'), true);
  reopenedDatabase.close();
});

test('account transaction rolls back in-memory changes when SQLite persistence fails', t => {
  const { database } = temporaryDatabase(t);
  const registry = new AccountRegistry({
    database,
    defaultPortfolio: new PortfolioService(),
    orderBook: new OrderBookManager()
  });
  const account = registry.createAccount({ id: 'rollback-account' });
  registry.persistAccount(account);

  const startingBalance = account.portfolioService.getBalances().USDT;
  database.exec(`
    CREATE TRIGGER reject_account_state_update
    BEFORE UPDATE ON account_states
    BEGIN
      SELECT RAISE(ABORT, 'simulated disk write failure');
    END;
  `);

  assert.throws(() => registry.transactAccount(account, currentAccount => {
    currentAccount.portfolioService.balances.USDT = startingBalance + 5000;
    const newOrder = {
      id: 'order-rolled-back',
      symbol: 'BTC/USDT',
      side: 'BUY',
      price: 60000,
      quantity: 0.1,
      filled: 0,
      status: 'OPEN'
    };
    currentAccount.matchingEngine.openOrders.set(newOrder.id, newOrder);
    registry.orderBook.addUserOrder(newOrder);
    return currentAccount.portfolioService.getBalances();
  }), /simulated disk write failure/);

  assert.equal(account.portfolioService.getBalances().USDT, startingBalance);
  assert.equal(account.matchingEngine.openOrders.has('order-rolled-back'), false);
  assert.equal(registry.orderBook.userOrders.has('order-rolled-back'), false);
  const saved = database.prepare(
    'SELECT state_json FROM account_states WHERE account_id = ?'
  ).get(account.id);
  assert.equal(JSON.parse(saved.state_json).balances.USDT, startingBalance);
  database.close();
});

test('WebSocket-triggered fills roll back and defer notifications when persistence fails', t => {
  const { database } = temporaryDatabase(t);
  const registry = new AccountRegistry({
    database,
    defaultPortfolio: new PortfolioService(),
    orderBook: new OrderBookManager()
  });
  const account = registry.createAccount({ id: 'websocket-rollback-account' });
  const order = account.matchingEngine.placeOrder({
    symbol: 'BTC/USDT',
    side: 'BUY',
    type: 'LIMIT',
    price: 64000,
    quantity: 0.01,
    leverage: 1,
    currentMarketPrice: 65000
  });
  registry.persistAccount(account);

  let notifications = 0;
  account.matchingEngine.onFill(() => { notifications += 1; });
  const deferredEvents = [];
  database.exec(`
    CREATE TRIGGER reject_websocket_account_update
    BEFORE UPDATE ON account_states
    BEGIN
      SELECT RAISE(ABORT, 'simulated websocket persistence failure');
    END;
  `);

  assert.throws(() => registry.transactAccount(account, currentAccount =>
    currentAccount.matchingEngine.checkTriggers('BTC/USDT', 63000, {
      onFill: (filledOrder, position) => deferredEvents.push({ order: filledOrder, position })
    })
  ), /simulated websocket persistence failure/);

  assert.equal(account.matchingEngine.openOrders.has(order.id), true);
  assert.equal(registry.orderBook.userOrders.has(order.id), true);
  assert.equal(account.portfolioService.positions.length, 0);
  assert.equal(account.matchingEngine.orderHistory.length, 0);
  assert.equal(deferredEvents.length, 1);
  assert.equal(notifications, 0);

  database.exec('DROP TRIGGER reject_websocket_account_update');
  const committedEvents = [];
  registry.transactAccount(account, currentAccount =>
    currentAccount.matchingEngine.checkTriggers('BTC/USDT', 63000, {
      onFill: (filledOrder, position) => committedEvents.push({ order: filledOrder, position })
    })
  );
  for (const event of committedEvents) {
    account.matchingEngine.notifyFill(event.order, event.position);
  }

  assert.equal(account.matchingEngine.openOrders.has(order.id), false);
  assert.equal(registry.orderBook.userOrders.has(order.id), false);
  assert.equal(account.portfolioService.positions.length, 1);
  assert.equal(notifications, 1);
  database.close();
});

test('concurrent account mutations remain isolated across persistence and registry recovery', async t => {
  const { path, database } = temporaryDatabase(t);
  const orderBook = new OrderBookManager();
  const registry = new AccountRegistry({
    database,
    defaultPortfolio: new PortfolioService(),
    orderBook
  });
  const accounts = Array.from({ length: 16 }, (_, index) =>
    registry.createAccount({ id: `stress-account-${index + 1}` })
  );

  const orders = await Promise.all(accounts.map((account, index) =>
    Promise.resolve().then(() => registry.transactAccount(account, currentAccount => {
      currentAccount.portfolioService.claimFaucet(100 + index);
      return currentAccount.matchingEngine.placeOrder({
        symbol: 'BTC/USDT',
        side: index % 2 === 0 ? 'BUY' : 'SELL',
        type: 'MARKET',
        quantity: 0.001,
        leverage: 2,
        currentMarketPrice: 65000
      });
    }))
  ));

  for (let index = 0; index < accounts.length; index += 1) {
    const account = accounts[index];
    const expectedBalance = Number((10100 + index - orders[index].fee).toFixed(8));
    assert.equal(account.portfolioService.getBalances().USDT, expectedBalance);
    assert.equal(account.portfolioService.positions.length, 1);
    assert.equal(account.matchingEngine.getOrderHistory().length, 1);
    assert.equal(account.matchingEngine.getOpenOrders().length, 0);
  }

  assert.equal(database.prepare(
    'SELECT COUNT(*) AS count FROM account_states'
  ).get().count, accounts.length);
  database.close();

  const reopenedDatabase = createDatabase({ path });
  const recoveredRegistry = new AccountRegistry({
    database: reopenedDatabase,
    defaultPortfolio: new PortfolioService(),
    orderBook: new OrderBookManager()
  });

  for (let index = 0; index < accounts.length; index += 1) {
    const recovered = recoveredRegistry.requireAccount(`stress-account-${index + 1}`);
    assert.equal(recovered.portfolioService.positions.length, 1);
    assert.equal(recovered.matchingEngine.getOrderHistory().length, 1);
    assert.equal(
      recovered.portfolioService.getBalances().USDT,
      accounts[index].portfolioService.getBalances().USDT
    );
  }
  reopenedDatabase.close();
});

test('SQLite backup can be reopened and recovers account state', async t => {
  const { path, database } = temporaryDatabase(t);
  const registry = new AccountRegistry({
    database,
    defaultPortfolio: new PortfolioService(),
    orderBook: new OrderBookManager()
  });
  const account = registry.createAccount({ id: 'backup-recovery-account' });
  registry.transactAccount(account, currentAccount =>
    currentAccount.portfolioService.claimFaucet(777)
  );

  const backupPath = join(tmpdir(), `apextrade-backup-${process.pid}-${Date.now()}.sqlite`);
  t.after(() => rmSync(backupPath, { force: true }));
  const result = await backupDatabase(database, backupPath);
  assert.ok(result.pagesCopied > 0);
  assert.equal(result.path, backupPath);

  database.close();
  const restoredDatabase = createDatabase({ path: backupPath });
  assert.equal(restoredDatabase.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  const restoredRegistry = new AccountRegistry({
    database: restoredDatabase,
    defaultPortfolio: new PortfolioService(),
    orderBook: new OrderBookManager()
  });
  const restoredAccount = restoredRegistry.requireAccount(account.id);
  assert.equal(restoredAccount.portfolioService.getBalances().USDT, 10777);
  assert.equal(restoredAccount.portfolioService.getBalances().USD, 10777);
  restoredDatabase.close();
});

test('SQLite backup rejects invalid connections and missing destinations', async () => {
  await assert.rejects(
    backupDatabase(null, '/tmp/apextrade-invalid.sqlite'),
    TypeError
  );
  await assert.rejects(
    backupDatabase({ prepare() {} }, ''),
    TypeError
  );
});


test('backup command creates validated snapshots and enforces retention', async t => {
  const { path, database } = temporaryDatabase(t);
  const backupDirectory = mkdtempSync(join(tmpdir(), 'apextrade-backups-'));
  t.after(() => rmSync(backupDirectory, { recursive: true, force: true }));

  const first = await createBackup({
    sourceDatabase: database,
    databasePath: path,
    backupDirectory,
    keep: 2
  });
  await new Promise(resolve => setTimeout(resolve, 5));
  const second = await createBackup({
    sourceDatabase: database,
    databasePath: path,
    backupDirectory,
    keep: 2
  });
  await new Promise(resolve => setTimeout(resolve, 5));
  const third = await createBackup({
    sourceDatabase: database,
    databasePath: path,
    backupDirectory,
    keep: 2
  });

  assert.equal(existsSync(first.path), false);
  assert.equal(existsSync(second.path), true);
  assert.equal(existsSync(third.path), true);
  assert.equal(readdirSync(backupDirectory).filter(name => name.endsWith('.sqlite')).length, 2);
  assert.equal(third.removed.length, 1);
  database.close();
});

test('restore validates a backup and preserves the previous database', t => {
  const { path: sourcePath, database: sourceDatabase } = temporaryDatabase(t);
  sourceDatabase.prepare(
    'INSERT INTO account_states (account_id, state_json, updated_at) VALUES (?, ?, ?)'
  ).run('restored-account', JSON.stringify({
    balances: { USDT: 12345 },
    positions: [],
    closedTrades: [],
    openOrders: [],
    orderHistory: []
  }), Date.now());

  const backupPath = join(tmpdir(), `apextrade-restore-source-${process.pid}-${Date.now()}.sqlite`);
  t.after(() => rmSync(backupPath, { force: true }));
  return backupDatabase(sourceDatabase, backupPath).then(() => {
    sourceDatabase.close();

    const targetDirectory = mkdtempSync(join(tmpdir(), 'apextrade-restore-target-'));
    const targetPath = join(targetDirectory, 'live.sqlite');
    t.after(() => rmSync(targetDirectory, { recursive: true, force: true }));

    const originalDatabase = createDatabase({ path: targetPath });
    originalDatabase.prepare(
      'INSERT INTO account_states (account_id, state_json, updated_at) VALUES (?, ?, ?)'
    ).run('original-account', JSON.stringify({ balances: { USDT: 9000 } }), Date.now());
    originalDatabase.close();

    const result = restoreBackup({
      backupPath,
      databasePath: targetPath,
      closeDatabaseConnection() {}
    });

    assert.equal(result.databasePath, targetPath);
    assert.ok(result.safetyBackupPath);
    assert.equal(existsSync(result.safetyBackupPath), true);

    const restoredDatabase = createDatabase({ path: targetPath });
    assert.equal(
      restoredDatabase.prepare('PRAGMA integrity_check').get().integrity_check,
      'ok'
    );
    assert.equal(
      restoredDatabase.prepare(
        'SELECT account_id FROM account_states WHERE account_id = ?'
      ).get('restored-account').account_id,
      'restored-account'
    );
    assert.equal(
      restoredDatabase.prepare(
        'SELECT account_id FROM account_states WHERE account_id = ?'
      ).get('original-account'),
      undefined
    );
    restoredDatabase.close();
  });
});

test('restore rejects a corrupt backup without touching the live database', t => {
  const { path: livePath, database: liveDatabase } = temporaryDatabase(t);
  liveDatabase.prepare(
    'INSERT INTO account_states (account_id, state_json, updated_at) VALUES (?, ?, ?)'
  ).run('keep-this-account', JSON.stringify({ balances: { USDT: 5000 } }), Date.now());

  const corruptPath = join(tmpdir(), `apextrade-corrupt-${process.pid}-${Date.now()}.sqlite`);
  writeFileSync(corruptPath, 'this is not a SQLite database');
  t.after(() => rmSync(corruptPath, { force: true }));

  assert.throws(() => restoreBackup({
    backupPath: corruptPath,
    databasePath: livePath,
    closeDatabaseConnection() {
      throw new Error('This must not run for an invalid backup');
    }
  }));

  assert.equal(
    liveDatabase.prepare(
      'SELECT account_id FROM account_states WHERE account_id = ?'
    ).get('keep-this-account').account_id,
    'keep-this-account'
  );
  liveDatabase.close();
});


test('restore rejects a structurally incompatible SQLite backup before closing the live database', t => {
  const { path: livePath, database: liveDatabase } = temporaryDatabase(t);
  liveDatabase.prepare(
    'INSERT INTO account_states (account_id, state_json, updated_at) VALUES (?, ?, ?)'
  ).run('keep-live-account', JSON.stringify({ balances: { USDT: 6500 } }), Date.now());

  const invalidPath = join(tmpdir(), `apextrade-invalid-schema-${process.pid}-${Date.now()}.sqlite`);
  const invalidDatabase = new DatabaseSync(invalidPath);
  invalidDatabase.exec(`
    CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
    INSERT INTO schema_migrations (version, applied_at) VALUES (1, 'now');
    CREATE TABLE users (id TEXT);
    CREATE TABLE sessions (token_hash TEXT);
    CREATE TABLE account_states (account_id TEXT);
  `);
  invalidDatabase.close();
  t.after(() => rmSync(invalidPath, { force: true }));

  assert.throws(
    () => restoreBackup({
      backupPath: invalidPath,
      databasePath: livePath,
      closeDatabaseConnection() {
        throw new Error('Live database must remain open for an invalid schema');
      }
    }),
    /missing required columns/
  );

  assert.equal(
    liveDatabase.prepare(
      'SELECT account_id FROM account_states WHERE account_id = ?'
    ).get('keep-live-account').account_id,
    'keep-live-account'
  );
  liveDatabase.close();
});
