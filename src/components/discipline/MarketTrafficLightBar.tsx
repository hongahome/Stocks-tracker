import React from 'react';
import { AlertTriangle, ShieldAlert, ShieldCheck, ShieldOff } from 'lucide-react';
import { DisciplineState } from '../../types/warroom';
import { DataStalenessInfo, TrafficLightEvaluation } from '../../utils/disciplineCalc';

interface MarketTrafficLightBarProps {
  trafficLight: TrafficLightEvaluation;
  staleness: DataStalenessInfo;
  discipline: DisciplineState;
  currentExposurePct: number;
  isSignedIn: boolean;
  cloudQuotaFallback: boolean;
  onSignInGoogle: () => void;
  onToggleCrashMode: () => void;
  onToggleHalfExperiment: () => void;
  onResetLossStreak: () => void;
}

export const MarketTrafficLightBar: React.FC<MarketTrafficLightBarProps> = ({
  trafficLight,
  staleness,
  discipline,
  currentExposurePct,
  isSignedIn,
  cloudQuotaFallback,
  onSignInGoogle,
  onToggleCrashMode,
  onToggleHalfExperiment,
  onResetLossStreak,
}) => {
  const canViewPrivate = isSignedIn || cloudQuotaFallback;
  const completed = discipline.experimentTrades.length;
  const target = discipline.experimentTarget || 20;
  const progressPct = Math.min(100, Math.round((completed / target) * 100));
  const wins = discipline.experimentTrades.filter((t) => t.outcome === 'win').length;
  const winRate = completed > 0 ? Math.round((wins / completed) * 100) : null;

  const isOverCap = discipline.totalCapital > 0 && currentExposurePct > trafficLight.exposureCapPct;
  const isPaused =
    discipline.consecutiveLosses >= 5 &&
    Boolean(discipline.pauseUntilDate) &&
    new Date().toISOString().slice(0, 10) <= (discipline.pauseUntilDate || '');

  const lightStyles: Record<
    TrafficLightEvaluation['light'],
    {
      bannerBorder: string;
      dotBg: string;
      textTone: string;
      icon: React.ReactNode;
    }
  > = {
    green: {
      bannerBorder: 'border-emerald-300 dark:border-emerald-800/80 bg-white dark:bg-slate-900',
      dotBg: 'bg-emerald-600',
      textTone: 'text-emerald-700 dark:text-emerald-400',
      icon: <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />,
    },
    yellow: {
      bannerBorder: 'border-amber-300 dark:border-amber-800/80 bg-white dark:bg-slate-900',
      dotBg: 'bg-amber-500',
      textTone: 'text-amber-700 dark:text-amber-400',
      icon: <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />,
    },
    red: {
      bannerBorder: 'border-red-300 dark:border-red-800/80 bg-white dark:bg-slate-900',
      dotBg: 'bg-red-600',
      textTone: 'text-red-700 dark:text-red-400',
      icon: <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />,
    },
    unknown: {
      bannerBorder: 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900',
      dotBg: 'bg-slate-400',
      textTone: 'text-slate-700 dark:text-slate-300',
      icon: <ShieldOff className="w-4 h-4 text-slate-500 shrink-0" />,
    },
  };

  const style = lightStyles[trafficLight.light];

  return (
    <section aria-label="大盤環境燈號與風控上限" className="space-y-3">
      {/* 過期數據 / API 失敗警語（絕不用舊數據假裝新數據） */}
      {staleness.isStale && staleness.warningText && (
        <div className="px-4 py-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              過期數據警告（實際數據日：{staleness.tradeDate ?? '無資料'}）— {staleness.warningText}
            </span>
          </div>
          <span className="font-mono tabular-nums text-[11px] text-amber-700 dark:text-amber-300">
            來源：{staleness.fallbackLabel}
          </span>
        </div>
      )}

      {/* 第一層主條：大盤環境燈號 + 20 筆半倉實驗進度 */}
      <div className={`rounded-xl border ${style.bannerBorder} p-5`}>
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* 左側：燈號判定與個股曝險上限 */}
          <div className="xl:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className={`w-3 h-3 rounded-full ${style.dotBg} shrink-0`} aria-hidden="true" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className={`text-lg font-display font-bold tracking-tight ${style.textTone}`}>
                      {trafficLight.label}
                    </h1>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      僅用於個股曝險水位控管
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{trafficLight.reason}</p>
                </div>
              </div>

              {canViewPrivate && (
                <button
                  type="button"
                  onClick={onToggleCrashMode}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    discipline.manualCrashMode
                      ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {discipline.manualCrashMode ? '崩盤防禦中 (0.5%)' : '手動切換崩盤模式'}
                </button>
              )}
            </div>

            {/* 關鍵數字列（Tabular Numerals，無多餘卡片嵌套） */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">加權指數 / 20MA 月線</div>
                <div className="mt-1 text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {trafficLight.twiiClose !== null ? trafficLight.twiiClose.toLocaleString() : '無資料'}
                  <span className="text-slate-400 font-normal"> / </span>
                  {trafficLight.ma20 !== null ? trafficLight.ma20.toLocaleString() : '無資料'}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                  乖離{' '}
                  {trafficLight.distMa20Pct !== null
                    ? `${trafficLight.distMa20Pct > 0 ? '+' : ''}${trafficLight.distMa20Pct.toFixed(2)}%`
                    : '--'}
                  {trafficLight.tradeDate ? ` · ${trafficLight.tradeDate}` : ''}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">個股總持股上限</div>
                <div className={`mt-1 text-base font-mono tabular-nums font-bold ${style.textTone}`}>
                  ≤ {trafficLight.exposureCapPct}%
                </div>
                <div
                  className={`text-[11px] font-mono tabular-nums ${
                    isOverCap ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-500'
                  }`}
                >
                  紅≤30% · 黃≤50% · 綠≤70%
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">單筆風險上限</div>
                <div className="mt-1 text-base font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                  {trafficLight.singleRiskPct}%
                  {discipline.halfPositionExperiment && (
                    <span className="ml-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                      (半倉 {(trafficLight.singleRiskPct * 0.5).toFixed(2)}%)
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500">常態 0.8% · 崩盤 0.5%</div>
              </div>

              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">目前持股曝險</div>
                <div
                  className={`mt-1 text-base font-mono tabular-nums font-bold ${
                    canViewPrivate && isOverCap
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {!canViewPrivate
                    ? '登入後顯示'
                    : discipline.totalCapital > 0
                      ? `${currentExposurePct.toFixed(1)}%`
                      : '未設資金'}
                </div>
                <div className="text-[11px] text-slate-500">
                  {canViewPrivate && isOverCap
                    ? '已超標，禁止新增部位'
                    : `來源：${staleness.fallbackLabel}`}
                </div>
              </div>
            </div>
          </div>

          {/* 右側：20 筆半倉實驗進度 & 連虧風控鎖（私密區，未登入不外露） */}
          <div className="xl:col-span-5 xl:border-l xl:border-slate-200 xl:dark:border-slate-800 xl:pl-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {style.icon}
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  20 筆半倉實驗進度
                </span>
              </div>
              {canViewPrivate ? (
                <button
                  type="button"
                  onClick={onToggleHalfExperiment}
                  className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline underline-offset-4"
                >
                  {discipline.halfPositionExperiment ? '半倉試算：開啟' : '半倉試算：關閉（全倉）'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="text-xs font-semibold text-slate-800 dark:text-slate-200 underline underline-offset-4"
                >
                  Google 登入查看
                </button>
              )}
            </div>

            {canViewPrivate ? (
              <>
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      {completed} / {target} 筆
                      <span className="ml-2 font-normal text-slate-500">({progressPct}%)</span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {winRate !== null ? `勝率 ${winRate}% (${wins}勝)` : '尚無已結算樣本'}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-slate-900 dark:bg-slate-100 transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>

                {/* 連虧紀律狀態列 */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <div className="font-mono tabular-nums">
                    連虧紀錄：
                    <span
                      className={`font-bold ${
                        discipline.consecutiveLosses >= 5
                          ? 'text-red-600 dark:text-red-400'
                          : discipline.consecutiveLosses >= 3
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {discipline.consecutiveLosses} 筆
                    </span>
                    {discipline.consecutiveLosses >= 3 && discipline.consecutiveLosses < 5 && (
                      <span className="ml-2 font-sans font-semibold text-amber-700 dark:text-amber-400">
                        下一筆股數自動減半
                      </span>
                    )}
                    {isPaused && (
                      <span className="ml-2 font-sans font-semibold text-red-600 dark:text-red-400">
                        連虧 5 筆停手至 {discipline.pauseUntilDate}
                      </span>
                    )}
                  </div>

                  {discipline.consecutiveLosses > 0 && (
                    <button
                      type="button"
                      onClick={onResetLossStreak}
                      className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline underline-offset-2"
                    >
                      手動歸零連虧
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                <p>實驗筆數、勝率、連虧風控鎖與個人資金皆儲存在個人 Firestore（僅本人 uid 可讀寫）。</p>
                <p className="font-mono text-[11px] text-slate-400">
                  連虧 3 筆下一筆減半 · 連虧 5 筆停手 3 交易日
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
