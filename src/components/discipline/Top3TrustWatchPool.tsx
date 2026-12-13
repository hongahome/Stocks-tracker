import React, { useMemo, useState } from 'react';
import { Calculator, ChevronDown, ChevronUp, Plus, Search, ShieldAlert } from 'lucide-react';
import { RULES_CONFIG } from '../../constants/rulesConfig';
import {
  ChipSource,
  DisciplineState,
  MarketDataPayload,
  MarketTemperatureEntry,
  ScreeningMode,
  StockRecord,
  Top3TrustPick,
} from '../../types/warroom';
import {
  EntrySplitMode,
  TrafficLightEvaluation,
  computeInlineEntryPlan,
  getTrailMaValue,
  matchStockTemperatureSector,
  selectWatchPoolByLight,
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
  onUpdateCapital: (totalCapital: number) => void;
  onAddBlueprintCard: (pick: {
    code: string;
    name: string;
    market: 'TWSE' | 'TPEX';
    entryPrice: number;
    hardStopPrice: number;
    tranche1Shares: number;
    tranche2Shares: number;
    chipSource: ChipSource;
  }) => void;
}

const CAPITAL_PRESETS = [
  { label: '50萬', value: 500_000 },
  { label: '100萬', value: 1_000_000 },
  { label: '200萬', value: 2_000_000 },
  { label: '300萬', value: 3_000_000 },
  { label: '500萬', value: 5_000_000 },
];

