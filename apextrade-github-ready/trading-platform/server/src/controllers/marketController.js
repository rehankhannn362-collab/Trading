import { MARKETS, TIMEFRAMES } from '../config/markets.js';
import { simulator } from '../engine/marketSimulator.js';
import { orderBookManager } from '../engine/orderBook.js';

function normalizeSymbol(sym) {
  if (typeof sym !== 'string' || !sym) return '';
  const decoded = decodeURIComponent(sym);
  return decoded.includes('/') ? decoded : decoded.replace(/[-_]/g, '/');
}

function parseBoundedInteger(value, fallback, min, max) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function invalidQuery(res, message) {
  return res.status(400).json({ success: false, error: message });
}

function supportedSymbol(symbol) {
  return MARKETS.some(market => market.symbol === symbol);
}

export const marketController = {
  getMarkets: (req, res) => {
    try {
      const tickers = simulator.getAllTickers();
      const enriched = MARKETS.map(m => {
        const t = tickers.find(tick => tick.symbol === m.symbol) || {};
        return {
          ...m,
          price: t.price ?? m.basePrice,
          change24h: t.change24h ?? 0,
          change24hPercent: t.change24hPercent ?? 0,
          high24h: t.high24h ?? m.basePrice,
          low24h: t.low24h ?? m.basePrice,
          volume24h: t.volume24h ?? 0
        };
      });
      res.json({ success: true, data: enriched });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  },

  getTicker: (req, res) => {
    try {
      const { symbol } = req.params;
      const cleanSymbol = normalizeSymbol(symbol);
      const ticker = simulator.getTicker(cleanSymbol);
      if (!ticker) {
        return res.status(404).json({ success: false, error: 'Market not found' });
      }
      res.json({ success: true, data: ticker });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  },

  getCandles: (req, res) => {
    try {
      const { symbol } = req.params;
      const { timeframe = '1m' } = req.query;
      const limit = parseBoundedInteger(req.query.limit, 200, 1, 500);
      const cleanSymbol = normalizeSymbol(symbol);
      if (!supportedSymbol(cleanSymbol)) return res.status(404).json({ success: false, error: 'Market not found' });
      if (typeof timeframe !== 'string' || !Object.hasOwn(TIMEFRAMES, timeframe)) {
        return invalidQuery(res, 'Unsupported candle timeframe');
      }
      if (limit === null) return invalidQuery(res, 'Limit must be an integer between 1 and 500');
      const candles = simulator.getCandles(cleanSymbol, timeframe, limit);
      res.json({ success: true, data: candles });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  },

  getOrderBook: (req, res) => {
    try {
      const { symbol } = req.params;
      const depth = parseBoundedInteger(req.query.depth, 20, 1, 50);
      const cleanSymbol = normalizeSymbol(symbol);
      if (!supportedSymbol(cleanSymbol)) return res.status(404).json({ success: false, error: 'Market not found' });
      if (depth === null) return invalidQuery(res, 'Depth must be an integer between 1 and 50');
      const snapshot = orderBookManager.getSnapshot(cleanSymbol, depth);
      res.json({ success: true, data: snapshot });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  },

  getRecentTrades: (req, res) => {
    try {
      const { symbol } = req.params;
      const limit = parseBoundedInteger(req.query.limit, 30, 1, 50);
      const cleanSymbol = normalizeSymbol(symbol);
      if (!supportedSymbol(cleanSymbol)) return res.status(404).json({ success: false, error: 'Market not found' });
      if (limit === null) return invalidQuery(res, 'Limit must be an integer between 1 and 50');
      const trades = simulator.getRecentTrades(cleanSymbol, limit);
      res.json({ success: true, data: trades });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }
};
