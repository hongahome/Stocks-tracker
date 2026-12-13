import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Pencil, Plus, Thermometer, Trash2, X } from 'lucide-react';
import { FIXED_SECTORS_META } from '../../constants/warroomRules';
import { MarketTemperatureEntry } from '../../types/warroom';
import { evaluateMarketTemperature, getTodayTaipeiIso } from '../../utils/disciplineCalc';

export interface TemperatureFeedback {
  type: 'success' | 'error' | 'warning';
  text: string;
}

interface MarketTemperaturePanelProps {
  entries: MarketTemperatureEntry[];
  defaultDate: string;
  isSignedIn: boolean;
  currentUid: string | null;
  currentEmail: string | null;
  cloudQuotaFallback: boolean;
  saving: boolean;
  feedback: TemperatureFeedback | null;
  onSignInGoogle: () => void;
  onSaveEntry: (entry: MarketTemperatureEntry) => Promise<boolean>;
  onDeleteEntry: (date: string) => Promise<void>;
  onClose: () => void;
}

const SECTOR_PRESETS = FIXED_SECTORS_META.map((s) => s.name);
const ADMIN_EMAIL = 'hongahome@gmail.com';

function splitCustomSectors(raw: string): string[] {
  return raw
    .split(/[/、,，\n]+/)
    .map((s) => s.trim().slice(0, 40))
    .filter((s) => s.length > 0);
}

function mergeUpTo3(existing: string[], incoming: string[]): string[] {
  const out = [...existing];
  for (const item of incoming) {
    if (out.length >= 3) break;
    if (!out.includes(item)) out.push(item);
  }
  return out.slice(0, 3);
}

