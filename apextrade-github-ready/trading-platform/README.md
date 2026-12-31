# ApexTrade — Simulated Trading Platform Starter Template

A full-stack **simulated trading platform starter** built with **Node.js, Express, WebSockets, React, Tailwind CSS, and TradingView Lightweight Charts**. It includes a live market simulator, demo wallet, order entry, simulated matching, portfolio tracking, and a trading terminal.

> **Important:** ApexTrade is a software template and educational/demo environment. It does not connect to a regulated broker, route orders to an exchange, or execute real-money trades. Market prices and liquidity are simulated. It is not investment advice or a production brokerage system.

---

## 🌟 Key Features

- **TradingView Candlestick Charting**: Integrated with TradingView's official `lightweight-charts`, featuring real-time candle updates, dynamic volume bars, 20-period Simple Moving Average (SMA), crosshairs, and multi-timeframe toggles (`1m`, `5m`, `15m`, `1h`, `1D`).
- **Level-2 Order Book Engine**: High-frequency order book tracking 20+ depth levels with animated volume distribution bars, dynamic market spread calculation, and clickable price pre-filling.
- **Stochastic Market Simulator**: Real-time Geometric Brownian motion price simulation producing authentic micro-volatility, realistic trade volume, and historical candle seeding.
- **Order Matching & Execution**:
  - **Market Orders**: Instant fill against top-of-book with slippage simulation and position generation.
  - **Limit Orders**: Rest on the order book and auto-execute when market prices cross the limit threshold.
  - **Leverage & Margin**: Configurable leverage (1x spot to 50x perpetual margin) with automatic liquidation price calculation.
- **Multi-Channel WebSockets**: Low-latency binary/JSON streaming for tickers, depth diffs, live trade tape, bar closes, and user execution fills.
- **Portfolio & Risk Management**: Live calculation of Unrealized PnL, Equity, Used Margin, Free Margin, and Margin Level.
- **Testnet Faucet**: 1-click testnet funding to claim $10,000 USDT demo tokens or reset account state.

---

## 📁 Repository Structure

```
trading-platform/
├── package.json                   # Root monorepo orchestration (runs client & server together)
├── README.md                      # Complete system documentation & API reference
├── .gitignore
│
├── server/                        # Backend Service (Node.js + Express + WS)
│   ├── package.json
│   ├── .env.example
│   ├── src/
│   │   ├── config/
│   │   │   └── markets.js         # Supported asset pairs (Crypto, Stocks, Forex), fees, lot sizes
│   │   ├── engine/
│   │   │   ├── marketSimulator.js # Brownian motion tick generator & historical candle builder
│   │   │   ├── orderBook.js       # Level 2 orderbook ladder & user order aggregation
│   │   │   └── matchingEngine.js  # Limit/Market matching, trigger checks, executions
│   │   ├── services/
│   │   │   ├── portfolioService.js# Wallet balances, margin requirements, liquidation pricing
│   │   │   └── websocketService.js# Multi-channel WS broadcasting & subscriptions
│   │   ├── controllers/
│   │   │   ├── marketController.js
│   │   │   ├── orderController.js
│   │   │   └── portfolioController.js
│   │   ├── routes/
│   │   │   └── api.js             # Express REST router
│   │   └── server.js              # Server entrypoint (Port 5000)
│   └── tests/
│       └── engine.test.js         # Built-in unit test suite for matching engine
│
└── client/                        # Frontend Terminal (React 18 + Vite + Tailwind)
    ├── package.json
    ├── vite.config.js             # Vite dev server with reverse proxy for API & WS
    ├── tailwind.config.js         # Custom institutional dark terminal theme
    ├── postcss.config.js
    ├── index.html
    └── src/
        ├── context/
        │   ├── TradingContext.jsx   # Global ticker stream, active pair, orderbook state
        │   └── PortfolioContext.jsx # Balances, open positions, active orders, notifications
        ├── services/
        │   └── api.js               # Centralized REST client
        ├── components/
        │   ├── layout/
        │   │   ├── Header.jsx       # Terminal header, faucet button, connection indicator
        │   │   └── MarketTicker.jsx # 24h market stats (High, Low, Vol, Change %, Funding)
        │   ├── chart/
        │   │   ├── TradingChart.jsx # TradingView Lightweight Charts Candlestick canvas
        │   │   └── TimeframeBar.jsx # Timeframes (1m-1D) & indicators (SMA, Volume)
        │   ├── orderbook/
        │   │   ├── OrderBook.jsx    # Animated L2 depth ladder with mid spread
        │   │   └── RecentTrades.jsx # Live tape stream of recent executions
        │   ├── trading/
        │   │   └── OrderForm.jsx    # Limit/Market, Buy/Sell, Leverage slider, margin preview
        │   ├── portfolio/
        │   │   └── BottomPanel.jsx  # Positions table, Open Orders, Order History, Wallets
        │   ├── watchlist/
        │   │   └── WatchlistModal.jsx # Searchable market selector (Crypto, Stocks, Forex)
        │   └── common/
        │       └── ToastContainer.jsx # Floating execution alerts & notifications
        ├── App.jsx
        ├── index.css
        └── main.jsx
```

