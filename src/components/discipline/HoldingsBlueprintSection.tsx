import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Lock,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { RULES_CONFIG } from '../../constants/rulesConfig';
import { FIRESTORE_UPGRADE_URL } from '../../firebase';
import {
  BlueprintCard,
  DisciplineScoreChecks,
  DisciplineState,
  ExperimentTradeRecord,
  MarketDataPayload,
  MarketTemperatureEntry,
  StoppedReclaimWatch,
  TrafficLightState,
} from '../../types/warroom';
import {
  TrafficLightEvaluation,
  addTradingDaysEstimate,
  buildFrozenEnvSnapshot,
  computeBreakevenPrice,
  computeBreakevenStopPrice,
  computeDisciplineScore,
  computeRegimeTp1Price,
  computeSlippageAndR,
  countTradingDaysHeld,
  evaluateCardAlerts,
  evaluateReclaimList,
  getTodayTaipeiIso,
} from '../../utils/disciplineCalc';

export interface FullExitPayload {
  card: BlueprintCard;
  record: ExperimentTradeRecord;
  nextConsecLosses: number;
  nextPauseUntil: string | null;
  reclaimItem: StoppedReclaimWatch | null;
  removedReclaimIds: string[];
}

interface HoldingsBlueprintSectionProps {
  data: MarketDataPayload | null;
  discipline: DisciplineState;
  trafficLight: TrafficLightEvaluation;
  latestTemp: MarketTemperatureEntry | null;
  authReady: boolean;
  fbUser: User | null;
  authBusy: boolean;
  authError: string;
  cloudSyncStatus: string;
  cloudQuotaFallback: boolean;
  onSignInGoogle: () => void;
  onUpdateCapital: (totalCapital: number) => void;
  onUpdateCardStage: (updatedCard: BlueprintCard) => void;
  onUpdateCardLevels: (updatedCard: BlueprintCard) => void;
  onDeleteCard: (cardId: string) => void;
  onConfirmFullExit: (payload: FullExitPayload) => void;
  onRemoveReclaim: (watchId: string) => void;
  onReclaimAddCard: (code: string, name: string, refPrice: number) => void;
}

const LIGHT_SHORT: Record<TrafficLightState, string> = {
  green: '綠燈',
  yellow: '黃燈',
  red: '紅燈',
  unknown: '未知',
};

const DEFAULT_DISCIPLINE_CHECKS: DisciplineScoreChecks = {
  entryRule: true,
  sizingRule: true,
  hardStopZeroHold: true,
  tpTimeRule: true,
};

