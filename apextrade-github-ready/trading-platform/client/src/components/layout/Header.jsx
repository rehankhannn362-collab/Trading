import React, { useState } from 'react';
import { Activity, Wallet, RefreshCw, Zap, TrendingUp } from 'lucide-react';
import { useTrading } from '../../context/TradingContext.jsx';
import { usePortfolio } from '../../context/PortfolioContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

export default function Header({ onOpenWatchlist }) {
  const { wsStatus, tickers, setSelectedSymbol } = useTrading();
  const { portfolio, claimFaucet, resetPortfolio } = usePortfolio();
  const { user, logout } = useAuth();
  const [faucetLoading, setFaucetLoading] = useState(false);

  const handleFaucet = async () => {
    setFaucetLoading(true);
    try {
      await claimFaucet(10000);
    } finally {
      setFaucetLoading(false);
    }
  };

  const topPairs = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'NVDA/USD'];

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-dark-700 bg-dark-800 px-2 text-xs select-none sm:px-4">
      <div className="flex min-w-0 items-center space-x-2 sm:space-x-4">
        <button
          type="button"
          onClick={onOpenWatchlist}
          aria-label="Open market watchlist"
          className="group flex shrink-0 items-center space-x-2"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-tr from-trade-green to-brand-accent shadow-lg shadow-trade-green/10">
            <TrendingUp className="h-5 w-5 stroke-[2.5] text-dark-900" />
          </div>
          <span className="text-sm font-bold tracking-wider text-white transition-colors group-hover:text-trade-green">
            APEX<span className="text-trade-green">TRADE</span>
          </span>
          <span className="hidden rounded bg-dark-700 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400 sm:inline">PRO</span>
        </button>

        <div className="hidden items-center space-x-2 border-l border-dark-700 pl-4 lg:flex">
          {topPairs.map(sym => {
            const ticker = tickers[sym];
            if (!ticker) return null;
            const isPositive = ticker.change24hPercent >= 0;
            return (
              <button
                key={sym}
                type="button"
                onClick={() => setSelectedSymbol(sym)}
                className="flex items-center space-x-1.5 rounded border border-dark-700 bg-dark-750 px-2.5 py-1 font-mono transition-all hover:bg-dark-700"
              >
                <span className="font-medium text-slate-300">{sym.split('/')[0]}</span>
                <span className="text-white">${ticker.price.toLocaleString()}</span>
                <span className={`text-[10px] ${isPositive ? 'text-trade-green' : 'text-trade-red'}`}>
                  {isPositive ? '+' : ''}{ticker.change24hPercent}%
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex shrink-0 items-center space-x-1.5 sm:space-x-3">
        <div className="flex items-center space-x-1.5 rounded border border-dark-700 bg-dark-750 px-2 py-1">
          <span className={`h-2 w-2 rounded-full ${wsStatus === 'connected' ? 'animate-pulse bg-trade-green' : 'bg-trade-red'}`} />
          <span className="hidden capitalize text-slate-400 sm:inline">{wsStatus}</span>
        </div>

        <div className="hidden items-center space-x-2 rounded border border-dark-700 bg-dark-750 px-3 py-1 font-mono sm:flex">
          <Wallet className="h-3.5 w-3.5 text-slate-400" />
          <div className="flex flex-col text-right">
            <span className="text-[10px] text-slate-400">Equity</span>
            <span className="font-semibold text-white">
              ${portfolio.equity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleFaucet}
          disabled={faucetLoading}
          className="flex items-center space-x-1.5 rounded border border-trade-green/30 bg-trade-green/10 px-2 py-1.5 font-medium text-trade-green transition-all hover:bg-trade-green/20 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 sm:px-3"
          title="Deposit $10,000 USDT demo funds"
          aria-label="Claim ten thousand demo USDT"
        >
          {faucetLoading ? <Activity className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5 fill-current" />}
          <span className="hidden sm:inline">Faucet +$10k</span>
        </button>

        <div className="hidden max-w-36 flex-col text-right md:flex">
          <span className="truncate text-[10px] text-slate-300">{user?.email}</span>
          <button type="button" onClick={logout} className="text-[10px] text-slate-500 hover:text-trade-green">Sign out</button>
        </div>

        <button
          type="button"
          onClick={resetPortfolio}
          className="rounded border border-dark-700 bg-dark-750 p-1.5 text-slate-400 transition-colors hover:bg-dark-700 hover:text-white"
          title="Reset demo account"
          aria-label="Reset demo account"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