export const MarketTemperaturePanel: React.FC<MarketTemperaturePanelProps> = ({
  entries,
  defaultDate,
  isSignedIn,
  currentUid,
  currentEmail,
  cloudQuotaFallback,
  saving,
  feedback,
  onSignInGoogle,
  onSaveEntry,
  onDeleteEntry,
  onClose,
}) => {
  const canWrite = isSignedIn || cloudQuotaFallback;
  const fallbackDate = defaultDate || getTodayTaipeiIso();

  const [date, setDate] = useState<string>(fallbackDate);
  const [twTempStr, setTwTempStr] = useState<string>('');
  const [usTempStr, setUsTempStr] = useState<string>('');
  const [drawdownStr, setDrawdownStr] = useState<string>('');
  const [leadingSectors, setLeadingSectors] = useState<string[]>([]);
  const [laggingSectors, setLaggingSectors] = useState<string[]>([]);
  const [customLeading, setCustomLeading] = useState<string>('');
  const [customLagging, setCustomLagging] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [formError, setFormError] = useState<string>('');

  const isEditingExisting = useMemo(
    () => entries.some((item) => item.date === date),
    [entries, date],
  );

  const liveZonePreview = useMemo(() => {
    const parsed = Number(twTempStr);
    if (twTempStr.trim() === '' || !Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      return null;
    }
    return evaluateMarketTemperature({
      id: date,
      date,
      twTemp: parsed,
      usTemp: null,
      drawdown60dPct: null,
      leadingSectors: [],
      laggingSectors: [],
      note: '',
    });
  }, [twTempStr, date]);

  const toggleSector = (sector: string, target: 'leading' | 'lagging') => {
    const clean = sector.trim().slice(0, 40);
    if (!clean) return;
    if (target === 'leading') {
      if (leadingSectors.includes(clean)) {
        setLeadingSectors((prev) => prev.filter((s) => s !== clean));
      } else if (leadingSectors.length < 3) {
        setLeadingSectors((prev) => [...prev, clean]);
        setLaggingSectors((prev) => prev.filter((s) => s !== clean));
      }
    } else {
      if (laggingSectors.includes(clean)) {
        setLaggingSectors((prev) => prev.filter((s) => s !== clean));
      } else if (laggingSectors.length < 3) {
        setLaggingSectors((prev) => [...prev, clean]);
        setLeadingSectors((prev) => prev.filter((s) => s !== clean));
      }
    }
  };

  const handleAddCustomSector = (target: 'leading' | 'lagging') => {
    const raw = target === 'leading' ? customLeading : customLagging;
    const parts = splitCustomSectors(raw);
    if (parts.length === 0) return;

    if (target === 'leading') {
      const nextLead = mergeUpTo3(leadingSectors, parts);
      setLeadingSectors(nextLead);
      setLaggingSectors((prev) => prev.filter((s) => !nextLead.includes(s)));
      setCustomLeading('');
    } else {
      const nextLag = mergeUpTo3(laggingSectors, parts);
      setLaggingSectors(nextLag);
      setLeadingSectors((prev) => prev.filter((s) => !nextLag.includes(s)));
      setCustomLagging('');
    }
  };

  const handleLoadForEdit = (item: MarketTemperatureEntry) => {
    setDate(item.date);
    setTwTempStr(String(item.twTemp));
    setUsTempStr(item.usTemp !== null ? String(item.usTemp) : '');
    setDrawdownStr(item.drawdown60dPct !== null ? String(item.drawdown60dPct) : '');
    setLeadingSectors(item.leadingSectors.slice(0, 3));
    setLaggingSectors(item.laggingSectors.slice(0, 3));
    setCustomLeading('');
    setCustomLagging('');
    setNote(item.note || '');
    setFormError('');
  };

  const handleResetForm = () => {
    setDate(fallbackDate);
    setTwTempStr('');
    setUsTempStr('');
    setDrawdownStr('');
    setLeadingSectors([]);
    setLaggingSectors([]);
    setCustomLeading('');
    setCustomLagging('');
    setNote('');
    setFormError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanDate = date.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      setFormError('請選擇正確的日期（格式 YYYY-MM-DD）。');
      return;
    }

    const twNum = Number(twTempStr.trim());
    if (twTempStr.trim() === '' || !Number.isFinite(twNum) || twNum < 0 || twNum > 100) {
      setFormError('台股溫度為必填，且須為 0 到 100 之間的數字。');
      return;
    }

    let usNum: number | null = null;
    if (usTempStr.trim() !== '') {
      const parsed = Number(usTempStr.trim());
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        setFormError('美股溫度若填寫，須為 0 到 100 之間的數字（無資料請留空）。');
        return;
      }
      usNum = Number(parsed.toFixed(2));
    }

    let ddNum: number | null = null;
    if (drawdownStr.trim() !== '') {
      const cleanedDd = drawdownStr.trim().replace(/%$/, '');
      const parsed = Number(cleanedDd);
      if (!Number.isFinite(parsed) || parsed < -100 || parsed > 100) {
        setFormError('60日高點回撤% 須介於 -100 到 100 之間（例如 -26.11，無資料請留空）。');
        return;
      }
      ddNum = Number(parsed.toFixed(2));
    }

    // 若使用者在自訂族群欄位打字後忘了點「加入」，送出時自動納入（支援 /、頓號、逗號分隔）
    const finalLeading = mergeUpTo3(leadingSectors, splitCustomSectors(customLeading));
    const finalLagging = mergeUpTo3(
      laggingSectors.filter((s) => !finalLeading.includes(s)),
      splitCustomSectors(customLagging).filter((s) => !finalLeading.includes(s)),
    );

    const ok = await onSaveEntry({
      id: cleanDate,
      date: cleanDate,
      twTemp: Number(twNum.toFixed(2)),
      usTemp: usNum,
      drawdown60dPct: ddNum,
      leadingSectors: finalLeading,
      laggingSectors: finalLagging,
      note: note.trim().slice(0, 300),
      authorUid: currentUid ?? undefined,
    });

    if (ok) {
      handleResetForm();
    }
  };

  const canModifyEntry = (item: MarketTemperatureEntry): boolean => {
    if (!canWrite) return false;
    if (cloudQuotaFallback) return true;
    if (currentEmail === ADMIN_EMAIL) return true;
    return Boolean(currentUid && item.authorUid === currentUid);
  };

  const zoneTextClass = (twTemp: number): string => {
    if (twTemp < 20) return 'text-sky-700 dark:text-sky-400 font-bold';
    if (twTemp < 40) return 'text-slate-700 dark:text-slate-300 font-semibold';
    if (twTemp <= 60) return 'text-slate-900 dark:text-slate-100 font-semibold';
    return 'text-amber-700 dark:text-amber-400 font-bold';
  };

  return (
    <section
      aria-label="MSBK 市場溫度輸入與歷史紀錄"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2.5">
          <Thermometer className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0" />
          <div>
            <h2 className="text-sm font-display font-bold text-slate-900 dark:text-slate-100">
              市場溫度計（老大 MSBK 盤後人工輸入）
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              &lt;20 極冷保守（燈號自動降一級）· 20–40 偏冷 · 40–60 中性 · &gt;60 偏熱提醒獲利了結
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg border border-slate-200 dark:border-slate-700"
        >
          <X className="w-3.5 h-3.5" />
          收合
        </button>
      </div>

      {/* 輸入表單區（登入後可填寫並寫入 Firebase；關閉瀏覽器原生驗證，統一顯示中文驗證與錯誤訊息） */}
      {canWrite ? (
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">日期 *</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                台股溫度 (0–100) *
                {liveZonePreview && (
                  <span className={`ml-1.5 ${zoneTextClass(liveZonePreview.entry!.twTemp)}`}>
                    {liveZonePreview.shortLabel}
                  </span>
                )}
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="any"
                value={twTempStr}
                onChange={(e) => setTwTempStr(e.target.value)}
                placeholder="例如 12 或 32.5"
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                美股溫度 (0–100，選填)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="any"
                value={usTempStr}
                onChange={(e) => setUsTempStr(e.target.value)}
                placeholder="無數據留空"
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                60日高點回撤 %（選填，支援小數點兩位）
              </label>
              <input
                type="number"
                min={-100}
                max={100}
                step="any"
                value={drawdownStr}
                onChange={(e) => setDrawdownStr(e.target.value)}
                placeholder="例如 -26.11"
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* 領先族群前3 & 落後族群前3 */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 領先族群前 3 */}
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  領先族群前 3（已選 {leadingSectors.length}/3）
                </span>
                {leadingSectors.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLeadingSectors([])}
                    className="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    清空
                  </button>
                )}
              </div>

              {leadingSectors.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {leadingSectors.map((sec, idx) => (
                    <span
                      key={sec}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-300"
                    >
                      {idx + 1}. {sec}
                      <button
                        type="button"
                        onClick={() => toggleSector(sec, 'leading')}
                        aria-label={`移除領先族群 ${sec}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-1">
                {SECTOR_PRESETS.map((sec) => {
                  const selected = leadingSectors.includes(sec);
                  const disabled = !selected && leadingSectors.length >= 3;
                  return (
                    <button
                      key={`lead_${sec}`}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleSector(sec, 'leading')}
                      className={`px-2 py-1 text-[11px] rounded border transition-colors ${
                        selected
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35'
                      }`}
                    >
                      {sec}
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-1.5">
                <input
                  type="text"
                  maxLength={120}
                  value={customLeading}
                  onChange={(e) => setCustomLeading(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomSector('leading');
                    }
                  }}
                  placeholder="輸入其他族群（可用 / 或逗號一次填 3 個）..."
                  disabled={leadingSectors.length >= 3}
                  className="flex-1 px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={leadingSectors.length >= 3 || !customLeading.trim()}
                  onClick={() => handleAddCustomSector('leading')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Plus className="w-3 h-3" />
                  加入
                </button>
              </div>
            </div>

            {/* 落後族群前 3 */}
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-amber-700 dark:text-amber-400">
                  落後族群前 3（已選 {laggingSectors.length}/3・選股降優先）
                </span>
                {laggingSectors.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLaggingSectors([])}
                    className="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    清空
                  </button>
                )}
              </div>

              {laggingSectors.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {laggingSectors.map((sec, idx) => (
                    <span
                      key={sec}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-800 dark:text-amber-300"
                    >
                      {idx + 1}. {sec}
                      <button
                        type="button"
                        onClick={() => toggleSector(sec, 'lagging')}
                        aria-label={`移除落後族群 ${sec}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-1">
                {SECTOR_PRESETS.map((sec) => {
                  const selected = laggingSectors.includes(sec);
                  const disabled = !selected && laggingSectors.length >= 3;
                  return (
                    <button
                      key={`lag_${sec}`}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleSector(sec, 'lagging')}
                      className={`px-2 py-1 text-[11px] rounded border transition-colors ${
                        selected
                          ? 'border-amber-600 bg-amber-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35'
                      }`}
                    >
                      {sec}
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-1.5">
                <input
                  type="text"
                  maxLength={120}
                  value={customLagging}
                  onChange={(e) => setCustomLagging(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomSector('lagging');
                    }
                  }}
                  placeholder="輸入其他族群（可用 / 或逗號一次填 3 個）..."
                  disabled={laggingSectors.length >= 3}
                  className="flex-1 px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={laggingSectors.length >= 3 || !customLagging.trim()}
                  onClick={() => handleAddCustomSector('lagging')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Plus className="w-3 h-3" />
                  加入
                </button>
              </div>
            </div>
          </div>

          {/* 備註與送出 */}
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                備註（選填，限 300 字）
              </label>
              <input
                type="text"
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="例如：電子權值續弱、傳產避險資金輪動..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetForm}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                重設
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                {saving
                  ? '儲存中...'
                  : isEditingExisting
                    ? `更新 ${date} 紀錄`
                    : '儲存溫度紀錄'}
              </button>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-700 dark:text-red-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {feedback && (
            <div
              role={feedback.type === 'error' ? 'alert' : 'status'}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-lg border text-xs font-medium ${
                feedback.type === 'success'
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : feedback.type === 'warning'
                    ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
                    : 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </form>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
            <span className="text-slate-600 dark:text-slate-300">
              未登入僅提供公開歷史溫度檢視；登入 Google 帳號後即可輸入每日 MSBK 市場溫度並同步至 Firebase。
            </span>
            <button
              type="button"
              onClick={onSignInGoogle}
              className="px-3 py-1.5 font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap"
            >
              Google 登入填寫
            </button>
          </div>
          {feedback && feedback.type === 'error' && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-700 dark:text-red-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      )}

      {/* 歷史紀錄列表 */}
      <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            歷史溫度紀錄（共 {entries.length} 筆）
          </h3>
          {entries.length > 0 && (
            <span className="text-[11px] font-mono text-slate-400">
              最新：{entries[0].date}
            </span>
          )}
        </div>

        {entries.length === 0 ? (
          <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
            尚無溫度紀錄（未輸入前不顯示假數據）。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-y border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3 font-medium whitespace-nowrap">日期</th>
                  <th className="py-2 px-2 font-medium whitespace-nowrap">台股溫度</th>
                  <th className="py-2 px-2 font-medium whitespace-nowrap">美股溫度</th>
                  <th className="py-2 px-2 font-medium whitespace-nowrap">60日回撤</th>
                  <th className="py-2 px-2 font-medium">領先族群前3</th>
                  <th className="py-2 px-2 font-medium">落後族群前3</th>
                  <th className="py-2 px-2 font-medium">備註</th>
                  {canWrite && <th className="py-2 pl-2 font-medium text-right">操作</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {entries.map((item) => {
                  const evalInfo = evaluateMarketTemperature(item);
                  const editable = canModifyEntry(item);
                  return (
                    <tr key={item.date} className="align-top">
                      <td className="py-2.5 pr-3 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {item.date}
                      </td>
                      <td className="py-2.5 px-2 font-mono tabular-nums whitespace-nowrap">
                        <span className={zoneTextClass(item.twTemp)}>{item.twTemp.toFixed(1)}</span>
                        <span className="ml-1.5 font-sans text-[11px] text-slate-500">
                          {evalInfo.shortLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {item.usTemp !== null ? item.usTemp.toFixed(1) : '—'}
                      </td>
                      <td className="py-2.5 px-2 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {item.drawdown60dPct !== null ? `${item.drawdown60dPct}%` : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-emerald-700 dark:text-emerald-400">
                        {item.leadingSectors.length > 0 ? item.leadingSectors.join('、') : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-amber-700 dark:text-amber-400">
                        {item.laggingSectors.length > 0 ? item.laggingSectors.join('、') : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-slate-600 dark:text-slate-400 max-w-[220px]">
                        {item.note || '—'}
                      </td>
                      {canWrite && (
                        <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                          {editable ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleLoadForEdit(item)}
                                title="編輯此筆"
                                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void onDeleteEntry(item.date)}
                                title="刪除此筆"
                                className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">唯讀</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
