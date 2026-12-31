import 'dotenv/config';
import http from 'http';
import express from 'express';
import cors from 'cors';
import apiRouter from './routes/api.js';
import { simulator } from './engine/marketSimulator.js';
import { wsService } from './services/websocketService.js';
import { database } from './database/database.js';
import { createHealthController } from './controllers/healthController.js';
import { logger } from './utils/logger.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { createMetrics, createMetricsHandler } from './utils/metrics.js';

const app = express();
const server = http.createServer(app);
const metrics = createMetrics();

const PORT = process.env.PORT || 5000;
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',').map(origin => origin.trim()).filter(Boolean);

app.disable('x-powered-by');
app.use(createRequestLogger({ logger, metrics }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin is not allowed by CORS'));
  },
  methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '1mb' }));

app.use('/api', apiRouter);

// Metrics are available only when an operator configures a dedicated bearer token.
app.get('/metrics', createMetricsHandler({ metrics, token: process.env.METRICS_TOKEN }));

// Market data remains public; account-specific REST and WebSocket traffic
// requires an authenticated session. This is still a simulated demo platform,
// not a production financial service.

const healthController = createHealthController({ database });
app.get('/health/live', healthController.getLiveness);
app.get('/health/ready', healthController.getReadiness);

app.use(createErrorHandler({ logger }));

wsService.initialize(server);
simulator.start();

server.listen(PORT, () => {
  logger.info('server_started', { port: Number(PORT), websocketPath: '/ws', apiPath: '/api' });
});

let shuttingDown = false;
const gracefulShutdown = () => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('server_shutdown_started');
  simulator.stop();
  wsService.close();
  server.close(error => {
    if (error) {
      logger.error('http_server_close_failed', { errorName: error.name || 'Error' });
      process.exitCode = 1;
    }
    database.close();
    logger.info('server_shutdown_completed');
  });
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);
