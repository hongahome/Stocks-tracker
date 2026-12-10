import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Flame,
  Radar,
  Settings,
} from 'lucide-react';
import { BuyConfirmModal } from './components/BuyConfirmModal';
import { JournalAndStatsTab } from './components/JournalAndStatsTab';
import { MarketAndSectorsTab } from './components/MarketAndSectorsTab';
import { MomentumRadarTab } from './components/MomentumRadarTab';
import { PreMarketAndRiskTab } from './components/PreMarketAndRiskTab';
import { SettingsBackupModal } from './components/SettingsBackupModal';
import { TradingTrackTab } from './components/TradingTrackTab';
import { WatchlistAndResearchTab } from './components/WatchlistAndResearchTab';
import { REGIME_SPECS } from './constants/warroomRules';
import {
  HoldingPosition,
  MarketDataPayload,
  ParsedClosingPdf,
  ParsedNightPdf,
  TradeJournalEntry,
  UserWarRoomState,
} from './types/warroom';
import { loadLocalState, saveLocalState } from './utils/storageAndSync';

type ActiveModule =
  | 'market'
  | 'research'
  | 'trading'
  | 'premarket'
  | 'journal'
  | 'momentum';

const NAV_ITEMS: { id: ActiveModule; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'market', label: '大盤與族群', icon: Radar },
  { id: 'research', label: '觀察與研究', icon: BookOpen },
  { id: 'trading', label: '交易診斷', icon: Activity },
  { id: 'premarket', label: '劇本與巡檢', icon: ClipboardCheck },
  { id: 'journal', label: '復盤統計', icon: BarChart3 },
  { id: 'momentum', label: '飆股雷達', icon: Flame },
];

