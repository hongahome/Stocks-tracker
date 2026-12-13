import React, { useMemo, useState } from 'react';
import { AlertTriangle, TrendingDown, TrendingUp } from 'lucide-react';
import { REGIME_SPECS, STATIC_STOCK_NAMES } from '../constants/warroomRules';
import {
  HoldingPosition,
  MaSystemMode,
  MarketDataPayload,
  MarketRegimeId,
} from '../types/warroom';
import { auditPortfolioRisk } from '../utils/calculations';

interface MarketAndSectorsTabProps {
  data: MarketDataPayload | null;
  regime: MarketRegimeId;
  onRegimeChange: (r: MarketRegimeId) => void;
  accountEquity: number;
  holdings: HoldingPosition[];
  maMode: MaSystemMode;
  onSelectStockForTrade: (code: string) => void;
}

export const MarketAndSectorsTab: React.FC<MarketAndSectorsTabProps> = ({
  data,
  regime,
  onRegimeChange,
  accountEquity,
  holdings,
  maMode,
  onSelectStockForTrade,
}) => {
  const [expandedSectorId, setExpandedSectorId] = useState<string | null>(null);

  const todayStr = data?.trade_date || new Date().toISOString().slice(0, 10);
  const riskAudit = useMemo(
    () => auditPortfolioRisk(accountEquity, regime, holdings, data, maMode, todayStr),
    [accountEquity, regime, holdings, data, maMode, todayStr],
  );
  const regimeSpec = REGIME_SPECS[regime];

  return (
    <div className="space-y-6">
      {/* 1. 大盤四種環境切換與族群風控參考 */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              大盤四環境切換（狀態可倒退，切換後全站自動鎖定風控上限）
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              公開數據最後更新：{data?.last_updated_taipei ?? '尚未執行盤後抓取'} · 交易日期：{data?.trade_date ?? '無資料'}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['panic', 'stabilize', 'repair', 'trend'] as MarketRegimeId[]).map((id) => {
              const sp = REGIME_SPECS[id];
              const active = regime === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onRegimeChange(id)}
                  className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {sp.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">現股市值上限</div>
            <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
              {regimeSpec.equityRangeLabel}
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              目前持股水位：{accountEquity > 0 ? `${riskAudit.totalEquityPct}%` : '未設淨值'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">單筆風險上限 / 未平倉總計畫風險</div>
            <div className="text-xl font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
              {regimeSpec.singleRiskPct}% / {regimeSpec.totalOpenRiskPct}%
            </div>
            <div
              className={`text-xs font-mono tabular-nums ${
                riskAudit.isOverTotalRisk ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-500'
              }`}
            >
              目前計畫總風險：{accountEquity > 0 ? `${riskAudit.totalPlannedRiskPct}%` : '未設淨值'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">帳戶配比參考（趨勢 / 修復 / 機動 / 現金）</div>
            <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 pt-1">
              {regimeSpec.allocation.trend} / {regimeSpec.allocation.swingRepair} / {regimeSpec.allocation.tactical} /{' '}
              {regimeSpec.allocation.cash}
            </div>
            <div className="text-xs text-slate-500">{regimeSpec.summary}</div>
          </div>

          <div className="space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">大盤基準（上市加權 / 上櫃櫃買）</div>
            <div className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 pt-1">
              {data?.market.twii.close ? data.market.twii.close.toLocaleString() : '無資料'}{' '}
              {data?.market.twii.change_pct !== null && data?.market.twii.change_pct !== undefined
                ? `(${data.market.twii.change_pct > 0 ? '+' : ''}${data.market.twii.change_pct}%)`
                : ''}
              {' · '}
              {data?.market.twoii.close ? data.market.twoii.close.toLocaleString() : '無資料'}
            </div>
            <div className="text-xs text-slate-500">
              集中度鐵律：單股 ≤10% · 同主題 ≤25% · 同族群風險 ≤{(regimeSpec.totalOpenRiskPct / 2).toFixed(2)}%
            </div>
          </div>
        </div>

        {/* 集中度即時稽核警示 */}
        {(riskAudit.isOverTotalRisk ||
          riskAudit.isOverEquityCap ||
          riskAudit.stockConcentrationViolations.length > 0 ||
          riskAudit.themeConcentrationViolations.length > 0 ||
          riskAudit.sectorRiskViolations.length > 0) && (
          <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" />
              持股集中度或總風險超標警示
            </div>
            {riskAudit.isOverEquityCap && (
              <div>· 總現股市值 {riskAudit.totalEquityPct}% 超過當前環境上限 {riskAudit.maxEquityPctAllowed}%</div>
            )}
            {riskAudit.isOverTotalRisk && (
              <div>· 未平倉計畫風險 {riskAudit.totalPlannedRiskPct}% 超過上限 {riskAudit.maxTotalRiskPctAllowed}%</div>
            )}
            {riskAudit.stockConcentrationViolations.map((v) => (
              <div key={v}>· 單股超標：{v}</div>
            ))}
            {riskAudit.themeConcentrationViolations.map((v) => (
              <div key={v}>· 主題超標：{v}</div>
            ))}
            {riskAudit.sectorRiskViolations.map((v) => (
              <div key={v}>· 族群風險超標：{v}</div>
            ))}
          </div>
        )}
      </section>

      {/* 3. 15 個固定族群雷達（分母鎖定） */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              15 個固定族群廣度與相對強度雷達
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              分母嚴格鎖定，若成分股停牌或無報價一律揭露實際有效分母；MA20 廣度 ≥ 50% 為波段觀察門檻。
            </p>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            有效追蹤：{data?.data_integrity.valid_price_tickers ?? 0} / {data?.data_integrity.total_tracked_tickers ?? 103} 檔
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium">族群名稱</th>
                <th className="py-2.5 px-3 font-medium text-right">有效分母</th>
                <th className="py-2.5 px-3 font-medium text-right">站上 MA20 廣度</th>
                <th className="py-2.5 px-3 font-medium text-right">加權漲跌幅</th>
                <th className="py-2.5 px-3 font-medium text-center">等權族群 RS</th>
                <th className="py-2.5 px-3 font-medium">單股成交值集中度 / 狀態</th>
                <th className="py-2.5 px-4 font-medium text-right">明細</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.sectors || []).map((sec) => {
                const isExpanded = expandedSectorId === sec.id;
                const breadth = sec.breadth_pct;
                const pass50 = breadth !== null && breadth >= 50;
                const highConc = sec.top_concentration_pct !== null && sec.top_concentration_pct >= 50;

                return (
                  <React.Fragment key={sec.id}>
                    <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                        <div>{sec.name}</div>
                        {sec.unavailable_tickers.length > 0 && sec.valid_count > 0 && (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400">
                            缺報價：{sec.unavailable_tickers.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {sec.valid_count}/{sec.total_count} 檔
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {breadth !== null ? (
                          <span
                            className={
                              pass50
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : 'text-slate-600 dark:text-slate-400'
                            }
                          >
                            {sec.above_ma20_count}/{sec.ma20_valid_count} ({breadth.toFixed(1)}%)
                            {pass50 ? ' · 達標' : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">無資料</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {sec.value_weighted_change_pct !== null ? (
                          <span
                            className={
                              sec.value_weighted_change_pct >= 0
                                ? 'text-red-600 dark:text-red-400 font-medium'
                                : 'text-emerald-600 dark:text-emerald-400 font-medium'
                            }
                          >
                            {sec.value_weighted_change_pct > 0 ? '+' : ''}
                            {sec.value_weighted_change_pct.toFixed(2)}%
                          </span>
                        ) : (
                          <span className="text-slate-400">無資料</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center">
                        {sec.equal_weight_rs_dir === 'up' && (
                          <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                            <TrendingUp className="w-3.5 h-3.5" /> 轉強
                          </span>
                        )}
                        {sec.equal_weight_rs_dir === 'down' && (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                            <TrendingDown className="w-3.5 h-3.5" /> 轉弱
                          </span>
                        )}
                        {sec.equal_weight_rs_dir === 'flat' && <span className="text-slate-500">走平</span>}
                        {sec.equal_weight_rs_dir === null && <span className="text-slate-400">無資料</span>}
                      </td>
                      <td className="py-3 px-3">
                        {sec.all_down ? (
                          <span className="text-red-600 dark:text-red-400 font-semibold">全跌避雷・禁止接刀</span>
                        ) : highConc && sec.top_concentration_ticker ? (
                          <span className="text-amber-600 dark:text-amber-400 font-medium">
                            {sec.top_concentration_ticker} 占成值 {sec.top_concentration_pct}%（防過度集中）
                          </span>
                        ) : sec.top_concentration_ticker ? (
                          <span className="text-slate-500">
                            最大比重 {sec.top_concentration_ticker} ({sec.top_concentration_pct}%)
                          </span>
                        ) : (
                          <span className="text-slate-400">尚未抓取日線數據</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setExpandedSectorId(isExpanded ? null : sec.id)}
                          className="px-2.5 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          {isExpanded ? '收合' : '成分股'}
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-slate-50/80 dark:bg-slate-800/30">
                        <td colSpan={7} className="p-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {sec.tickers.map((code) => {
                              const st = data?.stocks[code];
                              const displayName =
                                st?.name && st.name !== code ? st.name : STATIC_STOCK_NAMES[code] || code;
                              const isTop3 =
                                sec.top3_10d.includes(code) || sec.top3_30d.includes(code);
                              return (
                                <button
                                  key={code}
                                  type="button"
                                  onClick={() => onSelectStockForTrade(code)}
                                  className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-400 dark:hover:border-slate-500 transition-colors"
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                                      {code} {displayName}
                                    </span>
                                    {st?.has_data && st.close !== null ? (
                                      <span
                                        className={`font-mono tabular-nums font-semibold ${
                                          (st.change_pct ?? 0) >= 0
                                            ? 'text-red-600 dark:text-red-400'
                                            : 'text-emerald-600 dark:text-emerald-400'
                                        }`}
                                      >
                                        {st.close} ({(st.change_pct ?? 0) > 0 ? '+' : ''}
                                        {st.change_pct ?? '--'}%)
                                      </span>
                                    ) : (
                                      <span className="text-slate-400">無資料</span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-1 flex justify-between">
                                    <span>
                                      {st?.has_data
                                        ? `MA20: ${st.mas?.['20']?.pos === 'above' ? '站上' : '跌破'} · ${
                                            maMode === 'ma47' ? st.stage_47 ?? '未判定' : st.stage_60 ?? '未判定'
                                          }`
                                        : '尚未執行 update_daily.py 抓取'}
                                    </span>
                                    {isTop3 && <span className="text-red-600 dark:text-red-400 font-medium">前3強</span>}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
