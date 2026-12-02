import { Router } from 'express';
import { marketController as defaultMarketController } from '../controllers/marketController.js';
import { createOrderController } from '../controllers/orderController.js';
import { createPortfolioController } from '../controllers/portfolioController.js';
import { accountRegistry as defaultAccountRegistry } from '../services/accountRegistry.js';
import { authService as defaultAuthService } from '../services/authService.js';
import { simulator as defaultSimulator } from '../engine/marketSimulator.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { createAuthRouter } from './auth.js';

export function createApiRouter({
  accountRegistry = defaultAccountRegistry,
  authService = defaultAuthService,
  marketController = defaultMarketController,
  simulator = defaultSimulator
} = {}) {
  const router = Router();
  const requireAuth = createRequireAuth(authService);
  const orderController = createOrderController({ accountRegistry, simulator });
  const portfolioController = createPortfolioController({ accountRegistry, simulator });

  router.use('/auth', createAuthRouter(authService));

  // Public market data
  router.get('/markets', marketController.getMarkets);
  router.get('/markets/:symbol/ticker', marketController.getTicker);
  router.get('/markets/:symbol/candles', marketController.getCandles);
  router.get('/markets/:symbol/orderbook', marketController.getOrderBook);
  router.get('/markets/:symbol/trades', marketController.getRecentTrades);

  // All account-specific trading endpoints require identity and use its account.
  router.post('/orders', requireAuth, orderController.placeOrder);
  router.delete('/orders/:id', requireAuth, orderController.cancelOrder);
  router.get('/orders', requireAuth, orderController.getOpenOrders);
  router.get('/orders/history', requireAuth, orderController.getOrderHistory);

  router.get('/portfolio', requireAuth, portfolioController.getPortfolio);
  router.post('/positions/:id/close', requireAuth, portfolioController.closePosition);
  router.post('/positions/:id/tpsl', requireAuth, portfolioController.updatePositionTpSl);
  router.post('/wallet/faucet', requireAuth, portfolioController.claimFaucet);
  router.post('/wallet/reset', requireAuth, portfolioController.resetAll);
  router.get('/portfolio/trades', requireAuth, portfolioController.getTradeHistory);

  return router;
}

export const apiRouter = createApiRouter();
export default apiRouter;
