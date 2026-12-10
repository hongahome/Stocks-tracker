import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckSquare, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { EIGHT_CHECKLIST_ITEMS, REGIME_SPECS } from '../constants/warroomRules';
import {
  HoldingPosition,
  MaSystemMode,
  MarketDataPayload,
  MarketRegimeId,
  PreMarketScenario,
  ThesisStatus,
} from '../types/warroom';
import { inspectHolding } from '../utils/calculations';

interface PreMarketAndRiskTabProps {
  data: MarketDataPayload | null;
  regime: MarketRegimeId;
  maMode: MaSystemMode;
  accountEquity: number;
  onEquityChange: (eq: number) => void;
  scenarios: PreMarketScenario[];
  onScenariosChange: (next: PreMarketScenario[]) => void;
  holdings: HoldingPosition[];
  onHoldingsChange: (next: HoldingPosition[]) => void;
  onOpenBuyModal: (code: string) => void;
  onTransferToJournal: (holding: HoldingPosition, currentPrice: number | null) => void;
}

export const PreMarketAndRiskTab: React.FC<PreMarketAndRiskTabProps> = ({
  data,
  regime,
  maMode,
  accountEquity,
  onEquityChange,
  scenarios,
  onScenariosChange,
  holdings,
  onHoldingsChange,
  onOpenBuyModal,
  onTransferToJournal,
}) => {
  // 盤前劇本輸入狀態
  const [scForm, setScForm] = useState({
    code: '',
    prevHigh: '',
    prevLow: '',
    openLevel: '',
    gapLevel: '',
    rangeUpper: '',
    rangeLower: '',
    longPlan: '',
    shortPlan: '',
    noTradePlan: '',
  });

  // 8題防呆檢查鎖
  const [checklist, setChecklist] = useState<boolean[]>(Array(8).fill(false));
  const allChecked = checklist.every(Boolean);

  // 以損定倉與分批計算機
  const [calcP, setCalcP] = useState('100');
  const [calcS, setCalcS] = useState('94');
  const [calcB, setCalcB] = useState('0.5');
  const [trancheMode, setTrancheMode] = useState<'334' | 'contrarian_235'>('334');
  const [t1Price, setT1Price] = useState('100');
  const [t2Price, setT2Price] = useState('104');
  const [t3Price, setT3Price] = useState('108');
  const [t2Unlocked, setT2Unlocked] = useState(false);
  const [t3Unlocked, setT3Unlocked] = useState(false);

  // 槓桿與壓力測試計算機
  const [spotMv, setSpotMv] = useState('0');
  const [futuresNotional, setFuturesNotional] = useState('0');
  const [marginLoan, setMarginLoan] = useState('0');
  const [initMarginReq, setInitMarginReq] = useState('0');
  const [availableCash, setAvailableCash] = useState('0');

  // 持股分帳巡檢切換
  const [ledgerTab, setLedgerTab] = useState<'swing_contrarian' | 'momentum'>('swing_contrarian');
  const [manualCode, setManualCode] = useState('');

  const regimeSpec = REGIME_SPECS[regime];
  const todayStr = data?.trade_date || new Date().toISOString().slice(0, 10);

  // 計算以損定倉
  const p = Number(calcP) || 0;
  const s = Number(calcS) || 0;
  const b = Number(calcB) || 0;
  const singleRiskNtd = accountEquity > 0 ? (accountEquity * regimeSpec.singleRiskPct) / 100 : 0;
  const unitRisk = p > s ? p - s + b : 0;
  const maxSharesQ = singleRiskNtd > 0 && unitRisk > 0 ? Math.floor(singleRiskNtd / unitRisk) : 0;

  // 三三四分批計算 (禁攤平：加碼價必須 >= S，且不許低於第一批做虧損攤平)
  const p1 = Number(t1Price) || 0;
  const p2 = Number(t2Price) || 0;
  const p3 = Number(t3Price) || 0;
  const isAveragingDownViolation = p1 > 0 && ((p2 > 0 && p2 < p1) || (p3 > 0 && p3 < p1) || p1 <= s);

  const q1 = p1 > s && unitRisk > 0 ? Math.floor((singleRiskNtd * 0.3) / (p1 - s + b)) : 0;
  const q2 = p2 > s && !isAveragingDownViolation ? Math.floor((singleRiskNtd * 0.3) / (p2 - s + b)) : 0;
  const q3 = p3 > s && !isAveragingDownViolation ? Math.floor((singleRiskNtd * 0.4) / (p3 - s + b)) : 0;
  const combinedTrancheRisk = Math.round(
    q1 * Math.max(0, p1 - s + b) + q2 * Math.max(0, p2 - s + b) + q3 * Math.max(0, p3 - s + b),
  );
  const trancheOverBudget = singleRiskNtd > 0 && combinedTrancheRisk > singleRiskNtd;

  // 槓桿與壓力測試
  const spotN = Number(spotMv) || 0;
  const futN = Number(futuresNotional) || 0;
  const loanN = Number(marginLoan) || 0;
  const initM = Number(initMarginReq) || 0;
  const cashN = Number(availableCash) || 0;

  const nominalExposureRatio =
    accountEquity > 0 ? ((spotN + futN + loanN) / accountEquity).toFixed(2) : null;
  const marginMaintPct = loanN > 0 ? ((spotN / loanN) * 100).toFixed(1) : null;
  const futuresRequiredBuffer = Math.round(initM + futN * 0.15 + initM * 0.5 + futN * 0.002);
  const futuresBufferOk = initM === 0 || cashN >= futuresRequiredBuffer;

  const handleSaveScenario = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scForm.code.trim()) return;
    const item: PreMarketScenario = {
      id: `sc_${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      code: scForm.code.trim().toUpperCase(),
      prevHigh: scForm.prevHigh,
      prevLow: scForm.prevLow,
      openLevel: scForm.openLevel,
      gapLevel: scForm.gapLevel,
      rangeUpper: scForm.rangeUpper,
      rangeLower: scForm.rangeLower,
      longPlan: scForm.longPlan,
      shortPlan: scForm.shortPlan,
      noTradePlan: scForm.noTradePlan,
    };
    onScenariosChange([item, ...scenarios]);
    setScForm({
      code: '',
      prevHigh: '',
      prevLow: '',
      openLevel: '',
      gapLevel: '',
      rangeUpper: '',
      rangeLower: '',
      longPlan: '',
      shortPlan: '',
      noTradePlan: '',
    });
  };

  const filteredHoldings = useMemo(
    () => holdings.filter((h) => h.ledger === ledgerTab),
    [holdings, ledgerTab],
  );

  const updateThesisStatus = (holdingId: string, key: string, status: ThesisStatus) => {
    onHoldingsChange(
      holdings.map((h) =>
        h.id === holdingId && h.thesisItems
          ? {
              ...h,
              thesisItems: h.thesisItems.map((it) => (it.key === key ? { ...it, status } : it)),
            }
          : h,
      ),
    );
  };

  const removeHolding = (id: string) => {
    onHoldingsChange(holdings.filter((h) => h.id !== id));
  };

  return (
    <div className="space-y-6">
      {/* 1. 盤前「如果…那麼…」三劇本卡 & 8 題防呆檢查表 */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            盤前「如果…那麼…」三劇本卡
          </h2>
          <form onSubmit={handleSaveScenario} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <input
                type="text"
                placeholder="標的代號 (如 2330)"
                value={scForm.code}
                onChange={(e) => setScForm({ ...scForm, code: e.target.value })}
                className="px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
              <input
                type="text"
                placeholder="昨高"
                value={scForm.prevHigh}
                onChange={(e) => setScForm({ ...scForm, prevHigh: e.target.value })}
                className="px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
              <input
                type="text"
                placeholder="昨低"
                value={scForm.prevLow}
                onChange={(e) => setScForm({ ...scForm, prevLow: e.target.value })}
                className="px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
              <input
                type="text"
                placeholder="開盤/缺口位置"
                value={scForm.openLevel}
                onChange={(e) => setScForm({ ...scForm, openLevel: e.target.value })}
                className="px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="整理區上緣"
                value={scForm.rangeUpper}
                onChange={(e) => setScForm({ ...scForm, rangeUpper: e.target.value })}
                className="px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
              <input
                type="text"
                placeholder="整理區下緣"
                value={scForm.rangeLower}
                onChange={(e) => setScForm({ ...scForm, rangeLower: e.target.value })}
                className="px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
            <input
              type="text"
              placeholder="【做多劇本】如果帶量站上...那麼..."
              value={scForm.longPlan}
              onChange={(e) => setScForm({ ...scForm, longPlan: e.target.value })}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
            <input
              type="text"
              placeholder="【做空劇本】如果開高跌破...那麼..."
              value={scForm.shortPlan}
              onChange={(e) => setScForm({ ...scForm, shortPlan: e.target.value })}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
            <input
              type="text"
              placeholder="【不交易劇本】如果跳空過大或量縮箱中震盪，今日空手"
              value={scForm.noTradePlan}
              onChange={(e) => setScForm({ ...scForm, noTradePlan: e.target.value })}
              className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> 儲存盤前劇本
            </button>
          </form>

          {scenarios.length > 0 && (
            <div className="space-y-2 max-h-48 overflow-y-auto pt-2 border-t border-slate-200 dark:border-slate-800">
              {scenarios.map((sc) => (
                <div
                  key={sc.id}
                  className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <div className="font-semibold font-mono">
                      {sc.date} · {sc.code}（昨高 {sc.prevHigh || '-'} / 昨低 {sc.prevLow || '-'} / 區間{' '}
                      {sc.rangeLower || '-'}~{sc.rangeUpper || '-'}）
                    </div>
                    {sc.longPlan && <div className="text-red-600 dark:text-red-400">多：{sc.longPlan}</div>}
                    {sc.shortPlan && <div className="text-emerald-600 dark:text-emerald-400">空：{sc.shortPlan}</div>}
                    {sc.noTradePlan && <div className="text-slate-500">觀望：{sc.noTradePlan}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={() => onScenariosChange(scenarios.filter((x) => x.id !== sc.id))}
                    className="p-1 text-slate-400 hover:text-red-600 self-start"
                    aria-label="刪除劇本"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              下單前 8 題防呆檢查表（勾選鎖）
            </h2>
            <button
              type="button"
              onClick={() => setChecklist(Array(8).fill(false))}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 underline"
            >
              全部重置
            </button>
          </div>

          <div className="space-y-2">
            {EIGHT_CHECKLIST_ITEMS.map((label, idx) => (
              <label
                key={idx}
                className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <input
                  type="checkbox"
                  checked={checklist[idx]}
                  onChange={(e) => {
                    const next = [...checklist];
                    next[idx] = e.target.checked;
                    setChecklist(next);
                  }}
                  className="w-4 h-4 accent-slate-900 dark:accent-slate-100"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div
            className={`p-3 rounded-lg border text-xs font-semibold flex items-center gap-2 ${
              allChecked
                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                : 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
            }`}
          >
            {allChecked ? (
              <>
                <CheckSquare className="w-4 h-4 shrink-0" />
                八題檢核已全數通過，允許依以損定倉數量執行委託。
              </>
            ) : (
              <>
                <ShieldAlert className="w-4 h-4 shrink-0" />
                條件未齊全，不建議交易（請逐項確認並勾選）。
              </>
            )}
          </div>
        </section>
      </div>

      {/* 2. 以損定倉、分批計算機與槓桿壓力測試 */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              以損定倉、雙模式分批鎖與槓桿壓力測試
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              公式：R = 淨值 E × 環境單筆上限 {regimeSpec.singleRiskPct}% · Q = floor(R ÷ (P - S + B))
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <label className="text-slate-500">交易總淨值 E (NT$)：</label>
            <input
              type="number"
              value={accountEquity || ''}
              onChange={(e) => onEquityChange(Number(e.target.value) || 0)}
              placeholder="例如 2000000"
              className="w-36 px-3 py-1.5 font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 左側：單筆定倉 + 雙分批模式 */}
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">進場價 P</label>
                <input
                  type="number"
                  step="0.05"
                  value={calcP}
                  onChange={(e) => setCalcP(e.target.value)}
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">失效價 S</label>
                <input
                  type="number"
                  step="0.05"
                  value={calcS}
                  onChange={(e) => setCalcS(e.target.value)}
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">每股預留 B</label>
                <input
                  type="number"
                  step="0.05"
                  value={calcB}
                  onChange={(e) => setCalcB(e.target.value)}
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
                />
              </div>
            </div>

            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs flex flex-wrap justify-between gap-2">
              <span>
                單筆預算 R：<strong className="font-mono tabular-nums">NT$ {Math.round(singleRiskNtd).toLocaleString()}</strong>
              </span>
              <span>
                可買最大股數 Q：<strong className="font-mono tabular-nums">{maxSharesQ.toLocaleString()} 股</strong>
              </span>
            </div>

            <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setTrancheMode('334')}
                className={`flex-1 py-1.5 rounded-md font-medium ${
                  trancheMode === '334' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                三三四風險預算分批 (30%/30%/40%)
              </button>
              <button
                type="button"
                onClick={() => setTrancheMode('contrarian_235')}
                className={`flex-1 py-1.5 rounded-md font-medium ${
                  trancheMode === 'contrarian_235' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                逆勢三階段正向加碼鎖 (20%/30%/50%)
              </button>
            </div>

            {trancheMode === '334' ? (
              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-slate-500">第 1 批價 (30% R)</label>
                    <input
                      type="number"
                      value={t1Price}
                      onChange={(e) => setT1Price(e.target.value)}
                      className="w-full mt-1 px-2 py-1.5 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                    />
                    <div className="font-mono mt-1">可買：{q1.toLocaleString()} 股</div>
                  </div>
                  <div>
                    <label className="text-slate-500">第 2 批價 (30% R)</label>
                    <input
                      type="number"
                      value={t2Price}
                      onChange={(e) => setT2Price(e.target.value)}
                      className="w-full mt-1 px-2 py-1.5 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                    />
                    <div className="font-mono mt-1">可買：{q2.toLocaleString()} 股</div>
                  </div>
                  <div>
                    <label className="text-slate-500">第 3 批價 (40% R)</label>
                    <input
                      type="number"
                      value={t3Price}
                      onChange={(e) => setT3Price(e.target.value)}
                      className="w-full mt-1 px-2 py-1.5 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                    />
                    <div className="font-mono mt-1">可買：{q3.toLocaleString()} 股</div>
                  </div>
                </div>
                {(isAveragingDownViolation || trancheOverBudget) && (
                  <div className="p-2.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 font-semibold">
                    {isAveragingDownViolation
                      ? '鎖死阻擋：加碼價低於第一批或跌破失效價，嚴禁向下攤平！'
                      : `合併總風險 NT$ ${combinedTrancheRisk.toLocaleString()} 超出預算上限，已阻擋！`}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                <div className="p-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800">
                  Stage 1（已解鎖）：20% 止跌試單 → 建議上限 {Math.floor(maxSharesQ * 0.2).toLocaleString()} 股
                </div>
                <label className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <span>
                    <input
                      type="checkbox"
                      checked={t2Unlocked}
                      onChange={(e) => setT2Unlocked(e.target.checked)}
                      className="mr-2 accent-slate-900"
                    />
                    Stage 2（+30%）：已確認站上 20MA 且回測守住
                  </span>
                  <span className="font-mono font-semibold">
                    {t2Unlocked ? `解鎖 +${Math.floor(maxSharesQ * 0.3).toLocaleString()} 股` : '未解鎖'}
                  </span>
                </label>
                <label className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <span>
                    <input
                      type="checkbox"
                      checked={t3Unlocked}
                      onChange={(e) => setT3Unlocked(e.target.checked)}
                      className="mr-2 accent-slate-900"
                    />
                    Stage 3（+50%）：已確認帶量突破整理平台
                  </span>
                  <span className="font-mono font-semibold">
                    {t3Unlocked && t2Unlocked ? `解鎖 +${Math.floor(maxSharesQ * 0.5).toLocaleString()} 股` : '未解鎖'}
                  </span>
                </label>
              </div>
            )}
          </div>

          {/* 右側：槓桿與壓力測試計算機 */}
          <div className="space-y-3 text-xs border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 pt-4 lg:pt-0 lg:pl-6">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              槓桿與壓力測試計算機（融資維持率 &amp; 期貨現金緩衝）
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-slate-500">現股總市值</label>
                <input
                  type="number"
                  value={spotMv}
                  onChange={(e) => setSpotMv(e.target.value)}
                  className="w-full mt-1 px-2 py-1.5 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                />
              </div>
              <div>
                <label className="text-slate-500">期貨名目契約價值</label>
                <input
                  type="number"
                  value={futuresNotional}
                  onChange={(e) => setFuturesNotional(e.target.value)}
                  className="w-full mt-1 px-2 py-1.5 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                />
              </div>
              <div>
                <label className="text-slate-500">融資借款金額</label>
                <input
                  type="number"
                  value={marginLoan}
                  onChange={(e) => setMarginLoan(e.target.value)}
                  className="w-full mt-1 px-2 py-1.5 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                />
              </div>
              <div>
                <label className="text-slate-500">期貨原始保證金</label>
                <input
                  type="number"
                  value={initMarginReq}
                  onChange={(e) => setInitMarginReq(e.target.value)}
                  className="w-full mt-1 px-2 py-1.5 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                />
              </div>
              <div>
                <label className="text-slate-500">期貨帳戶現金餘額</label>
                <input
                  type="number"
                  value={availableCash}
                  onChange={(e) => setAvailableCash(e.target.value)}
                  className="w-full mt-1 px-2 py-1.5 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
                />
              </div>
            </div>

            <div className="space-y-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40">
              <div className="flex justify-between">
                <span className="text-slate-500">總名目曝險倍數 ((現股+期貨+借款)÷淨值)：</span>
                <span className="font-mono tabular-nums font-semibold">
                  {nominalExposureRatio !== null ? `${nominalExposureRatio}x` : '請先設淨值'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">融資整戶維持率（130% 為追繳線）：</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    marginMaintPct && Number(marginMaintPct) < 140 ? 'text-red-600 dark:text-red-400' : ''
                  }`}
                >
                  {marginMaintPct ? `${marginMaintPct}%` : '無融資借款'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">期貨壓力現金緩衝要求 (原保 +15%波動 +50%調高 +費用)：</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    !futuresBufferOk ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  NT$ {futuresRequiredBuffer.toLocaleString()} {!futuresBufferOk ? '（現金緩衝不足）' : '（安全）'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. 持股分帳與盤後自動巡檢 */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              持股分帳與盤後自動巡檢
            </h2>
            <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setLedgerTab('swing_contrarian')}
                className={`px-3 py-1 rounded-md font-medium ${
                  ledgerTab === 'swing_contrarian' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                波段 / 逆勢倉 ({holdings.filter((h) => h.ledger === 'swing_contrarian').length})
              </button>
              <button
                type="button"
                onClick={() => setLedgerTab('momentum')}
                className={`px-3 py-1 rounded-md font-medium ${
                  ledgerTab === 'momentum' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                飆股倉 ({holdings.filter((h) => h.ledger === 'momentum').length})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="輸入代號新增持股"
              className="w-32 px-2.5 py-1.5 text-xs font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
            <button
              type="button"
              onClick={() => {
                if (manualCode.trim()) {
                  onOpenBuyModal(manualCode.trim().toUpperCase());
                  setManualCode('');
                }
              }}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg whitespace-nowrap"
            >
              新增持股
            </button>
          </div>
        </div>

        {filteredHoldings.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            目前「{ledgerTab === 'swing_contrarian' ? '波段 / 逆勢倉' : '飆股倉'}」尚無持股。可於上方手動新增，或於訊號／觀察名單點擊「確認已買進」轉入。
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredHoldings.map((h) => {
              const st = data?.stocks[h.code];
              const insp = inspectHolding(h, st, maMode, todayStr);
              return (
                <div key={h.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {h.code} {h.name}
                        </span>
                        <span className="text-xs text-slate-500">
                          進場日 {h.entryDate}（已持有 {insp.daysHeld}/{h.timeStopDays} 天） · {h.purpose}
                        </span>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 mt-1">
                        成本 {h.entryPrice} × {h.shares.toLocaleString()} 股 · 失效價 {h.stopPrice} · 現價{' '}
                        {insp.currentPrice ?? '無資料'} · 浮動損益{' '}
                        {insp.unrealizedPnlNtd !== null ? `NT$ ${insp.unrealizedPnlNtd.toLocaleString()}` : '無資料'}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs font-semibold px-2.5 py-1 rounded ${
                          insp.alertLevel === 'red'
                            ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                            : insp.alertLevel === 'yellow'
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                              : insp.alertLevel === 'ok'
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        {insp.alertLevel === 'red'
                          ? '紅燈：觸發減碼／出場'
                          : insp.alertLevel === 'yellow'
                            ? '黃燈：注意減碼'
                            : insp.alertLevel === 'ok'
                              ? '巡檢正常'
                              : '無日線報價'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onTransferToJournal(h, insp.currentPrice)}
                        className="px-2.5 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        已平倉寫入復盤
                      </button>
                      <button
                        type="button"
                        onClick={() => removeHolding(h.id)}
                        className="p-1 text-slate-400 hover:text-red-600"
                        aria-label="刪除持股"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {insp.alerts.length > 0 && (
                    <div className="p-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50/60 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 space-y-1">
                      {insp.alerts.map((al, i) => (
                        <div key={i} className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          {al}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* 基本面逆勢倉 5 項投資假設追蹤表 */}
                  {h.thesisItems && h.thesisItems.length > 0 && (
                    <div className="pt-2">
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                        5 項投資假設追蹤表（任一選「落空」即觸發紅燈出場警示）
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                        {h.thesisItems.map((it) => (
                          <div
                            key={it.key}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1.5"
                          >
                            <div className="font-medium text-slate-800 dark:text-slate-200">{it.label}</div>
                            <select
                              value={it.status}
                              onChange={(e) => updateThesisStatus(h.id, it.key, e.target.value as ThesisStatus)}
                              className={`w-full px-2 py-1 rounded border text-xs font-medium ${
                                it.status === 'failed'
                                  ? 'border-red-400 text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40'
                                  : it.status === 'fulfilled'
                                    ? 'border-emerald-400 text-emerald-700 dark:text-emerald-400'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'
                              }`}
                            >
                              <option value="tracking">追蹤中</option>
                              <option value="fulfilled">已兌現</option>
                              <option value="failed">落空 / 過熱</option>
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
