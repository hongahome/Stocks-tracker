import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Search } from 'lucide-react';
import {
  DisciplineState,
  MarketDataPayload,
  MarketTemperatureEntry,
  StockRecord,
  Top3TrustPick,
} from '../../types/warroom';
import {
  TrafficLightEvaluation,
  calculateDisciplineSizing,
  matchStockTemperatureSector,
} from '../../utils/disciplineCalc';

interface Top3TrustWatchPoolProps {
  data: MarketDataPayload | null;
  discipline: DisciplineState;
  trafficLight: TrafficLightEvaluation;
  latestTemp: MarketTemperatureEntry | null;
  currentExposureNtd: number;
  isSignedIn: boolean;
  cloudQuotaFallback: boolean;
  onSignInGoogle: () => void;
  onAddBlueprintCard: (pick: {
    code: string;
    name: string;
    market: 'TWSE' | 'TPEX';
    entryPrice: number;
    hardStopPrice: number;
    tranche1Shares: number;
    tranche2Shares: number;
  }) => void;
}

export const Top3TrustWatchPool: React.FC<Top3TrustWatchPoolProps> = ({
  data,
  discipline,
  trafficLight,
  latestTemp,
  currentExposureNtd,
  isSignedIn,
  cloudQuotaFallback,
  onSignInGoogle,
  onAddBlueprintCard,
}) => {
  const [showManualPicker, setShowManualPicker] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<string>('');

  const top3: Top3TrustPick[] = useMemo(() => {
    if (data?.top3_trust_picks && data.top3_trust_picks.length > 0) {
      return data.top3_trust_picks;
    }
    // 若 data.json 為舊版但 stocks 已有 trust_consec_buy_days，即時彙整（無資料則維持空陣列，絕不造假）
    if (!data?.stocks) return [];
    const qualified = Object.values(data.stocks)
      .filter(
        (s) =>
          s.has_data &&
          s.close !== null &&
          (s.trust_consec_buy_days ?? 0) >= 3 &&
          (s.trust_net_buy_million ?? 0) > 0,
      )
      .sort((a, b) => (b.trust_net_buy_million ?? 0) - (a.trust_net_buy_million ?? 0))
      .slice(0, 3);
    return qualified.map((s, i) => ({
      rank: i + 1,
      code: s.code,
      name: s.name,
      market: s.market,
      sectors: s.sectors || [],
      close: s.close!,
      change_pct: s.change_pct ?? null,
      ema5: s.ema5 ?? null,
      low_5d: s.low_5d ?? null,
      atr14: s.atr14 ?? null,
      atr14_pct: s.atr14_pct ?? null,
      structural_stop_price: s.structural_stop_price ?? null,
      upper_shadow_rate_pct: s.upper_shadow_rate_pct ?? null,
      trust_consec_buy_days: s.trust_consec_buy_days!,
      trust_net_buy_million: s.trust_net_buy_million!,
      trust_consec_buy_million: s.trust_consec_buy_million ?? null,
      inst_trust_net_lots: s.meta?.inst_trust_net ?? null,
      is_disposition: s.meta?.is_disposition ?? null,
      is_attention: s.meta?.is_attention ?? null,
    }));
  }, [data]);

  const prioritizedTop3 = useMemo(() => {
    const priorityOrder = { leading: 0, neutral: 1, lagging: 2 } as const;
    return top3
      .map((pick) => ({
        pick,
        sectorMatch: matchStockTemperatureSector(pick.sectors, latestTemp),
      }))
      .sort(
        (a, b) =>
          priorityOrder[a.sectorMatch.status] - priorityOrder[b.sectorMatch.status] ||
          a.pick.rank - b.pick.rank,
      );
  }, [top3, latestTemp]);

  const activeCodes = new Set(
    discipline.blueprintCards.filter((c) => c.stage !== 'exited').map((c) => c.code),
  );
  const activeCount = activeCodes.size;
  const isPaused =
    discipline.consecutiveLosses >= 5 &&
    Boolean(discipline.pauseUntilDate) &&
    new Date().toISOString().slice(0, 10) <= (discipline.pauseUntilDate || '');

  const manualCandidates = useMemo(() => {
    if (!showManualPicker || !data?.stocks) return [];
    const q = searchQuery.trim().toLowerCase();
    return Object.values(data.stocks)
      .filter((s) => s.has_data && s.close !== null)
      .filter((s) => !q || s.code.includes(q) || s.name.toLowerCase().includes(q))
      .sort((a, b) => (b.trust_consec_buy_days ?? 0) - (a.trust_consec_buy_days ?? 0))
      .slice(0, 12);
  }, [showManualPicker, data, searchQuery]);

  const canWritePrivate = isSignedIn || cloudQuotaFallback;

  const handleQuickAdd = (
    code: string,
    name: string,
    market: 'TWSE' | 'TPEX',
    close: number,
    structuralStop: number | null,
    tranche1: number,
    tranche2: number,
  ) => {
    setFeedbackMsg('');
    if (!canWritePrivate) {
      onSignInGoogle();
      return;
    }
    if (isPaused) {
      setFeedbackMsg(`連虧 5 筆強制冷靜中（至 ${discipline.pauseUntilDate}），依紀律暫停新增大綱卡。`);
      return;
    }
    if (activeCodes.has(code)) {
      setFeedbackMsg(`${code} ${name} 已在您的持股大綱卡中。`);
      return;
    }
    if (activeCount >= 3) {
      setFeedbackMsg('持股大綱卡上限為 3 檔，請先結算或移除現有卡片再加入。');
      return;
    }
    const stopPrice = structuralStop && structuralStop < close ? structuralStop : Number((close * 0.94).toFixed(2));
    onAddBlueprintCard({
      code,
      name,
      market,
      entryPrice: close,
      hardStopPrice: stopPrice,
      tranche1Shares: tranche1,
      tranche2Shares: tranche2,
    });
    setFeedbackMsg(`已將 ${code} ${name} 加入上方持股大綱卡！`);
  };

  const formatBuyAmount = (million: number | null) => {
    if (million === null || million === undefined) return '無資料';
    if (Math.abs(million) >= 100) return `${(million / 100).toFixed(2)} 億`;
    return `${million.toFixed(1)} 百萬`;
  };

  const renderStockBlueprintCard = (
    pick: Top3TrustPick,
    sectorMatch: { status: 'leading' | 'lagging' | 'neutral'; matchedSector: string | null },
  ) => {
    const entryRef = pick.close;
    const stopPrice = pick.structural_stop_price;
    const hasStop = stopPrice !== null && stopPrice > 0 && stopPrice < entryRef;
    const stopDistPct = hasStop ? Number((((stopPrice - entryRef) / entryRef) * 100).toFixed(1)) : null;

    const sizing = calculateDisciplineSizing({
      totalCapital: discipline.totalCapital,
      entryPrice: entryRef,
      hardStopPrice: hasStop ? stopPrice : Number((entryRef * 0.94).toFixed(2)),
      exposureCapPct: trafficLight.exposureCapPct,
      singleRiskPct: trafficLight.singleRiskPct,
      consecutiveLosses: discipline.consecutiveLosses,
      halfPositionExperiment: discipline.halfPositionExperiment,
      currentExposureNtd,
    });

    const alreadyAdded = activeCodes.has(pick.code);
    const tp1 = Number((entryRef * 1.075).toFixed(2));
    const breakeven = Number((entryRef * 1.05).toFixed(2));
    const isLagging = sectorMatch.status === 'lagging';
    const isLeading = sectorMatch.status === 'leading';

    return (
      <article
        key={pick.code}
        className={`rounded-xl border p-5 flex flex-col justify-between gap-4 ${
          isLagging
            ? 'border-amber-300/80 dark:border-amber-800/70 bg-amber-50/30 dark:bg-amber-950/10'
            : isLeading
              ? 'border-emerald-300/80 dark:border-emerald-800/70 bg-white dark:bg-slate-900'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        <div className="space-y-3.5">
          {/* 頂部排名、代號、收盤價 */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-xs font-mono font-bold text-slate-500">#{pick.rank}</span>
                <span className="text-base font-mono font-bold text-slate-900 dark:text-slate-100">
                  {pick.code}
                </span>
                <span className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
                  {pick.name}
                </span>
              </div>
              <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>{pick.sectors.length > 0 ? pick.sectors.join(' · ') : pick.market}</span>
                {isLeading && (
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    領先族群
                  </span>
                )}
                {isLagging && (
                  <span className="text-amber-700 dark:text-amber-400 font-semibold">
                    落後族群・降優先
                  </span>
                )}
                {pick.is_disposition && (
                  <span className="text-red-600 dark:text-red-400 font-semibold">處置股避雷</span>
                )}
                {pick.is_attention && !pick.is_disposition && (
                  <span className="text-amber-600 dark:text-amber-400 font-semibold">注意股</span>
                )}
              </div>
            </div>

            <div className="text-right">
              <div className="text-lg font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                {entryRef.toFixed(2)}
              </div>
              <div
                className={`text-xs font-mono tabular-nums font-semibold ${
                  (pick.change_pct ?? 0) >= 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {pick.change_pct !== null
                  ? `${pick.change_pct > 0 ? '+' : ''}${pick.change_pct.toFixed(2)}%`
                  : '--'}
              </div>
            </div>
          </div>

          {/* 股性無框中繼資訊（ATR% · 上影線率 · 投信連買天數 · 買超金額） */}
          <div className="grid grid-cols-3 gap-2 py-2.5 border-y border-slate-100 dark:border-slate-800 text-xs">
            <div>
              <div className="text-[11px] text-slate-500">ATR% 股性</div>
              <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {pick.atr14_pct !== null ? `${pick.atr14_pct.toFixed(2)}%` : '無資料'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">上影線率</div>
              <div
                className={`mt-0.5 font-mono tabular-nums font-semibold ${
                  (pick.upper_shadow_rate_pct ?? 0) >= 35
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {pick.upper_shadow_rate_pct !== null ? `${pick.upper_shadow_rate_pct.toFixed(1)}%` : '無資料'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">投信連買</div>
              <div className="mt-0.5 font-mono tabular-nums font-bold text-red-600 dark:text-red-400">
                {pick.trust_consec_buy_days} 天 · {formatBuyAmount(pick.trust_net_buy_million)}
              </div>
            </div>
          </div>

          {/* 大綱自動預覽：昨收進場、結構停損、停利、分批股數 */}
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">昨收參考進場</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {entryRef.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">結構停損（近5低 − 0.5×ATR）</span>
              <span className="font-mono tabular-nums font-semibold text-red-600 dark:text-red-400">
                {hasStop ? `${stopPrice.toFixed(2)} (${stopDistPct}%)` : '資料不足'}
              </span>
            </div>
            {pick.low_5d !== null && pick.atr14 !== null && (
              <div className="text-[11px] text-right font-mono tabular-nums text-slate-400">
                近5低 {pick.low_5d.toFixed(2)} − 0.5 × ATR {pick.atr14.toFixed(2)}
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">保本 (+5%) / 第1停利 (+7.5%)</span>
              <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                {breakeven.toFixed(2)} / <strong className="text-emerald-700 dark:text-emerald-400">{tp1.toFixed(2)}</strong>
              </span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">自動試算分兩批</span>
              {sizing.canCalculate ? (
                <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                  {sizing.tranche1Shares.toLocaleString()} + {sizing.tranche2Shares.toLocaleString()} 股
                </span>
              ) : (
                <span className="text-amber-700 dark:text-amber-400 font-medium">{sizing.reason}</span>
              )}
            </div>
            {sizing.canCalculate && (
              <div className="text-[11px] text-right font-mono tabular-nums text-slate-500">
                單筆風險 NT${sizing.effectiveRiskNtd.toLocaleString()} ({sizing.effectiveRiskPct}%) · 佔總資金{' '}
                {sizing.positionPctOfCapital}%
                {sizing.isCappedByExposure ? '（已受燈號上限約束）' : ''}
              </div>
            )}
          </div>
        </div>

        {/* 一鍵加入大綱卡 */}
        <button
          type="button"
          disabled={
            canWritePrivate &&
            (alreadyAdded || activeCount >= 3 || isPaused || Boolean(pick.is_disposition))
          }
          onClick={() =>
            handleQuickAdd(
              pick.code,
              pick.name,
              pick.market,
              entryRef,
              stopPrice,
              sizing.tranche1Shares,
              sizing.tranche2Shares,
            )
          }
          className={`w-full py-2.5 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors ${
            !canWritePrivate
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90'
              : alreadyAdded
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                : activeCount >= 3 || isPaused || pick.is_disposition
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          {!canWritePrivate
            ? '登入後加入大綱卡'
            : alreadyAdded
              ? '已在大綱卡中'
              : pick.is_disposition
                ? '處置股（系統攔截）'
                : isPaused
                  ? '連虧 5 筆停手中'
                  : activeCount >= 3
                    ? '大綱卡已滿 3 檔'
                    : '點一下加入大綱卡'}
        </button>
      </article>
    );
  };

  return (
    <section aria-label="籌碼前三名觀察池" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
            籌碼前三名觀察池
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            自動篩選「投信連買 ≥ 3 天」依買超金額前三名（本次符合：{data?.trust_qualified_count ?? top3.length} 檔 · 已累積{' '}
            {data?.data_integrity?.trust_history_days ?? 0} 個交易日投信歷史）
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowManualPicker((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          其他追蹤股手動加入
          {showManualPicker ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* MSBK 最新領先 / 落後族群提示列 */}
      {latestTemp && (latestTemp.leadingSectors.length > 0 || latestTemp.laggingSectors.length > 0) && (
        <div className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <div>
              <span className="text-slate-500 dark:text-slate-400">MSBK 領先族群：</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {latestTemp.leadingSectors.length > 0 ? latestTemp.leadingSectors.join('、') : '未填寫'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">落後族群（降優先）：</span>
              <span className="font-semibold text-amber-700 dark:text-amber-400">
                {latestTemp.laggingSectors.length > 0 ? latestTemp.laggingSectors.join('、') : '未填寫'}
              </span>
            </div>
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            依據 {latestTemp.date} 溫度紀錄
          </span>
        </div>
      )}

      {feedbackMsg && (
        <div className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-medium text-slate-800 dark:text-slate-200">
          {feedbackMsg}
        </div>
      )}

      {prioritizedTop3.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-xs text-slate-600 dark:text-slate-400 space-y-1">
          <div className="font-semibold text-slate-800 dark:text-slate-200">
            今日追蹤池尚無符合「投信連買 ≥ 3 天」的標的
          </div>
          <p>
            依零幻想鐵律絕不補齊假標的。目前投信歷史天數為 {data?.data_integrity?.trust_history_days ?? 0} 天，
            請等待每日盤後排程（22:00）更新，或展開右上「其他追蹤股手動加入」。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {prioritizedTop3.map(({ pick, sectorMatch }) =>
            renderStockBlueprintCard(pick, sectorMatch),
          )}
        </div>
      )}

      {/* 折疊：從追蹤池手動搜尋加入大綱卡 */}
      {showManualPicker && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="輸入代號或股名搜尋已追蹤標的（例如 2330、台光電）..."
              className="flex-1 text-xs bg-transparent focus:outline-none text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-y border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3 font-medium">標的</th>
                  <th className="py-2 px-2 font-medium text-right">昨收</th>
                  <th className="py-2 px-2 font-medium text-right">結構停損</th>
                  <th className="py-2 px-2 font-medium text-right">ATR%</th>
                  <th className="py-2 px-2 font-medium text-right">投信連買</th>
                  <th className="py-2 pl-2 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {manualCandidates.map((s: StockRecord) => {
                  const stop = s.structural_stop_price ?? null;
                  const sMatch = matchStockTemperatureSector(s.sectors, latestTemp);
                  const sizing = calculateDisciplineSizing({
                    totalCapital: discipline.totalCapital,
                    entryPrice: s.close || 0,
                    hardStopPrice:
                      stop && stop < (s.close || 0) ? stop : Number(((s.close || 0) * 0.94).toFixed(2)),
                    exposureCapPct: trafficLight.exposureCapPct,
                    singleRiskPct: trafficLight.singleRiskPct,
                    consecutiveLosses: discipline.consecutiveLosses,
                    halfPositionExperiment: discipline.halfPositionExperiment,
                    currentExposureNtd,
                  });
                  return (
                    <tr key={s.code}>
                      <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                        <span className="font-mono font-bold mr-1.5">{s.code}</span>
                        {s.name}
                        {sMatch.status === 'leading' && (
                          <span className="ml-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            領先族群
                          </span>
                        )}
                        {sMatch.status === 'lagging' && (
                          <span className="ml-2 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                            落後・降優先
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">{s.close?.toFixed(2)}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                        {stop ? stop.toFixed(2) : '無資料'}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {s.atr14_pct !== null && s.atr14_pct !== undefined ? `${s.atr14_pct}%` : '--'}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {s.trust_consec_buy_days !== null && s.trust_consec_buy_days !== undefined
                          ? `${s.trust_consec_buy_days} 天`
                          : '--'}
                      </td>
                      <td className="py-2 pl-2 text-right">
                        <button
                          type="button"
                          disabled={activeCodes.has(s.code) || activeCount >= 3 || isPaused}
                          onClick={() =>
                            handleQuickAdd(
                              s.code,
                              s.name,
                              s.market,
                              s.close!,
                              stop,
                              sizing.tranche1Shares,
                              sizing.tranche2Shares,
                            )
                          }
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 font-medium"
                        >
                          {activeCodes.has(s.code) ? '已加入' : '加入'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