const MODE_LABEL_TONE: Record<ScreeningMode, { label: string; toneClass: string }> = {
  C: {
    label: 'C 雙共振',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
  },
  D: {
    label: 'D 三法人遞補',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  B: {
    label: 'B 純外資',
    toneClass: 'text-red-700 dark:text-red-400',
  },
};

export const Top3TrustWatchPool: React.FC<Top3TrustWatchPoolProps> = ({
  data,
  discipline,
  trafficLight,
  latestTemp,
  currentExposureNtd,
  isSignedIn,
  cloudQuotaFallback,
  onSignInGoogle,
  onUpdateCapital,
  onAddBlueprintCard,
}) => {
  const { regimeRule } = trafficLight;
  const canWritePrivate = isSignedIn || cloudQuotaFallback;

  // 內嵌低摩擦試算參數（未登入也可即時改資金預覽）
  const [guestCapital, setGuestCapital] = useState<number>(
    discipline.totalCapital > 0 ? discipline.totalCapital : 1_000_000,
  );
  const effectiveCapital =
    canWritePrivate && discipline.totalCapital > 0 ? discipline.totalCapital : guestCapital;

  const [stopBufferPct, setStopBufferPct] = useState<number>(
    RULES_CONFIG.discipline.defaultStopBufferPct,
  );
  const [splitMode, setSplitMode] = useState<EntrySplitMode>('tranche_20_30_50');

  // 折疊：自訂任意股價內嵌試算 + 其他追蹤股手動搜尋
  const [showCustomCalc, setShowCustomCalc] = useState<boolean>(false);
  const [customSearch, setCustomSearch] = useState<string>('');
  const [customCode, setCustomCode] = useState<string>('');
  const [customName, setCustomName] = useState<string>('');
  const [customEntryStr, setCustomEntryStr] = useState<string>('');
  const [customLowStr, setCustomLowStr] = useState<string>('');
  const [customDay, setCustomDay] = useState<number>(1);
  const [feedbackMsg, setFeedbackMsg] = useState<string>('');

  const handleCapitalChange = (nextVal: number) => {
    const clean = Math.max(0, Math.round(nextVal));
    setGuestCapital(clean);
    if (canWritePrivate) {
      onUpdateCapital(clean);
    }
  };

  // 依目前有效燈號（含 MSBK <20 降級）動態篩選觀察池（紅燈禁 C/D 僅開 B 1–2 檔）
  const poolSelection = useMemo(
    () => selectWatchPoolByLight(data, trafficLight.light),
    [data, trafficLight.light],
  );

  const prioritizedPicks = useMemo(() => {
    const priorityOrder = { leading: 0, neutral: 1, lagging: 2 } as const;
    return poolSelection.picks
      .map((pick) => ({
        pick,
        sectorMatch: matchStockTemperatureSector(pick.sectors, latestTemp),
      }))
      .sort(
        (a, b) =>
          priorityOrder[a.sectorMatch.status] - priorityOrder[b.sectorMatch.status] ||
          a.pick.rank - b.pick.rank,
      );
  }, [poolSelection.picks, latestTemp]);

  const activeCodes = new Set(
    discipline.blueprintCards.filter((c) => c.stage !== 'exited').map((c) => c.code),
  );
  const activeCount = activeCodes.size;
  const maxHoldings = regimeRule.maxHoldings;
  const isPaused =
    discipline.consecutiveLosses >= RULES_CONFIG.discipline.lossStreakPauseAt &&
    Boolean(discipline.pauseUntilDate) &&
    new Date().toISOString().slice(0, 10) <= (discipline.pauseUntilDate || '');

  const customMatches = useMemo(() => {
    if (!showCustomCalc || !data?.stocks) return [];
    const q = customSearch.trim().toLowerCase();
    if (!q) return [];
    return Object.values(data.stocks)
      .filter(
        (s) =>
          s.has_data &&
          s.close !== null &&
          (s.code.includes(q) || s.name.toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [showCustomCalc, data, customSearch]);

  const handleSelectCustomStock = (s: StockRecord) => {
    setCustomCode(s.code);
    setCustomName(s.name);
    setCustomEntryStr(s.close !== null ? String(s.close) : '');
    setCustomLowStr(s.low_5d !== null && s.low_5d !== undefined ? String(s.low_5d) : '');
    setCustomSearch('');
  };

  const customPlan = useMemo(() => {
    const entryVal = Number(customEntryStr);
    const lowVal = Number(customLowStr);
    if (!Number.isFinite(entryVal) || entryVal <= 0) return null;
    return computeInlineEntryPlan({
      totalCapital: effectiveCapital,
      entryPrice: entryVal,
      structuralLow: Number.isFinite(lowVal) && lowVal > 0 ? lowVal : null,
      stopBufferPct,
      splitMode,
      regimeRule,
      halfPositionExperiment: discipline.halfPositionExperiment,
      consecutiveLosses: discipline.consecutiveLosses,
      currentExposureNtd,
    });
  }, [
    customEntryStr,
    customLowStr,
    effectiveCapital,
    stopBufferPct,
    splitMode,
    regimeRule,
    discipline.halfPositionExperiment,
    discipline.consecutiveLosses,
    currentExposureNtd,
  ]);

  const handleQuickAdd = (
    code: string,
    name: string,
    market: 'TWSE' | 'TPEX',
    entryPrice: number,
    hardStopPrice: number,
    tranche1: number,
    trancheRest: number,
    chipSource: ChipSource,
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
    if (activeCount >= maxHoldings) {
      setFeedbackMsg(
        `目前燈號上限為 ${maxHoldings} 檔，請先結算或移除現有大綱卡再加入。`,
      );
      return;
    }
    onAddBlueprintCard({
      code,
      name,
      market,
      entryPrice,
      hardStopPrice,
      tranche1Shares: tranche1,
      tranche2Shares: trancheRest,
      chipSource,
    });
    setFeedbackMsg(
      `已將 ${code} ${name} 加入上方持股大綱卡並自動凍結環境快照（硬停損 ${hardStopPrice.toFixed(2)}）！`,
    );
  };

  const formatBuyAmount = (million: number | null | undefined) => {
    if (million === null || million === undefined) return '無資料';
    if (Math.abs(million) >= 100) return `${(million / 100).toFixed(2)} 億`;
    return `${million.toFixed(1)} 百萬`;
  };

  const renderModeStreakText = (pick: Top3TrustPick) => {
    const mode: ScreeningMode = pick.mode || (poolSelection.isRedDefenseOnly ? 'B' : 'C');
    if (mode === 'B') {
      return {
        label: '純外資連買',
        value: `${pick.foreign_consec_buy_days ?? 0} 天 · ${formatBuyAmount(pick.foreign_net_buy_million)}`,
      };
    }
    if (mode === 'C') {
      return {
        label: '投信+外資雙買',
        value: `${pick.dual_consec_buy_days ?? 0} 天 · ${formatBuyAmount(pick.dual_net_buy_million)}`,
      };
    }
    return {
      label: '三法人連買',
      value: `${pick.inst_total_consec_buy_days ?? 0} 天 · ${formatBuyAmount(pick.inst_total_net_buy_million)}`,
    };
  };

  const renderWatchPoolCard = (
    pick: Top3TrustPick,
    sectorMatch: { status: 'leading' | 'lagging' | 'neutral'; matchedSector: string | null },
  ) => {
    const mode: ScreeningMode = pick.mode || (poolSelection.isRedDefenseOnly ? 'B' : 'C');
    const modeMeta = MODE_LABEL_TONE[mode];
    const streakInfo = renderModeStreakText(pick);
    const stockRecord = data?.stocks?.[pick.code];
    const trailMaVal =
      regimeRule.trailMaKey === 'ma10'
        ? (pick.ma10 ?? getTrailMaValue(stockRecord, regimeRule))
        : regimeRule.trailMaKey === 'ema5'
          ? (pick.ema5 ?? getTrailMaValue(stockRecord, regimeRule))
          : (pick.ema3 ?? getTrailMaValue(stockRecord, regimeRule));

    const plan = computeInlineEntryPlan({
      totalCapital: effectiveCapital,
      entryPrice: pick.close,
      structuralLow: pick.low_5d,
      stopBufferPct,
      splitMode,
      regimeRule,
      halfPositionExperiment: discipline.halfPositionExperiment,
      consecutiveLosses: discipline.consecutiveLosses,
      currentExposureNtd,
    });

    const alreadyAdded = activeCodes.has(pick.code);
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
          {/* 卡片頭：排名 + 模式標籤 + 代號股名 + 昨收 */}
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
                <span className={`text-[11px] font-semibold ${modeMeta.toneClass}`}>
                  {modeMeta.label}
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
                {pick.close.toFixed(2)}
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

          {/* 股性與法人籌碼列 */}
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
              <div className="text-[11px] text-slate-500">{streakInfo.label}</div>
              <div className="mt-0.5 font-mono tabular-nums font-bold text-red-600 dark:text-red-400">
                {streakInfo.value}
              </div>
            </div>
          </div>

          {/* 內嵌四價位階梯（統一 rules_config） */}
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">
                硬停損（{pick.low_5d !== null ? `近5低 ${pick.low_5d.toFixed(2)}` : '參考'} − {stopBufferPct}%）
              </span>
              <span className="font-mono tabular-nums font-semibold text-red-600 dark:text-red-400">
                {plan.hardStopPrice.toFixed(2)} ({plan.stopDistPct}%)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">+{plan.breakevenPct}% 保本鎖</span>
              <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                {plan.breakevenPrice.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">
                {plan.tp1RMultiple}R 賣 50% / 剩守 {plan.trailMaLabel}
              </span>
              <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {plan.tp1Price.toFixed(2)}
                </strong>{' '}
                / {trailMaVal !== null ? trailMaVal.toFixed(2) : '無資料'}
              </span>
            </div>
          </div>

          {/* 內嵌分批股數試算（20/30/50 或 20% 試單） */}
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            {plan.canCalculate ? (
              <>
                <div className="flex items-baseline justify-between">
                  <span className="text-slate-500">
                    {splitMode === 'probe_20' ? '20% 試單股數' : '20 / 30 / 50 分批股數'}
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                    共 {plan.totalShares.toLocaleString()} 股
                  </span>
                </div>

                {splitMode === 'probe_20' ? (
                  <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    <span>試單 20%：{plan.tranche1Shares.toLocaleString()} 股</span>
                    <span>約 NT${plan.tranche1Cost.toLocaleString()}</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 py-1.5 px-1">
                      <div className="text-[10px] text-slate-500">第1批 20%</div>
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {plan.tranche1Shares.toLocaleString()}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 py-1.5 px-1">
                      <div className="text-[10px] text-slate-500">第2批 30%</div>
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {plan.tranche2Shares.toLocaleString()}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 py-1.5 px-1">
                      <div className="text-[10px] text-slate-500">第3批 50%</div>
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {plan.tranche3Shares.toLocaleString()}
                      </div>
                    </div>
                  </div>
                )}

                <div className="text-[11px] font-mono tabular-nums text-slate-500 flex flex-wrap justify-between gap-1">
                  <span>
                    風險 NT${plan.effectiveRiskNtd.toLocaleString()} ({plan.effectiveRiskPct}%)
                  </span>
                  <span>
                    佔資金 {plan.positionPctOfCapital}%
                    {plan.isCappedByExposure ? '（已達燈號上限）' : ''}
                  </span>
                </div>
              </>
            ) : (
              <div className="text-amber-700 dark:text-amber-400 font-medium">{plan.reason}</div>
            )}
          </div>
        </div>

        {/* 一鍵加入持股大綱卡 */}
        <button
          type="button"
          disabled={
            canWritePrivate &&
            (alreadyAdded || activeCount >= maxHoldings || isPaused || Boolean(pick.is_disposition))
          }
          onClick={() =>
            handleQuickAdd(
              pick.code,
              pick.name,
              pick.market,
              pick.close,
              plan.hardStopPrice,
              plan.tranche1Shares,
              plan.tranche2Shares + plan.tranche3Shares,
              mode,
            )
          }
          className={`w-full py-2.5 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors ${
            !canWritePrivate
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90'
              : alreadyAdded
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                : activeCount >= maxHoldings || isPaused || pick.is_disposition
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
                  : activeCount >= maxHoldings
                    ? `大綱卡已滿 ${maxHoldings} 檔`
                    : '點一下加入大綱卡'}
        </button>
      </article>
    );
  };

  return (
    <section aria-label="第三層：觀察池與內嵌試算" className="space-y-4">
      {/* 標題與操作 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
            籌碼觀察池與內嵌進場試算
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {regimeRule.screeningSummary} · 法人歷史 {data?.data_integrity?.insti_history_days ?? data?.data_integrity?.trust_history_days ?? 0} 日（C 雙共振 {poolSelection.modeCounts.C} 檔 / D 三法人 {poolSelection.modeCounts.D} 檔 / B 純外資 {poolSelection.modeCounts.B} 檔）
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCustomCalc((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
            showCustomCalc
              ? 'border-slate-900 dark:border-slate-100 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <Calculator className="w-3.5 h-3.5" />
          自訂任意股價快速試算
          {showCustomCalc ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* 紅燈月線下防禦鎖定提醒 */}
      {poolSelection.isRedDefenseOnly && (
        <div className="px-4 py-2.5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-2 text-xs text-red-900 dark:text-red-200">
          <div className="flex items-center gap-2 font-medium">
            <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            <span>
              紅燈月線下已自動禁用 C（雙共振）與 D（三法人遞補），僅開放 B（純外資不含自營連買 ≥ 3 日）最多 1–2 檔；曝險 ≤ 20%、單筆風險 0.5%（實驗減半 0.25%）。
            </span>
          </div>
          <span className="font-mono text-[11px] text-red-700 dark:text-red-300">
            1.2R 賣半 · 守 3EMA
          </span>
        </div>
      )}

      {/* 內嵌低摩擦試算參數列（總資金 / 停損緩衝 / 分批模式） */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-500 font-medium">試算資金</span>
          <input
            type="number"
            min={0}
            step={50000}
            value={effectiveCapital || ''}
            onChange={(e) => handleCapitalChange(Number(e.target.value) || 0)}
            aria-label="觀察池內嵌試算總資金"
            className="w-28 px-2.5 py-1 text-right font-mono tabular-nums font-semibold border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 rounded-lg"
          />
          <div className="flex items-center gap-1">
            {CAPITAL_PRESETS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => handleCapitalChange(p.value)}
                className={`px-2 py-1 rounded-md font-mono text-[11px] transition-colors ${
                  effectiveCapital === p.value
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">結構低點緩衝</span>
            {RULES_CONFIG.discipline.stopBufferOptionsPct.map((buf) => (
              <button
                key={buf}
                type="button"
                onClick={() => setStopBufferPct(buf)}
                className={`px-2 py-1 rounded-md font-mono text-[11px] transition-colors ${
                  stopBufferPct === buf
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                -{buf}%
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">買進配置</span>
            <button
              type="button"
              onClick={() => setSplitMode('tranche_20_30_50')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                splitMode === 'tranche_20_30_50'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
              }`}
            >
              20/30/50 分批
            </button>
            <button
              type="button"
              onClick={() => setSplitMode('probe_20')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                splitMode === 'probe_20'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
              }`}
            >
              20% 試單
            </button>
          </div>
        </div>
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

      {/* 折疊：自訂任意股價內嵌試算區（取代已廢除的獨立計算器頁） */}
      {showCustomCalc && (
        <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
              自訂股價快速試算（套用目前「{trafficLight.label}」統一規則）
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              +{regimeRule.breakevenTriggerPct}% 保本 · {regimeRule.tp1RMultiple}R 賣半 · 守{' '}
              {regimeRule.trailMaLabel}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="relative">
              <label className="block text-[11px] text-slate-500 mb-1">搜尋追蹤股帶入</label>
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={customSearch}
                  onChange={(e) => setCustomSearch(e.target.value)}
                  placeholder="代號或股名（如 2330）"
                  className="w-full bg-transparent focus:outline-none"
                />
              </div>
              {customMatches.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 z-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                  {customMatches.map((s) => (
                    <button
                      key={s.code}
                      type="button"
                      onClick={() => handleSelectCustomStock(s)}
                      className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex justify-between font-mono"
                    >
                      <span>
                        <strong>{s.code}</strong> {s.name}
                      </span>
                      <span>{s.close?.toFixed(2)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] text-slate-500 mb-1">標的代號 / 名稱</label>
              <input
                type="text"
                value={customCode ? `${customCode} ${customName}`.trim() : customName}
                onChange={(e) => {
                  const parts = e.target.value.trim().split(/\s+/);
                  setCustomCode(parts[0] || '');
                  setCustomName(parts.slice(1).join(' '));
                }}
                placeholder="例如 2330 台積電"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-500 mb-1">預計進場價 (NT$)</label>
              <input
                type="number"
                step="0.05"
                value={customEntryStr}
                onChange={(e) => setCustomEntryStr(e.target.value)}
                placeholder="輸入股價"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-right"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                結構低點（留空預設進場 −5%）
              </label>
              <input
                type="number"
                step="0.05"
                value={customLowStr}
                onChange={(e) => setCustomLowStr(e.target.value)}
                placeholder="近 5 日低點"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-right"
              />
            </div>
          </div>

          {customPlan && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono tabular-nums">
                <div>
                  <div className="text-[11px] font-sans text-slate-500">硬停損 (-{stopBufferPct}%)</div>
                  <div className="text-sm font-bold text-red-600 dark:text-red-400">
                    {customPlan.hardStopPrice.toFixed(2)} ({customPlan.stopDistPct}%)
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-500">
                    +{customPlan.breakevenPct}% 保本鎖
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {customPlan.breakevenPrice.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-500">
                    {customPlan.tp1RMultiple}R 賣半
                  </div>
                  <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    {customPlan.tp1Price.toFixed(2)} (+{customPlan.tp1GainPct}%)
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-500">
                    {splitMode === 'probe_20' ? '20% 試單' : '20/30/50 股數'}
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {splitMode === 'probe_20'
                      ? `${customPlan.tranche1Shares.toLocaleString()} 股`
                      : `${customPlan.tranche1Shares}/${customPlan.tranche2Shares}/${customPlan.tranche3Shares}`}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-slate-500">最大風險 / 佔資金</div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    ${customPlan.effectiveRiskNtd.toLocaleString()} ({customPlan.positionPctOfCapital}%)
                  </div>
                </div>
              </div>

              {/* Day 1~11 紀律時間軸速覽 */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-[11px] text-slate-500 mr-1">Day 1~11 檢核：</span>
                  {Array.from({ length: 11 }, (_, idx) => idx + 1).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setCustomDay(d)}
                      className={`w-6 h-6 rounded text-[11px] font-mono ${
                        customDay === d
                          ? d === 11
                            ? 'bg-red-600 text-white font-bold'
                            : d >= 5
                              ? 'bg-amber-500 text-white font-bold'
                              : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-bold'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                  <span className="ml-2 text-[11px] text-slate-600 dark:text-slate-400">
                    {customDay < 5
                      ? `Day ${customDay}：首單觀察，破硬停損立刻閃人`
                      : customDay < 11
                        ? `Day ${customDay}：檢查動能，達 +${regimeRule.breakevenTriggerPct}% 上移保本`
                        : 'Day 11：到達結算門檻，檢討出清或依趨勢續抱'}
                  </span>
                </div>

                {customPlan.canCalculate && customCode && (
                  <button
                    type="button"
                    onClick={() =>
                      handleQuickAdd(
                        customCode,
                        customName || customCode,
                        data?.stocks?.[customCode]?.market ?? 'TWSE',
                        customPlan.entryPrice,
                        customPlan.hardStopPrice,
                        customPlan.tranche1Shares,
                        customPlan.tranche2Shares + customPlan.tranche3Shares,
                        'manual',
                      )
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" /> 加入大綱卡
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {feedbackMsg && (
        <div className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-medium text-slate-800 dark:text-slate-200">
          {feedbackMsg}
        </div>
      )}

      {/* 觀察池主卡片清單 */}
      {prioritizedPicks.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-xs text-slate-600 dark:text-slate-400 space-y-1">
          <div className="font-semibold text-slate-800 dark:text-slate-200">
            {poolSelection.isRedDefenseOnly
              ? '今日追蹤池尚無符合「B 純外資（不含自營）連買 ≥ 3 日」的標的'
              : '今日追蹤池尚無符合「C 雙共振 / D 三法人連買 ≥ 3 日」的標的'}
          </div>
          <p>
            依零幻想鐵律絕不補齊假標的。目前法人歷史天數為{' '}
            {data?.data_integrity?.insti_history_days ?? data?.data_integrity?.trust_history_days ?? 0}{' '}
            日，保留現金等待盤後更新，或展開上方「自訂任意股價快速試算」。
          </p>
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 gap-4 ${
            poolSelection.pickLimit <= 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-3'
          }`}
        >
          {prioritizedPicks.map(({ pick, sectorMatch }) =>
            renderWatchPoolCard(pick, sectorMatch),
          )}
        </div>
      )}
    </section>
  );
};
