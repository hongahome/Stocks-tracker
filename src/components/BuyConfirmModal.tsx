import React, { useState } from 'react';
import { X } from 'lucide-react';
import { DEFAULT_THESIS_ITEMS, REGIME_SPECS, STATIC_STOCK_NAMES } from '../constants/warroomRules';
import { HoldingPosition, HoldingPurpose, MarketDataPayload, MarketRegimeId } from '../types/warroom';

interface BuyConfirmModalProps {
  open: boolean;
  initialCode: string;
  initialLedger?: 'swing_contrarian' | 'momentum';
  initialPurpose?: HoldingPurpose;
  initialStopPrice?: number | null;
  data: MarketDataPayload | null;
  regime: MarketRegimeId;
  accountEquity: number;
  onClose: () => void;
  onConfirm: (holding: HoldingPosition) => void;
}

export const BuyConfirmModal: React.FC<BuyConfirmModalProps> = ({
  open,
  initialCode,
  initialLedger = 'swing_contrarian',
  initialPurpose = 'swing_ma20',
  initialStopPrice = null,
  data,
  regime,
  accountEquity,
  onClose,
  onConfirm,
}) => {
  const stock = data?.stocks[initialCode];
  const defaultName = stock?.name && stock.name !== initialCode ? stock.name : STATIC_STOCK_NAMES[initialCode] || initialCode;
  const defaultSector = stock?.sectors?.[0] || '個人觀察股';
  const defaultPrice = stock?.close ?? 0;

  const [ledger, setLedger] = useState<'swing_contrarian' | 'momentum'>(initialLedger);
  const [purpose, setPurpose] = useState<HoldingPurpose>(
    initialLedger === 'momentum' ? 'momentum_stack' : initialPurpose,
  );
  const [entryPrice, setEntryPrice] = useState<string>(defaultPrice > 0 ? String(defaultPrice) : '');
  const [stopPrice, setStopPrice] = useState<string>(
    initialStopPrice && initialStopPrice > 0 ? String(initialStopPrice) : '',
  );
  const [buffer, setBuffer] = useState<string>('0');
  const [shares, setShares] = useState<string>('1000');
  const [timeStopDays, setTimeStopDays] = useState<string>(initialLedger === 'momentum' ? '3' : '5');
  const [consolidationLow, setConsolidationLow] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  if (!open) return null;

  const regimeSpec = REGIME_SPECS[regime];
  const p = Number(entryPrice);
  const s = Number(stopPrice);
  const b = Number(buffer) || 0;
  const q = Number(shares);

  const riskBudget = accountEquity > 0 ? Math.round((accountEquity * regimeSpec.singleRiskPct) / 100) : 0;
  const perShareRisk = p > 0 && s > 0 ? Math.max(0, p - s + b) : 0;
  const suggestedMaxShares = riskBudget > 0 && perShareRisk > 0 ? Math.floor(riskBudget / perShareRisk) : null;
  const plannedRiskNtd = perShareRisk > 0 && q > 0 ? Math.round(perShareRisk * q) : 0;
  const overRisk = riskBudget > 0 && plannedRiskNtd > riskBudget;

  const handleLedgerChange = (next: 'swing_contrarian' | 'momentum') => {
    setLedger(next);
    if (next === 'momentum') {
      setPurpose('momentum_stack');
      setTimeStopDays('3');
    } else {
      setPurpose('swing_ma20');
      setTimeStopDays('5');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!p || p <= 0 || !q || q <= 0 || !s || s <= 0) {
      setErrorMsg('請填寫有效的成交價、股數與失效價（皆須大於 0）。');
      return;
    }
    if (s >= p) {
      setErrorMsg('做多失效價應低於進場成交價，請檢查設定。');
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const newHolding: HoldingPosition = {
      id: `hold_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      code: initialCode,
      name: defaultName,
      ledger,
      purpose,
      sector: defaultSector,
      entryDate: today,
      entryPrice: p,
      shares: Math.round(q),
      stopPrice: s,
      bufferPerShare: b,
      timeStopDays: Number(timeStopDays) || 5,
      consolidationLow: purpose === 'momentum_stack' && consolidationLow ? Number(consolidationLow) : null,
      thesisItems: purpose === 'contrarian_fundamental' ? DEFAULT_THESIS_ITEMS() : undefined,
      note: note.trim(),
    };
    onConfirm(newHolding);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              確認已買進並轉入自動巡檢 — {initialCode} {defaultName}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              所屬族群：{defaultSector} · 當前環境：{regimeSpec.label}（單筆上限 {regimeSpec.singleRiskPct}%）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg"
            aria-label="關閉視窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">帳本分流（嚴格分帳）</label>
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => handleLedgerChange('swing_contrarian')}
                className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  ledger === 'swing_contrarian'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                波段 / 逆勢倉
              </button>
              <button
                type="button"
                onClick={() => handleLedgerChange('momentum')}
                className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  ledger === 'momentum'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                飆股倉（獨立巡檢）
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">鎖定用途與出場線</label>
            <select
              value={purpose}
              onChange={(e) => setPurpose(e.target.value as HoldingPurpose)}
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {ledger === 'swing_contrarian' ? (
                <>
                  <option value="tactical_ma5_ma10">機動倉（守 MA5 / MA10）</option>
                  <option value="swing_ma20">波段 / 修復倉（守 MA20）</option>
                  <option value="trend_ma60_ma47">趨勢倉（守 MA60 / MA47）</option>
                  <option value="contrarian_fundamental">基本面逆勢倉（附 5 項假設追蹤）</option>
                </>
              ) : (
                <>
                  <option value="momentum_rocket">火箭型（破前日收盤 / 爆量收黑減碼或全出）</option>
                  <option value="momentum_stack">堆疊型（破 MA5 減 70% / 破 MA10 或整理低點全出）</option>
                </>
              )}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">實際成交價 (P)</label>
              <input
                type="number"
                step="0.05"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                placeholder="輸入成交均價"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">鎖定失效價 (S)</label>
              <input
                type="number"
                step="0.05"
                value={stopPrice}
                onChange={(e) => setStopPrice(e.target.value)}
                placeholder="跌破即停損"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">股數 (1張=1000)</label>
              <input
                type="number"
                step="1"
                value={shares}
                onChange={(e) => setShares(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">滑價/手續預留 B</label>
              <input
                type="number"
                step="0.05"
                value={buffer}
                onChange={(e) => setBuffer(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">時間停損 (日)</label>
              <input
                type="number"
                step="1"
                value={timeStopDays}
                onChange={(e) => setTimeStopDays(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
          </div>

          {purpose === 'momentum_stack' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                前波整理區低點（選填，跌破即全出）
              </label>
              <input
                type="number"
                step="0.05"
                value={consolidationLow}
                onChange={(e) => setConsolidationLow(e.target.value)}
                placeholder="例如 85.5"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
          )}

          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">依當前環境計算單筆風險預算 R：</span>
              <span className="font-mono tabular-nums font-medium">
                {accountEquity > 0 ? `NT$ ${riskBudget.toLocaleString()}` : '尚未設定帳戶淨值'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">依失效價建議最大股數 Q：</span>
              <span className="font-mono tabular-nums font-medium">
                {suggestedMaxShares !== null ? `${suggestedMaxShares.toLocaleString()} 股` : '待輸入價位與淨值'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">此筆預計承受虧損：</span>
              <span className={`font-mono tabular-nums font-semibold ${overRisk ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}`}>
                NT$ {plannedRiskNtd.toLocaleString()} {overRisk ? '（超標警示：超過單筆預算）' : ''}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">進場備註（鎖定最初理由）</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：站上 MA20 量縮回測守住"
              className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
          </div>

          {errorMsg && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{errorMsg}</p>}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300"
            >
              取消
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:opacity-90"
            >
              確認轉入持股巡檢
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
