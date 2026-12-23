import { accountRegistry as defaultAccountRegistry } from '../services/accountRegistry.js';
import { simulator as defaultSimulator } from '../engine/marketSimulator.js';

export function createPortfolioController({
  accountRegistry = defaultAccountRegistry,
  simulator = defaultSimulator
} = {}) {
  function accountFor(req) {
    return accountRegistry.requireAccount(req.auth.accountId);
  }

  return {
    getPortfolio: (req, res) => {
      try {
        const currentPrices = {};
        for (const ticker of simulator.getAllTickers()) currentPrices[ticker.symbol] = ticker.price;
        const portfolio = accountFor(req).portfolioService.getPortfolio(currentPrices);
        res.json({ success: true, data: portfolio });
      } catch (err) {
        res.status(500).json({ success: false, error: err.message });
      }
    },

    closePosition: (req, res) => {
      try {
        const { symbol } = req.body;
        const ticker = symbol ? simulator.getTicker(symbol) : null;
        const currentPrice = ticker ? ticker.price : null;
        const account = accountFor(req);
        const closed = account.portfolioService.closePosition(req.params.id, currentPrice);
        accountRegistry.persistAccount(account);
        res.json({ success: true, data: closed });
      } catch (err) {
        res.status(400).json({ success: false, error: err.message });
      }
    },

    updatePositionTpSl: (req, res) => {
      try {
        const { takeProfit, stopLoss } = req.body;
        const account = accountFor(req);
        const updated = account.portfolioService.updatePositionTpSl(req.params.id, { takeProfit, stopLoss });
        accountRegistry.persistAccount(account);
        res.json({ success: true, data: updated });
      } catch (err) {
        res.status(400).json({ success: false, error: err.message });
      }
    },

    claimFaucet: (req, res) => {
      try {
        const { amount = 10000 } = req.body || {};
        const account = accountFor(req);
        const balances = account.portfolioService.claimFaucet(Number(amount));
        accountRegistry.persistAccount(account);
        res.json({ success: true, data: balances, message: `Successfully deposited $${amount} demo funds.` });
      } catch (err) {
        res.status(400).json({ success: false, error: err.message });
      }
    },

    getTradeHistory: (req, res) => {
      try {
        const { limit = 50 } = req.query;
        const trades = accountFor(req).portfolioService.getClosedTrades(Number(limit));
        res.json({ success: true, data: trades });
      } catch (err) {
        res.status(500).json({ success: false, error: err.message });
      }
    },

    resetAll: (req, res) => {
      try {
        const account = accountFor(req);
        account.matchingEngine.resetAll();
        const portfolio = account.portfolioService.resetAll();
        accountRegistry.persistAccount(account);
        res.json({ success: true, data: portfolio, message: 'Your portfolio has been reset to defaults.' });
      } catch (err) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  };
}

export const portfolioController = createPortfolioController();