export const HoldingsBlueprintSection: React.FC<HoldingsBlueprintSectionProps> = ({
  data,
  discipline,
  trafficLight,
  latestTemp,
  authReady,
  fbUser,
  authBusy,
  authError,
  cloudSyncStatus,
  cloudQuotaFallback,
  onSignInGoogle,
  onUpdateCapital,
  onUpdateCardStage,
  onUpdateCardLevels,
  onDeleteCard,
  onConfirmFullExit,
  onRemoveReclaim,
  onReclaimAddCard,
}) => {
  const { regimeRule } = trafficLight;
  const [buyingCardId, setBuyingCardId] = useState<string | null>(null);
  const [actualEntryInput, setActualEntryInput] = useState<string>('');
  const [exitingCardId, setExitingCardId] = useState<string | null>(null);
  const [plannedExitInput, setPlannedExitInput] = useState<string>('');
  const [exitPriceInput, setExitPriceInput] = useState<string>('');
  const [exitTypeInput, setExitTypeInput] =
    useState<ExperimentTradeRecord['exitType']>('tp_ema5');
  const [exitChecks, setExitChecks] = useState<DisciplineScoreChecks>(DEFAULT_DISCIPLINE_CHECKS);
  const [exitNoteInput, setExitNoteInput] = useState<string>('');
  const [capitalDraft, setCapitalDraft] = useState<string>(
    discipline.totalCapital > 0 ? String(discipline.totalCapital) : '',
  );

  useEffect(() => {
    setCapitalDraft(discipline.totalCapital > 0 ? String(discipline.totalCapital) : '');
  }, [discipline.totalCapital]);

  const isUnlocked = Boolean(fbUser) || cloudQuotaFallback;
  const activeCards = discipline.blueprintCards.filter((c) => c.stage !== 'exited');
  const todayIso = data?.trade_date || getTodayTaipeiIso();
  const reclaimEvals = evaluateReclaimList(discipline.reclaimWatchlist, data?.stocks, todayIso);
  const maxHoldings = regimeRule.maxHoldings;
  const overHoldingLimit = activeCards.length > maxHoldings;

  const stageLabel: Record<BlueprintCard['stage'], string> = {
    planned: '待買進・隔日直接進場（不等回測 5MA）',
    bought: '持股中・守硬停損（+1.5R 移成本×1.006）',
    half_sold: `已賣一半・守 ${regimeRule.trailMaLabel}（收盤跌破才出）`,
    exited: '已全出',
  };

  const handleCapitalBlur = () => {
    const val = Math.max(0, Number(capitalDraft) || 0);
    if (val !== discipline.totalCapital) {
      onUpdateCapital(val);
    }
  };

  const openBuyConfirm = (card: BlueprintCard) => {
    setExitingCardId(null);
    if (card.stage !== 'planned') {
      onUpdateCardStage({
        ...card,
        stage: 'bought',
        entryDate: card.entryDate || data?.trade_date || getTodayTaipeiIso(),
      });
      return;
    }
    setBuyingCardId(card.id);
    setActualEntryInput(String(card.actualEntryPrice ?? card.entryPrice));
  };

  const confirmBoughtFill = (card: BlueprintCard) => {
    const buyDate = data?.trade_date || getTodayTaipeiIso();
    const plannedEntry = card.plannedEntryPrice ?? card.entryPrice;
    const parsedActual = Number(actualEntryInput);
    const actualEntry = Number.isFinite(parsedActual) && parsedActual > 0 ? parsedActual : plannedEntry;
    const frozenSnapshot = buildFrozenEnvSnapshot({
      code: card.code,
      chipSource: card.chipSource ?? card.envSnapshot?.chipSource ?? 'manual',
      data,
      trafficLight,
      latestTemp,
    });
    onUpdateCardStage({
      ...card,
      stage: 'bought',
      entryDate: card.entryDate || buyDate,
      plannedEntryPrice: plannedEntry,
      actualEntryPrice: actualEntry,
      entryPrice: actualEntry,
      breakevenPrice: computeBreakevenPrice(actualEntry, regimeRule, card.hardStopPrice),
      tp1Price: computeRegimeTp1Price(actualEntry, card.hardStopPrice, regimeRule),
      envSnapshot: frozenSnapshot,
    });
    setBuyingCardId(null);
  };

  const handleMarkHalfSold = (card: BlueprintCard) => {
    setBuyingCardId(null);
    onUpdateCardStage({
      ...card,
      stage: 'half_sold',
      entryDate: card.entryDate || data?.trade_date || getTodayTaipeiIso(),
    });
  };

  const handleToggleTranche2 = (card: BlueprintCard) => {
    onUpdateCardStage({
      ...card,
      tranche2Filled: !card.tranche2Filled,
    });
  };

  const suggestPlannedExitPrice = (
    card: BlueprintCard,
    exitType: ExperimentTradeRecord['exitType'],
    refPrice: number | null,
    trailMaValue: number | null,
  ): number => {
    if (exitType === 'hard_stop') {
      const beStop = computeBreakevenStopPrice(card.entryPrice, regimeRule);
      return card.stage === 'half_sold'
        ? Math.max(card.hardStopPrice, beStop)
        : card.hardStopPrice;
    }
    if (exitType === 'tp_ema5') {
      return trailMaValue ?? computeRegimeTp1Price(card.entryPrice, card.hardStopPrice, regimeRule) ?? refPrice ?? card.entryPrice;
    }
    return refPrice ?? card.entryPrice;
  };

  const openExitDrawer = (
    card: BlueprintCard,
    refPrice: number | null,
    trailMaValue: number | null,
  ) => {
    setBuyingCardId(null);
    const defaultType: ExperimentTradeRecord['exitType'] =
      refPrice !== null && refPrice <= card.hardStopPrice ? 'hard_stop' : 'tp_ema5';
    const suggestedPlan = suggestPlannedExitPrice(card, defaultType, refPrice, trailMaValue);
    setExitingCardId(card.id);
    setExitTypeInput(defaultType);
    setPlannedExitInput(String(Number(suggestedPlan.toFixed(2))));
    setExitPriceInput(String(refPrice ?? card.entryPrice));
    setExitChecks({ ...DEFAULT_DISCIPLINE_CHECKS });
    setExitNoteInput('');
  };

  const confirmFullExit = (card: BlueprintCard, daysHeld: number) => {
    const plannedEntry = card.plannedEntryPrice ?? card.entryPrice;
    const actualEntry = card.actualEntryPrice ?? card.entryPrice;
    const actualExit = Number(exitPriceInput) || actualEntry;
    const plannedExit = Number(plannedExitInput) || actualExit;

    const totalShares = card.tranche2Filled
      ? card.tranche1Shares + card.tranche2Shares
      : card.tranche1Shares > 0
        ? card.tranche1Shares
        : card.tranche1Shares + card.tranche2Shares;
    const effectiveShares = Math.max(1, totalShares);
    const pnlNtd = Math.round((actualExit - actualEntry) * effectiveShares);
    const pnlPct =
      actualEntry > 0
        ? Number((((actualExit - actualEntry) / actualEntry) * 100).toFixed(2))
        : 0;

    const { entrySlippagePct, exitSlippagePct, totalSlippagePct, realizedR } =
      computeSlippageAndR({
        plannedEntry,
        actualEntry,
        plannedExit,
        actualExit,
        hardStopPrice: card.hardStopPrice,
      });

    const outcome: ExperimentTradeRecord['outcome'] =
      pnlPct > 0.2 ? 'win' : pnlPct < -0.2 ? 'loss' : 'breakeven';

    const exitDate = data?.trade_date || getTodayTaipeiIso();
    const disciplineScore = computeDisciplineScore(exitChecks);
    const envSnapshot =
      card.envSnapshot ??
      buildFrozenEnvSnapshot({
        code: card.code,
        chipSource: card.chipSource ?? 'manual',
        data,
        trafficLight,
        latestTemp,
      });

    const record: ExperimentTradeRecord = {
      id: `exp_${Date.now()}_${card.code}`,
      code: card.code,
      name: card.name,
      entryDate: card.entryDate || exitDate,
      exitDate,
      entryPrice: actualEntry,
      exitPrice: actualExit,
      plannedEntryPrice: plannedEntry,
      actualEntryPrice: actualEntry,
      plannedExitPrice: plannedExit,
      actualExitPrice: actualExit,
      hardStopPrice: card.hardStopPrice,
      entrySlippagePct,
      exitSlippagePct,
      totalSlippagePct,
      realizedR,
      capitalAtEntry: discipline.totalCapital,
      shares: effectiveShares,
      pnlNtd,
      pnlPct,
      outcome,
      exitType: exitTypeInput,
      daysHeld: Math.max(1, daysHeld),
      disciplineScore,
      disciplineChecks: { ...exitChecks },
      envSnapshot,
      note: exitNoteInput.trim() || undefined,
    };

    const nextConsecLosses = outcome === 'loss' ? discipline.consecutiveLosses + 1 : 0;
    const nextPauseUntil =
      nextConsecLosses >= RULES_CONFIG.discipline.lossStreakPauseAt
        ? addTradingDaysEstimate(exitDate, RULES_CONFIG.discipline.lossStreakPauseDays)
        : nextConsecLosses === 0
          ? null
          : discipline.pauseUntilDate;

    let reclaimItem: StoppedReclaimWatch | null = null;
    const removedReclaimIds: string[] = [];
    if (exitTypeInput === 'hard_stop') {
      discipline.reclaimWatchlist
        .filter((r) => r.code === card.code)
        .forEach((r) => removedReclaimIds.push(r.id));
      reclaimItem = {
        id: `rec_${Date.now()}_${card.code}`,
        code: card.code,
        name: card.name,
        stopOutDate: exitDate,
        stopOutPrice: actualExit,
        reclaimPrice: Number(
          (actualExit * (1 + RULES_CONFIG.discipline.reclaimPlusPct / 100)).toFixed(2),
        ),
      };
    }

    onConfirmFullExit({
      card,
      record,
      nextConsecLosses,
      nextPauseUntil,
      reclaimItem,
      removedReclaimIds,
    });
    setExitingCardId(null);
  };

  if (!isUnlocked) {
    return (
      <section
        aria-label="第二層：我的持股大綱卡登入提示"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <Lock className="w-4 h-4 text-slate-600 dark:text-slate-400" />
              <h2 className="text-base font-display font-bold">
                我的持股大綱卡（私密區・
                {maxHoldings === 0 ? '目前紅燈停做新單' : `目前燈號上限 ${maxHoldings} 檔`}）
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              總資金、持倉大綱進度、+1.5R 保本／2R 賣半／收盤破 10MA 出場提示與 20 筆實驗統計皆存於個人 Firebase Firestore（僅本人 Google uid 可讀寫）。
            </p>
            {authError && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">{authError}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={!authReady || authBusy}
              onClick={onSignInGoogle}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <Cloud className="w-3.5 h-3.5" />
              {!authReady ? '檢查登入狀態...' : authBusy ? '登入中...' : 'Google 登入啟用大綱卡'}
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="第二層：我的持股大綱卡" className="space-y-4">
      {cloudQuotaFallback && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            Firebase Firestore 免費額度已達上限（太平洋時間午夜重置），系統已自動切換為本機儲存保護您的操作紀錄。
          </span>
          <a
            href={FIRESTORE_UPGRADE_URL}
            target="_blank"
            rel="noreferrer"
            className="font-semibold underline underline-offset-2 whitespace-nowrap"
          >
            前往 Firebase Console 查看額度
          </a>
        </div>
      )}

      {overHoldingLimit && (
        <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs text-red-800 dark:text-red-200 font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
          <span>
            {maxHoldings === 0
              ? `目前紅燈停做新單（空手等待），現有 ${activeCards.length} 檔持股請嚴守硬停損／2R 賣半／收盤破 10MA 紀律處理，暫停新增部位。`
              : `目前進行中大綱卡共 ${activeCards.length} 檔，已超過「${trafficLight.label}」上限（最多 ${maxHoldings} 檔），請優先減碼或結算，暫停新增部位。`}
          </span>
        </div>
      )}

      {/* 標題與總資金控制列 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
              我的持股大綱卡
            </h2>
            <span
              className={`text-xs font-mono tabular-nums ${
                overHoldingLimit ? 'text-red-600 dark:text-red-400 font-bold' : 'text-slate-500'
              }`}
            >
              {maxHoldings === 0
                ? `${activeCards.length} 檔（紅燈停開新單）`
                : `${activeCards.length} / ${maxHoldings} 檔`}
            </span>
            <span className="text-xs text-slate-500">·</span>
            <span className="text-xs text-slate-500">
              {fbUser
                ? `雲端同步：${fbUser.email || fbUser.uid}`
                : '本機備援儲存（Firestore 額度超限自動降級）'}
            </span>
            {cloudSyncStatus && (
              <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                · {cloudSyncStatus}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            隔日直接進場（不等回測 5MA） · +{regimeRule.breakevenTriggerR}R 移保本至成本×1.006 ·{' '}
            {regimeRule.tp1RMultiple}R 賣 50% · 剩餘守 {regimeRule.trailMaLabel}（收盤跌破才出、獲利站穩續抱解除 Day11 上限）
          </p>
        </div>

        {/* 總資金輸入（同步上方與下方觀察池試算） */}
        <div className="flex items-center gap-2">
          <label
            htmlFor="total-capital-input"
            className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap"
          >
            總資金 (NT$)
          </label>
          <input
            id="total-capital-input"
            type="number"
            min={0}
            step={50000}
            value={capitalDraft}
            onChange={(e) => setCapitalDraft(e.target.value)}
            onBlur={handleCapitalBlur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCapitalBlur();
            }}
            placeholder="例如 1000000"
            className="w-36 px-3 py-1.5 text-xs font-mono tabular-nums border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-right focus:outline-none focus:border-slate-900 dark:focus:border-slate-100"
          />
        </div>
      </div>

      {/* 持股大綱卡格線 */}
      {activeCards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 p-8 text-center space-y-1.5">
          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            目前尚無進行中的持股大綱卡
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            請直接於下方「觀察池內嵌試算」調整資金或試單比例，點一下「加入大綱卡」即自動帶入價位、停損與股數並同步至雲端。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {activeCards.map((card) => {
            const stock = data?.stocks?.[card.code];
            const daysHeld =
              card.stage === 'planned'
                ? 0
                : countTradingDaysHeld(card.entryDate, data?.trading_dates, data?.trade_date ?? null);
            const alert = evaluateCardAlerts(card, stock, daysHeld, regimeRule);

            const borderClass =
              alert.severity === 'danger'
                ? 'border-red-400 dark:border-red-700 bg-red-50/40 dark:bg-red-950/20'
                : alert.severity === 'success'
                  ? 'border-emerald-400 dark:border-emerald-700 bg-emerald-50/30 dark:bg-emerald-950/20'
                  : alert.severity === 'warning'
                    ? 'border-amber-400 dark:border-amber-700 bg-amber-50/30 dark:bg-amber-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900';

            const totalShares = card.tranche1Shares + card.tranche2Shares;
            const isExiting = exitingCardId === card.id;

            return (
              <article
                key={card.id}
                className={`rounded-xl border ${borderClass} p-4 flex flex-col justify-between gap-4 transition-colors`}
              >
                <div className="space-y-3.5">
                  {/* 卡片頂部：代號名稱 + 價格 + 刪除 */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-base font-mono font-bold text-slate-900 dark:text-slate-100">
                          {card.code}
                        </span>
                        <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                          {card.name}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mt-0.5">
                        {stageLabel[card.stage]}
                      </div>
                    </div>

                    <div className="flex items-start gap-2">
                      <div className="text-right">
                        <div className="text-base font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {alert.refPrice !== null ? alert.refPrice.toFixed(2) : '無報價'}
                        </div>
                        <div
                          className={`text-[11px] font-mono tabular-nums font-semibold ${
                            alert.pnlPct === null
                              ? 'text-slate-400'
                              : alert.pnlPct >= 0
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {alert.pnlPct !== null
                            ? `${alert.pnlPct > 0 ? '+' : ''}${alert.pnlPct.toFixed(2)}%`
                            : '--'}{' '}
                          <span className="font-normal text-slate-400">· {alert.refPriceLabel}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteCard(card.id)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded"
                        aria-label={`移除 ${card.code} 大綱卡`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* 觸價 / 出場紀律動態提醒條 */}
                  {alert.headlineAlert && (
                    <div
                      className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 ${
                        alert.severity === 'danger'
                          ? 'bg-red-100 dark:bg-red-900/50 text-red-800 dark:text-red-200'
                          : alert.severity === 'success'
                            ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200'
                            : alert.severity === 'warning'
                              ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {alert.severity === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{alert.headlineAlert}</span>
                    </div>
                  )}

                  {/* 持股天數與拉長贏家紀律進度（解除 Day11 強制結算上限） */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                        {card.stage === 'planned'
                          ? '尚未進場（隔日直接進場）'
                          : `已持 Day ${daysHeld}（站穩 10MA 續抱）`}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">
                        {card.entryDate ? `進場日 ${card.entryDate}` : '點「已買進」開始計日'}
                      </span>
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400 font-mono bg-slate-50 dark:bg-slate-800/60 rounded-md px-2 py-1">
                      <span className={card.stage === 'planned' ? 'text-slate-900 dark:text-slate-100 font-semibold' : ''}>
                        隔日直進
                      </span>
                      <span className={alert.hitBreakeven ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}>
                        +1.5R保本(×1.006)
                      </span>
                      <span className={alert.hitTp1 || card.stage === 'half_sold' ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}>
                        2R賣半 / 破10MA出
                      </span>
                    </div>
                  </div>

                  {/* 統一紀律價位表 */}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">進場參考</span>
                      <input
                        type="number"
                        step="0.05"
                        value={card.entryPrice}
                        onChange={(e) => {
                          const p = Number(e.target.value);
                          if (p > 0) {
                            onUpdateCardLevels({
                              ...card,
                              entryPrice: p,
                              breakevenPrice: computeBreakevenPrice(p, regimeRule, card.hardStopPrice),
                              tp1Price: computeRegimeTp1Price(p, card.hardStopPrice, regimeRule),
                            });
                          }
                        }}
                        aria-label={`${card.code} 進場價`}
                        className="w-20 px-1.5 py-0.5 text-right font-mono tabular-nums font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded"
                      />
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-red-600 dark:text-red-400 font-medium">硬停損</span>
                      <input
                        type="number"
                        step="0.05"
                        value={card.hardStopPrice}
                        onChange={(e) => {
                          const s = Number(e.target.value);
                          if (s > 0) {
                            onUpdateCardLevels({
                              ...card,
                              hardStopPrice: s,
                              breakevenPrice: computeBreakevenPrice(card.entryPrice, regimeRule, s),
                              tp1Price: computeRegimeTp1Price(card.entryPrice, s, regimeRule),
                            });
                          }
                        }}
                        aria-label={`${card.code} 硬停損價`}
                        className="w-20 px-1.5 py-0.5 text-right font-mono tabular-nums font-semibold text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900 bg-white dark:bg-slate-950 rounded"
                      />
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">+{regimeRule.breakevenTriggerR}R 保本</span>
                      <span
                        className={`font-mono tabular-nums font-semibold text-right ${
                          alert.hitBreakeven || alert.hitTp1 || card.stage === 'half_sold'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                        title={`達 ${alert.breakevenTriggerPrice.toFixed(2)} 後將停損移至成本×1.006 (${alert.breakevenStopPrice.toFixed(2)})`}
                      >
                        {alert.breakevenTriggerPrice.toFixed(2)}
                        <span className="block text-[10px] font-normal text-slate-400">
                          移→{alert.breakevenStopPrice.toFixed(2)}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        {regimeRule.tp1RMultiple}R 賣半
                      </span>
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          alert.hitTp1 || card.stage === 'half_sold'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {alert.tp1TargetPrice.toFixed(2)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">守 {alert.trailMaLabel}(收盤破出)</span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          alert.hitTrailMaBreak
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {alert.trailMaValue !== null ? alert.trailMaValue.toFixed(2) : '無資料'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">盤中查價</span>
                      <input
                        type="number"
                        step="0.1"
                        placeholder="收盤價"
                        value={card.livePriceOverride ?? ''}
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          onUpdateCardLevels({
                            ...card,
                            livePriceOverride: v === '' ? null : Number(v),
                          });
                        }}
                        aria-label={`${card.code} 盤中參考價`}
                        className="w-20 px-1.5 py-0.5 text-right font-mono tabular-nums text-[11px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded"
                      />
                    </div>
                  </div>

                  {/* 分批股數與自動凍結快照摘要 */}
                  <div className="space-y-1.5 pt-1 text-[11px] text-slate-600 dark:text-slate-400">
                    <div className="flex items-center justify-between">
                      <span className="font-mono tabular-nums">
                        首單 {card.tranche1Shares.toLocaleString()}
                        {card.tranche2Shares > 0
                          ? ` + 後續 ${card.tranche2Shares.toLocaleString()} 股（共 ${totalShares.toLocaleString()} 股）`
                          : ' 股（試單）'}
                      </span>
                      {card.stage === 'bought' && card.tranche2Shares > 0 && (
                        <button
                          type="button"
                          onClick={() => handleToggleTranche2(card)}
                          className="underline underline-offset-2 text-slate-700 dark:text-slate-300"
                        >
                          {card.tranche2Filled ? '已全批進場' : '目前首單'}
                        </button>
                      )}
                    </div>

                    {card.envSnapshot && (
                      <div className="rounded-md bg-slate-50 dark:bg-slate-800/60 px-2 py-1 font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-2 gap-y-0.5">
                        <span className="font-sans font-semibold text-slate-700 dark:text-slate-300">
                          快照已凍結
                        </span>
                        <span>{LIGHT_SHORT[card.envSnapshot.light]}</span>
                        <span>來源:{card.envSnapshot.chipSource}</span>
                        <span>連買{card.envSnapshot.instiConsecBuyDays}天</span>
                        {card.envSnapshot.atr14Pct !== null && (
                          <span>ATR {card.envSnapshot.atr14Pct.toFixed(1)}%</span>
                        )}
                        {card.envSnapshot.msbkTemp !== null && (
                          <span>溫度 {card.envSnapshot.msbkTemp.toFixed(0)}</span>
                        )}
                        {card.plannedEntryPrice &&
                          card.actualEntryPrice &&
                          card.plannedEntryPrice !== card.actualEntryPrice && (
                            <span className="text-amber-700 dark:text-amber-400">
                              計畫{card.plannedEntryPrice.toFixed(2)}→實{card.actualEntryPrice.toFixed(2)}
                            </span>
                          )}
                      </div>
                    )}
                  </div>
                </div>

                {/* 底部：確認買進成交價（計進場滑價＋凍結快照） 或 全出 4 分自評結算 或 三顆狀態鈕 */}
                {buyingCardId === card.id ? (
                  (() => {
                    const planned = card.plannedEntryPrice ?? card.entryPrice;
                    const actualVal = Number(actualEntryInput) || planned;
                    const slipPct =
                      planned > 0 ? Number((((actualVal - planned) / planned) * 100).toFixed(2)) : 0;
                    return (
                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            確認實際買進成交價（自動凍結快照）
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            滑價 {slipPct > 0 ? '+' : ''}
                            {slipPct.toFixed(2)}%
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 items-center">
                          <div className="text-[11px] font-mono text-slate-500">
                            計畫價：{planned.toFixed(2)}
                          </div>
                          <input
                            type="number"
                            step="0.05"
                            value={actualEntryInput}
                            onChange={(e) => setActualEntryInput(e.target.value)}
                            placeholder="實際買進價"
                            className="px-2.5 py-1.5 font-mono tabular-nums text-right border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => confirmBoughtFill(card)}
                            className="flex-1 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold"
                          >
                            確認已買進
                          </button>
                          <button
                            type="button"
                            onClick={() => setBuyingCardId(null)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    );
                  })()
                ) : isExiting ? (
                  (() => {
                    const plannedEntry = card.plannedEntryPrice ?? card.entryPrice;
                    const actualEntry = card.actualEntryPrice ?? card.entryPrice;
                    const actualExit = Number(exitPriceInput) || actualEntry;
                    const plannedExit = Number(plannedExitInput) || actualExit;
                    const preview = computeSlippageAndR({
                      plannedEntry,
                      actualEntry,
                      plannedExit,
                      actualExit,
                      hardStopPrice: card.hardStopPrice,
                    });
                    const liveScore = computeDisciplineScore(exitChecks);
                    return (
                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            全出結算與 4 分紀律自評
                          </span>
                          <span className="font-mono tabular-nums text-[11px] font-bold text-slate-700 dark:text-slate-300">
                            {liveScore}/4 分 · {preview.realizedR > 0 ? '+' : ''}
                            {preview.realizedR.toFixed(2)}R
                          </span>
                        </div>

                        <select
                          value={exitTypeInput}
                          onChange={(e) => {
                            const nextType = e.target.value as ExperimentTradeRecord['exitType'];
                            setExitTypeInput(nextType);
                            const nextPlan = suggestPlannedExitPrice(
                              card,
                              nextType,
                              alert.refPrice,
                              alert.trailMaValue,
                            );
                            setPlannedExitInput(String(Number(nextPlan.toFixed(2))));
                          }}
                          className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                        >
                          <option value="tp_ema5">停利 / 收盤跌破 {regimeRule.trailMaLabel}</option>
                          <option value="hard_stop">硬停損（加買回監控）</option>
                          <option value="manual">其他紀律出場</option>
                        </select>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">計畫出場價</label>
                            <input
                              type="number"
                              step="0.05"
                              value={plannedExitInput}
                              onChange={(e) => setPlannedExitInput(e.target.value)}
                              className="w-full px-2 py-1 font-mono tabular-nums text-right border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">實際成交價</label>
                            <input
                              type="number"
                              step="0.05"
                              value={exitPriceInput}
                              onChange={(e) => setExitPriceInput(e.target.value)}
                              className="w-full px-2 py-1 font-mono tabular-nums text-right border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap justify-between text-[10px] font-mono tabular-nums text-slate-500">
                          <span>
                            進滑 {preview.entrySlippagePct > 0 ? '+' : ''}
                            {preview.entrySlippagePct.toFixed(2)}%
                          </span>
                          <span>
                            出滑 {preview.exitSlippagePct > 0 ? '+' : ''}
                            {preview.exitSlippagePct.toFixed(2)}%
                          </span>
                          <span>
                            總滑價 {preview.totalSlippagePct > 0 ? '+' : ''}
                            {preview.totalSlippagePct.toFixed(2)}%
                          </span>
                        </div>

                        {/* 4 分紀律勾選 */}
                        <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                          <label className="flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={exitChecks.entryRule}
                              onChange={(e) =>
                                setExitChecks((prev) => ({ ...prev, entryRule: e.target.checked }))
                              }
                              className="rounded border-slate-300"
                            />
                            <span>進場規則 (1)</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={exitChecks.sizingRule}
                              onChange={(e) =>
                                setExitChecks((prev) => ({ ...prev, sizingRule: e.target.checked }))
                              }
                              className="rounded border-slate-300"
                            />
                            <span>部位上限 (1)</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={exitChecks.hardStopZeroHold}
                              onChange={(e) =>
                                setExitChecks((prev) => ({
                                  ...prev,
                                  hardStopZeroHold: e.target.checked,
                                }))
                              }
                              className="rounded border-slate-300"
                            />
                            <span className="font-semibold text-red-700 dark:text-red-400">
                              硬停損零凹單 (1)
                            </span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={exitChecks.tpTimeRule}
                              onChange={(e) =>
                                setExitChecks((prev) => ({ ...prev, tpTimeRule: e.target.checked }))
                              }
                              className="rounded border-slate-300"
                            />
                            <span>停利/時間 (1)</span>
                          </label>
                        </div>

                        <input
                          type="text"
                          maxLength={120}
                          value={exitNoteInput}
                          onChange={(e) => setExitNoteInput(e.target.value)}
                          placeholder="簡短備註（可留空）"
                          className="w-full px-2.5 py-1 text-[11px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                        />

                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => confirmFullExit(card, daysHeld)}
                            className="flex-1 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold"
                          >
                            確認結算 ({liveScore}/4分)
                          </button>
                          <button
                            type="button"
                            onClick={() => setExitingCardId(null)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => openBuyConfirm(card)}
                      className={`py-2 text-xs font-semibold rounded-lg border transition-colors ${
                        card.stage === 'bought'
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      已買進
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMarkHalfSold(card)}
                      className={`py-2 text-xs font-semibold rounded-lg border transition-colors ${
                        card.stage === 'half_sold'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      已賣一半
                    </button>
                    <button
                      type="button"
                      onClick={() => openExitDrawer(card, alert.refPrice, alert.trailMaValue)}
                      className="py-2 text-xs font-semibold rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                    >
                      已全出
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* 停損後「帶量站回賣價 +1% 買回」監控列（當日不買回） */}
      {reclaimEvals.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <RotateCcw className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
              停損後買回觀察（隔日帶量站回賣價 +1% 可買回 · 當日嚴禁買回）
            </div>
            <span className="text-[11px] text-slate-500">
              目前燈號上限 {regimeRule.exposureDisplay}
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {reclaimEvals.map(({ item, currentPrice, sameDayBlocked, canReclaim }) => (
              <div key={item.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                    {item.code} {item.name}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    停損日 {item.stopOutDate} · 賣價 {item.stopOutPrice} · 買回門檻{' '}
                    <strong className="text-slate-900 dark:text-slate-100">{item.reclaimPrice}</strong>
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    現價 {currentPrice !== null ? currentPrice.toFixed(2) : '無資料'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {sameDayBlocked ? (
                    <span className="text-red-600 dark:text-red-400 font-semibold">當日不買回（鎖定）</span>
                  ) : canReclaim ? (
                    <button
                      type="button"
                      onClick={() => onReclaimAddCard(item.code, item.name, currentPrice ?? item.reclaimPrice)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold hover:bg-emerald-800"
                    >
                      <RefreshCw className="w-3 h-3" /> 達標・重新加入大綱卡
                    </button>
                  ) : (
                    <span className="text-slate-500">尚未站回 +1%</span>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveReclaim(item.id)}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 px-1"
                    aria-label={`移除 ${item.code} 買回監控`}
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
