import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Target,
} from 'lucide-react';
import { DisciplineState, MarketDataPayload, StockRecord } from '../types/warroom';
import {
  TrafficLightEvaluation,
  countTradingDaysHeld,
  getTodayTaipeiIso,
} from '../utils/disciplineCalc';

interface StockEntryCalculatorTabProps {
  data: MarketDataPayload | null;
  discipline: DisciplineState;
  trafficLight: TrafficLightEvaluation;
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

type RiskMode = 'auto' | 'normal_08' | 'red_05';
type SplitMode = 'tranche_20_30_50' | 'probe_only';
type StopBufferPct = 1.5 | 1.75 | 2.0;

const CAPITAL_PRESETS = [
  { label: '50萬', value: 500_000 },
  { label: '100萬', value: 1_000_000 },
  { label: '200萬', value: 2_000_000 },
  { label: '300萬', value: 3_000_000 },
  { label: '500萬', value: 5_000_000 },
];

const DAY_GUIDANCE: Record<number, { phase: string; action: string; tone: 'neutral' | 'warn' | 'alert' }> = {
  1: {
    phase: 'Day 1 · 試單建立',
    action: '執行第 1 批（20% 試單），嚴格設定結構停損，當日絕不追高或攤平。',
    tone: 'neutral',
  },
  2: {
    phase: 'Day 2 · 站穩確認',
    action: '確認未跌破結構停損且量價健康；若站穩關鍵價可依計畫補第 2 批（30%）。',
    tone: 'neutral',
  },
  3: {
    phase: 'Day 3 · 動能驗證',
    action: '帶量轉強可依計畫補齊第 3 批（50%）；若已觸及 +6% 立刻啟動保本鎖。',
    tone: 'neutral',
  },
  4: {
    phase: 'Day 4 · 趨勢加速',
    action: '觀察是否觸及 +6% 保本鎖或 2R 停利目標（達 2R 先賣 50% 落袋）。',
    tone: 'neutral',
  },
  5: {
    phase: 'Day 5 · 動能檢查點',
    action: '關鍵檢查日：若進場 5 天仍無法脫離成本、量縮死水或破 5EMA，果斷汰弱釋放資金。',
    tone: 'warn',
  },
  6: {
    phase: 'Day 6 · 獲利延伸',
    action: '已觸及 +6% 者嚴守成本保本；已賣 50% 部位改守 5EMA 讓利潤奔跑。',
    tone: 'neutral',
  },
  7: {
    phase: 'Day 7 · 移動防守',
    action: '持續以 5EMA 追蹤剩餘部位，不因短線震盪而提前恐慌洗出或臨時換線。',
    tone: 'neutral',
  },
  8: {
    phase: 'Day 8 · 趨勢續抱',
    action: '檢查族群強弱與投信籌碼是否延續；若見爆量長黑或跌破 5EMA 執行出場。',
    tone: 'neutral',
  },
  9: {
    phase: 'Day 9 · 波段末段警戒',
    action: '距離 Day 11 結算剩 2 交易日，評估是否接近 3R 或出現乖離過熱訊號。',
    tone: 'warn',
  },
  10: {
    phase: 'Day 10 · 結算前預備',
    action: '準備明日結算檢討；未發動或動能鈍化部位提前規劃分批了結。',
    tone: 'warn',
  },
  11: {
    phase: 'Day 11 · 時間停損結算日',
    action: '到達 11 交易日結算門檻：依老大紀律結算覆盤，釋放資金與 3 檔卡片名額。',
    tone: 'alert',
  },
};

function formatNtd(val: number): string {
  return `NT$ ${Math.round(val).toLocaleString()}`;
}

export const StockEntryCalculatorTab: React.FC<StockEntryCalculatorTabProps> = ({
  data,
  discipline,
  trafficLight,
  currentExposureNtd,
  isSignedIn,
  cloudQuotaFallback,
  onSignInGoogle,
  onAddBlueprintCard,
}) => {
  const defaultCapital = discipline.totalCapital > 0 ? String(discipline.totalCapital) : '1000000';
  const top3Picks = useMemo(() => data?.top3_trust_picks ?? [], [data]);
  const initialPick = top3Picks[0] ?? null;

  const [stockCode, setStockCode] = useState<string>(initialPick?.code ?? '');
  const [stockName, setStockName] = useState<string>(initialPick?.name ?? '');
  const [stockMarket, setStockMarket] = useState<'TWSE' | 'TPEX'>(initialPick?.market ?? 'TWSE');
  const [searchText, setSearchText] = useState<string>('');
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);