---

## 🚀 Quick Start Guide

### Prerequisites
- **Node.js**: v22.16.0 or newer (required for the built-in SQLite backup API)
- **npm**: v9.0.0 or higher

### 1. Installation

Install all root, backend, and frontend dependencies in one command:

```bash
# From trading-platform root directory
npm run install:all
```

Or install separately:

```bash
cd server && npm install
cd ../client && npm install
```

### 2. Running the Platform

Run both the backend server and frontend client concurrently:

```bash
npm run dev
```

- **Frontend Terminal**: [http://localhost:5173](http://localhost:5173)
- **Backend REST API**: [http://localhost:5000/api](http://localhost:5000/api)
- **WebSocket Feed**: `ws://localhost:5000/ws`

### 3. Running Unit Tests

Run the complete backend and frontend test suites:

```bash
npm test
```

---

## 📡 REST API Reference

### Markets
- `GET /api/markets` — List all supported trading pairs with 24h ticker summary.
- `GET /api/markets/:symbol/ticker` — Fetch single ticker (24h high/low/volume/change).
- `GET /api/markets/:symbol/candles?timeframe=1m&limit=200` — Fetch historical OHLCV candle bars.
- `GET /api/markets/:symbol/orderbook?depth=20` — Fetch current Level-2 order book snapshot.
- `GET /api/markets/:symbol/trades?limit=30` — Fetch recent executed trade history.

### Orders
- `POST /api/orders` — Place a new Market or Limit order.
  ```json
  {
    "symbol": "BTC/USDT",
    "side": "BUY",
    "type": "LIMIT",
    "price": 64500.00,
    "quantity": 0.25,
    "leverage": 10
  }
  ```
- `DELETE /api/orders/:id` — Cancel a pending limit order.
- `GET /api/orders?symbol=BTC/USDT` — List active open orders.
- `GET /api/orders/history?limit=50` — List past filled / cancelled orders.

### Portfolio & Wallet
- `GET /api/portfolio` — Fetch user account equity, cash balances, and open positions.
- `POST /api/positions/:id/close` — Market close an active position and realize PnL.
- `POST /api/wallet/faucet` — Claim demo testnet funds (`{"amount": 10000}`).
- `POST /api/wallet/reset` — Reset portfolio to initial $10,000 USDT default.
- `GET /api/portfolio/trades` — Audit trail of closed trades and realized profits/losses.

---

## 🔌 WebSocket Specification

The WebSocket endpoint is available at `/ws`.

### Subscribe to Channels
Send JSON to subscribe to real-time streams:
```json
{
  "action": "subscribe",
  "channel": "depth:BTC/USDT"
}
```

Available channels:
- `tickers`: All market price ticks and 24h statistics.
- `depth:<symbol>`: Level 2 orderbook depth snapshots.
- `trades:<symbol>`: Real-time public trade prints.
- `candles:<symbol>:<timeframe>`: Streaming OHLCV candle bar updates.
- `portfolio`: Private order fills and balance updates.

---

## 🔐 Security, Scope & Production Checklist

This version includes user authentication, per-account isolation, SQLite persistence, transactional account updates, and private account WebSocket streams. Public market data and the simulated market engine remain shared by design. It is suitable for local demos, learning, evaluation, and as a starter codebase—not for real customer funds or use as a regulated brokerage.

Before turning it into a public service, implement and independently test:
1. Email verification, account recovery, session revocation/rotation policy, and stronger operational identity controls.
2. HTTPS/WSS termination, production secrets management, deployment-specific origin allowlists, and appropriate CSRF protections. The API already includes authentication rate limits, request-body limits, baseline security headers, and WebSocket message limits; these still need deployment-level verification.
3. Automated off-host backups, monitoring, alerting, disaster-recovery drills, and audit-log retention.
4. Broker/exchange integration, reconciliation, idempotent order submission, licensed market data, and incident response—only where legally permitted.
5. Jurisdiction-specific legal, financial-services, privacy and consumer-protection review before offering real trading.

### Database backup and recovery runbook

The SQLite database contains user records, hashed sessions, and persisted account snapshots. Treat it as application data: restrict filesystem access, include it in your backup plan, and never commit it to source control.

Run these commands from the `trading-platform` root:

```bash
# Create a consistent, schema-validated backup (keeps the newest 10)
npm run db:backup

# Keep a different number of local backup snapshots
npm run db:backup -- --keep 20

# Restore a selected backup
npm run db:restore -- "server/data/backups/apextrade-YYYYMMDDTHHMMSSmmmZ-<uuid>.sqlite"
```

**Before restoring:**
1. Schedule a maintenance window and stop the ApexTrade server. The restore command checkpoints and closes the live SQLite connection; do not run it against a live server.
2. Confirm the selected backup is the intended recovery point and keep a separate copy of it.
3. Run the restore command. It checks SQLite integrity and the required ApexTrade tables, migration, and columns before touching the live database.
4. Restart the server and verify `/health/live` and `/health/ready`, then check login, account balances, positions, and open orders.
5. Preserve the generated `.pre-restore-` copy until recovery is confirmed. It contains the previous live database and may contain sensitive account data.

Backups are written to `server/data/backups` by default (relative to the configured database file's directory), and the newest 10 are retained. The retention setting only prunes local backup files matching ApexTrade's generated backup naming pattern. It is not an off-host backup policy.

For hosted deployments, set `DATABASE_PATH` to an absolute path on a persistent, writable volume. Ensure the service account can read, write, and create files in that directory. Back up the database to storage outside the application host using your platform's protected backup process; test restoration periodically. Local snapshots alone do not protect against loss of the host or its volume.

Example environment configuration:

```dotenv
PORT=5000
CLIENT_URL=https://your-frontend.example
DATABASE_PATH=/var/lib/apextrade/apextrade.sqlite
```

Use your actual frontend origin and provision the database directory before starting the service. Do not point multiple application instances at the same SQLite file over a network filesystem; multi-instance deployments need a shared database and coordinated account-state architecture.

The demo faucet is capped at $10,000 per request, but this is not a substitute for rate limiting or abuse protection. Do not deploy this demo platform as a public financial service.

### Health checks

- `GET /health/live` is a liveness probe. It confirms the Node.js process can serve HTTP requests.
- `GET /health/ready` is a readiness probe. It runs a lightweight `SELECT 1` against SQLite and returns HTTP `503` when the database cannot be queried.

Use liveness to detect a process that needs restarting and readiness to decide whether the instance should receive traffic. Keep these endpoints internal to your infrastructure or monitoring network where practical; they do not expose database details.

### Deployment smoke checks

After starting the backend, run the built-in deployment smoke checks from the `server` directory:

```bash
npm run smoke:deploy
```

The command checks liveness, SQLite readiness, public market-data access, rejection of unauthenticated private API requests, and rejection of unauthenticated WebSocket handshakes. It does not create an account or place orders.

For a hosted environment, point it at the deployed backend origin:

```bash
SMOKE_BASE_URL=https://trade.example.com npm run smoke:deploy
```

The default target is `http://127.0.0.1:5000`. The smoke check expects the backend to be running and the database to be ready. Run it from a trusted environment; it only makes read-only requests and deliberately tests unauthenticated access.

---

### Docker Compose deployment

The repository includes a two-container deployment: an Nginx frontend/reverse proxy and a Node.js backend. SQLite is stored in the named `apextrade_data` volume so it survives container recreation.

Requirements: Docker Engine with the Compose plugin.

From the `trading-platform` directory:

```bash
docker compose build
docker compose up -d
docker compose ps
```

Open `http://localhost:8080`. The backend is not published directly to the host; Nginx proxies `/api`, `/ws`, and the health endpoints.

For a public HTTPS deployment, put a TLS-terminating proxy or managed HTTPS ingress in front of this stack and set `PUBLIC_ORIGIN` to the exact browser origin (scheme and hostname, without a trailing slash), for example `https://trade.example.com`. Set a long random `METRICS_TOKEN` only if the protected metrics endpoint is needed. Do not commit production secrets.

Useful operations:

```bash
docker compose logs -f
docker compose restart
docker compose down
```

`docker compose down` preserves the named database volume. **Do not** use `docker compose down -v` unless you intentionally want to delete the SQLite data. Back up the database using the documented online backup command before upgrades or maintenance, and store backups outside the container volume.

This Compose setup is a single-instance deployment baseline, not a high-availability or multi-instance architecture. Verify persistent-volume behavior and restore procedures on the actual hosting provider before relying on it.

---

### Single-origin deployment example (Nginx)

The production client uses same-origin requests for `/api` and `/ws` by default. Serve the built client and reverse-proxy both paths to the Node.js service on the same hostname. This avoids hard-coding a public backend URL into the frontend and allows the browser to use HTTPS/WSS through the TLS-terminating proxy.

Build the frontend from the `trading-platform` root:

```bash
npm ci --prefix client
npm run build
```

The static files are written to `client/dist`. Run the backend on a private interface (for example, `127.0.0.1:5000`) and expose only the reverse proxy publicly.

Example Nginx server block (replace the hostname and certificate paths):

```nginx
server {
    listen 443 ssl;
    server_name trade.example.com;

    ssl_certificate     /etc/letsencrypt/live/trade.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/trade.example.com/privkey.pem;

    root /srv/apextrade/client/dist;
    index index.html;

    location /api/ {
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /ws {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

Keep the Node.js port private; do not expose it directly to the internet. Set `CLIENT_URL=https://trade.example.com` in the backend environment, and set `DATABASE_PATH` to the persistent writable database volume as described above. If the frontend and API use different hostnames, configure the client WebSocket URL with `VITE_WS_URL=wss://your-api.example/ws` at build time and set `CLIENT_URL` to the exact frontend origin. Test login, authenticated REST requests, WebSocket reconnects, and a full page refresh through the deployed proxy before sharing the service.

This example is a starting configuration, not a hardened Nginx baseline. Add your platform's TLS policy, request/body limits, access logging, firewall rules, process supervision, and monitoring before public exposure.

---

## ⚙️ Extending the Platform

1. **Adding New Pairs**: Add entries to `server/src/config/markets.js` specifying `symbol`, `baseAsset`, `quoteAsset`, `pricePrecision`, `quantityPrecision`, and `volatility`.
2. **Connecting Real Data**: Replace `marketSimulator.js` with an external WebSocket feed (e.g., Binance, Coinbase, Polygon.io, or CCXT).
3. **Database Persistence**: User records, hashed sessions, and account snapshots are persisted in SQLite. For multi-instance deployments, evaluate a shared database and coordinated account-state architecture before scaling horizontally.

---

## 📦 Gumroad Product Notes

This is a starter template. Buyers should receive the source code, setup instructions, and a clear list of included demo features and limitations. Do not market it as a live broker, exchange, production-ready fintech system, or source of real market prices. Confirm that every included asset may be redistributed under its applicable license before selling.

## 📄 License

**Licensing decision pending.** The repository previously described the project as MIT-licensed, but a corresponding `LICENSE` file is not currently included. Do not redistribute or advertise the package under the MIT License until the seller has confirmed ownership and redistribution rights for all shipped code and assets and added the matching licence text.

### Observability runbook

See [`docs/observability-runbook.md`](docs/observability-runbook.md) for recommended alert thresholds, incident investigation steps, secure error-log collection, and current monitoring limitations.

### Metrics and operational monitoring

ApexTrade exposes a Prometheus-compatible `GET /metrics` endpoint only when the backend has a dedicated `METRICS_TOKEN` configured. Without a token, the endpoint returns `404`. Requests without the correct bearer token receive `401`.

Generate a long, unique secret in your deployment secret manager and configure it only on the backend:

```dotenv
METRICS_TOKEN=replace-with-a-long-random-secret
```

Scrape the endpoint from a private monitoring network and send the token as an HTTP bearer credential. Do not expose the metrics endpoint publicly or place the token in frontend variables, source control, URLs, or logs. Rotate the token through your deployment secret-management process.

The endpoint currently reports completed HTTP request totals by method, Express route template and status code; request-duration histogram buckets; active HTTP requests; process uptime; and process resident/heap memory. Route templates are used instead of concrete URLs to avoid user IDs and other dynamic path values becoming metric labels. The metrics are in-memory and reset whenever the process restarts; they are operational indicators, not a durable audit trail.

This first monitoring slice does not provide external error aggregation, alert delivery, distributed tracing, or long-term metrics storage. Connect a private Prometheus-compatible scraper and alerting system before relying on it for hosted operations. Continue to use structured JSON application logs for request and error investigation, and keep log retention and access controls appropriate for potentially sensitive operational data.


### Customer deployment guide

For a clean-install walkthrough, configuration guidance, safe updates, backup reminders, and troubleshooting, see [docs/customer-deployment-guide.md](docs/customer-deployment-guide.md).
