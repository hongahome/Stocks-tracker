import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  FileText,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { REGIME_SPECS, STATIC_STOCK_NAMES } from '../constants/warroomRules';
import {
  HoldingPosition,
  MaSystemMode,
  MarketDataPayload,
  MarketRegimeId,
  ParsedClosingPdf,
  ParsedNightPdf,
} from '../types/warroom';
import { auditPortfolioRisk } from '../utils/calculations';
import { parseDailyReportPdf } from '../utils/pdfParser';

interface MarketAndSectorsTabProps {
  data: MarketDataPayload | null;
  regime: MarketRegimeId;
  onRegimeChange: (r: MarketRegimeId) => void;
  accountEquity: number;
  holdings: HoldingPosition[];
  maMode: MaSystemMode;
  closingPdf: ParsedClosingPdf | null;
  nightPdf: ParsedNightPdf | null;
  onClosingPdfParsed: (pdf: ParsedClosingPdf | null) => void;
  onNightPdfParsed: (pdf: ParsedNightPdf | null) => void;
  onSelectStockForTrade: (code: string) => void;
}

export const MarketAndSectorsTab: React.FC<MarketAndSectorsTabProps> = ({
  data,
  regime,
  onRegimeChange,
  accountEquity,
  holdings,
  maMode,
  closingPdf,
  nightPdf,
  onClosingPdfParsed,
  onNightPdfParsed,
  onSelectStockForTrade,
}) => {
  const [pdfOpen, setPdfOpen] = useState<boolean>(Boolean(closingPdf || nightPdf));
  const [pdfLoading, setPdfLoading] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string>('');
  const [expandedSectorId, setExpandedSectorId] = useState<string | null>(null);

  const todayStr = data?.trade_date || new Date().toISOString().slice(0, 10);
  const riskAudit = useMemo(
    () => auditPortfolioRisk(accountEquity, regime, holdings, data, maMode, todayStr),
    [accountEquity, regime, holdings, data, maMode, todayStr],
  );
  const regimeSpec = REGIME_SPECS[regime];

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setPdfLoading(true);
    setPdfError('');
    try {
      for (const file of Array.from(files)) {
        if (!file.name.toLowerCase().endsWith('.pdf')) {
          setPdfError(`檔案 ${file.name} 非 PDF 格式，請選擇收盤或夜盤 PDF 報告。`);
          continue;
        }
        const parsed = await parseDailyReportPdf(file);
        if (parsed.type === 'closing_overview') {
          onClosingPdfParsed(parsed);
        } else {
          onNightPdfParsed(parsed);
        }
        setPdfOpen(true);
      }
    } catch (err) {
      setPdfError(`PDF 解析失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPdfLoading(false);
    }
  };

  const vixValue = closingPdf?.taifexVix ?? data?.market?.summary?.vix ?? null;
  const vixAlert = vixValue !== null && vixValue > 40;

  const twseMaint = nightPdf?.twseMaintRatioPct ?? null;
  const tpexMaint = nightPdf?.tpexMaintRatioPct ?? null;
  const maintDanger = (twseMaint !== null && twseMaint < 135) || (tpexMaint !== null && tpexMaint < 130);

  return (
    <div className="space-y-6">
      {/* 1. 頁首可收合「每日收盤 / 夜盤報告 PDF 上傳區」 */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <FileText className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                每日收盤／夜盤融資報告 PDF 上傳解析區（純前端解析，不上傳伺服器）
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {closingPdf || nightPdf
                  ? `已載入：${[
                      closingPdf ? `收盤總覽 (${closingPdf.reportDate ?? '未知日期'})` : null,
                      nightPdf ? `夜盤與融資 (${nightPdf.reportDate ?? '未知日期'})` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}`
                  : '尚未上傳今日日報，目前僅依公開日線數據判讀'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPdfOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {pdfOpen ? '收合報告區' : '展開上傳 PDF'}
            {pdfOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {pdfOpen && (
          <div className="px-5 pb-5 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFiles(e.dataTransfer.files);
              }}
              className="flex flex-col items-center justify-center gap-2 p-5 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800/40 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
            >
              <Upload className="w-5 h-5 text-slate-500" />
              <div className="text-xs text-center text-slate-700 dark:text-slate-300">
                {pdfLoading
                  ? '正在解析 PDF 文本與表格...'
                  : '拖拉或點擊選擇《台股收盤總覽 (6頁)》與《美股盤前與台指期夜盤 (3頁)》PDF（可一次選兩個檔案）'}
              </div>
              <input
                type="file"
                accept="application/pdf"
                multiple
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </label>

            {pdfError && (
              <p className="text-xs text-red-600 dark:text-red-400 font-medium">{pdfError}</p>
            )}

            {/* 解析結果白話結論卡片 */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* 卡片 (a) 普通股有效樣本與漲跌停 */}
              <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    上市櫃漲跌停與普通股有效比例
                  </span>
                  <span className="text-xs text-slate-500">第 2 頁普通股口徑</span>
                </div>
                {closingPdf ? (
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">兩市普通股有效樣本</span>
                      <span className="font-mono tabular-nums font-medium">
                        {closingPdf.ordinarySampleTotal?.toLocaleString() ?? '無法辨識'} 檔
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">漲停 / 跌停家數</span>
                      <span className="font-mono tabular-nums font-semibold">
                        <span className="text-red-600 dark:text-red-400">
                          {closingPdf.ordinaryLimitUp ?? '--'}
                        </span>
                        {' / '}
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {closingPdf.ordinaryLimitDown ?? '--'}
                        </span>
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">上漲 / 平盤 / 下跌占比</span>
                      <span className="font-mono tabular-nums">
                        漲 {closingPdf.ordinaryUpPct ?? '--'}% · 平 {closingPdf.ordinaryFlatPct ?? '--'}% · 跌{' '}
                        {closingPdf.ordinaryDownPct ?? '--'}%
                      </span>
                    </div>
                    <div className="pt-1 border-t border-slate-100 dark:border-slate-800 text-slate-500 flex justify-between">
                      <span>加權 / 櫃買指數</span>
                      <span className="font-mono tabular-nums">
                        {closingPdf.twiiClose?.toLocaleString() ?? '--'} ({closingPdf.twiiChangePct ?? '--'}%) /{' '}
                        {closingPdf.twoiiClose?.toLocaleString() ?? '--'} ({closingPdf.twoiiChangePct ?? '--'}%)
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">尚未上傳收盤總覽 PDF，無法讀取第 2 頁普通股有效比例。</p>
                )}
              </div>

              {/* 卡片 (c) 外資期現貨、大台淨空與 VIX */}
              <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    外資期現貨、大台淨空與台指 VIX
                  </span>
                  <span className="text-xs text-slate-500">第 5–6 頁</span>
                </div>
                {closingPdf ? (
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">兩市外資 / 投信現貨</span>
                      <span className="font-mono tabular-nums font-medium">
                        外 {closingPdf.foreignNetBillion ?? '--'} 億 · 投 {closingPdf.trustNetBillion ?? '--'} 億
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">外資大台淨空（全月份）</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {closingPdf.foreignBigTaifexNetShort?.toLocaleString() ?? '無資料'} 口
                        {closingPdf.foreignBigTaifexNetShortDelta !== null
                          ? `（日變動 ${closingPdf.foreignBigTaifexNetShortDelta > 0 ? '+' : ''}${
                              closingPdf.foreignBigTaifexNetShortDelta
                            }）`
                          : ''}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">台指 VIX｜新 5D</span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          vixAlert ? 'text-red-600 dark:text-red-400' : ''
                        }`}
                      >
                        {closingPdf.taifexVix !== null ? closingPdf.taifexVix.toFixed(2) : '找不到 / 無資料'}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-500">
                      <span>選擇權 Put/Call (量 / 未平倉)</span>
                      <span className="font-mono tabular-nums">
                        {closingPdf.putCallVolPct ?? '--'}% / {closingPdf.putCallOiPct ?? '--'}%
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    尚未上傳收盤總覽 PDF。VIX 若官方無資料則顯示找不到（{data?.market?.summary?.vix ?? '無資料'}）。
                  </p>
                )}
              </div>

              {/* 卡片 (d) 美股盤前、夜盤與融資維持率 */}
              <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    夜盤跳空與上市櫃融資維持率
                  </span>
                  <span className="text-xs text-slate-500">夜盤 3 頁版 / 官方</span>
                </div>
                {nightPdf ? (
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">台指夜盤 / 那指期</span>
                      <span className="font-mono tabular-nums font-medium">
                        夜盤 {nightPdf.txNightDiffPct ?? '--'}% · NQ {nightPdf.nasdaqFuturesPct ?? '--'}%
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">兩市融資餘額 / 日增減</span>
                      <span className="font-mono tabular-nums">
                        {nightPdf.marginTotalBillion ?? '--'} 億（{nightPdf.marginDailyChangeBillion ?? '--'} 億）
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">推估維持率（上市 / 上櫃）</span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          maintDanger ? 'text-red-600 dark:text-red-400' : ''
                        }`}
                      >
                        {nightPdf.twseMaintRatioPct ?? '--'}% / {nightPdf.tpexMaintRatioPct ?? '--'}%
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-500">
                      <span>證交所合併整戶維持率</span>
                      <span className="font-mono tabular-nums">{nightPdf.combinedMaintRatioPct ?? '--'}%</span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    <p className="text-slate-500">未上傳夜盤／融資報告，維持率無資料。</p>
                    <div className="flex justify-between">
                      <span className="text-slate-500">官方上市融資餘額：</span>
                      <span className="font-mono tabular-nums">
                        {data?.market?.summary?.twse_margin_billion !== null &&
                        data?.market?.summary?.twse_margin_billion !== undefined
                          ? `${data.market.summary.twse_margin_billion} 億 (${data.market.summary.twse_margin_chg_billion ?? '--'} 億)`
                          : '無資料'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 卡片 (b) PDF 15 族群加權排行、單股集中度與全跌避雷警示 */}
            {closingPdf && closingPdf.sectorRanks.some((s) => s.changePct !== null) && (
              <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    日報 15 族群成交值加權漲跌幅白話判讀
                  </span>
                  <div className="flex flex-wrap gap-3 text-xs">
                    {closingPdf.allDownSectors.length > 0 && (
                      <span className="text-red-600 dark:text-red-400 font-semibold">
                        紅燈禁接刀（全跌族群）：{closingPdf.allDownSectors.join('、')}
                      </span>
                    )}
                    {closingPdf.concentrationAlerts.length > 0 && (
                      <span className="text-amber-600 dark:text-amber-400 font-medium">
                        集中度警示（勿盲追）：{closingPdf.concentrationAlerts.join('；')}
                      </span>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {[...closingPdf.sectorRanks]
                    .filter((s) => s.changePct !== null)
                    .sort((a, b) => (b.changePct ?? -999) - (a.changePct ?? -999))
                    .map((s) => {
                      const isAllDown = s.upCount === 0 && (s.downCount ?? 0) > 0;
                      const isStrong = (s.changePct ?? 0) >= 1 && (s.upCount ?? 0) > (s.downCount ?? 0);
                      return (
                        <div
                          key={s.name}
                          className={`p-2.5 rounded-lg border text-xs ${
                            isAllDown
                              ? 'border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30'
                              : isStrong
                                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20'
                                : 'border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          <div className="flex justify-between items-center font-medium">
                            <span className="truncate">{s.name}</span>
                            <span
                              className={`font-mono tabular-nums ${
                                (s.changePct ?? 0) >= 0
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {(s.changePct ?? 0) > 0 ? '+' : ''}
                              {s.changePct?.toFixed(2)}%
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-1 flex justify-between font-mono tabular-nums">
                            <span>
                              漲/平/跌 {s.upCount ?? '-'}/{s.flatCount ?? '-'}/{s.downCount ?? '-'}
                            </span>
                            <span>
                              {s.includedCount ?? '-'}/{s.totalCount ?? '-'}檔
                            </span>
                          </div>
                          {isAllDown && (
                            <div className="text-[11px] text-red-600 dark:text-red-400 font-semibold mt-0.5">
                              全跌避雷・禁止接刀
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* VIX > 40 或 維持率跌破警戒 強制警示條 */}
      {(vixAlert || maintDanger) && (
        <div className="p-4 border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 rounded-xl flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="text-sm space-y-1">
            {vixAlert && (
              <p className="font-semibold text-red-700 dark:text-red-300">
                波動劇烈（台指 VIX = {vixValue?.toFixed(2)} &gt; 40）：禁用高槓桿、僅現股小額試單
              </p>
            )}
            {maintDanger && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">
                融資維持率逼近或跌破 130% 追繳線（上市 {twseMaint ?? '--'}% / 上櫃 {tpexMaint ?? '--'}%），提防融資斷頭連鎖賣壓。
              </p>
            )}
          </div>
        </div>
      )}

      {/* 2. 大盤四種環境切換與全站風控上限鎖定 */}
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