  const [capitalStr, setCapitalStr] = useState<string>(defaultCapital);
  const [entryPriceStr, setEntryPriceStr] = useState<string>(
    initialPick ? String(initialPick.close) : '',
  );
  const [structuralLowStr, setStructuralLowStr] = useState<string>(
    initialPick?.low_5d ? String(initialPick.low_5d) : '',
  );

  const [riskMode, setRiskMode] = useState<RiskMode>('auto');
  const [useHalfExperiment, setUseHalfExperiment] = useState<boolean>(
    discipline.halfPositionExperiment,
  );
  const [stopBufferPct, setStopBufferPct] = useState<StopBufferPct>(1.5);
  const [splitMode, setSplitMode] = useState<SplitMode>('tranche_20_30_50');

  const [entryDate, setEntryDate] = useState<string>('');
  const [manualDay, setManualDay] = useState<number>(1);
  const [copied, setCopied] = useState<boolean>(false);
  const [cardNotice, setCardNotice] = useState<string>('');

  const isRedEnv = trafficLight.light === 'red' || trafficLight.light === 'unknown' || trafficLight.crashMode;

  const baseRiskPct =
    riskMode === 'normal_08'
      ? 0.8
      : riskMode === 'red_05'
        ? 0.5
        : isRedEnv
          ? 0.5
          : 0.8;

  const effectiveRiskPct = Number((baseRiskPct * (useHalfExperiment ? 0.5 : 1)).toFixed(3));

