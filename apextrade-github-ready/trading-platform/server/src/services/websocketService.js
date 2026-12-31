import { WebSocketServer, WebSocket } from 'ws';
import { simulator as defaultSimulator } from '../engine/marketSimulator.js';
import { accountRegistry as defaultAccountRegistry } from './accountRegistry.js';
import { authService as defaultAuthService } from './authService.js';

export class WebSocketService {
  constructor({ simulator = defaultSimulator, accountRegistry = defaultAccountRegistry, authService = defaultAuthService } = {}) {
    this.simulator = simulator;
    this.accountRegistry = accountRegistry;
    this.orderBook = accountRegistry.orderBook;
    this.authService = authService;
    this.wss = null;
    this.clients = new Map(); // ws -> { accountId, token, channels }
    this.unsubscribeHandlers = [];
    this.subscribedEngines = new Set();
  }

  initialize(server) {
    if (this.wss) throw new Error('WebSocket service is already initialized');
    this.wss = new WebSocketServer({
      server, path: '/ws',
      maxPayload: 16 * 1024,
      perMessageDeflate: false,
      handleProtocols: protocols => protocols.has('apextrade') ? 'apextrade' : false,
      verifyClient: ({ req }, done) => {
        let token;
        const offeredProtocols = (req.headers['sec-websocket-protocol'] || '')
          .split(',').map(value => value.trim()).filter(Boolean);
        token = offeredProtocols.find(value => /^[A-Za-z0-9_-]{40,128}$/.test(value));
        const hasAppProtocol = offeredProtocols.includes('apextrade');
        const user = hasAppProtocol && token ? this.authService.authenticate(token) : null;
        if (!user) return done(false, 401, 'Authentication required');
        req.auth = user;
        req.authToken = token;
        done(true);
      }
    });

    this.wss.on('connection', (ws, req) => {
      const client = {
        accountId: req.auth.accountId,
        token: req.authToken,
        channels: new Set(['tickers', 'portfolio']),
        messageWindowStartedAt: Date.now(),
        messageCount: 0
      };
      this.clients.set(ws, client);
      this.send(ws, { type: 'snapshot:tickers', data: this.simulator.getAllTickers() });
      this.sendPortfolioSnapshot(ws, client.accountId);
      ws.on('message', raw => {
        const now = Date.now();
        if (now - client.messageWindowStartedAt >= 10_000) {
          client.messageWindowStartedAt = now;
          client.messageCount = 0;
        }
        client.messageCount += 1;
        if (client.messageCount > 60) {
          ws.close(1008, 'Message rate limit exceeded');
          return;
        }
        try { this.handleClientMessage(ws, JSON.parse(raw.toString())); }
        catch { this.send(ws, { type: 'error', message: 'Invalid JSON payload' }); }
      });
      const cleanup = () => this.clients.delete(ws);
      ws.on('close', cleanup);
      ws.on('error', cleanup);
    });

    this.unsubscribeHandlers.push(
      this.simulator.subscribeTicks((symbol, ticker) => {
        this.orderBook.setMarkPrice(symbol, ticker.price);
        for (const accountId of this.accountRegistry.listAccountIds()) {
          const account = this.accountRegistry.requireAccount(accountId);
          const hasOrderFill = account.matchingEngine.hasTriggeredOrder(symbol, ticker.price);
          const hasPositionTrigger = account.portfolioService.hasTpSlTrigger(symbol, ticker.price);
          if (!hasOrderFill && !hasPositionTrigger) continue;

          const fillEvents = [];
          const outcome = this.accountRegistry.transactAccount(account, currentAccount => ({
            filledOrders: currentAccount.matchingEngine.checkTriggers(symbol, ticker.price, {
              onFill: (order, position) => fillEvents.push({ order, position })
            }),
            triggers: currentAccount.portfolioService.checkTpSl(symbol, ticker.price)
          }));

          // Publish fill events only after the account snapshot is safely saved.
          for (const { order, position } of fillEvents) {
            account.matchingEngine.notifyFill(order, position);
          }
          for (const trigger of outcome.triggers) {
            this.broadcastPrivate(accountId, 'portfolio', {
              type: 'position:closed', reason: trigger.reason, symbol,
              fillPrice: trigger.fillPrice, pnl: trigger.pnl
            });
          }
          if (outcome.triggers.length && !fillEvents.length) {
            this.broadcastPortfolioUpdate(accountId);
          }
        }
        this.broadcastToChannel('tickers', { type: 'tick', symbol, data: ticker });
        const channel = `depth:${symbol}`;
        if (this.hasChannelSubscribers(channel)) {
          this.broadcastToChannel(channel, { type: 'depth', symbol, data: this.orderBook.getSnapshot(symbol) });
        }
      }),
      this.simulator.subscribeTrades((symbol, trade) => {
        const channel = `trades:${symbol}`;
        if (this.hasChannelSubscribers(channel)) this.broadcastToChannel(channel, { type: 'trade', symbol, data: trade });
      }),
      this.simulator.subscribeCandles((symbol, timeframe, candle, isClosed) => {
        const channel = `candles:${symbol}:${timeframe}`;
        if (this.hasChannelSubscribers(channel)) {
          this.broadcastToChannel(channel, { type: 'candle', symbol, timeframe, isClosed, data: candle });
        }
      })
    );

    for (const id of this.accountRegistry.listAccountIds()) this.attachAccount(this.accountRegistry.requireAccount(id));
    this.unsubscribeHandlers.push(this.accountRegistry.subscribeAccounts(account => this.attachAccount(account)));
    return this.wss;
  }

