import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  ExperimentTradeRecord,
  MarketDataPayload,
  TrafficLightState,
} from '../../types/warroom';
import {
  ExperimentAuditSummary,
  ExperimentGateResult,
} from '../../utils/disciplineCalc';

interface ExperimentLedgerSectionProps {
  trades: ExperimentTradeRecord[];
  audit: ExperimentAuditSummary;
  data: MarketDataPayload | null;
  onDeleteTrade: (tradeId: string) => void;
  onClose: () => void;
}

const LIGHT_LABEL: Record<TrafficLightState, string> = {
  green: '綠燈',
  yellow: '黃燈',
  red: '紅燈',
  unknown: '未知',
};

const EXIT_TYPE_LABEL: Record<ExperimentTradeRecord['exitType'], string> = {
  tp_ema5: '停利 / 破防守線',
  hard_stop: '硬停損',
  day11_settle: 'Day 11 結算',
  manual: '紀律出場',
};

const CHIP_SOURCE_LABEL: Record<string, string> = {
  C: 'C 雙共振',
  D: 'D 三法人',
  B: 'B 純外資',
  manual: '手動試算',
};

function formatSignedPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '無資料';
  return `${val > 0 ? '+' : ''}${val.toFixed(digits)}%`;
}

function formatSignedNtd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '無資料';
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}NT$${Math.abs(Math.round(val)).toLocaleString()}`;
}

export const ExperimentLedgerSection: React.FC<ExperimentLedgerSectionProps> = ({
  trades,
  audit,
  data,
  onDeleteTrade,
  onClose,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const etf0050 = data?.benchmarks?.etf_0050;
  const etf0050Days = etf0050?.history?.length ?? 0;

  const renderGateBadge = (status: ExperimentGateResult['status']) => {
    if (status === 'pass') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" /> 達標
        </span>
      );
    }
    if (status === 'fail') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400">
          <XCircle className="w-3.5 h-3.5" /> 未達標
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400">
        <Clock className="w-3.5 h-3.5" /> 待樣本
      </span>
    );
  };

  return (
    <section
      aria-label="20 筆實驗紀錄與判定門檻稽核"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5"
    >
      {/* 標題列 */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <ClipboardCheck className="w-4 h-4 text-slate-700 dark:text-slate-300" />
            <h2 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
              20 筆半倉實驗紀錄與紀律判定
            </h2>
            <span className="text-xs font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300">
              {audit.completedCount} / {audit.targetCount} 筆 · 總分 {audit.earnedScore} /{' '}
              {audit.maxPossibleScore}
            </span>
            {audit.allGatesPassed ? (
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                全數門檻通過（可進入常態倉位）
              </span>
            ) : audit.completedCount >= audit.targetCount ? (
              <span className="text-xs font-semibold text-red-600 dark:text-red-400">
                已完成 20 筆但有未達標項目（維持半倉檢討）
              </span>
            ) : (
              <span className="text-xs text-slate-500">實驗累積中（自動凍結快照・零手動）</span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            生成大綱卡／確認已買進時自動凍結 10 項環境快照，全出結算時自動計算進出場滑價、實現 R、4 分紀律遵守率、同期 0050 與不停損抱 11 天影子對照。
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          收合實驗紀錄
        </button>
      </div>

      {/* 1. 五大判定門檻 */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          結案判定門檻（5 項全數達標始得放大常態倉位）
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {audit.gates.map((gate) => {
            const borderTone =
              gate.status === 'pass'
                ? 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/30 dark:bg-emerald-950/15'
                : gate.status === 'fail'
                  ? 'border-red-300 dark:border-red-800/80 bg-red-50/40 dark:bg-red-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40';
            return (
              <div key={gate.key} className={`rounded-lg border ${borderTone} p-3 space-y-1`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {gate.label}
                  </span>
                  {renderGateBadge(gate.status)}
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-base font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                    {gate.currentText}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    門檻 {gate.thresholdText}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{gate.subText}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. 三欄績效與對照組統計（實際紀律＋滑價 / 同期 0050 / 影子模擬沒停損抱 11 天） */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 實際紀律績效與滑價 */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              實際紀律績效與滑價追蹤
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              勝率 {audit.winRatePct !== null ? `${audit.winRatePct}%` : '--'}
            </span>
          </div>
          <div className="flex items-baseline justify-between">
            <span
              className={`text-lg font-mono tabular-nums font-bold ${
                audit.totalActualPnlNtd > 0
                  ? 'text-red-600 dark:text-red-400'
                  : audit.totalActualPnlNtd < 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {formatSignedNtd(audit.totalActualPnlNtd)}
            </span>
            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
              單筆均報 {formatSignedPct(audit.avgActualReturnPct)}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono tabular-nums">
            <div>
              <div className="font-sans text-slate-500">進場均滑價</div>
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                {formatSignedPct(audit.avgEntrySlippagePct)}
              </div>
            </div>
            <div>
              <div className="font-sans text-slate-500">出場均滑價</div>
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                {formatSignedPct(audit.avgExitSlippagePct)}
              </div>
            </div>
            <div>
              <div className="font-sans text-slate-500">雙邊總滑價</div>
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                {formatSignedPct(audit.avgTotalSlippagePct)}
              </div>
            </div>
          </div>
        </div>

        {/* 對照組 1：同期 0050 */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              對照組一：同期 0050（台灣50）
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              {etf0050?.close ? `0050 收 ${etf0050.close.toFixed(2)} (${etf0050Days}日)` : '無 0050 歷史'}
            </span>
          </div>
          {audit.benchmark0050Count > 0 ? (
            <>
              <div className="flex items-baseline justify-between">
                <span className="text-lg font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                  {formatSignedPct(audit.avg0050ReturnPct)}
                </span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    (audit.avgAlphaVs0050Pct ?? 0) >= 0
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  超額 Alpha {formatSignedPct(audit.avgAlphaVs0050Pct)}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                已依每筆真實進出場日比對 {audit.benchmark0050Count} 筆同期 0050 收盤報酬（正 Alpha 代表跑贏大盤 ETF）。
              </div>
            </>
          ) : (
            <div className="pt-1 text-slate-500 leading-relaxed">
              尚無可比對的結算交易。每筆出場後會自動對齊同期間 0050 收盤價計算相對超額報酬，絕不造假數據。
            </div>
          )}
        </div>

        {/* 對照組 2：影子模擬（沒停損抱 11 天） */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              對照組二：影子模擬（不停損抱 11 天）
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              已鎖定 Day11：{audit.shadowLockedCount} / {audit.shadowComparedCount} 筆
            </span>
          </div>
          {audit.shadowComparedCount > 0 ? (
            <>
              <div className="flex items-baseline justify-between">
                <span
                  className={`text-lg font-mono tabular-nums font-bold ${
                    audit.shadowSavedNtd >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {audit.shadowSavedNtd >= 0 ? '紀律多保住 ' : '比硬抱少賺 '}
                  NT${Math.abs(Math.round(audit.shadowSavedNtd)).toLocaleString()}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono tabular-nums">
                <div>
                  <div className="font-sans text-slate-500">實際紀律合計</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {formatSignedNtd(audit.shadowActualSumNtd)}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-slate-500">不停損抱11天合計</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {formatSignedNtd(audit.shadowHold11dSumNtd)}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="pt-1 text-slate-500 leading-relaxed">
              結算後系統依每日盤後真實收盤價追蹤該股至進場後第 11 個交易日，直接量化「執行停損」與「凹單硬抱 11 天」的損益差距。
            </div>
          )}
        </div>
      </div>

      {/* 3. 逐筆實驗紀錄表 */}
      {trades.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500 space-y-1">
          <div className="font-semibold text-slate-700 dark:text-slate-300">
            尚無已結算的 20 筆實驗紀錄
          </div>
          <p>
            由下方觀察池加入大綱卡（自動凍結環境快照）→ 點「已買進」填實際成交價 → 結算點「已全出」完成 4 分自評，即自動寫入此表並同步雲端。
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                <th className="py-2 pr-3 font-medium">標的 / 出場</th>
                <th className="py-2 px-2 font-medium">進出場日</th>
                <th className="py-2 px-2 font-medium text-right">計畫→實際 (滑價)</th>
                <th className="py-2 px-2 font-medium text-right">損益 / 實現R</th>
                <th className="py-2 px-2 font-medium text-center">紀律分</th>
                <th className="py-2 px-2 font-medium text-right">同期 0050</th>
                <th className="py-2 px-2 font-medium text-right">影子抱11天</th>
                <th className="py-2 pl-2 font-medium text-right">快照 / 操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {trades.map((trade) => {
                const ctrl = audit.perTradeControls[trade.id];
                const isExpanded = expandedId === trade.id;
                const snap = trade.envSnapshot;
                const score =
                  typeof trade.disciplineScore === 'number'
                    ? trade.disciplineScore
                    : null;
                const zeroHoldFailed =
                  trade.disciplineChecks && !trade.disciplineChecks.hardStopZeroHold;

                return (
                  <React.Fragment key={trade.id}>
                    <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {trade.code}{' '}
                          <span className="font-sans font-semibold">{trade.name}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {EXIT_TYPE_LABEL[trade.exitType]} · {trade.shares.toLocaleString()}股
                          {snap ? ` · ${CHIP_SOURCE_LABEL[snap.chipSource] || snap.chipSource}` : ''}
                        </div>
                      </td>

                      <td className="py-2.5 px-2 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                        <div>{trade.entryDate.slice(5)} → {trade.exitDate.slice(5)}</div>
                        <div className="text-[11px] text-slate-400">Day {trade.daysHeld}</div>
                      </td>

                      <td className="py-2.5 px-2 font-mono tabular-nums text-right whitespace-nowrap">
                        <div className="text-slate-800 dark:text-slate-200">
                          進 {(trade.plannedEntryPrice ?? trade.entryPrice).toFixed(2)}→
                          {(trade.actualEntryPrice ?? trade.entryPrice).toFixed(2)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          出 {(trade.plannedExitPrice ?? trade.exitPrice).toFixed(2)}→
                          {(trade.actualExitPrice ?? trade.exitPrice).toFixed(2)}
                          {typeof trade.totalSlippagePct === 'number' && (
                            <span
                              className={`ml-1 font-semibold ${
                                trade.totalSlippagePct > 0.3
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-500'
                              }`}
                            >
                              (滑 {formatSignedPct(trade.totalSlippagePct)})
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-2 font-mono tabular-nums text-right whitespace-nowrap">
                        <div
                          className={`font-bold ${
                            trade.pnlNtd > 0
                              ? 'text-red-600 dark:text-red-400'
                              : trade.pnlNtd < 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-600'
                          }`}
                        >
                          {formatSignedNtd(trade.pnlNtd)} ({formatSignedPct(trade.pnlPct)})
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {typeof trade.realizedR === 'number'
                            ? `${trade.realizedR > 0 ? '+' : ''}${trade.realizedR.toFixed(2)}R`
                            : '未記 R'}
                        </div>
                      </td>

                      <td className="py-2.5 px-2 font-mono tabular-nums text-center whitespace-nowrap">
                        {score !== null ? (
                          <div>
                            <span
                              className={`font-bold ${
                                zeroHoldFailed || score <= 2
                                  ? 'text-red-600 dark:text-red-400'
                                  : score === 4
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {score} / 4
                            </span>
                            {zeroHoldFailed && (
                              <div className="text-[10px] font-sans text-red-600 dark:text-red-400 font-semibold">
                                違規凹單
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">舊紀錄</span>
                        )}
                      </td>

                      <td className="py-2.5 px-2 font-mono tabular-nums text-right whitespace-nowrap">
                        {ctrl?.etf0050ReturnPct !== null ? (
                          <div>
                            <div className="text-slate-800 dark:text-slate-200">
                              {formatSignedPct(ctrl.etf0050ReturnPct)}
                            </div>
                            <div
                              className={`text-[11px] ${
                                (ctrl.alphaVs0050Pct ?? 0) >= 0
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              α {formatSignedPct(ctrl.alphaVs0050Pct)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">待盤後</span>
                        )}
                      </td>

                      <td className="py-2.5 px-2 font-mono tabular-nums text-right whitespace-nowrap">
                        {ctrl && ctrl.shadowStatus !== 'no_data' && ctrl.shadowReturnPct !== null ? (
                          <div>
                            <div className="text-slate-800 dark:text-slate-200">
                              {formatSignedPct(ctrl.shadowReturnPct)}
                              <span className="ml-1 text-[10px] text-slate-400">
                                {ctrl.shadowStatus === 'locked_day11'
                                  ? 'D11鎖定'
                                  : `D${ctrl.shadowDayCount}/11`}
                              </span>
                            </div>
                            <div
                              className={`text-[11px] ${
                                (ctrl.disciplineVsShadowNtd ?? 0) >= 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              差 {formatSignedNtd(ctrl.disciplineVsShadowNtd)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">無日線</span>
                        )}
                      </td>

                      <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : trade.id)}
                            className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            快照
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTrade(trade.id)}
                            className="p-1 text-slate-400 hover:text-red-600 rounded"
                            aria-label={`刪除 ${trade.code} 實驗紀錄`}
                            title="刪除此筆紀錄"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* 展開區：10 欄位凍結環境快照 + 4 項紀律評分明細 + 備註 */}
                    {isExpanded && (
                      <tr className="bg-slate-50/80 dark:bg-slate-950/60">
                        <td colSpan={8} className="p-4 space-y-3">
                          {snap ? (
                            <div className="space-y-1.5">
                              <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                凍結環境快照（自動寫入日：{snap.capturedAt}）
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono tabular-nums text-[11px]">
                                <div className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                                  <div className="font-sans text-slate-400">1. 環境燈號</div>
                                  <div className="font-bold text-slate-900 dark:text-slate-100">
                                    {LIGHT_LABEL[snap.light]}
                                  </div>
                                </div>
                                <div className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                                  <div className="font-sans text-slate-400">2. 加權收盤</div>
                                  <div className="font-bold text-slate-900 dark:text-slate-100">
                                    {snap.twiiClose !== null ? snap.twiiClose.toLocaleString() : '無資料'}
                                  </div>
                                </div>
                                <div className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                                  <div className="font-sans text-slate-400">3. 距 20MA%</div>
                                  <div className="font-bold text-slate-900 dark:text-slate-100">
                                    {formatSignedPct(snap.twiiDistMa20Pct)}
                                  </div>
                                </div>
                                <div className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                                  <div className="font-sans text-slate-400">4. 櫃買相對強弱</div>
                                  <div className="font-bold text-slate-900 dark:text-slate-100">
                                    {formatSignedPct(snap.twoiiRsPct)}
                                  </div>
                                </div>
                                <div className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                                  <div className="font-sans text-slate-400">5. 個股 ATR%</div>
                                  <div className="font-bold text-slate-900 dark:text-slate-100">
                                    {snap.atr14Pct !== null ? `${snap.atr14Pct.toFixed(2)}%` : '無資料'}
                                  </div>
                                </div>
                                <div className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                                  <div className="font-sans text-slate-400">6. 上影線率</div>
                                  <div className="font-bold text-slate-900 dark:text-slate-100">
                                    {snap.upperShadowRatePct !== null
                                      ? `${snap.upperShadowRatePct.toFixed(1)}%`
                                      : '無資料'}
                                  </div>
                                </div>
                                <div className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                                  <div className="font-sans text-slate-400">7. 籌碼來源</div>
                                  <div className="font-bold text-slate-900 dark:text-slate-100">
                                    {CHIP_SOURCE_LABEL[snap.chipSource] || snap.chipSource}
                                  </div>
                                </div>
                                <div className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                                  <div className="font-sans text-slate-400">8. 法人連買</div>
                                  <div className="font-bold text-slate-900 dark:text-slate-100">
                                    {snap.instiConsecBuyDays} 天
                                  </div>
                                </div>
                                <div className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                                  <div className="font-sans text-slate-400">9. 所屬族群</div>
                                  <div className="font-sans font-bold text-slate-900 dark:text-slate-100 truncate">
                                    {snap.sector || '未分類'}
                                  </div>
                                </div>
                                <div className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                                  <div className="font-sans text-slate-400">10. MSBK 溫度</div>
                                  <div className="font-bold text-slate-900 dark:text-slate-100">
                                    {snap.msbkTemp !== null ? snap.msbkTemp.toFixed(1) : '尚無紀錄'}
                                  </div>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-500">
                              此筆為升級前舊紀錄，無自動凍結環境快照。
                            </div>
                          )}

                          {trade.disciplineChecks && (
                            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px]">
                              <span className="font-semibold text-slate-700 dark:text-slate-300">
                                4 分紀律明細：
                              </span>
                              <span
                                className={
                                  trade.disciplineChecks.entryRule
                                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                    : 'text-red-600 dark:text-red-400 font-semibold'
                                }
                              >
                                {trade.disciplineChecks.entryRule ? '✓' : '✕'} 進場規則 (1)
                              </span>
                              <span
                                className={
                                  trade.disciplineChecks.sizingRule
                                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                    : 'text-red-600 dark:text-red-400 font-semibold'
                                }
                              >
                                {trade.disciplineChecks.sizingRule ? '✓' : '✕'} 部位上限 (1)
                              </span>
                              <span
                                className={
                                  trade.disciplineChecks.hardStopZeroHold
                                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                    : 'text-red-600 dark:text-red-400 font-semibold'
                                }
                              >
                                {trade.disciplineChecks.hardStopZeroHold ? '✓' : '✕'} 硬停損零凹單 (1)
                              </span>
                              <span
                                className={
                                  trade.disciplineChecks.tpTimeRule
                                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                    : 'text-red-600 dark:text-red-400 font-semibold'
                                }
                              >
                                {trade.disciplineChecks.tpTimeRule ? '✓' : '✕'} 停利與時間紀律 (1)
                              </span>
                              {trade.note && (
                                <span className="text-slate-500">· 備註：{trade.note}</span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