  const searchResults = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q || !data?.stocks) return [];
    return Object.values(data.stocks)
      .filter(
        (s) =>
          s.has_data &&
          s.close !== null &&
          (s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)),
      )
      .slice(0, 6);
  }, [searchText, data]);

  const applyStockSelection = (
    code: string,
    name: string,
    market: 'TWSE' | 'TPEX',
    close: number,
    low5d: number | null,
  ) => {
    setStockCode(code);
    setStockName(name);
    setStockMarket(market);
    setEntryPriceStr(String(close));
    setStructuralLowStr(low5d && low5d > 0 ? String(low5d) : '');
    setSearchText('');
    setShowSuggestions(false);
    setCardNotice('');
  };

  const calc = useMemo(() => {
    const totalCapital = Number(capitalStr);
    const entryPrice = Number(entryPriceStr);
    const rawStructLow = structuralLowStr.trim() !== '' ? Number(structuralLowStr) : null;

    if (!Number.isFinite(totalCapital) || totalCapital <= 0) {
      return { valid: false as const, error: '請輸入有效總資金（大於 0）。' };
    }
    if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
      return { valid: false as const, error: '請輸入預計進場股價，或點選上方籌碼前三名自動帶入。' };
    }

    const usingCustomLow = rawStructLow !== null && Number.isFinite(rawStructLow) && rawStructLow > 0;
    const baseLow = usingCustomLow ? rawStructLow : entryPrice;
    const stopPrice = Number((baseLow * (1 - stopBufferPct / 100)).toFixed(2));
    const riskPerShare = Number((entryPrice - stopPrice).toFixed(2));

    if (riskPerShare <= 0) {
      return {
        valid: false as const,
        error: `停損價 (${stopPrice}) 須低於進場股價 (${entryPrice})，請調整結構低點或進場價。`,
      };
    }

    const stopDistPct = Number((((stopPrice - entryPrice) / entryPrice) * 100).toFixed(2));
    const maxRiskNtd = Math.floor(totalCapital * (effectiveRiskPct / 100));
    const riskBasedShares = Math.floor(maxRiskNtd / riskPerShare);

    const maxExposureNtd = totalCapital * (trafficLight.exposureCapPct / 100);
    const remainingExposureNtd = Math.max(0, maxExposureNtd - currentExposureNtd);
    const exposureCappedShares = Math.floor(remainingExposureNtd / entryPrice);

    const isCappedByExposure = exposureCappedShares < riskBasedShares;
    const totalShares = Math.max(0, Math.min(riskBasedShares, exposureCappedShares));

    const t1Shares = Math.floor(totalShares * 0.2);
    const t2Shares = splitMode === 'tranche_20_30_50' ? Math.floor(totalShares * 0.3) : 0;
    const t3Shares =
      splitMode === 'tranche_20_30_50'
        ? Math.max(0, totalShares - t1Shares - t2Shares)
        : Math.max(0, totalShares - t1Shares);

    const activePlannedShares = splitMode === 'probe_only' ? t1Shares : totalShares;
    const activePlannedValue = Math.round(activePlannedShares * entryPrice);
    const totalPositionValue = Math.round(totalShares * entryPrice);
    const totalPositionPct = Number(((totalPositionValue / totalCapital) * 100).toFixed(1));
    const activePositionPct = Number(((activePlannedValue / totalCapital) * 100).toFixed(1));

    const breakeven6Price = Number((entryPrice * 1.06).toFixed(2));
    const target2RPrice = Number((entryPrice + 2 * riskPerShare).toFixed(2));
    const target2RGainPct = Number((((target2RPrice - entryPrice) / entryPrice) * 100).toFixed(2));
    const target3RPrice = Number((entryPrice + 3 * riskPerShare).toFixed(2));

    const sellHalfShares = Math.floor(activePlannedShares / 2);
    const remainHalfShares = activePlannedShares - sellHalfShares;
    const profit2RHalfNtd = Math.round(sellHalfShares * (target2RPrice - entryPrice));
    const actualRiskNtd = Math.round(activePlannedShares * riskPerShare);

    return {
      valid: true as const,
      totalCapital,
      entryPrice,
      baseLow,
      usingCustomLow,
      stopPrice,
      stopDistPct,
      riskPerShare,
      maxRiskNtd,
      actualRiskNtd,
      riskBasedShares,
      isCappedByExposure,
      totalShares,
      t1Shares,
      t2Shares,
      t3Shares,
      activePlannedShares,
      activePlannedValue,
      totalPositionValue,
      totalPositionPct,
      activePositionPct,
      breakeven6Price,
      target2RPrice,
      target2RGainPct,
      target3RPrice,
      sellHalfShares,
      remainHalfShares,
      profit2RHalfNtd,
    };
  }, [
    capitalStr,
    entryPriceStr,
    structuralLowStr,
    stopBufferPct,
    effectiveRiskPct,
    trafficLight.exposureCapPct,
    currentExposureNtd,
    splitMode,
  ]);

  const activeDay = useMemo(() => {
    if (entryDate && /^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
      const held = countTradingDaysHeld(entryDate, data?.trading_dates, data?.trade_date ?? null);
      return Math.min(11, Math.max(1, held));
    }
    return manualDay;
  }, [entryDate, data?.trading_dates, data?.trade_date, manualDay]);

  const dayInfo = DAY_GUIDANCE[activeDay] ?? DAY_GUIDANCE[1];

  const activeBlueprintCount = discipline.blueprintCards.filter((c) => c.stage !== 'exited').length;
  const canWritePrivate = isSignedIn || cloudQuotaFallback;

  const handleAddToBlueprint = () => {
    setCardNotice('');
    if (!calc.valid) return;
    if (!canWritePrivate) {
      onSignInGoogle();
      return;
    }
    const cleanCode = (stockCode || '').trim().toUpperCase();
    if (!cleanCode) {
      setCardNotice('請先輸入或點選一檔股票代號，再加入持股大綱卡。');
      return;
    }
    if (discipline.blueprintCards.some((c) => c.stage !== 'exited' && c.code === cleanCode)) {
      setCardNotice(`${cleanCode} 已在您的持股大綱卡中。`);
      return;
    }
    if (activeBlueprintCount >= 3) {
      setCardNotice('持股大綱卡已達 3 檔上限，請先至「個股紀律戰情」結算或移除舊卡。');
      return;
    }
    const t1 = splitMode === 'probe_only' ? calc.t1Shares : calc.t1Shares + calc.t2Shares;
    const t2 = splitMode === 'probe_only' ? 0 : calc.t3Shares;
    onAddBlueprintCard({
      code: cleanCode,
      name: stockName.trim() || cleanCode,
      market: stockMarket,
      entryPrice: calc.entryPrice,
      hardStopPrice: calc.stopPrice,
      tranche1Shares: t1,
      tranche2Shares: t2,
    });
    setCardNotice(`已將 ${cleanCode} ${stockName || ''} 加入「個股紀律戰情」持股大綱卡。`);
  };

  const handleCopySummary = () => {
    if (!calc.valid) return;
    const title = stockCode ? `${stockCode} ${stockName}`.trim() : '個股試算';
    const splitLine =
      splitMode === 'tranche_20_30_50'
        ? `分批 (20/30/50)：${calc.t1Shares.toLocaleString()} / ${calc.t2Shares.toLocaleString()} / ${calc.t3Shares.toLocaleString()} 股（共 ${calc.totalShares.toLocaleString()} 股）`
        : `試單 (20%試單)：${calc.t1Shares.toLocaleString()} 股（保留 ${calc.t3Shares.toLocaleString()} 股）`;
    const text = [
      `【${title}・個股進場紀律】`,
      `進場 ${calc.entryPrice}｜結構停損 ${calc.stopPrice} (${calc.stopDistPct}%)｜1R=${calc.riskPerShare}`,
      `風險 ${effectiveRiskPct}% (${formatNtd(calc.maxRiskNtd)})｜${splitLine}`,
      `+6%保本鎖 ${calc.breakeven6Price}｜2R賣50% ${calc.target2RPrice} (+${calc.target2RGainPct}%)｜進度 Day ${activeDay}/11`,
    ].join('\n');
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  // Price ladder percentage markers (Stop = 0%, Target 2R = 100%)
  const ladderMetrics = useMemo(() => {
    if (!calc.valid) return null;
    const minP = calc.stopPrice;
    const maxP = Math.max(calc.target2RPrice, calc.breakeven6Price);
    const span = Math.max(0.01, maxP - minP);
    const toPct = (p: number) => Math.min(100, Math.max(0, ((p - minP) / span) * 100));
    return {
      entryPct: toPct(calc.entryPrice),
      be6Pct: toPct(calc.breakeven6Price),
      tp2RPct: toPct(calc.target2RPrice),
    };
  }, [calc]);

  return (
    <div className="space-y-6">
      {/* 標題與大盤風險基準連動列 */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-display font-bold tracking-tight text-slate-900 dark:text-slate-100">
            個股進場計算器
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            輸入總資金與股價，一秒算出風控股數、結構停損、+6% 保本鎖、2R 賣 50% 與 Day 1–11 持有進度
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          {isRedEnv ? (
            <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <span className="font-medium">{trafficLight.label}</span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span className="font-mono tabular-nums">
            建議單筆風險 {isRedEnv ? '0.5%' : '0.8%'} · 持股上限 ≤{trafficLight.exposureCapPct}%
          </span>
        </div>
      </div>

      {/* 輸入控制卡（低摩擦：一鍵帶入籌碼前三名或只需填資金與股價） */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
        {/* 一鍵帶入追蹤股 */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              快速帶入：
            </span>
            {top3Picks.length > 0 ? (
              top3Picks.map((p) => {
                const selected = stockCode === p.code;
                return (
                  <button
                    key={p.code}
                    type="button"
                    onClick={() =>
                      applyStockSelection(p.code, p.name, p.market, p.close, p.low_5d)
                    }
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      selected
                        ? 'border-slate-900 dark:border-slate-100 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="font-mono font-bold mr-1">{p.code}</span>
                    {p.name}
                    <span className="ml-1.5 font-mono tabular-nums opacity-75">{p.close}</span>
                  </button>
                );
              })
            ) : (
              <span className="text-xs text-slate-400">可直接輸入任意台股股價試算</span>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={searchText}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => window.setTimeout(() => setShowSuggestions(false), 180)}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  setShowSuggestions(true);
                }}
                placeholder="搜尋代號或股名自動帶入..."
                className="w-full text-xs bg-transparent focus:outline-none text-slate-900 dark:text-slate-100"
              />
            </div>

            {showSuggestions && searchResults.length > 0 && (
              <div className="absolute right-0 mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg z-20 divide-y divide-slate-100 dark:divide-slate-800">
                {searchResults.map((s: StockRecord) => (
                  <button
                    key={s.code}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyStockSelection(s.code, s.name, s.market, s.close!, s.low_5d ?? null);
                    }}
                    className="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between"
                  >
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      <span className="font-mono font-bold mr-1.5">{s.code}</span>
                      {s.name}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {s.close?.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 主要數值輸入列 */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                總資金 (NT$)
              </label>
              <div className="flex items-center gap-1">
                {CAPITAL_PRESETS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setCapitalStr(String(p.value))}
                    className={`px-1.5 py-0.5 text-[11px] font-mono rounded transition-colors ${
                      Number(capitalStr) === p.value
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="number"
              min={0}
              step="any"
              value={capitalStr}
              onChange={(e) => setCapitalStr(e.target.value)}
              placeholder="例如 1000000"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-3 space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              預計進場股價 (NT$)
              {stockCode && (
                <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                  {stockCode} {stockName}
                </span>
              )}
            </label>
            <input
              type="number"
              min={0}
              step="any"
              value={entryPriceStr}
              onChange={(e) => setEntryPriceStr(e.target.value)}
              placeholder="輸入股價"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                結構低點（選填）
              </label>
              {structuralLowStr && (
                <button
                  type="button"
                  onClick={() => setStructuralLowStr('')}
                  className="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  清除
                </button>
              )}
            </div>
            <input
              type="number"
              min={0}
              step="any"
              value={structuralLowStr}
              onChange={(e) => setStructuralLowStr(e.target.value)}
              placeholder="留空則以進場價計算"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              停損緩衝
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {([1.5, 1.75, 2.0] as StopBufferPct[]).map((buf) => (
                <button
                  key={buf}
                  type="button"
                  onClick={() => setStopBufferPct(buf)}
                  className={`py-1.5 text-xs font-mono tabular-nums rounded-md transition-colors ${
                    stopBufferPct === buf
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-sm'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  -{buf}%
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 風險比例與分批模式切換（一鍵操作，零填寫） */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setRiskMode('auto')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  riskMode === 'auto'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                跟隨燈號 ({isRedEnv ? '紅燈 0.5%' : '常態 0.8%'})
              </button>
              <button
                type="button"
                onClick={() => setRiskMode('normal_08')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  riskMode === 'normal_08'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                常態 0.8%
              </button>
              <button
                type="button"
                onClick={() => setRiskMode('red_05')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  riskMode === 'red_05'
                    ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                紅燈 0.5%
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useHalfExperiment}
                onChange={(e) => setUseHalfExperiment(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-600"
              />
              套用半倉實驗 (×0.5 → {effectiveRiskPct}%)
            </label>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setSplitMode('tranche_20_30_50')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                splitMode === 'tranche_20_30_50'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              分批 20 / 30 / 50
            </button>
            <button
              type="button"
              onClick={() => setSplitMode('probe_only')}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                splitMode === 'probe_only'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              僅試單 (20% 試單)
            </button>
          </div>
        </div>
      </section>

      {/* 驗證失敗或未填股價時的清晰引導 */}
      {!calc.valid ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
          <AlertCircle className="w-5 h-5 text-slate-400 mx-auto" />
          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {calc.error}
          </div>
          <p className="text-xs text-slate-500">
            點擊上方籌碼前三名或輸入股價，即刻自動展開分批股數、停損停利與 Day 1–11 進度卡。
          </p>
        </div>
      ) : (
        <>
          {/* 視覺化雙欄主卡片：左（風控股數與 20/30/50 分批）、右（價格地圖：停損 / +6%保本 / 2R賣50%） */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
            {/* 左卡：風控額度與分批股數 */}
            <section className="xl:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {splitMode === 'probe_only' ? '試單建議部位（20% 試單）' : '滿倉建議總股數（20/30/50）'}
                    </div>
                    <div className="mt-1 flex items-baseline gap-2.5">
                      <span className="text-3xl font-mono tabular-nums font-bold tracking-tight text-slate-900 dark:text-slate-100">
                        {calc.activePlannedShares.toLocaleString()}
                      </span>
                      <span className="text-sm font-medium text-slate-500">
                        股（{(calc.activePlannedShares / 1000).toFixed(2)} 張）
                      </span>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      單筆最大風險 ({effectiveRiskPct}%)
                    </div>
                    <div className="mt-1 text-lg font-mono tabular-nums font-bold text-red-600 dark:text-red-400">
                      {formatNtd(calc.maxRiskNtd)}
                    </div>
                  </div>
                </div>

                {/* 核心摘要數字 */}
                <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-100 dark:border-slate-800 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500">預估投入金額</div>
                    <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {formatNtd(calc.activePlannedValue)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">佔總資金水位</div>
                    <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {calc.activePositionPct}%
                      <span className="ml-1 font-normal text-slate-400">
                        / 上限 {trafficLight.exposureCapPct}%
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">每股風險 (1R)</div>
                    <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {calc.riskPerShare.toFixed(2)} 元
                      <span className="ml-1 text-red-600 dark:text-red-400">({calc.stopDistPct}%)</span>
                    </div>
                  </div>
                </div>

                {calc.isCappedByExposure && (
                  <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                    已依目前大盤燈號持股上限（≤ {trafficLight.exposureCapPct}%）自動壓縮總股數（原風險試算{' '}
                    {calc.riskBasedShares.toLocaleString()} 股）。
                  </div>
                )}

                {/* 分批視覺比例條 */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {splitMode === 'tranche_20_30_50'
                        ? '三批金字塔配股（20% / 30% / 50%）'
                        : '保守試單配置（20% 試單 / 80% 保留）'}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      滿倉上限 {calc.totalShares.toLocaleString()} 股
                    </span>
                  </div>

                  {splitMode === 'tranche_20_30_50' ? (
                    <>
                      <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
                        <div className="h-full bg-sky-600" style={{ width: '20%' }} />
                        <div className="h-full bg-slate-700 dark:bg-slate-400" style={{ width: '30%' }} />
                        <div className="h-full bg-emerald-600" style={{ width: '50%' }} />
                      </div>
                      <div className="grid grid-cols-3 gap-3 text-xs">
                        <div className="space-y-0.5">
                          <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                            第 1 批 · 20% 試單
                          </div>
                          <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                            {calc.t1Shares.toLocaleString()} 股
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {(calc.t1Shares / 1000).toFixed(2)} 張 · {formatNtd(calc.t1Shares * calc.entryPrice)}
                          </div>
                        </div>
                        <div className="space-y-0.5">
                          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            第 2 批 · 30% 確認
                          </div>
                          <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                            {calc.t2Shares.toLocaleString()} 股
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {(calc.t2Shares / 1000).toFixed(2)} 張 · {formatNtd(calc.t2Shares * calc.entryPrice)}
                          </div>
                        </div>
                        <div className="space-y-0.5">
                          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            第 3 批 · 50% 加碼
                          </div>
                          <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                            {calc.t3Shares.toLocaleString()} 股
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            {(calc.t3Shares / 1000).toFixed(2)} 張 · {formatNtd(calc.t3Shares * calc.entryPrice)}
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
                        <div className="h-full bg-sky-600" style={{ width: '20%' }} />
                        <div className="h-full bg-slate-300 dark:bg-slate-700" style={{ width: '80%' }} />
                      </div>
                      <div className="grid grid-cols-2 gap-4 text-xs">
                        <div className="space-y-0.5">
                          <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                            立即試單部位 · 20%
                          </div>
                          <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                            {calc.t1Shares.toLocaleString()} 股（{(calc.t1Shares / 1000).toFixed(2)} 張）
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            投入 {formatNtd(calc.t1Shares * calc.entryPrice)} · 實際停損風險 {formatNtd(calc.actualRiskNtd)}
                          </div>
                        </div>
                        <div className="space-y-0.5">
                          <div className="text-[11px] font-semibold text-slate-500">
                            保留彈性部位 · 80%
                          </div>
                          <div className="font-mono tabular-nums text-base font-bold text-slate-600 dark:text-slate-300">
                            {calc.t3Shares.toLocaleString()} 股（{(calc.t3Shares / 1000).toFixed(2)} 張）
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            待大盤轉穩或個股站穩後再決定是否加碼
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* 一鍵動作列（加入大綱卡 / 複製摘要） */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddToBlueprint}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {canWritePrivate ? '一鍵加入持股大綱卡' : '登入後加入大綱卡'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? '已複製劇本' : '複製試算劇本'}
                  </button>
                </div>
                {cardNotice && (
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {cardNotice}
                  </div>
                )}
              </div>
            </section>

            {/* 右卡：價格防線地圖（結構停損 · 進場 · +6%保本鎖 · 2R賣50%） */}
            <section className="xl:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Target className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0" />
                    <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                      出場與保本價格地圖
                    </h2>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    {calc.usingCustomLow
                      ? `結構低點 ${calc.baseLow} − ${stopBufferPct}%`
                      : `進場價 ${calc.entryPrice} − ${stopBufferPct}%`}
                  </span>
                </div>

                {/* 水平價格比例尺 */}
                {ladderMetrics && (
                  <div className="pt-2 pb-4 space-y-2">
                    <div className="relative h-2.5 rounded-full bg-slate-100 dark:bg-slate-800">
                      {/* 停損到進場（風險區） */}
                      <div
                        className="absolute top-0 bottom-0 left-0 rounded-l-full bg-red-500/80"
                        style={{ width: `${ladderMetrics.entryPct}%` }}
                      />
                      {/* 進場到 2R（獲利推進區） */}
                      <div
                        className="absolute top-0 bottom-0 rounded-r-full bg-emerald-500/75"
                        style={{
                          left: `${ladderMetrics.entryPct}%`,
                          width: `${Math.max(0, 100 - ladderMetrics.entryPct)}%`,
                        }}
                      />
                      {/* 關鍵標記點 */}
                      <span
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-slate-900 dark:bg-white border-2 border-white dark:border-slate-900"
                        style={{ left: `${ladderMetrics.entryPct}%` }}
                        title={`進場 ${calc.entryPrice}`}
                      />
                      <span
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-sky-600 border-2 border-white dark:border-slate-900"
                        style={{ left: `${ladderMetrics.be6Pct}%` }}
                        title={`+6% 保本鎖 ${calc.breakeven6Price}`}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                      <span className="text-red-600 dark:text-red-400 font-semibold">
                        停損 {calc.stopPrice}
                      </span>
                      <span>進場 {calc.entryPrice}</span>
                      <span className="text-sky-700 dark:text-sky-400 font-semibold">
                        +6%鎖 {calc.breakeven6Price}
                      </span>
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        2R {calc.target2RPrice}
                      </span>
                    </div>
                  </div>
                )}

                {/* 四個關鍵價位結構清單 */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-red-700 dark:text-red-400">
                        硬停損價（結構低點 − {stopBufferPct}%）
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        觸價即刻無條件執行，當日嚴禁買回（−1R = −{calc.riskPerShare.toFixed(2)} 元）
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-base font-bold text-red-600 dark:text-red-400">
                        {calc.stopPrice.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-500">{calc.stopDistPct}%</div>
                    </div>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-sky-700 dark:text-sky-400">
                        +6% 保本鎖啟動價
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        達此價位立刻將停損上移至進場成本 {calc.entryPrice.toFixed(2)}，鎖死不賠錢
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-base font-bold text-sky-700 dark:text-sky-400">
                        {calc.breakeven6Price.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-500">+6.00%</div>
                    </div>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                        2R 停利價（賣出 50% 落袋）
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        賣出 {calc.sellHalfShares.toLocaleString()} 股先落袋約{' '}
                        <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                          +{formatNtd(calc.profit2RHalfNtd)}
                        </strong>
                        ，剩餘 {calc.remainHalfShares.toLocaleString()} 股改守 5EMA
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-base font-bold text-emerald-700 dark:text-emerald-400">
                        {calc.target2RPrice.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-500">+{calc.target2RGainPct}%</div>
                    </div>
                  </div>

                  <div className="pt-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-slate-700 dark:text-slate-300">
                        3R 延伸觀察參考價
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        剩餘 50% 部位沿 5EMA 推進之波段延伸參考
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                        {calc.target3RPrice.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        +{(((calc.target3RPrice - calc.entryPrice) / calc.entryPrice) * 100).toFixed(1)}%
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* 底部視覺化卡片：Day 1 ~ Day 11 持有進度紀律卡 */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
                  Day 1 ~ Day 11 持有紀律進度
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  點選任一天數模擬當日紀律，或填寫進場日自動依台股交易日推進
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <label className="text-slate-500 whitespace-nowrap">進場日自動算：</label>
                <input
                  type="date"
                  value={entryDate}
                  max={getTodayTaipeiIso()}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="px-2.5 py-1 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                {entryDate && (
                  <button
                    type="button"
                    onClick={() => setEntryDate('')}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    改手動
                  </button>
                )}
              </div>
            </div>

            {/* 11 格互動進度條 */}
            <div className="grid grid-cols-11 gap-1.5">
              {Array.from({ length: 11 }, (_, idx) => {
                const day = idx + 1;
                const isCurrent = day === activeDay;
                const isPassed = day < activeDay;
                const isMilestone = day === 5 || day === 11;
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => {
                      setEntryDate('');
                      setManualDay(day);
                    }}
                    className={`py-2.5 rounded-lg border text-center transition-colors ${
                      isCurrent
                        ? day === 11
                          ? 'border-red-600 bg-red-600 text-white font-bold'
                          : day === 5
                            ? 'border-amber-600 bg-amber-500 text-white font-bold'
                            : 'border-slate-900 dark:border-slate-100 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-bold'
                        : isPassed
                          ? 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          : isMilestone
                            ? 'border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                            : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="text-xs font-mono tabular-nums">D{day}</div>
                    <div className="text-[10px] mt-0.5 truncate px-0.5">
                      {day === 1 ? '試單' : day === 5 ? '檢查' : day === 11 ? '結算' : '追蹤'}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 當前天數操作指令條 */}
            <div
              className={`px-4 py-3 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-xs ${
                dayInfo.tone === 'alert'
                  ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-200'
                  : dayInfo.tone === 'warn'
                    ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-800 dark:text-slate-200'
              }`}
            >
              <div>
                <span className="font-bold mr-2">{dayInfo.phase}</span>
                <span>{dayInfo.action}</span>
              </div>
              <span className="font-mono tabular-nums font-semibold shrink-0">
                進度 {activeDay} / 11 ({Math.round((activeDay / 11) * 100)}%)
              </span>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
