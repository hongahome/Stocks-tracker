import React, { useMemo, useState } from 'react';
import { AlertTriangle, Flame, Lock, ShieldAlert } from 'lucide-react';
import { REGIME_SPECS, STATIC_STOCK_NAMES } from '../constants/warroomRules';
import {
  HoldingPosition,
  MaSystemMode,
  MarketDataPayload,
  MarketRegimeId,
  ResearchItem,
  StockRecord,
} from '../types/warroom';
import { inspectHolding } from '../utils/calculations';

interface MomentumRadarTabProps {
  data: MarketDataPayload | null;
  regime: MarketRegimeId;
  maMode: MaSystemMode;
  accountEquity: number;
  research: Record<string, ResearchItem>;
  onResearchChange: (code: string, item: ResearchItem) => void;
  holdings: HoldingPosition[];
  onOpenBuyModal: (code: string, stopPrice?: number | null) => void;
  onSelectStockForTrade: (code: string) => void;
  onTransferToJournal: (holding: HoldingPosition, currentPrice: number | null) => void;
}

export const MomentumRadarTab: React.FC<MomentumRadarTabProps> = ({
  data,
  regime,
  maMode,
  accountEquity,
  research,
  onResearchChange,
  holdings,
  onOpenBuyModal,
  onSelectStockForTrade,
  onTransferToJournal,
}) => {
  const [filterMode, setFilterMode] = useState<'all_valid' | 'top3_only' | 'bull_50' | 'bear_20'>('top3_only');
  const [expandedCode, setExpandedCode] = useState<string | null>(null);

  const regimeSpec = REGIME_SPECS[regime];
  const isBearLockActive = regime === 'panic' || regime === 'stabilize';
  const momentumRiskPct = isBearLockActive ? regimeSpec.singleRiskPct : Math.min(0.25, regimeSpec.singleRiskPct);
  const riskBudget = accountEquity > 0 ? (accountEquity * momentumRiskPct) / 100 : 0;
  const todayStr = data?.trade_date || new Date().toISOString().slice(0, 10);

  const allValidStocks = useMemo(() => {
    if (!data?.stocks) return [] as StockRecord[];
    return Object.values(data.stocks).filter((s) => s.has_data && s.close !== null);
  }, [data]);

  const filteredList = useMemo(() => {
    let list = [...allValidStocks];
    if (filterMode === 'top3_only') {
      list = list.filter((s) => s.is_sector_top3);
    } else if (filterMode === 'bull_50') {
      list = list.filter((s) => s.is_bull_30d_50pct);
    } else if (filterMode === 'bear_20') {
      list = list.filter((s) => s.is_bear_drop_20pct);
    }
    return list.sort((a, b) => (b.ret_10d ?? -999) - (a.ret_10d ?? -999));
  }, [allValidStocks, filterMode]);

  const bull30d50 = useMemo(
    () => allValidStocks.filter((s) => s.is_bull_30d_50pct).sort((a, b) => (b.ret_30d ?? 0) - (a.ret_30d ?? 0)),
    [allValidStocks],
  );
  const bearDrop20 = useMemo(
    () => allValidStocks.filter((s) => s.is_bear_drop_20pct).sort((a, b) => (a.ret_10d ?? 0) - (b.ret_10d ?? 0)),
    [allValidStocks],
  );

  const momentumHoldings = useMemo(
    () => holdings.filter((h) => h.ledger === 'momentum'),
    [holdings],
  );

  const finmindStatus = data?.data_integrity.finmind_status ?? 'no_token';

  const getOrInitResearch = (s: StockRecord): ResearchItem => {
    const nm = s.name !== s.code ? s.name : STATIC_STOCK_NAMES[s.code] || s.code;
    return (
      research[s.code] || {
        code: s.code,
        name: nm,
        updatedAt: todayStr,
        checks: {
          industryDemandGrowth: false,
          newProductClientCapacity: false,
          marginExpansion: false,
          competitiveMoat: false,
          epsUpwardRevision: false,
        },
        notes: '',
        correctionType: '',
        currentPriceInput: null,
        estimatedEps: null,
        peLower: null,
        peCurrent: null,
        peConservative: null,
        peNearHigh: null,
      }
    );
  };

  const getPatternAndQuote = (s: StockRecord, resItem: ResearchItem) => {
    const hasDisposition = Boolean(s.meta.is_disposition || resItem.manualDisposition);
    const hasMandatoryRev = Boolean(resItem.manualMandatoryRevenue);
    const hasVolumeless = Boolean(s.low_liquidity_flag || s.volumeless_surge_flag || resItem.manualVolumelessOverplayed);

    let patternLabel = '堆疊型（波段）';
    let bossLine = '做飆股必須做大哥二哥三弟，堂兄弟姊妹請放棄。';

    if (hasVolumeless) {
      patternLabel = '無量警訊';
      bossLine = '沒有量的飆股別叫飆股，不能玩成一個人的武林。';
    } else if (!s.is_sector_top3 && s.sectors.length > 0) {
      patternLabel = '堂兄弟姊妹（略過）';
      bossLine = '做飆股必須做大哥二哥三弟，堂兄弟姊妹請放棄。';
    } else if ((s.ret_3d ?? 0) >= 15 && (s.ma20_bias_pct ?? 0) > (s.adaptive_bias_threshold ?? 12)) {
      patternLabel = '火箭型（煙火）';
      bossLine = '靈活像鹿，不對就是得閃人；唯一基準就是你的對帳單。';
    } else if (s.anti_drop_leader) {
      bossLine = '大盤破底它還盤著，那肯定有些什麼東西，要不然就一起下去了。';
    }

    const minefieldTriggered = hasDisposition || hasMandatoryRev || hasVolumeless;
    return { patternLabel, bossLine, minefieldTriggered, hasDisposition, hasMandatoryRev, hasVolumeless };
  };

  return (
    <div className="space-y-6">
      {/* 1. 空頭飆股強制風控鎖 */}
      <section
        className={`border rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 ${
          isBearLockActive
            ? 'border-red-300 dark:border-red-800 bg-red-50/60 dark:bg-red-950/30'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex items-start gap-3">
          <Lock className={`w-5 h-5 shrink-0 mt-0.5 ${isBearLockActive ? 'text-red-600 dark:text-red-400' : 'text-slate-600'}`} />
          <div className="text-xs space-y-1">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              飆股雷達獨立分頁 — 風控鎖狀態：{regimeSpec.label}（飆股單筆上限 {momentumRiskPct}%）
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              {isBearLockActive
                ? '空頭／止跌階段強制鎖死：飆股倉單筆風險上限 0.1%–0.25%，依失效價以損定倉，嚴禁攤平、嚴禁槓桿。'
                : '與波段／逆勢倉完全分帳統計績效，帳戶總未平倉計畫風險仍受環境總上限控管。'}
            </p>
          </div>
        </div>

        <div className="text-xs font-mono tabular-nums text-right">
          <div className="text-slate-500">飆股單筆預算</div>
          <div className="text-base font-bold text-slate-900 dark:text-slate-100">
            {accountEquity > 0 ? `NT$ ${Math.round(riskBudget).toLocaleString()}` : '請先設總淨值'}
          </div>
        </div>
      </section>

      {/* 2. 三道量化硬濾網說明與 FinMind Token 誠實狀態 */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Flame className="w-4 h-4 text-red-600 dark:text-red-400" />
              三道量化硬濾網 &amp; 30 日飆股排行
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              ① 抗跌領先（大盤破底未破低） · ② 族群前 3 名（大哥/二哥/三弟） · ③ 近 5 日買賣家數差負值＆股本 ≤ 50 億
            </p>
          </div>

          <div className="text-xs text-slate-500">
            籌碼/季報 API 狀態：
            <span className="font-semibold text-slate-800 dark:text-slate-200 ml-1">
              {finmindStatus === 'ok'
                ? 'FinMind 已連線'
                : finmindStatus === 'quota_exhausted'
                  ? 'FinMind 額度耗盡（缺漏改手動核對）'
                  : '未設定 FINMIND_TOKEN（買賣家數差改手動核對）'}
            </span>
          </div>
        </div>

        {/* 30 日強弱極端排行快覽 */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="font-semibold text-red-600 dark:text-red-400">
              30 日漲幅 ≥ 50% 多方飆股 ({bull30d50.length} 檔)
            </div>
            {bull30d50.length === 0 ? (
              <div className="text-slate-400">
                {allValidStocks.length === 0 ? '尚無日線數據（請執行 update_daily.py）' : '目前無 30 日漲幅達 50% 以上標的'}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {bull30d50.map((s) => (
                  <button
                    key={s.code}
                    type="button"
                    onClick={() => onSelectStockForTrade(s.code)}
                    className="px-2 py-1 border border-red-200 dark:border-red-900 rounded font-mono hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    {s.code} {s.name !== s.code ? s.name : STATIC_STOCK_NAMES[s.code] || ''} (+{s.ret_30d}%)
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="font-semibold text-emerald-600 dark:text-emerald-400">
              短線急跌 ≥ 20% 弱勢警訊 ({bearDrop20.length} 檔)
            </div>
            {bearDrop20.length === 0 ? (
              <div className="text-slate-400">
                {allValidStocks.length === 0 ? '尚無日線數據（請執行 update_daily.py）' : '目前無 10D/30D 急跌達 20% 以上標的'}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {bearDrop20.map((s) => (
                  <button
                    key={s.code}
                    type="button"
                    onClick={() => onSelectStockForTrade(s.code)}
                    className="px-2 py-1 border border-emerald-200 dark:border-emerald-900 rounded font-mono hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                  >
                    {s.code} {s.name !== s.code ? s.name : STATIC_STOCK_NAMES[s.code] || ''} ({s.ret_10d ?? s.ret_30d}%)
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 篩選分頁按鈕 */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit text-xs">
          {[
            { id: 'top3_only', label: '只看族群前 3 名（大哥二哥三弟）' },
            { id: 'all_valid', label: '全部有效追蹤股' },
            { id: 'bull_50', label: '30 日飆股 (≥50%)' },
            { id: 'bear_20', label: '急跌 ≥20% 空方清單' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id as typeof filterMode)}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap ${
                filterMode === tab.id ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-slate-100' : 'text-slate-500'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* 明日飆股觀察表（4 欄核心 + 避雷紅燈展開核對） */}
        {filteredList.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-500">
            {allValidStocks.length === 0
              ? '資料不足，暫不判定（尚未執行 update_daily.py 抓取公開日線數據）。'
              : '此篩選條件目前無達標個股。'}
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">① 達標名單與濾網狀態</th>
                  <th className="py-2.5 px-3 font-medium">② 型態標籤與避雷紅燈</th>
                  <th className="py-2.5 px-3 font-medium text-right">③ 建議防守點與最大股數</th>
                  <th className="py-2.5 px-4 font-medium">④ 老大防呆語錄</th>
                  <th className="py-2.5 px-4 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredList.slice(0, 30).map((s) => {
                  const resItem = getOrInitResearch(s);
                  const { patternLabel, bossLine, minefieldTriggered, hasDisposition, hasMandatoryRev, hasVolumeless } =
                    getPatternAndQuote(s, resItem);
                  const nm = s.name !== s.code ? s.name : STATIC_STOCK_NAMES[s.code] || s.code;
                  const defStop =
                    s.prev_low && s.mas?.['5']?.value
                      ? Math.max(s.prev_low, s.mas['5'].value)
                      : s.prev_low ?? s.mas?.['5']?.value ?? null;
                  const perShareRisk = s.close && defStop && s.close > defStop ? s.close - defStop : null;
                  const maxShares =
                    riskBudget > 0 && perShareRisk && perShareRisk > 0
                      ? Math.floor(riskBudget / perShareRisk)
                      : null;
                  const isExp = expandedCode === s.code;

                  return (
                    <React.Fragment key={s.code}>
                      <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 space-y-1">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            <button
                              type="button"
                              onClick={() => onSelectStockForTrade(s.code)}
                              className="hover:underline"
                            >
                              {s.code} {nm}
                            </button>{' '}
                            <span className="font-mono tabular-nums font-normal text-slate-500">
                              收 {s.close} · 10D {s.ret_10d ?? '--'}% · 30D {s.ret_30d ?? '--'}%
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 space-x-2">
                            <span>
                              {s.anti_drop_leader === true
                                ? '抗跌領先'
                                : s.anti_drop_leader === null
                                  ? `大盤未破底（10D超額 ${s.excess_10d ?? '--'}%）`
                                  : '未達抗跌'}
                            </span>
                            <span>·</span>
                            <span>
                              {s.top3_10d_sectors.length > 0
                                ? `10D前3：${s.top3_10d_sectors.map((x) => `${x.sector}#${x.rank}`).join('、')}`
                                : s.top3_30d_sectors.length > 0
                                  ? `30D前3：${s.top3_30d_sectors.map((x) => `${x.sector}#${x.rank}`).join('、')}`
                                  : '堂兄弟姊妹（非前3）'}
                            </span>
                            <span>·</span>
                            <span>
                              股本：{s.meta.capital_billion !== null ? `${s.meta.capital_billion}億${s.meta.is_small_cap ? '(≤50億)' : ''}` : '無資料'}
                            </span>
                            <span>·</span>
                            <span>
                              5日家數差：{s.finmind.broker_diff_5d !== null ? s.finmind.broker_diff_5d : 'API無資料/未設Token'}
                            </span>
                          </div>
                        </td>

                        <td className="py-3 px-3 space-y-1">
                          <div
                            className={`font-semibold ${
                              minefieldTriggered
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {patternLabel}
                          </div>
                          {minefieldTriggered && (
                            <div className="text-[11px] text-red-600 dark:text-red-400 font-semibold">
                              避雷紅燈：
                              {[
                                hasDisposition ? '處置股' : null,
                                hasMandatoryRev ? '強制公布營收' : null,
                                hasVolumeless ? '無量硬拉/低流動性' : null,
                              ]
                                .filter(Boolean)
                                .join('、')}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <div>防守 {defStop ?? '--'}</div>
                          <div className="text-[11px] text-slate-500">
                            {maxShares !== null ? `上限 ${maxShares.toLocaleString()} 股` : '待設淨值'}
                          </div>
                        </td>

                        <td className="py-3 px-4 max-w-xs text-slate-600 dark:text-slate-400">{bossLine}</td>

                        <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedCode(isExp ? null : s.code)}
                            className="px-2 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            題材/避雷核對
                          </button>
                          <button
                            type="button"
                            disabled={minefieldTriggered}
                            onClick={() => onOpenBuyModal(s.code, defStop)}
                            className={`px-2.5 py-1 rounded font-medium ${
                              minefieldTriggered
                                ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                                : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                            }`}
                          >
                            {minefieldTriggered ? '紅燈禁買' : '確認已買進'}
                          </button>
                        </td>
                      </tr>

                      {isExp && (
                        <tr className="bg-slate-50/70 dark:bg-slate-800/30">
                          <td colSpan={5} className="p-4 space-y-3">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <input
                                type="text"
                                placeholder="大賽道題材核對（如：AI 光通訊、政策電網）"
                                value={resItem.momentumThemeNote ?? ''}
                                onChange={(e) =>
                                  onResearchChange(s.code, { ...resItem, momentumThemeNote: e.target.value })
                                }
                                className="px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg"
                              />
                              <input
                                type="text"
                                placeholder="財報 / 營收印證備註"
                                value={resItem.momentumEarningsNote ?? ''}
                                onChange={(e) =>
                                  onResearchChange(s.code, { ...resItem, momentumEarningsNote: e.target.value })
                                }
                                className="px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg"
                              />
                            </div>
                            <div className="flex flex-wrap gap-4 items-center">
                              <span className="font-semibold text-red-600 dark:text-red-400">
                                三大避雷紅燈（踩中即亮紅燈禁新開倉）：
                              </span>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(resItem.manualDisposition || s.meta.is_disposition)}
                                  onChange={(e) =>
                                    onResearchChange(s.code, { ...resItem, manualDisposition: e.target.checked })
                                  }
                                  className="accent-red-600"
                                />
                                <span>處置股（流動性風險）</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(resItem.manualMandatoryRevenue)}
                                  onChange={(e) =>
                                    onResearchChange(s.code, {
                                      ...resItem,
                                      manualMandatoryRevenue: e.target.checked,
                                    })
                                  }
                                  className="accent-red-600"
                                />
                                <span>強制公布營收（防見光死）</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(resItem.manualVolumelessOverplayed || s.volumeless_surge_flag)}
                                  onChange={(e) =>
                                    onResearchChange(s.code, {
                                      ...resItem,
                                      manualVolumelessOverplayed: e.target.checked,
                                    })
                                  }
                                  className="accent-red-600"
                                />
                                <span>無量硬拉／主力玩過頭</span>
                              </label>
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
        )}
      </section>

      {/* 3. 獨立「飆股倉」雙型態移動停利自動巡檢 */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              飆股倉專屬盤後巡檢（火箭型 / 堆疊型分流移動停利）
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              火箭型：破前一日收盤或爆量收黑即警示出場 · 堆疊型：破 MA5 減碼 70%，破 MA10 或整理區低點全出。
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">共 {momentumHoldings.length} 檔</span>
        </div>

        {momentumHoldings.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            目前飆股倉無持股。從上方觀察表點擊「確認已買進」並選擇火箭型或堆疊型後，將自動進入此區巡檢。
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {momentumHoldings.map((h) => {
              const insp = inspectHolding(h, data?.stocks[h.code], maMode, todayStr);
              return (
                <div key={h.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="space-y-1">
                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {h.code} {h.name} ·{' '}
                      {h.purpose === 'momentum_rocket' ? '火箭型（煙火）' : '堆疊型（波段）'}
                    </div>
                    <div className="font-mono tabular-nums text-slate-500">
                      成本 {h.entryPrice} × {h.shares.toLocaleString()} 股 · 失效價 {h.stopPrice} · 現價{' '}
                      {insp.currentPrice ?? '無資料'} · 浮動損益{' '}
                      {insp.unrealizedPnlNtd !== null ? `NT$ ${insp.unrealizedPnlNtd.toLocaleString()}` : '無資料'}
                    </div>
                    {insp.alerts.map((a, idx) => (
                      <div key={idx} className="text-red-600 dark:text-red-400 font-semibold flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" /> {a}
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded font-semibold ${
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
                        ? '紅燈出場警示'
                        : insp.alertLevel === 'yellow'
                          ? '黃燈減碼 70%'
                          : insp.alertLevel === 'ok'
                            ? '續抱中'
                            : '無最新報價'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onTransferToJournal(h, insp.currentPrice)}
                      className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      平倉寫入復盤
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