export default function App() {
  const [userState, setUserState] = useState<UserWarRoomState>(() => loadLocalState());
  const [marketData, setMarketData] = useState<MarketDataPayload | null>(null);
  const [dataLoadError, setDataLoadError] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ActiveModule>('market');
  const [selectedTradeCode, setSelectedTradeCode] = useState<string>('2330');

  // 當日日報 PDF 解析結果僅保留在前端記憶體，不上傳伺服器
  const [closingPdf, setClosingPdf] = useState<ParsedClosingPdf | null>(null);
  const [nightPdf, setNightPdf] = useState<ParsedNightPdf | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [buyModal, setBuyModal] = useState<{
    open: boolean;
    code: string;
    ledger: 'swing_contrarian' | 'momentum';
    stopPrice?: number | null;
  }>({ open: false, code: '2330', ledger: 'swing_contrarian' });

  const [journalPrefill, setJournalPrefill] = useState<Partial<TradeJournalEntry> | null>(null);

  // 同步 HTML .dark class 與 localStorage
  useEffect(() => {
    saveLocalState(userState);
    if (userState.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [userState]);

  // 載入公開市場數據 data.json
  useEffect(() => {
    fetch(`./data.json?t=${Date.now()}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<MarketDataPayload>;
      })
      .then((json) => {
        setMarketData(json);
        setDataLoadError('');
      })
      .catch((err) => {
        setDataLoadError(`無法讀取 data.json：${err instanceof Error ? err.message : String(err)}`);
      });
  }, []);

  const updateState = (patch: Partial<UserWarRoomState>) => {
    setUserState((prev) => ({ ...prev, ...patch }));
  };

  const handleSelectStockForTrade = (code: string) => {
    setSelectedTradeCode(code);
    setActiveTab('trading');
  };

  const handleConfirmBuy = (newHolding: HoldingPosition) => {
    updateState({ holdings: [newHolding, ...userState.holdings] });
    setActiveTab(newHolding.ledger === 'momentum' ? 'momentum' : 'premarket');
  };

  const handleTransferToJournal = (h: HoldingPosition, currentPrice: number | null) => {
    const unitRisk = Math.max(0.01, h.entryPrice - h.stopPrice + h.bufferPerShare);
    const realizedR =
      currentPrice !== null ? Number(((currentPrice - h.entryPrice) / unitRisk).toFixed(2)) : 0;
    const realizedPnlNtd =
      currentPrice !== null ? Math.round((currentPrice - h.entryPrice) * h.shares) : null;

    setJournalPrefill({
      date: new Date().toISOString().slice(0, 10),
      code: h.code,
      name: h.name,
      regime: userState.regime,
      strategy:
        h.ledger === 'momentum'
          ? 'momentum'
          : h.purpose === 'contrarian_fundamental'
            ? 'contrarian'
            : 'swing',
      entryReason: h.note,
      invalidationCondition: `停損價 ${h.stopPrice}`,
      realizedR,
      realizedPnlNtd,
    });
    updateState({ holdings: userState.holdings.filter((x) => x.id !== h.id) });
    setActiveTab('journal');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 h-14 flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('market');
          }}
          className="text-base font-display font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          台股波段與飆股戰情室
        </a>

        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  active
                    ? 'border-slate-900 dark:border-slate-100 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:opacity-90 whitespace-nowrap shrink-0"
          >
            <Settings className="w-3.5 h-3.5" />
            備份與同步
          </button>
        </div>
      </header>

      {/* Mobile / Tablet 精簡導覽列 */}
      <nav className="lg:hidden flex items-center gap-1 overflow-x-auto px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 lg:px-6 py-6 space-y-5">
        {/* 公開數據與當前風控列 */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div>
            當前環境：{REGIME_SPECS[userState.regime].label} · 單筆風險上限 {REGIME_SPECS[userState.regime].singleRiskPct}% · 總計畫風險上限{' '}
            {REGIME_SPECS[userState.regime].totalOpenRiskPct}%
          </div>
          <div>
            {dataLoadError ? (
              <span className="text-red-600 dark:text-red-400">{dataLoadError}</span>
            ) : marketData?.status === 'awaiting_first_run' ? (
              <span>公開市場數據：尚未執行首次盤後抓取 (update_daily.py)，所有數據誠實顯示無資料</span>
            ) : (
              <span>
                盤後數據更新：{marketData?.last_updated_taipei ?? '--'} · 交易日 {marketData?.trade_date ?? '--'}
              </span>
            )}
          </div>
        </div>

        {activeTab === 'market' && (
          <MarketAndSectorsTab
            data={marketData}
            regime={userState.regime}
            onRegimeChange={(r) => updateState({ regime: r })}
            accountEquity={userState.accountEquity}
            holdings={userState.holdings}
            maMode={userState.maMode}
            closingPdf={closingPdf}
            nightPdf={nightPdf}
            onClosingPdfParsed={setClosingPdf}
            onNightPdfParsed={setNightPdf}
            onSelectStockForTrade={handleSelectStockForTrade}
          />
        )}

        {activeTab === 'research' && (
          <WatchlistAndResearchTab
            data={marketData}
            watchlist={userState.watchlist}
            onWatchlistChange={(next) => updateState({ watchlist: next })}
            research={userState.research}
            onResearchChange={(code, item) =>
              updateState({ research: { ...userState.research, [code]: item } })
            }
            githubSync={userState.githubSync}
            onOpenBuyModal={(code) =>
              setBuyModal({ open: true, code, ledger: 'swing_contrarian' })
            }
            onSelectStockForTrade={handleSelectStockForTrade}
          />
        )}

        {activeTab === 'trading' && (
          <TradingTrackTab
            data={marketData}
            maMode={userState.maMode}
            onMaModeChange={(m) => updateState({ maMode: m })}
            regime={userState.regime}
            accountEquity={userState.accountEquity}
            selectedCode={selectedTradeCode}
            onSelectCode={setSelectedTradeCode}
            quotes={userState.quotes}
            onQuotesChange={(q) => updateState({ quotes: q })}
            onOpenBuyModal={(code, stopPrice) =>
              setBuyModal({ open: true, code, ledger: 'swing_contrarian', stopPrice })
            }
          />
        )}

        {activeTab === 'premarket' && (
          <PreMarketAndRiskTab
            data={marketData}
            regime={userState.regime}
            maMode={userState.maMode}
            accountEquity={userState.accountEquity}
            onEquityChange={(eq) => updateState({ accountEquity: eq })}
            scenarios={userState.scenarios}
            onScenariosChange={(sc) => updateState({ scenarios: sc })}
            holdings={userState.holdings}
            onHoldingsChange={(h) => updateState({ holdings: h })}
            onOpenBuyModal={(code) =>
              setBuyModal({ open: true, code, ledger: 'swing_contrarian' })
            }
            onTransferToJournal={handleTransferToJournal}
          />
        )}

        {activeTab === 'journal' && (
          <JournalAndStatsTab
            journal={userState.journal}
            onJournalChange={(jr) => updateState({ journal: jr })}
            accountEquity={userState.accountEquity}
            regime={userState.regime}
            prefillEntry={journalPrefill}
            onClearPrefill={() => setJournalPrefill(null)}
          />
        )}

        {activeTab === 'momentum' && (
          <MomentumRadarTab
            data={marketData}
            regime={userState.regime}
            maMode={userState.maMode}
            accountEquity={userState.accountEquity}
            research={userState.research}
            onResearchChange={(code, item) =>
              updateState({ research: { ...userState.research, [code]: item } })
            }
            holdings={userState.holdings}
            onOpenBuyModal={(code, stopPrice) =>
              setBuyModal({ open: true, code, ledger: 'momentum', stopPrice })
            }
            onSelectStockForTrade={handleSelectStockForTrade}
            onTransferToJournal={handleTransferToJournal}
          />
        )}
      </div>

      <SettingsBackupModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        state={userState}
        onUpdateState={updateState}
        onImportFullState={(imported) => setUserState(imported)}
      />

      <BuyConfirmModal
        key={`${buyModal.code}_${buyModal.ledger}_${buyModal.open}`}
        open={buyModal.open}
        initialCode={buyModal.code}
        initialLedger={buyModal.ledger}
        initialStopPrice={buyModal.stopPrice}
        data={marketData}
        regime={userState.regime}
        accountEquity={userState.accountEquity}
        onClose={() => setBuyModal({ ...buyModal, open: false })}
        onConfirm={handleConfirmBuy}
      />
    </div>
  );
}
