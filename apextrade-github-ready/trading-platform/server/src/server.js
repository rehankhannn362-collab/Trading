import 'dotenv/config';
import http from 'http';
import express from 'express';
import cors from 'cors';
import apiRouter from './routes/api.js';
import { simulator } from './engine/marketSimulator.js';
import { wsService } from './services/websocketService.js';
import { database } from './database/database.js';
import { createHealthController } from './controllers/healthController.js';

const app = express();
const server = http.createServer(app);

const PORT = process.env.PORT || 5000;
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',').map(origin => origin.trim()).filter(Boolean);

app.disable('x-powered-by');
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

// Market data remains public; account-specific REST and WebSocket traffic
// requires an authenticated session. This is still a simulated demo platform,
// not a production financial service.

const healthController = createHealthController({ database });
app.get('/health/live', healthController.getLiveness);
app.get('/health/ready', healthController.getReadiness);

wsService.initialize(server);
simulator.start();

server.listen(PORT, () => {
  console.log('===============================================');
  console.log(`🚀 Apex Trading Server running on port ${PORT}`);
  console.log(`📡 WebSocket endpoint: ws://localhost:${PORT}/ws`);
  console.log(`🌐 REST API base: http://localhost:${PORT}/api`);
  console.log('===============================================');
});

let shuttingDown = false;
const gracefulShutdown = () => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\nShutting down gracefully...');
  simulator.stop();
  wsService.close();
  server.close(error => {
    if (error) {
      console.error('Error while closing HTTP server:', error);
      process.exitCode = 1;
    }
    database.close();
    console.log('HTTP, WebSocket, and SQLite resources closed.');
  });
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);
