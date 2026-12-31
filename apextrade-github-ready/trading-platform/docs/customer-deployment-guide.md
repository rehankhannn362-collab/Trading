# ApexTrade Customer Deployment Guide

This guide is for installing the ApexTrade simulated trading platform from a clean release package. It covers a single-instance Docker Compose deployment.

> **Product scope:** ApexTrade is a demo and educational trading application. It uses simulated prices, liquidity, balances, and order execution. It does not connect to a broker or exchange and must not be represented as a real-money brokerage, investment service, or source of investment advice.

## 1. What you need

- A supported 64-bit operating system.
- Docker Engine and the Docker Compose plugin (or Docker Desktop with Compose).
- Enough disk space for the images, application data, and backups.
- A hostname and HTTPS/TLS termination in front of the app if it will be accessible over the public internet.

The Compose deployment builds the application from source. No Node.js installation is required on the host for this route.

## 2. Get the application

Obtain the release/source package supplied by the seller and extract it. Open a terminal in the `apextrade-github-ready/trading-platform` directory (the directory containing `docker-compose.yml`).

Do not run Compose from a parent directory; the commands below assume this project directory is the current directory.

## 3. Configure the deployment

Create a file named `.env` beside `docker-compose.yml`. Start with:

```dotenv
HTTP_PORT=8080
PUBLIC_ORIGIN=http://localhost:8080
```

For a public HTTPS deployment, replace the origin with the exact browser-facing origin, without a trailing slash:

```dotenv
HTTP_PORT=8080
PUBLIC_ORIGIN=https://trade.example.com
```

- `HTTP_PORT` is the host port exposed by the frontend Nginx container.
- `PUBLIC_ORIGIN` must match the scheme and hostname users enter in their browsers. It is used for the backend origin allowlist.
- `METRICS_TOKEN` is optional. Set it only if you intend to scrape the protected `/metrics` endpoint. Use a long, unique secret, keep it server-side, and never commit it to source control.

The provided Compose file stores SQLite data in the persistent named volume `apextrade_data`. Do not replace it with an ephemeral container path. Do not run multiple backend instances against the same SQLite database.

## 4. Build and start

From the project directory:

```bash
docker compose build
docker compose up -d
docker compose ps
```

Wait until the backend health check reports healthy. Then open the configured browser origin (for the default settings, `http://localhost:8080`).

To inspect startup or runtime logs:

```bash
docker compose logs -f
```

The first account can be registered through the application's registration screen. Use a unique password and keep account credentials private.

## 5. Public hosting and HTTPS

Do not expose the application publicly over plain HTTP. Put a trusted TLS-terminating reverse proxy or managed HTTPS ingress in front of the Compose frontend, and configure `PUBLIC_ORIGIN` to the exact HTTPS origin. Confirm that the proxy forwards normal HTTP traffic and WebSocket upgrades. Browsers should connect using HTTPS/WSS.

Restrict administrative access to the host and its Docker socket. Do not publish the backend port directly to the internet. Do not expose the SQLite volume or database file through a web server.

The included Compose configuration is a single-instance baseline. It is not a high-availability, multi-region, or horizontally scaled deployment.

## 6. Updating the application

1. Schedule a maintenance window and notify users.
2. Create and verify a database backup using the database backup procedure in the main README.
3. Obtain the new release package and review its release notes.
4. Rebuild and recreate the containers:

   ```bash
   docker compose build
   docker compose up -d
   docker compose ps
   ```

5. Check `/health/live` and `/health/ready`, then sign in and verify a demo account, market data, and simulated order flow.
6. Keep the pre-upgrade backup until the new release has been verified.

Do not run `docker compose down -v` during a normal update. The `-v` option deletes the named database volume and its stored account data.

## 7. Backups and recovery

The named volume persists across normal container recreation, but it is not a backup. A host failure or volume deletion can still destroy the data.

- Follow the main README's SQLite backup and restore runbook.
- Store backup copies outside the application host and outside the Compose volume.
- Restrict access to backup files; they contain account data.
- Test restoration periodically in a separate environment.
- Before restoring, stop the application and follow the documented restore procedure. Never manually overwrite a live SQLite database.

## 8. Health checks and troubleshooting

| Symptom | What to check |
| --- | --- |
| Browser cannot connect | Confirm the frontend container is running and `HTTP_PORT` is available on the host. |
| Backend remains unhealthy | Run `docker compose logs backend`; check that the database volume is writable and has free disk space. |
| Login or API requests fail behind a proxy | Verify `PUBLIC_ORIGIN` exactly matches the browser origin and the proxy forwards `/api`. |
| Live updates do not appear | Verify the proxy supports WebSocket upgrades for `/ws`, and check browser and backend logs. |
| Metrics endpoint is unavailable | It returns 404 unless `METRICS_TOKEN` is configured; when enabled, send the token as a bearer credential. |

Useful commands:

```bash
docker compose ps
docker compose logs --tail=200 backend
docker compose logs --tail=200 frontend
docker compose restart
```

Health endpoints are `/health/live` and `/health/ready`. Keep them restricted to infrastructure and monitoring networks where practical.

## 9. Product limitations and responsible use

ApexTrade is a simulated trading application and starter software product. Market prices and liquidity are generated by its simulator. The demo wallet and matching engine do not represent real funds or exchange execution.

The included SQLite deployment is intended for a single application instance. Production use as a public financial service would require a separate architecture, security review, legal and regulatory assessment, broker/exchange integration, licensed market data, operational controls, and independent testing. Do not advertise or use this build for real-money trading.
