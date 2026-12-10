import React, { useMemo, useState } from 'react';
import { Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { REGIME_SPECS } from '../constants/warroomRules';
import {
  ExitReason,
  MarketRegimeId,
  StrategyType,
  TradeJournalEntry,
} from '../types/warroom';
import { computeJournalAnalytics } from '../utils/calculations';

interface JournalAndStatsTabProps {
  journal: TradeJournalEntry[];
  onJournalChange: (next: TradeJournalEntry[]) => void;
  accountEquity: number;
  regime: MarketRegimeId;
  prefillEntry?: Partial<TradeJournalEntry> | null;
  onClearPrefill?: () => void;
}

export const JournalAndStatsTab: React.FC<JournalAndStatsTabProps> = ({
  journal,
  onJournalChange,
  accountEquity,
  regime,
  prefillEntry,
  onClearPrefill,
}) => {
  const [form, setForm] = useState({
    date: prefillEntry?.date || new Date().toISOString().slice(0, 10),
    code: prefillEntry?.code || '',
    name: prefillEntry?.name || '',
    regime: (prefillEntry?.regime || regime) as MarketRegimeId,
    strategy: (prefillEntry?.strategy || 'swing') as StrategyType,
    positionZone: prefillEntry?.positionZone || '',
    originalScript: prefillEntry?.originalScript || '',
    entryReason: prefillEntry?.entryReason || '',
    invalidationCondition: prefillEntry?.invalidationCondition || '',
    strictStopExecuted: true,
    exitReason: '價格達標' as ExitReason,
    executionScore: '85',
    processGoodQuestion: true,
    realizedR: prefillEntry?.realizedR !== undefined ? String(prefillEntry.realizedR) : '',
    realizedPnlNtd: prefillEntry?.realizedPnlNtd !== undefined && prefillEntry?.realizedPnlNtd !== null ? String(prefillEntry.realizedPnlNtd) : '',
    isFalseBreakout: false,
    notes: prefillEntry?.notes || '',
  });

  const analytics = useMemo(
    () => computeJournalAnalytics(journal, accountEquity),
    [journal, accountEquity],
  );

  // 依市場環境與策略類型分組統計
  const groupedStats = useMemo(() => {
    const byStrategy = (['swing', 'contrarian', 'momentum'] as StrategyType[]).map((st) => {
      const sub = journal.filter((j) => j.strategy === st);
      return {
        key: st,
        label: st === 'swing' ? '波段交易' : st === 'contrarian' ? '基本面逆勢' : '飆股戰法',
        stats: computeJournalAnalytics(sub, accountEquity),
      };
    });
    const byRegime = (['panic', 'stabilize', 'repair', 'trend'] as MarketRegimeId[]).map((rg) => {
      const sub = journal.filter((j) => j.regime === rg);
      return {
        key: rg,
        label: REGIME_SPECS[rg].label,
        stats: computeJournalAnalytics(sub, accountEquity),
      };
    });
    return { byStrategy, byRegime };
  }, [journal, accountEquity]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.code.trim() || form.realizedR === '') return;

    const entry: TradeJournalEntry = {
      id: `jr_${Date.now()}`,
      date: form.date,
      code: form.code.trim().toUpperCase(),
      name: form.name.trim() || form.code.trim().toUpperCase(),
      regime: form.regime,
      strategy: form.strategy,
      positionZone: form.positionZone.trim(),
      originalScript: form.originalScript.trim(),
      entryReason: form.entryReason.trim(),
      invalidationCondition: form.invalidationCondition.trim(),
      strictStopExecuted: form.strictStopExecuted,
      exitReason: form.exitReason,
      executionScore: Math.min(100, Math.max(0, Number(form.executionScore) || 0)),
      processGoodQuestion: form.processGoodQuestion,
      realizedR: Number(form.realizedR),
      realizedPnlNtd: form.realizedPnlNtd !== '' ? Number(form.realizedPnlNtd) : null,
      isFalseBreakout: form.isFalseBreakout,
      notes: form.notes.trim(),
    };

    onJournalChange([entry, ...journal]);
    setForm({
      ...form,
      code: '',
      name: '',
      positionZone: '',
      originalScript: '',
      entryReason: '',
      invalidationCondition: '',
      realizedR: '',
      realizedPnlNtd: '',
      isFalseBreakout: false,
      notes: '',
    });
    if (onClearPrefill) onClearPrefill();
  };

  return (
    <div className="space-y-6">
      {/* 內建暫停規則警報 */}
      {analytics.pauseTriggered && (
        <div className="p-4 rounded-xl border border-red-400 dark:border-red-700 bg-red-50 dark:bg-red-950/50 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="text-sm text-red-700 dark:text-red-300 space-y-1">
            <div className="font-bold">強制暫停開新倉／撤除槓桿並復盤</div>
            {analytics.pauseReasons.map((r, i) => (
              <div key={i} className="text-xs">· {r}</div>
            ))}
          </div>
        </div>
      )}

      {/* 1. 績效統計儀表板 (零幻想：無紀錄顯示尚無交易紀錄) */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              交易復盤與期望值儀表板
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              淨期望值 E = p×W - (1-p)×L - C（預設摩擦成本 C = 0.05R）；僅依真實成交紀錄計算。
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
            有效樣本進度：{analytics.totalCount} 筆（階段目標 30 / 50 / 100 筆）
          </div>
        </div>

        {analytics.totalCount === 0 ? (
          <div className="p-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-500">
            尚無交易紀錄（零幻想原則：不展示任何模擬勝率或假績效統計，請先於下方登錄真實已平倉紀錄）。
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">總交易筆數</div>
                <div className="text-xl font-mono tabular-nums font-bold mt-1">{analytics.totalCount}</div>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">勝率 (p)</div>
                <div className="text-xl font-mono tabular-nums font-bold mt-1">{analytics.winRatePct}%</div>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">平均獲利 W</div>
                <div className="text-xl font-mono tabular-nums font-bold mt-1 text-red-600 dark:text-red-400">
                  +{analytics.avgWinR}R
                </div>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">平均虧損 L</div>
                <div className="text-xl font-mono tabular-nums font-bold mt-1 text-emerald-600 dark:text-emerald-400">
                  -{analytics.avgLossR}R
                </div>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">淨期望值 E</div>
                <div
                  className={`text-xl font-mono tabular-nums font-bold mt-1 ${
                    analytics.netExpectancyR > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {analytics.netExpectancyR > 0 ? '+' : ''}
                  {analytics.netExpectancyR}R
                </div>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">最大回撤</div>
                <div className="text-xl font-mono tabular-nums font-bold mt-1">{analytics.maxDrawdownPct}%</div>
              </div>
            </div>

            {/* 分組統計：策略類型 & 市場環境 */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 font-semibold">依策略類型分組</div>
                <table className="w-full text-right">
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {groupedStats.byStrategy.map((g) => (
                      <tr key={g.key}>
                        <td className="py-2 px-3 text-left font-sans">{g.label}</td>
                        <td className="py-2 px-3">{g.stats.totalCount} 筆</td>
                        <td className="py-2 px-3">勝率 {g.stats.totalCount > 0 ? `${g.stats.winRatePct}%` : '--'}</td>
                        <td className="py-2 px-3">期望 {g.stats.totalCount > 0 ? `${g.stats.netExpectancyR}R` : '--'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 font-semibold">依市場環境分組</div>
                <table className="w-full text-right">
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {groupedStats.byRegime.map((g) => (
                      <tr key={g.key}>
                        <td className="py-2 px-3 text-left font-sans">{g.label}</td>
                        <td className="py-2 px-3">{g.stats.totalCount} 筆</td>
                        <td className="py-2 px-3">勝率 {g.stats.totalCount > 0 ? `${g.stats.winRatePct}%` : '--'}</td>
                        <td className="py-2 px-3">期望 {g.stats.totalCount > 0 ? `${g.stats.netExpectancyR}R` : '--'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </section>

      {/* 2. 登錄新交易日誌 */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">登錄交易復盤日誌</h3>
        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">平倉日期</label>
            <input
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className="w-full px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">股票代號</label>
            <input
              type="text"
              required
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              placeholder="例如 2330"
              className="w-full px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">當時市場環境</label>
            <select
              value={form.regime}
              onChange={(e) => setForm({ ...form, regime: e.target.value as MarketRegimeId })}
              className="w-full px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            >
              {(['panic', 'stabilize', 'repair', 'trend'] as MarketRegimeId[]).map((r) => (
                <option key={r} value={r}>
                  {REGIME_SPECS[r].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">策略類型</label>
            <select
              value={form.strategy}
              onChange={(e) => setForm({ ...form, strategy: e.target.value as StrategyType })}
              className="w-full px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            >
              <option value="swing">波段交易</option>
              <option value="contrarian">基本面逆勢</option>
              <option value="momentum">飆股戰法</option>
            </select>
          </div>

          <input
            type="text"
            placeholder="交易位置（如：MA20 回測）"
            value={form.positionZone}
            onChange={(e) => setForm({ ...form, positionZone: e.target.value })}
            className="px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
          />
          <input
            type="text"
            placeholder="原本盤前劇本"
            value={form.originalScript}
            onChange={(e) => setForm({ ...form, originalScript: e.target.value })}
            className="px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
          />
          <input
            type="text"
            placeholder="進場理由"
            value={form.entryReason}
            onChange={(e) => setForm({ ...form, entryReason: e.target.value })}
            className="px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
          />
          <input
            type="text"
            placeholder="設定之失效條件"
            value={form.invalidationCondition}
            onChange={(e) => setForm({ ...form, invalidationCondition: e.target.value })}
            className="px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
          />

          <div>
            <label className="block text-slate-500 mb-1">出場原因</label>
            <select
              value={form.exitReason}
              onChange={(e) => setForm({ ...form, exitReason: e.target.value as ExitReason })}
              className="w-full px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            >
              <option value="價格達標">價格達標</option>
              <option value="結構破壞">結構破壞</option>
              <option value="訊號消失">訊號消失</option>
              <option value="假設落空">假設落空</option>
              <option value="情緒離場">情緒離場</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">實現 R 倍數（如 +2.5 或 -1.0）</label>
            <input
              type="number"
              step="0.1"
              required
              value={form.realizedR}
              onChange={(e) => setForm({ ...form, realizedR: e.target.value })}
              className="w-full px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">淨損益金額 NT$（選填）</label>
            <input
              type="number"
              value={form.realizedPnlNtd}
              onChange={(e) => setForm({ ...form, realizedPnlNtd: e.target.value })}
              className="w-full px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">執行紀律評分（0–100）</label>
            <input
              type="number"
              min="0"
              max="100"
              value={form.executionScore}
              onChange={(e) => setForm({ ...form, executionScore: e.target.value })}
              className="w-full px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-5 py-1">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.strictStopExecuted}
                onChange={(e) => setForm({ ...form, strictStopExecuted: e.target.checked })}
                className="accent-slate-900"
              />
              <span>嚴格執行停損（是）</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.processGoodQuestion}
                onChange={(e) => setForm({ ...form, processGoodQuestion: e.target.checked })}
                className="accent-slate-900"
              />
              <span>自問：「看不到損益還會認為是好交易嗎？」（是）</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isFalseBreakout}
                onChange={(e) => setForm({ ...form, isFalseBreakout: e.target.checked })}
                className="accent-red-600"
              />
              <span>屬於假突破虧損（計入連續暫停警報）</span>
            </label>
          </div>

          <div className="sm:col-span-2 lg:col-span-4 flex gap-3">
            <input
              type="text"
              placeholder="復盤檢討備註..."
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="flex-1 px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg font-medium whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> 寫入復盤紀錄
            </button>
          </div>
        </form>
      </section>

      {/* 3. 歷史交易日誌列表 */}
      {journal.length > 0 && (
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">日期 / 標的</th>
                  <th className="py-2.5 px-3 font-medium">環境 / 策略</th>
                  <th className="py-2.5 px-3 font-medium">出場原因 / 停損</th>
                  <th className="py-2.5 px-3 font-medium text-right">實現 R / 執行分</th>
                  <th className="py-2.5 px-3 font-medium">不看損益仍好交易？</th>
                  <th className="py-2.5 px-4 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {journal.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {j.code} {j.name}
                      </div>
                      <div className="text-[11px] text-slate-500">{j.date}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      {REGIME_SPECS[j.regime].label} ·{' '}
                      {j.strategy === 'swing' ? '波段' : j.strategy === 'contrarian' ? '逆勢' : '飆股'}
                    </td>
                    <td className="py-2.5 px-3">
                      {j.exitReason} · {j.strictStopExecuted ? '嚴守停損' : '未守停損'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <span
                        className={
                          j.realizedR > 0
                            ? 'text-red-600 dark:text-red-400 font-semibold'
                            : 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        }
                      >
                        {j.realizedR > 0 ? '+' : ''}
                        {j.realizedR}R
                      </span>
                      {' · '}
                      {j.executionScore}分
                    </td>
                    <td className="py-2.5 px-3">
                      {j.processGoodQuestion ? '是' : '否'}
                      {j.notes ? <div className="text-[11px] text-slate-500 truncate max-w-xs">{j.notes}</div> : null}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onJournalChange(journal.filter((x) => x.id !== j.id))}
                        className="p-1 text-slate-400 hover:text-red-600"
                        aria-label="刪除日誌"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
