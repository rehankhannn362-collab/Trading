import { randomUUID } from 'node:crypto';
import { MatchingEngine, matchingEngine as defaultMatchingEngine } from '../engine/matchingEngine.js';
import { orderBookManager as defaultOrderBook } from '../engine/orderBook.js';
import { PortfolioService, portfolioService as defaultPortfolioService } from './portfolioService.js';
import { database as defaultDatabase } from '../database/database.js';

function validateAccountId(id) {
  if (typeof id !== 'string' || id.trim().length === 0 || id.length > 128) {
    throw new Error('Account ID must be a non-empty string of at most 128 characters');
  }
  return id.trim();
}

/**
 * Isolated demo accounts backed by SQLite snapshots. Market data and the
 * public simulated order book remain shared across accounts by design.
 */
export class AccountRegistry {
  constructor({
    defaultAccountId = 'demo',
    defaultPortfolio = defaultPortfolioService,
    defaultEngine = null,
    orderBook = defaultOrderBook,
    database = null
  } = {}) {
    this.orderBook = orderBook;
    this.database = database;
    this.defaultAccountId = validateAccountId(defaultAccountId);
    this.accounts = new Map();
    this.accountListeners = new Set();

    const matchingEngine = defaultEngine || (
      defaultPortfolio === defaultPortfolioService && orderBook === defaultOrderBook
        ? defaultMatchingEngine
        : new MatchingEngine({ portfolioService: defaultPortfolio, orderBook })
    );

    this.accounts.set(this.defaultAccountId, {
      id: this.defaultAccountId,
      portfolioService: defaultPortfolio,
      matchingEngine
    });

    if (this.database) {
      const savedAccounts = this.database.prepare(
        'SELECT account_id, state_json FROM account_states'
      ).all();
      for (const row of savedAccounts) {
        if (row.account_id === this.defaultAccountId) continue;
        this.createAccount({ id: row.account_id, state: JSON.parse(row.state_json) });
      }
    }
  }

  createAccount({ id = randomUUID(), state = null } = {}) {
    const accountId = validateAccountId(id);
    if (this.accounts.has(accountId)) {
      throw new Error(`Account ${accountId} already exists`);
    }

    const portfolioService = new PortfolioService();
    const matchingEngine = new MatchingEngine({
      portfolioService,
      orderBook: this.orderBook
    });

    if (state && typeof state === 'object') {
      if (state.balances && typeof state.balances === 'object') {
        portfolioService.balances = { ...state.balances };
      }
      portfolioService.positions = Array.isArray(state.positions) ? state.positions : [];
      portfolioService.closedTrades = Array.isArray(state.closedTrades) ? state.closedTrades : [];
      matchingEngine.orderHistory = Array.isArray(state.orderHistory) ? state.orderHistory : [];
      const openOrders = Array.isArray(state.openOrders) ? state.openOrders : [];
      matchingEngine.openOrders = new Map(openOrders.map(order => [order.id, order]));
      for (const order of openOrders) this.orderBook.addUserOrder(order);
    }

    const account = { id: accountId, portfolioService, matchingEngine };
    this.accounts.set(accountId, account);
    for (const listener of this.accountListeners) {
      try { listener(account); } catch (error) {
        console.error('Account registry listener failed:', error);
      }
    }
    return account;
  }

  persistAccount(accountOrId) {
    if (!this.database) return;
    const account = typeof accountOrId === 'string'
      ? this.requireAccount(accountOrId)
      : accountOrId;
    if (!account) throw new Error('Cannot persist an unknown account');

    const state = {
      balances: account.portfolioService.getBalances(),
      positions: account.portfolioService.positions,
      closedTrades: account.portfolioService.closedTrades,
      openOrders: account.matchingEngine.getOpenOrders(),
      orderHistory: account.matchingEngine.orderHistory
    };

    this.database.prepare(`
      INSERT INTO account_states (account_id, state_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET
        state_json = excluded.state_json,
        updated_at = excluded.updated_at
    `).run(account.id, JSON.stringify(state), Date.now());
  }

  /**
   * Run one account mutation as an atomic in-memory + SQLite operation.
   * If persistence fails, restore the account snapshot and its shared-book
   * entries before propagating the error to the controller.
   */
  transactAccount(accountOrId, operation) {
    const account = typeof accountOrId === 'string'
      ? this.requireAccount(accountOrId)
      : accountOrId;
    if (!account || typeof operation !== 'function') {
      throw new TypeError('A valid account and transaction callback are required');
    }

    const snapshot = {
      balances: structuredClone(account.portfolioService.balances),
      positions: structuredClone(account.portfolioService.positions),
      closedTrades: structuredClone(account.portfolioService.closedTrades),
      openOrders: structuredClone(account.matchingEngine.getOpenOrders()),
      orderHistory: structuredClone(account.matchingEngine.orderHistory)
    };

    try {
      const result = operation(account);
      this.persistAccount(account);
      return result;
    } catch (error) {
      // Remove both surviving and newly-created orders before restoring the
      // snapshot. A failed placement may have added an order to the shared book
      // even though that order is absent from the original snapshot.
      const mutatedOpenOrders = account.matchingEngine.getOpenOrders();
      const orderIdsToRemove = new Set([
        ...mutatedOpenOrders.map(order => order.id),
        ...snapshot.openOrders.map(order => order.id)
      ]);
      for (const orderId of orderIdsToRemove) {
        this.orderBook.removeUserOrder(orderId);
      }

      account.portfolioService.balances = snapshot.balances;
      account.portfolioService.positions = snapshot.positions;
      account.portfolioService.closedTrades = snapshot.closedTrades;
      account.matchingEngine.openOrders = new Map(
        snapshot.openOrders.map(order => [order.id, order])
      );
      account.matchingEngine.orderHistory = snapshot.orderHistory;

      for (const order of snapshot.openOrders) {
        this.orderBook.addUserOrder(order);
      }
      throw error;
    }
  }

  subscribeAccounts(callback) {
    if (typeof callback !== 'function') throw new TypeError('Account listener must be a function');
    this.accountListeners.add(callback);
    return () => this.accountListeners.delete(callback);
  }

  getAccount(accountId) {
    if (typeof accountId !== 'string') return undefined;
    return this.accounts.get(accountId);
  }

  requireAccount(accountId) {
    const account = this.getAccount(accountId);
    if (!account) throw new Error(`Account ${accountId ?? ''} not found`);
    return account;
  }

  hasAccount(accountId) {
    return this.accounts.has(accountId);
  }

  listAccountIds() {
    return [...this.accounts.keys()];
  }
}

export const accountRegistry = new AccountRegistry({ database: defaultDatabase });
