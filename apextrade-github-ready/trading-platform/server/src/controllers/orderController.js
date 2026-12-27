import { accountRegistry as defaultAccountRegistry } from '../services/accountRegistry.js';
import { simulator as defaultSimulator } from '../engine/marketSimulator.js';

export function createOrderController({
  accountRegistry = defaultAccountRegistry,
  simulator = defaultSimulator
} = {}) {
  function accountFor(req) {
    return accountRegistry.requireAccount(req.auth.accountId);
  }

  return {
    placeOrder: (req, res) => {
      try {
        const { symbol, side, type, price, quantity, leverage, takeProfit, stopLoss } = req.body;
        const ticker = simulator.getTicker(symbol);
        const currentMarketPrice = ticker ? ticker.price : null;
        const account = accountFor(req);
        const order = accountRegistry.transactAccount(account, currentAccount =>
          currentAccount.matchingEngine.placeOrder({
            symbol, side, type, price, quantity, leverage, takeProfit, stopLoss, currentMarketPrice
          })
        );
        res.status(201).json({ success: true, data: order });
      } catch (err) {
        res.status(400).json({ success: false, error: err.message });
      }
    },

    cancelOrder: (req, res) => {
      try {
        const account = accountFor(req);
        const cancelled = accountRegistry.transactAccount(account, currentAccount =>
          currentAccount.matchingEngine.cancelOrder(req.params.id)
        );
        res.json({ success: true, data: cancelled });
      } catch (err) {
        res.status(400).json({ success: false, error: err.message });
      }
    },

    getOpenOrders: (req, res) => {
      try {
        const { symbol } = req.query;
        const decodedSymbol = symbol ? decodeURIComponent(symbol) : null;
        const orders = accountFor(req).matchingEngine.getOpenOrders(decodedSymbol);
        res.json({ success: true, data: orders });
      } catch (err) {
        res.status(500).json({ success: false, error: err.message });
      }
    },

    getOrderHistory: (req, res) => {
      try {
        const { limit = 50 } = req.query;
        const history = accountFor(req).matchingEngine.getOrderHistory(Number(limit));
        res.json({ success: true, data: history });
      } catch (err) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  };
}

export const orderController = createOrderController();