  attachAccount(account) {
    if (this.subscribedEngines.has(account.matchingEngine)) return;
    this.subscribedEngines.add(account.matchingEngine);
    this.unsubscribeHandlers.push(account.matchingEngine.onFill((order, position) => {
      this.broadcastPortfolioUpdate(account.id);
      this.broadcastPrivate(account.id, 'portfolio', { type: 'order:filled', order, position });
    }));
  }

  send(ws, payload) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  }

  currentPrices() {
    return Object.fromEntries(this.simulator.getAllTickers().map(t => [t.symbol, t.price]));
  }

  sendPortfolioSnapshot(ws, accountId) {
    const account = this.accountRegistry.getAccount(accountId);
    if (!account) return ws.close(1008, 'Account unavailable');
    this.send(ws, { type: 'snapshot:portfolio', data: account.portfolioService.getPortfolio(this.currentPrices()) });
    this.send(ws, { type: 'snapshot:orders', data: account.matchingEngine.getOpenOrders() });
  }

  isSessionValid(ws, client) {
    const user = this.authService.authenticate(client.token);
    if (user && user.accountId === client.accountId) return true;
    this.clients.delete(ws);
    if (ws.readyState === WebSocket.OPEN) ws.close(1008, 'Session expired or revoked');
    return false;
  }

  handleClientMessage(ws, message) {
    const client = this.clients.get(ws);
    if (!client || !this.isSessionValid(ws, client)) return;
    const { action, channel, symbol, timeframe } = message;
    if (action === 'ping') {
      this.send(ws, { type: 'pong', timestamp: Date.now() });
      return;
    }
    if (action === 'subscribe') {
      const target = channel || (symbol && timeframe ? `candles:${symbol}:${timeframe}` : symbol ? `depth:${symbol}` : 'tickers');
      if (typeof target !== 'string' || target.length > 100) {
        this.send(ws, { type: 'error', message: 'Invalid channel' });
        return;
      }
      client.channels.add(target);
      if (target.startsWith('depth:')) {
        const sym = target.slice(6);
        this.send(ws, { type: 'depth', symbol: sym, data: this.orderBook.getSnapshot(sym) });
      } else if (target.startsWith('trades:')) {
        const sym = target.slice(7);
        this.send(ws, { type: 'snapshot:trades', symbol: sym, data: this.simulator.getRecentTrades(sym) });
      } else if (target.startsWith('candles:')) {
        const [, sym, tf] = target.split(':');
        this.send(ws, { type: 'snapshot:candles', symbol: sym, timeframe: tf, data: this.simulator.getCandles(sym, tf) });
      } else if (target === 'portfolio') this.sendPortfolioSnapshot(ws, client.accountId);
      return;
    }
    if (action === 'unsubscribe' && typeof channel === 'string') client.channels.delete(channel);
  }

  hasChannelSubscribers(channel) {
    for (const client of this.clients.values()) if (client.channels.has(channel)) return true;
    return false;
  }

  broadcastToChannel(channel, payload) {
    for (const [ws, client] of this.clients) {
      if (!client.channels.has(channel) || ws.readyState !== WebSocket.OPEN) continue;
      if (channel === 'portfolio' && !this.isSessionValid(ws, client)) continue;
      this.send(ws, payload);
    }
  }

  broadcastPrivate(accountId, channel, payload) {
    for (const [ws, client] of this.clients) {
      if (client.accountId !== accountId || !client.channels.has(channel)) continue;
      if (!this.isSessionValid(ws, client)) continue;
      this.send(ws, payload);
    }
  }

  broadcastPortfolioUpdate(accountId) {
    const account = this.accountRegistry.getAccount(accountId);
    if (!account) return;
    this.broadcastPrivate(accountId, 'portfolio', {
      type: 'portfolio:updated',
      data: {
        portfolio: account.portfolioService.getPortfolio(this.currentPrices()),
        openOrders: account.matchingEngine.getOpenOrders()
      }
    });
  }

  close() {
    for (const unsubscribe of this.unsubscribeHandlers.splice(0)) unsubscribe();
    for (const ws of this.clients.keys()) ws.close(1001, 'Server shutting down');
    this.clients.clear();
    if (this.wss) { this.wss.close(); this.wss = null; }
    this.subscribedEngines.clear();
  }
}

export const wsService = new WebSocketService();
