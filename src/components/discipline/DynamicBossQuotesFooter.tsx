import React, { useState } from 'react';
import { MessageSquareQuote, Plus } from 'lucide-react';
import { BossQuote, MarketDataPayload, QuoteSeverity } from '../../types/warroom';
import { TrafficLightEvaluation, getDynamicQuotesForLight } from '../../utils/disciplineCalc';

interface DynamicBossQuotesFooterProps {
  trafficLight: TrafficLightEvaluation;
  consecutiveLosses: number;
  userQuotes: BossQuote[];
  onAddCustomQuote: (quote: BossQuote) => void;
  onEmergencyImportDataJson: (payload: MarketDataPayload) => void;
}

export const DynamicBossQuotesFooter: React.FC<DynamicBossQuotesFooterProps> = ({
  trafficLight,
  consecutiveLosses,
  userQuotes,
  onAddCustomQuote,
  onEmergencyImportDataJson,
}) => {
  const [addingQuote, setAddingQuote] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [quoteInput, setQuoteInput] = useState('');
  const [severityInput, setSeverityInput] = useState<QuoteSeverity>(
    trafficLight.light === 'green' ? 'green' : trafficLight.light === 'yellow' ? 'yellow' : 'red',
  );
  const [importNote, setImportNote] = useState('');

  const quotes = getDynamicQuotesForLight(
    trafficLight.light,
    trafficLight.crashMode,
    consecutiveLosses,
    userQuotes,
  );

  const handleSaveQuote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quoteInput.trim()) return;
    onAddCustomQuote({
      id: `custom_q_${Date.now()}`,
      trigger: 'always_checklist',
      severity: severityInput,
      category: '自訂語錄',
      title: titleInput.trim() || '自訂防呆提醒',
      quote: quoteInput.trim(),
      enabled: true,
      isCustom: true,
    });
    setTitleInput('');
    setQuoteInput('');
    setAddingQuote(false);
  };

  const handleEmergencyFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportNote('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as MarketDataPayload;
      if (!parsed || typeof parsed !== 'object' || !parsed.stocks || !parsed.market) {
        setImportNote('格式不符：請匯入合法的盤後 data.json 檔案。');
        return;
      }
      onEmergencyImportDataJson(parsed);
      setImportNote(`已緊急載入離線數據（交易日 ${parsed.trade_date ?? '未知'}）。`);
    } catch (err) {
      setImportNote(`緊急匯入失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const toneText = {
    red: 'text-red-700 dark:text-red-400',
    yellow: 'text-amber-700 dark:text-amber-400',
    green: 'text-emerald-700 dark:text-emerald-400',
  };

  return (
    <section aria-label="老大防呆語錄" className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquareQuote className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            <h2 className="text-base font-display font-bold text-slate-900 dark:text-slate-100">
              老大防呆語錄（依目前「{trafficLight.label}」動態顯示）
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setAddingQuote((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            新增語錄
          </button>
        </div>

        {addingQuote && (
          <form
            onSubmit={handleSaveQuote}
            className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-2.5 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="語錄標題（例如：紅燈管住手）"
                className="sm:col-span-2 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <select
                value={severityInput}
                onChange={(e) => setSeverityInput(e.target.value as QuoteSeverity)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="red">對應紅燈顯示</option>
                <option value="yellow">對應黃燈顯示</option>
                <option value="green">對應綠燈顯示</option>
              </select>
            </div>
            <textarea
              rows={2}
              value={quoteInput}
              onChange={(e) => setQuoteInput(e.target.value)}
              placeholder="輸入老大原話或防呆紀律..."
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddingQuote(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold"
              >
                儲存並記憶
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {quotes.map((q) => (
            <div
              key={q.id}
              className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5"
            >
              <div className={`text-[11px] font-semibold tracking-wide ${toneText[q.tone]}`}>
                {q.tag}
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{q.title}</div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">「{q.quote}」</p>
            </div>
          ))}
        </div>
      </div>

      {/* 頁尾紀律備註與隱藏緊急匯入入口（取代已移除的盤後 PDF 頁面） */}
      <footer className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1 text-[11px] text-slate-400 dark:text-slate-500">
        <span>個股紀律戰情室 · 僅供個人紀律輔助，不連券商下單、不碰金流</span>
        <div className="flex items-center gap-3">
          {importNote && <span className="text-slate-600 dark:text-slate-300">{importNote}</span>}
          <label className="cursor-pointer hover:text-slate-600 dark:hover:text-slate-300 transition-colors">
            緊急匯入 data.json
            <input
              type="file"
              accept="application/json"
              onChange={handleEmergencyFile}
              className="hidden"
            />
          </label>
        </div>
      </footer>
    </section>
  );
};
