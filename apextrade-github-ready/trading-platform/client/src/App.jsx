import React, { useState } from 'react';
import { useAuth } from './context/AuthContext.jsx';
import AuthScreen from './components/auth/AuthScreen.jsx';
import { TradingProvider } from './context/TradingContext.jsx';
import { PortfolioProvider } from './context/PortfolioContext.jsx';
import Header from './components/layout/Header.jsx';
import MarketTicker from './components/layout/MarketTicker.jsx';
import TradingChart from './components/chart/TradingChart.jsx';
import OrderBook from './components/orderbook/OrderBook.jsx';
import RecentTrades from './components/orderbook/RecentTrades.jsx';
import OrderForm from './components/trading/OrderForm.jsx';
import BottomPanel from './components/portfolio/BottomPanel.jsx';
import WatchlistModal from './components/watchlist/WatchlistModal.jsx';
import ToastContainer from './components/common/ToastContainer.jsx';

const mobileTabs = [
  { id: 'chart', label: 'Chart' },
  { id: 'book', label: 'Order book' },
  { id: 'trades', label: 'Trades' },
  { id: 'trade', label: 'Trade' },
  { id: 'portfolio', label: 'Portfolio' }
];

function TradingWorkspace() {
  const [isWatchlistOpen, setIsWatchlistOpen] = useState(false);
  const [rightPanelTab, setRightPanelTab] = useState('book');
  const [mobileTab, setMobileTab] = useState('chart');

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-dark-900 font-sans text-slate-100">
      <Header onOpenWatchlist={() => setIsWatchlistOpen(true)} />
      <MarketTicker onOpenWatchlist={() => setIsWatchlistOpen(true)} />

      {/* Compact navigation keeps every workspace panel usable on phones. */}
      <nav aria-label="Trading workspace" className="flex shrink-0 border-b border-dark-700 bg-dark-800 md:hidden">
        {mobileTabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={mobileTab === tab.id}
            onClick={() => setMobileTab(tab.id)}
            className={`min-w-0 flex-1 px-1 py-3 text-[11px] font-medium transition-colors ${
              mobileTab === tab.id
                ? 'border-b-2 border-trade-green text-trade-green'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <main className="min-h-0 flex-1 overflow-hidden">
        <section className="h-full min-h-0 md:hidden">
          {mobileTab === 'chart' && <TradingChart />}
          {mobileTab === 'book' && <OrderBook />}
          {mobileTab === 'trades' && <RecentTrades />}
          {mobileTab === 'trade' && <OrderForm />}
          {mobileTab === 'portfolio' && <BottomPanel />}
        </section>

        {/* Full multi-panel terminal remains unchanged on tablet and desktop. */}
        <section className="hidden h-full min-h-0 overflow-hidden md:flex">
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <div className="h-[60%] min-h-[300px]">
              <TradingChart />
            </div>
            <div className="h-[40%] min-h-[200px]">
              <BottomPanel />
            </div>
          </div>

          <aside className="flex w-72 shrink-0 flex-col border-r border-dark-700 bg-dark-800 xl:w-80">
            <div className="flex h-9 items-center space-x-1 border-b border-dark-700 bg-dark-800 px-2">
              <button
                type="button"
                aria-pressed={rightPanelTab === 'book'}
                onClick={() => setRightPanelTab('book')}
                className={`flex-1 rounded py-1 text-center text-[11px] font-mono transition-colors ${
                  rightPanelTab === 'book' ? 'bg-dark-700 font-semibold text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Order Book
              </button>
              <button
                type="button"
                aria-pressed={rightPanelTab === 'trades'}
                onClick={() => setRightPanelTab('trades')}
                className={`flex-1 rounded py-1 text-center text-[11px] font-mono transition-colors ${
                  rightPanelTab === 'trades' ? 'bg-dark-700 font-semibold text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Recent Trades
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              {rightPanelTab === 'book' ? <OrderBook /> : <RecentTrades />}
            </div>
          </aside>

          <aside className="w-80 shrink-0 border-l border-dark-700 bg-dark-800 xl:w-92">
            <OrderForm />
          </aside>
        </section>
      </main>

      <WatchlistModal isOpen={isWatchlistOpen} onClose={() => setIsWatchlistOpen(false)} />
      <ToastContainer />
    </div>
  );
}

export default function App() {
  const { user, status } = useAuth();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-dark-900 text-sm text-slate-400">
        Restoring your session…
      </div>
    );
  }

  if (!user) return <AuthScreen />;

  return (
    <TradingProvider>
      <PortfolioProvider>
        <TradingWorkspace />
      </PortfolioProvider>
    </TradingProvider>
  );
}
