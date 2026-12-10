import React, { useMemo, useState } from 'react';
import { CheckCircle2, Copy, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { STATIC_STOCK_NAMES } from '../constants/warroomRules';
import {
  CorrectionType,
  GitHubSyncConfig,
  MarketDataPayload,
  ResearchItem,
} from '../types/warroom';
import { computeValuationMatrix, evaluateThreeCircleVenn } from '../utils/calculations';
import { syncWatchlistToGitHub } from '../utils/storageAndSync';

interface WatchlistAndResearchTabProps {
  data: MarketDataPayload | null;
  watchlist: string[];
  onWatchlistChange: (next: string[]) => void;
  research: Record<string, ResearchItem>;
  onResearchChange: (code: string, item: ResearchItem) => void;
  githubSync: GitHubSyncConfig;
  onOpenBuyModal: (code: string) => void;
  onSelectStockForTrade: (code: string) => void;
}

const createEmptyResearch = (code: string, name: string): ResearchItem => ({
  code,
  name,
  updatedAt: new Date().toISOString().slice(0, 10),
  checks: {
    industryDemandGrowth: false,
    newProductClientCapacity: false,
    marginExpansion: false,
    competitiveMoat: false,
    epsUpwardRevision: false,
  },
  notes: '',
  correctionType: '',
  currentPriceInput: null,
  estimatedEps: null,
  peLower: null,
  peCurrent: null,
  peConservative: null,
  peNearHigh: null,
});

export const WatchlistAndResearchTab: React.FC<WatchlistAndResearchTabProps> = ({
  data,
  watchlist,
  onWatchlistChange,
  research,
  onResearchChange,
  githubSync,
  onOpenBuyModal,
  onSelectStockForTrade,
}) => {
  const [newTicker, setNewTicker] = useState('');
  const [selectedCode, setSelectedCode] = useState<string>(watchlist[0] || '2330');
  const [syncMsg, setSyncMsg] = useState<string>('');
  const [syncing, setSyncing] = useState<boolean>(false);

  const allKnownCodes = useMemo(() => {
    const set = new Set<string>(watchlist);
    if (data?.stocks) {
      Object.keys(data.stocks).forEach((k) => set.add(k));
    }
    return Array.from(set);
  }, [watchlist, data]);

  const handleAddTicker = (e: React.FormEvent) => {
    e.preventDefault();
    const code = newTicker.trim().toUpperCase();
    if (!code) return;
    if (!watchlist.includes(code)) {
      onWatchlistChange([...watchlist, code]);
    }
    setSelectedCode(code);
    setNewTicker('');
  };

  const handleRemoveTicker = (code: string) => {
    const next = watchlist.filter((c) => c !== code);
    onWatchlistChange(next);
  };

  const handleSyncGitHub = async () => {
    setSyncing(true);
    setSyncMsg('');
    const res = await syncWatchlistToGitHub(watchlist, githubSync);
    setSyncMsg(res.message);
    setSyncing(false);
  };

  const handleCopyWatchlistJson = () => {
    const content = JSON.stringify(
      {
        tickers: watchlist,
        updatedAt: new Date().toISOString(),
        note: '獨立於 15 個固定族群的個人觀察名單；不影響 15 固定族群廣度分母。',
      },
      null,
      2,
    );
    navigator.clipboard.writeText(content);
    setSyncMsg('已複製 watchlist.json 內容至剪貼簿！');
  };

  const stock = data?.stocks[selectedCode];
  const displayName =
    stock?.name && stock.name !== selectedCode ? stock.name : STATIC_STOCK_NAMES[selectedCode] || selectedCode;
  const currentItem: ResearchItem =
    research[selectedCode] || createEmptyResearch(selectedCode, displayName);

  const effectivePrice =
    currentItem.currentPriceInput ?? (stock?.has_data && stock.close !== null ? stock.close : null);
  const matrix = computeValuationMatrix(currentItem, effectivePrice);
  const venn = evaluateThreeCircleVenn(currentItem, stock, effectivePrice);

  const updateCurrentItem = (patch: Partial<ResearchItem>) => {
    onResearchChange(selectedCode, {
      ...currentItem,
      ...patch,
      updatedAt: new Date().toISOString().slice(0, 10),
    });
  };

  return (
    <div className="space-y-6">
      {/* 1. 個人觀察名單 (獨立於 15 個固定族群) */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              個人觀察名單（獨立於 15 個固定族群，不影響廣度分母）
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              新增代號會立即儲存在本機與個人雲端；點選「同步至 GitHub 排程名單」即可讓每日 22:00 排程自動抓取。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSyncGitHub}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              同步至 GitHub 排程名單
            </button>
            <button
              type="button"
              onClick={handleCopyWatchlistJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              複製 watchlist.json
            </button>
          </div>
        </div>

        <form onSubmit={handleAddTicker} className="flex gap-2 max-w-md">
          <input
            type="text"
            value={newTicker}
            onChange={(e) => setNewTicker(e.target.value)}
            placeholder="輸入台股代號（例如 2330 或 3105）"
            className="flex-1 px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            新增並記住
          </button>
        </form>

        {syncMsg && (
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-3 py-2 rounded-lg">
            {syncMsg}
          </p>
        )}

        {watchlist.length === 0 ? (
          <div className="p-6 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-500">
            目前個人觀察名單尚無自選代號。請於上方輸入台股代號新增，或直接從下方研究區挑選 15 族群個股進行基本面估值。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                  <th className="py-2 px-3 font-medium">代號 / 名稱</th>
                  <th className="py-2 px-3 font-medium text-right">收盤 / 漲跌</th>
                  <th className="py-2 px-3 font-medium">技術與訊號狀態</th>
                  <th className="py-2 px-3 font-medium">月營收 YoY / 毛利 / 營益率</th>
                  <th className="py-2 px-3 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {watchlist.map((code) => {
                  const st = data?.stocks[code];
                  const nm = st?.name && st.name !== code ? st.name : STATIC_STOCK_NAMES[code] || code;
                  const inDataJson = Boolean(st);
                  return (
                    <tr key={code} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 font-medium">
                        <button
                          type="button"
                          onClick={() => setSelectedCode(code)}
                          className="text-left hover:underline font-semibold text-slate-900 dark:text-slate-100"
                        >
                          {code} {nm}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {st?.has_data && st.close !== null ? (
                          <span
                            className={
                              (st.change_pct ?? 0) >= 0
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }
                          >
                            {st.close} ({(st.change_pct ?? 0) > 0 ? '+' : ''}
                            {st.change_pct ?? '--'}%)
                          </span>
                        ) : (
                          <span className="text-slate-400">無資料</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {!inDataJson ? (
                          <span className="text-amber-600 dark:text-amber-400">
                            尚未納入盤後自動抓取（請加入 watchlist.json）
                          </span>
                        ) : !st?.has_data ? (
                          <span className="text-slate-400">尚未執行盤後抓取或無有效報價</span>
                        ) : (
                          <span>
                            {st.stage_60 ?? '資料不足'} · OBV: {st.obv_status ?? '資料不足'}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">
                        {st ? (
                          <span>
                            營收 {st.meta.monthly_rev_yoy !== null ? `${st.meta.monthly_rev_yoy}%` : '無資料'} · 毛利{' '}
                            {st.finmind.gross_margin_pct !== null ? `${st.finmind.gross_margin_pct}%` : 'API 無資料'} · 營益{' '}
                            {st.finmind.operating_margin_pct !== null ? `${st.finmind.operating_margin_pct}%` : 'API 無資料'}
                          </span>
                        ) : (
                          <span className="text-slate-400">API 無資料／未設定 Token，請改手動核對</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedCode(code)}
                            className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            研究估值
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectStockForTrade(code)}
                            className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            技術診斷
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenBuyModal(code)}
                            className="px-2 py-1 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded whitespace-nowrap"
                          >
                            確認已買進
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveTicker(code)}
                            className="p-1 text-slate-400 hover:text-red-600"
                            aria-label={`移除 ${code}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 2. 研究軌：基本面逆勢與 EPS × PE 3×4 估值矩陣 */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              研究軌（基本面逆勢檢核與 EPS × 本益比估值矩陣）
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              強制與交易軌分開記帳，禁止套牢後偷換進場理由。
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-500">研究標的：</label>
            <select
              value={selectedCode}
              onChange={(e) => setSelectedCode(e.target.value)}
              className="px-3 py-1.5 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            >
              {allKnownCodes.map((c) => {
                const nm = data?.stocks[c]?.name && data.stocks[c].name !== c
                  ? data.stocks[c].name
                  : STATIC_STOCK_NAMES[c] || c;
                return (
                  <option key={c} value={c}>
                    {c} {nm}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {/* 官方 / FinMind 基本面佐證自動帶入 */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs">
          <div>
            <span className="text-slate-500">最新月營收年增率：</span>
            <span className="font-mono tabular-nums font-semibold">
              {stock?.meta.monthly_rev_yoy !== null && stock?.meta.monthly_rev_yoy !== undefined
                ? `${stock.meta.monthly_rev_yoy}% (${stock.meta.monthly_rev_period ?? ''})`
                : 'API 無資料／請改手動核對'}
            </span>
          </div>
          <div>
            <span className="text-slate-500">最新季報毛利率：</span>
            <span className="font-mono tabular-nums font-semibold">
              {stock?.finmind.gross_margin_pct !== null && stock?.finmind.gross_margin_pct !== undefined
                ? `${stock.finmind.gross_margin_pct}% (${stock.finmind.fin_quarter ?? ''})`
                : 'API 無資料／未設定 Token，請改手動核對'}
            </span>
          </div>
          <div>
            <span className="text-slate-500">最新季報營業利益率：</span>
            <span className="font-mono tabular-nums font-semibold">
              {stock?.finmind.operating_margin_pct !== null && stock?.finmind.operating_margin_pct !== undefined
                ? `${stock.finmind.operating_margin_pct}%`
                : 'API 無資料／未設定 Token，請改手動核對'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 左側：五項基本面檢查 + 修正類型判定 */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              1. 五項基本面檢查與修正類型判定
            </h3>
            <div className="space-y-2.5 text-sm">
              {[
                { key: 'industryDemandGrowth', label: '未來 1–2 年產業需求成長' },
                { key: 'newProductClientCapacity', label: '新產品 / 新客戶 / 新產能開始貢獻' },
                { key: 'marginExpansion', label: '毛利率與營業利益率有改善空間' },
                { key: 'competitiveMoat', label: '競爭優勢提高' },
                { key: 'epsUpwardRevision', label: '未來 2–4 季 EPS 預估上修（獲利向上、股價向下背離）' },
              ].map((chk) => {
                const checked = currentItem.checks[chk.key as keyof ResearchItem['checks']];
                return (
                  <label
                    key={chk.key}
                    className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        updateCurrentItem({
                          checks: { ...currentItem.checks, [chk.key]: e.target.checked },
                        })
                      }
                      className="w-4 h-4 rounded accent-slate-900 dark:accent-slate-100"
                    />
                    <span className="text-xs sm:text-sm text-slate-800 dark:text-slate-200">{chk.label}</span>
                  </label>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                修正類型判定（三選一）
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'sentiment', label: '情緒修正' },
                  { id: 'valuation_reset', label: '估值重設' },
                  { id: 'fundamental_deterioration', label: '基本面惡化（禁做）' },
                ].map((opt) => {
                  const active = currentItem.correctionType === opt.id;
                  const isDanger = opt.id === 'fundamental_deterioration';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateCurrentItem({ correctionType: opt.id as CorrectionType })}
                      className={`py-2 px-2 text-xs font-medium rounded-lg border transition-colors ${
                        active
                          ? isDanger
                            ? 'bg-red-600 text-white border-red-600'
                            : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {currentItem.correctionType === 'fundamental_deterioration' && (
                <div className="mt-2 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-semibold flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  紅燈禁做：已判定為基本面惡化，嚴禁承接逆勢部位。
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">研究筆記與驗證條件</label>
              <textarea
                rows={3}
                value={currentItem.notes}
                onChange={(e) => updateCurrentItem({ notes: e.target.value })}
                placeholder="記錄產業供需、客戶訂單與需追蹤的關鍵指標..."
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
          </div>

          {/* 右側：EPS × PE 3×4 情境試算矩陣 + 三圓交集卡 */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              2. EPS × 本益比 3×4 情境試算矩陣
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-slate-500">現價</label>
                  {stock?.has_data && stock.close !== null && (
                    <button
                      type="button"
                      onClick={() => updateCurrentItem({ currentPriceInput: stock.close })}
                      className="text-[11px] text-slate-600 dark:text-slate-300 underline"
                    >
                      帶入 {stock.close}
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  step="0.05"
                  value={currentItem.currentPriceInput ?? ''}
                  onChange={(e) =>
                    updateCurrentItem({ currentPriceInput: e.target.value ? Number(e.target.value) : null })
                  }
                  placeholder={stock?.close ? String(stock.close) : '手動輸入'}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">未來預估 EPS（元）</label>
                <input
                  type="number"
                  step="0.1"
                  value={currentItem.estimatedEps ?? ''}
                  onChange={(e) =>
                    updateCurrentItem({ estimatedEps: e.target.value ? Number(e.target.value) : null })
                  }
                  placeholder="必填"
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">PE 1：再下修</label>
                <input
                  type="number"
                  step="0.5"
                  value={currentItem.peLower ?? ''}
                  onChange={(e) => updateCurrentItem({ peLower: e.target.value ? Number(e.target.value) : null })}
                  placeholder="例 12"
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">PE 2：目前倍數</label>
                <input
                  type="number"
                  step="0.5"
                  value={currentItem.peCurrent ?? ''}
                  onChange={(e) =>
                    updateCurrentItem({ peCurrent: e.target.value ? Number(e.target.value) : null })
                  }
                  placeholder="例 15"
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">PE 3：保守回升</label>
                <input
                  type="number"
                  step="0.5"
                  value={currentItem.peConservative ?? ''}
                  onChange={(e) =>
                    updateCurrentItem({ peConservative: e.target.value ? Number(e.target.value) : null })
                  }
                  placeholder="例 18"
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">PE 4：接近前高</label>
                <input
                  type="number"
                  step="0.5"
                  value={currentItem.peNearHigh ?? ''}
                  onChange={(e) =>
                    updateCurrentItem({ peNearHigh: e.target.value ? Number(e.target.value) : null })
                  }
                  placeholder="例 22"
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
                />
              </div>
            </div>

            {!matrix.valid ? (
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-500">
                {matrix.reason}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-xs text-right border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                        <th className="py-2 px-2.5 text-left font-medium">EPS 情境 \ 本益比</th>
                        {matrix.rows[0].map((c) => (
                          <th key={c.peLabel} className="py-2 px-2.5 font-medium">
                            {c.peLabel} ({c.peValue}x)
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                      {matrix.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          <td className="py-2 px-2.5 text-left font-sans text-slate-700 dark:text-slate-300">
                            {row[0].epsLabel} ({row[0].epsValue})
                          </td>
                          {row.map((cell, cIdx) => {
                            const isConservative = rIdx === 1 && cIdx === 2;
                            const isStress = rIdx === 2 && cIdx === 0;
                            return (
                              <td
                                key={cIdx}
                                className={`py-2 px-2.5 ${
                                  isConservative
                                    ? 'bg-emerald-50 dark:bg-emerald-950/30 font-semibold'
                                    : isStress
                                      ? 'bg-red-50 dark:bg-red-950/30 font-semibold'
                                      : ''
                                }`}
                              >
                                <div>{cell.targetPrice}</div>
                                <div
                                  className={`text-[11px] ${
                                    cell.returnPct === null
                                      ? 'text-slate-400'
                                      : cell.returnPct >= 0
                                        ? 'text-red-600 dark:text-red-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {cell.returnPct !== null ? `${cell.returnPct > 0 ? '+' : ''}${cell.returnPct}%` : '缺現價'}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20">
                    <span className="text-slate-500 block">保守情境上漲空間（EPS -10% × 保守 PE）</span>
                    <span className="font-mono tabular-nums font-bold text-sm text-emerald-700 dark:text-emerald-400">
                      {matrix.conservativeUpsidePct !== null ? `${matrix.conservativeUpsidePct}%` : '缺現價無法計算'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20">
                    <span className="text-slate-500 block">壓力情境下跌風險（EPS -20% × 再下修 PE）</span>
                    <span className="font-mono tabular-nums font-bold text-sm text-red-700 dark:text-red-400">
                      {matrix.stressDownsidePct !== null ? `${matrix.stressDownsidePct}%` : '缺現價無法計算'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* 3. 三圓交集篩選卡 */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  三圓交集篩選卡（基本面 × 估值 × RS）
                </h4>
                {venn.allPassed ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" /> 綠燈・進入優先觀察名單
                  </span>
                ) : (
                  <span className="text-xs font-medium text-slate-500">尚未三圓交集（暫不亮燈）</span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div
                  className={`p-2.5 rounded-lg border ${
                    venn.fundamentalOk
                      ? 'border-emerald-300 dark:border-emerald-800'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="font-semibold">① 基本面檢查</div>
                  <div className="text-slate-500 mt-1">{venn.fundamentalNote}</div>
                </div>
                <div
                  className={`p-2.5 rounded-lg border ${
                    venn.valuationOk
                      ? 'border-emerald-300 dark:border-emerald-800'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="font-semibold">② 估值空間</div>
                  <div className="text-slate-500 mt-1">{venn.valuationNote}</div>
                </div>
                <div
                  className={`p-2.5 rounded-lg border ${
                    venn.rsOk === true
                      ? 'border-emerald-300 dark:border-emerald-800'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="font-semibold">③ 相對強度 RS</div>
                  <div className="text-slate-500 mt-1">{venn.rsNote}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
