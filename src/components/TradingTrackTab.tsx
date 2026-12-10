import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  REGIME_SPECS,
  STATIC_STOCK_NAMES,
  TRIGGER_OPTIONS,
} from '../constants/warroomRules';
import {
  BossQuote,
  MaSystemMode,
  MarketDataPayload,
  MarketRegimeId,
  QuoteSeverity,
  QuoteTriggerKey,
} from '../types/warroom';
import { evaluateStockDiagnostic } from '../utils/calculations';

interface TradingTrackTabProps {
  data: MarketDataPayload | null;
  maMode: MaSystemMode;
  onMaModeChange: (mode: MaSystemMode) => void;
  regime: MarketRegimeId;
  accountEquity: number;
  selectedCode: string;
  onSelectCode: (code: string) => void;
  quotes: BossQuote[];
  onQuotesChange: (next: BossQuote[]) => void;
  onOpenBuyModal: (code: string, stopPrice?: number | null) => void;
}

export const TradingTrackTab: React.FC<TradingTrackTabProps> = ({
  data,
  maMode,
  onMaModeChange,
  regime,
  accountEquity,
  selectedCode,
  onSelectCode,
  quotes,
  onQuotesChange,
  onOpenBuyModal,
}) => {
  const [searchInput, setSearchInput] = useState(selectedCode);
  const [simChecks, setSimChecks] = useState({
    wantAvgDown: false,
    wantChangeLine: false,
    wantChangeReason: false,
    wantFeelingSize: false,
    profitAnchor: false,
  });
  const [quoteManagerOpen, setQuoteManagerOpen] = useState(false);
  const [newQuoteTitle, setNewQuoteTitle] = useState('');
  const [newQuoteText, setNewQuoteText] = useState('');
  const [newQuoteTrigger, setNewQuoteTrigger] = useState<QuoteTriggerKey>('always_checklist');
  const [newQuoteSeverity, setNewQuoteSeverity] = useState<QuoteSeverity>('red');

  const stock = data?.stocks[selectedCode];
  const displayName =
    stock?.name && stock.name !== selectedCode ? stock.name : STATIC_STOCK_NAMES[selectedCode] || selectedCode;

  const diagnostic = useMemo(
    () => evaluateStockDiagnostic(stock, maMode, quotes, simChecks),
    [stock, maMode, quotes, simChecks],
  );

  const maPeriods = maMode === 'ma47' ? [5, 10, 20, 47, 120, 240] : [5, 10, 20, 60, 120, 240];
  const stageText = maMode === 'ma47' ? stock?.stage_47 : stock?.stage_60;
  const firstRes = maMode === 'ma47' ? stock?.first_res_47 : stock?.first_res_60;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = searchInput.trim().toUpperCase();
    if (cleaned) onSelectCode(cleaned);
  };

  // 盤後候選訊號列表（僅針對 data.json 有真實數據且結構合規者）
  const candidateSignals = useMemo(() => {
    if (!data?.stocks) return [];
    const regimeSpec = REGIME_SPECS[regime];
    const riskBudget = accountEquity > 0 ? (accountEquity * regimeSpec.singleRiskPct) / 100 : 0;

    return Object.values(data.stocks)
      .filter((s) => {
        if (!s.has_data || s.close === null || !s.mas) return false;
        const ma20 = s.mas['20'];
        if (!ma20 || ma20.pos !== 'above' || ma20.value === null) return false;
        if (s.meta.is_disposition) return false;
        const bias = s.ma20_bias_pct ?? 0;
        const thr = s.adaptive_bias_threshold;
        if (thr !== null && thr !== undefined && bias > thr) return false;
        const rsOk = s.rs_market_dir === 'up' || s.rs_10d_up === true;
        const obvOk = s.obv_status === '剛上穿' || s.obv_status === '持續在上方';
        return rsOk || obvOk;
      })
      .map((s) => {
        const ma20Val = s.mas?.['20']?.value ?? null;
        const defStop = ma20Val && s.low_20d ? Math.max(ma20Val, s.low_20d) : ma20Val ?? s.low_20d ?? null;
        const perShareRisk =
          s.close && defStop && s.close > defStop ? s.close - defStop : null;
        const maxShares =
          riskBudget > 0 && perShareRisk && perShareRisk > 0
            ? Math.floor(riskBudget / perShareRisk)
            : null;
        return { stock: s, defStop, maxShares };
      })
      .slice(0, 15);
  }, [data, regime, accountEquity]);

  // 四象限點位（3D vs 10D 超額報酬）
  const quadrantPoints = useMemo(() => {
    if (!data?.stocks) return [];
    return Object.values(data.stocks)
      .filter(
        (s) =>
          s.has_data &&
          s.excess_3d !== null &&
          s.excess_3d !== undefined &&
          s.excess_10d !== null &&
          s.excess_10d !== undefined,
      )
      .map((s) => ({
        code: s.code,
        name: s.name !== s.code ? s.name : STATIC_STOCK_NAMES[s.code] || s.code,
        x10: s.excess_10d as number,
        y3: s.excess_3d as number,
        selected: s.code === selectedCode,
      }));
  }, [data, selectedCode]);

  const handleAddQuote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuoteTitle.trim() || !newQuoteText.trim()) return;
    const item: BossQuote = {
      id: `custom_${Date.now()}`,
      trigger: newQuoteTrigger,
      severity: newQuoteSeverity,
      category: '自訂語錄',
      title: newQuoteTitle.trim(),
      quote: newQuoteText.trim(),
      enabled: true,
      isCustom: true,
    };
    onQuotesChange([item, ...quotes]);
    setNewQuoteTitle('');
    setNewQuoteText('');
  };

  const toggleQuoteEnabled = (id: string) => {
    onQuotesChange(quotes.map((q) => (q.id === id ? { ...q, enabled: !q.enabled } : q)));
  };

  const deleteCustomQuote = (id: string) => {
    onQuotesChange(quotes.filter((q) => q.id !== id));
  };

  return (
    <div className="space-y-6">
      {/* 查詢列與均線版本切換 (固定不可事後混用) */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <form onSubmit={handleSearch} className="flex items-center gap-2 flex-1 min-w-[260px] max-w-md">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="輸入台股代號查詢（如 2330 / 3105）"
              className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg whitespace-nowrap"
          >
            診斷個股
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => onMaModeChange('ma60')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                maMode === 'ma60'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              六線版 (MA60)
            </button>
            <button
              type="button"
              onClick={() => onMaModeChange('ma47')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                maMode === 'ma47'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              MA47 版 (生命線)
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenBuyModal(selectedCode, stock?.mas?.['20']?.value ?? null)}
            className="px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg whitespace-nowrap"
          >
            確認已買進 {selectedCode}
          </button>
        </div>
      </section>

      {/* 1. 老大語錄判讀卡 */}
      <section
        className={`border rounded-xl p-5 space-y-4 ${
          diagnostic.light === 'red'
            ? 'border-red-300 dark:border-red-800 bg-red-50/60 dark:bg-red-950/30'
            : diagnostic.light === 'yellow'
              ? 'border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/20'
              : diagnostic.light === 'green'
                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {diagnostic.light === 'red' && <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400" />}
              {diagnostic.light === 'yellow' && <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400" />}
              {diagnostic.light === 'green' && <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
              {diagnostic.light === 'insufficient' && <AlertCircle className="w-5 h-5 text-slate-500" />}
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                老大判讀卡：{selectedCode} {displayName} — {diagnostic.headline}
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {stock?.has_data
                ? `現價 ${stock.close} · MA20 乖離 ${stock.ma20_bias_pct ?? '--'}%（此股近 60 日股性門檻 ${
                    stock.adaptive_bias_threshold ?? '資料不足'
                  }%） · ATR(14) ${stock.atr14_pct ?? '--'}%`
                : '尚未抓到此股盤後資料（若為自選股請加入 watchlist.json 並執行盤後更新）'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setQuoteManagerOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg whitespace-nowrap"
          >
            <Edit3 className="w-3.5 h-3.5" />
            {quoteManagerOpen ? '收合語錄庫' : `管理／新增老大語錄 (${quotes.length})`}
          </button>
        </div>

        <ul className="text-xs space-y-1 text-slate-700 dark:text-slate-300">
          {diagnostic.reasons.map((r, i) => (
            <li key={i}>· {r}</li>
          ))}
        </ul>

        {/* 心理防呆快速檢核情境 */}
        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 flex flex-wrap gap-3 text-xs">
          <span className="text-slate-500 font-medium">行為檢核（有此念頭請勾選）：</span>
          {[
            { key: 'wantAvgDown', label: '想向下攤平' },
            { key: 'wantChangeLine', label: '破停損想改線守' },
            { key: 'wantChangeReason', label: '套牢找基本面理由' },
            { key: 'wantFeelingSize', label: '憑感覺決定張數' },
            { key: 'profitAnchor', label: '獲利達標怕賣飛' },
          ].map((opt) => (
            <label key={opt.key} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={simChecks[opt.key as keyof typeof simChecks]}
                onChange={(e) => setSimChecks({ ...simChecks, [opt.key]: e.target.checked })}
                className="accent-red-600"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>

        {/* 觸發的老大語錄清單 */}
        {diagnostic.triggeredQuotes.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {diagnostic.triggeredQuotes.map((q) => (
              <div
                key={q.id}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs space-y-1"
              >
                <div className="flex items-center justify-between font-semibold">
                  <span
                    className={
                      q.severity === 'red'
                        ? 'text-red-600 dark:text-red-400'
                        : q.severity === 'yellow'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }
                  >
                    [{q.severity === 'red' ? '紅燈' : q.severity === 'yellow' ? '黃燈' : '綠燈'}] {q.title}
                  </span>
                  <span className="text-[11px] text-slate-400">{q.category}</span>
                </div>
                <p className="text-slate-800 dark:text-slate-200 leading-relaxed">「{q.quote}」</p>
              </div>
            ))}
          </div>
        )}

        {/* 自訂老大語錄管理庫 */}
        {quoteManagerOpen && (
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              自訂老大語錄庫（可新增語錄並指定觸發情境，儲存在個人本機與雲端）
            </h3>
            <form onSubmit={handleAddQuote} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <input
                type="text"
                value={newQuoteTitle}
                onChange={(e) => setNewQuoteTitle(e.target.value)}
                placeholder="情境標題（如：追高心魔）"
                className="px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
              <select
                value={newQuoteTrigger}
                onChange={(e) => setNewQuoteTrigger(e.target.value as QuoteTriggerKey)}
                className="px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              >
                {TRIGGER_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select
                value={newQuoteSeverity}
                onChange={(e) => setNewQuoteSeverity(e.target.value as QuoteSeverity)}
                className="px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              >
                <option value="red">紅燈（禁止／停損警訊）</option>
                <option value="yellow">黃燈（觀察／小額警戒）</option>
                <option value="green">綠燈（順勢／抗跌確認）</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-3 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg font-medium"
              >
                <Plus className="w-3.5 h-3.5" /> 新增語錄
              </button>
              <input
                type="text"
                value={newQuoteText}
                onChange={(e) => setNewQuoteText(e.target.value)}
                placeholder="輸入語錄正文內容..."
                className="md:col-span-4 px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
              {quotes.map((q) => (
                <div key={q.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{q.title}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-slate-500">{q.category}</span>
                    <p className="text-slate-600 dark:text-slate-400 truncate mt-0.5">{q.quote}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleQuoteEnabled(q.id)}
                      className={`px-2 py-1 rounded border ${
                        q.enabled ? 'border-emerald-300 text-emerald-700 dark:text-emerald-400' : 'border-slate-200 text-slate-400'
                      }`}
                    >
                      {q.enabled ? '啟用中' : '已停用'}
                    </button>
                    {q.isCustom && (
                      <button
                        type="button"
                        onClick={() => deleteCustomQuote(q.id)}
                        className="p-1 text-slate-400 hover:text-red-600"
                        aria-label="刪除語錄"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 2. 均線系統儀表板（4 欄：數值 / 位置 / 近5日方向 / 明日與未來5日扣抵） */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              日收盤均線儀表板（{maMode === 'ma47' ? 'MA47 版 5/10/20/47/120/240' : '六線版 5/10/20/60/120/240'}）
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {stock?.has_data
                ? `修復階段：${stageText ?? '資料不足，暫不判定'} · 短三線糾結度：${
                    stock.short_entangle_pct !== null && stock.short_entangle_pct !== undefined
                      ? `${stock.short_entangle_pct}%`
                      : '資料不足'
                  }`
                : '無日線資料'}
            </p>
          </div>

          {firstRes && (
            <div
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                diagnostic.overheadBlocked
                  ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              上方第一道壓力：{firstRes.label} ({firstRes.value}) · 距離 +{firstRes.space_pct}%（{firstRes.space_in_atr ?? '--'}x ATR）
              {diagnostic.overheadBlocked ? ' — 空間不足，禁追高' : ''}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium">均線週期 (SMA)</th>
                <th className="py-2.5 px-3 font-medium text-right">均線數值</th>
                <th className="py-2.5 px-3 font-medium text-right">價格位置 / 乖離</th>
                <th className="py-2.5 px-3 font-medium text-center">近 5 日方向</th>
                <th className="py-2.5 px-4 font-medium text-right">明日扣抵 C(t-N+1) 與未來 5 日扣抵區</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
              {maPeriods.map((p) => {
                const m = stock?.mas?.[String(p)];
                const isMid = p === 47 || p === 60;
                return (
                  <tr key={p} className={isMid ? 'bg-slate-50/70 dark:bg-slate-800/20' : ''}>
                    <td className="py-3 px-4 font-sans font-semibold text-slate-900 dark:text-slate-100">
                      MA{p} {p === 20 ? '(月線)' : p === 47 ? '(47生命線)' : p === 60 ? '(季線)' : p === 240 ? '(年線)' : ''}
                    </td>
                    {!stock?.has_data || !m || m.value === null ? (
                      <td colSpan={4} className="py-3 px-4 font-sans text-slate-400">
                        {stock?.has_data
                          ? `資料不足（目前僅 ${m?.insufficient_days ?? stock.history_days} 日，無法計算 MA${p}）`
                          : '無資料'}
                      </td>
                    ) : (
                      <>
                        <td className="py-3 px-3 text-right font-semibold">{m.value.toFixed(2)}</td>
                        <td className="py-3 px-3 text-right">
                          <span
                            className={
                              m.pos === 'above'
                                ? 'text-red-600 dark:text-red-400 font-medium'
                                : 'text-emerald-600 dark:text-emerald-400 font-medium'
                            }
                          >
                            {m.pos === 'above' ? '均線上' : '均線下'} ({(m.dist_pct ?? 0) > 0 ? '+' : ''}
                            {m.dist_pct?.toFixed(2)}%)
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center font-sans">
                          {m.dir_5d === 'up' ? (
                            <span className="text-red-600 dark:text-red-400 font-medium">上揚</span>
                          ) : m.dir_5d === 'down' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">下彎</span>
                          ) : m.dir_5d === 'flat' ? (
                            <span className="text-slate-500">走平</span>
                          ) : (
                            <span className="text-slate-400">資料不足</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-700 dark:text-slate-300">
                          明日 {m.deduct_tomorrow?.toFixed(2) ?? '--'} · 未來5日 {m.deduct_5d_min?.toFixed(2) ?? '--'} ~{' '}
                          {m.deduct_5d_max?.toFixed(2) ?? '--'}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. OBV 與相對強度 RS 四象限 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              OBV 與相對強度（RS）濾網
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">訊號打架時，價格結構優先級永遠高於量能與 RS。</p>
          </div>
          {!stock?.has_data ? (
            <div className="p-6 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-400">
              資料不足，暫不判定 OBV 與相對強度。
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="flex justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500">OBV 相對 OBV20 狀態</span>
                <span className="font-semibold">{stock.obv_status ?? '資料不足'}</span>
              </div>
              <div className="flex justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500">
                  個股對大盤 RS（{stock.market === 'TPEX' ? '對櫃買指數' : '對加權指數'}）
                </span>
                <span className="font-semibold">
                  {stock.rs_market_dir === 'up'
                    ? 'RS 比值線向上（強於大盤）'
                    : stock.rs_market_dir === 'down'
                      ? 'RS 比值線向下（弱於大盤）'
                      : stock.rs_market_dir === 'flat'
                        ? 'RS 走平'
                        : '資料不足'}
                </span>
              </div>
              <div className="flex justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500">所屬主族群 RS 趨勢 / 廣度</span>
                <span className="font-semibold">
                  {stock.sectors.length > 0
                    ? `${stock.sectors[0]} · 廣度 ${stock.primary_sector_breadth_pct ?? '無資料'}%`
                    : '未歸屬 15 固定族群'}
                </span>
              </div>
              <div className="flex justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500">3 日 / 10 日對大盤超額報酬</span>
                <span className="font-mono tabular-nums font-semibold">
                  3D {stock.excess_3d !== null && stock.excess_3d !== undefined ? `${stock.excess_3d}%` : '--'} · 10D{' '}
                  {stock.excess_10d !== null && stock.excess_10d !== undefined ? `${stock.excess_10d}%` : '--'}
                </span>
              </div>
            </div>
          )}
        </section>

        {/* 3 日 vs 10 日超額報酬四象限 */}
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              3 日超額報酬（轉折）vs 10 日超額報酬（延續）四象限
            </h3>
            <span className="text-[11px] text-slate-500">紅點為當前查詢股</span>
          </div>
          {quadrantPoints.length === 0 ? (
            <div className="h-56 flex items-center justify-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-400">
              尚無日線超額報酬資料，執行 update_daily.py 後自動繪製四象限。
            </div>
          ) : (
            <svg viewBox="0 0 360 220" className="w-full h-56 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/50 dark:bg-slate-950">
              {/* 軸線 */}
              <line x1="180" y1="12" x2="180" y2="208" stroke="currentColor" className="text-slate-300 dark:text-slate-700" strokeDasharray="3 3" />
              <line x1="12" y1="110" x2="348" y2="110" stroke="currentColor" className="text-slate-300 dark:text-slate-700" strokeDasharray="3 3" />
              {/* 四象限文字 */}
              <text x="270" y="24" textAnchor="middle" className="fill-emerald-600 dark:fill-emerald-400 text-[10px] font-semibold">
                持續領先 (+10D / +3D)
              </text>
              <text x="90" y="24" textAnchor="middle" className="fill-amber-600 dark:fill-amber-400 text-[10px]">
                短線急彈 (-10D / +3D)
              </text>
              <text x="270" y="202" textAnchor="middle" className="fill-slate-500 text-[10px]">
                原本領先休息 (+10D / -3D)
              </text>
              <text x="90" y="202" textAnchor="middle" className="fill-red-600 dark:fill-red-400 text-[10px]">
                持續落後避開 (-10D / -3D)
              </text>
              {quadrantPoints.map((pt) => {
                const cx = Math.max(18, Math.min(342, 180 + pt.x10 * 6));
                const cy = Math.max(18, Math.min(202, 110 - pt.y3 * 8));
                return (
                  <g key={pt.code}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={pt.selected ? 5.5 : 3}
                      className={pt.selected ? 'fill-red-600' : 'fill-slate-400/70 dark:fill-slate-500/70'}
                    />
                    {pt.selected && (
                      <text x={cx + 7} y={cy + 3} className="fill-slate-900 dark:fill-slate-100 text-[10px] font-bold">
                        {pt.code}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
        </section>
      </div>

      {/* 4. 每日符合結構候選清單 */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            每日結構候選名單（站上 MA20、未過熱且非處置股）
          </h3>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            共 {candidateSignals.length} 檔達標
          </span>
        </div>
        {candidateSignals.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            目前無符合結構篩選之公開日線候選股（或尚未執行 update_daily.py）。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                  <th className="py-2 px-4 font-medium">代號 / 名稱</th>
                  <th className="py-2 px-3 font-medium text-right">收盤價</th>
                  <th className="py-2 px-3 font-medium">修復階段 / OBV</th>
                  <th className="py-2 px-3 font-medium text-right">建議防守點</th>
                  <th className="py-2 px-3 font-medium text-right">依環境風險最大股數</th>
                  <th className="py-2 px-4 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {candidateSignals.map(({ stock: cs, defStop, maxShares }) => (
                  <tr key={cs.code} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-medium">
                      <button
                        type="button"
                        onClick={() => onSelectCode(cs.code)}
                        className="hover:underline font-semibold"
                      >
                        {cs.code} {cs.name !== cs.code ? cs.name : STATIC_STOCK_NAMES[cs.code] || cs.code}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{cs.close}</td>
                    <td className="py-2.5 px-3">
                      {maMode === 'ma47' ? cs.stage_47 : cs.stage_60} · OBV {cs.obv_status}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{defStop ?? '--'}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {maxShares !== null ? `${maxShares.toLocaleString()} 股` : '請先設淨值'}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenBuyModal(cs.code, defStop)}
                        className="px-2.5 py-1 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded whitespace-nowrap"
                      >
                        確認已買進
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
