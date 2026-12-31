# ApexTrade — Seller Checklist

## Included
- React/Vite trading terminal UI
- Express REST API and WebSocket streams
- Simulated crypto, stock and forex market prices
- Demo order matching, limit orders, positions and portfolio calculations
- Demo faucet and account reset
- Backend test suite

## Before publishing on Gumroad
- [ ] Run npm run install:all from this directory.
- [ ] Run npm test and npm run build.
- [ ] Create a database backup with npm run db:backup and verify the generated file exists.
- [ ] Test restoring a backup against a disposable database before any real recovery.
- [ ] Start the app with npm run dev and manually test main user flows.
- [ ] Confirm no local .env files, credentials, API keys or personal data are in the ZIP.
- [ ] Include README and this checklist in the download.
- [ ] Verify all included images, fonts, icons and other assets may be redistributed.
- [ ] Choose and document the product licence; add the matching `LICENSE` file only after confirming rights to all shipped code and assets.
- [ ] Remove local-only test helpers, machine-specific paths, recordings, database files, and other development artifacts from the customer package.
- [ ] Describe it as a simulated trading platform starter, not a real-money exchange or brokerage.

## Known scope limitations
The platform uses simulated prices and demo funds; it is not connected to a real exchange or broker and has no licensed real-time market data, payment processing or regulatory controls. Although user authentication, account isolation and SQLite persistence are implemented, this remains a demo starter template. Do not deploy it as a public financial service or use it to handle customer funds.
