import { BossQuote, ContrarianThesisItem, MarketRegimeId } from '../types/warroom';

export interface RegimeSpec {
  id: MarketRegimeId;
  label: string;
  equityRangeLabel: string;
  maxEquityPct: number;
  singleRiskPct: number;
  totalOpenRiskPct: number;
  allocation: {
    trend: string;
    swingRepair: string;
    tactical: string;
    cash: string;
  };
  summary: string;
}

export const REGIME_SPECS: Record<MarketRegimeId, RegimeSpec> = {
  panic: {
    id: 'panic',
    label: '恐慌擴散',
    equityRangeLabel: '0–10%',
    maxEquityPct: 10,
    singleRiskPct: 0.1,
    totalOpenRiskPct: 0.5,
    allocation: {
      trend: '0%',
      swingRepair: '0%',
      tactical: '0–10%',
      cash: '90–100%',
    },
    summary: '多數族群破線與維持率承壓，優先守住現金與禁用槓桿。',
  },
  stabilize: {
    id: 'stabilize',
    label: '初步止跌',
    equityRangeLabel: '10–30%',
    maxEquityPct: 30,
    singleRiskPct: 0.25,
    totalOpenRiskPct: 1.0,
    allocation: {
      trend: '0–10%',
      swingRepair: '10–20%',
      tactical: '0–10%',
      cash: '70–90%',
    },
    summary: '僅允許針對強勢領先或站上短均試單，嚴守單筆 0.25% 風險。',
  },
  repair: {
    id: 'repair',
    label: '族群修復',
    equityRangeLabel: '30–60%',
    maxEquityPct: 60,
    singleRiskPct: 0.4,
    totalOpenRiskPct: 1.5,
    allocation: {
      trend: '10–25%',
      swingRepair: '20–30%',
      tactical: '0–10%',
      cash: '40–70%',
    },
    summary: '多個固定族群站上 MA20 廣度過半，可依計畫分批建立波段倉。',
  },
  trend: {
    id: 'trend',
    label: '趨勢恢復',
    equityRangeLabel: '50–80%',
    maxEquityPct: 80,
    singleRiskPct: 0.5,
    totalOpenRiskPct: 2.0,
    allocation: {
      trend: '30–50%',
      swingRepair: '15–25%',
      tactical: '5–10%',
      cash: '20–50%',
    },
    summary: '均線多頭排列與成交量能配合，依規則抱牢趨勢與正向加碼。',
  },
};

export const CONCENTRATION_RULES = {
  singleStockMaxPctOfEquity: 10,
  sameThemeMaxPctOfEquity: 25,
  sameSectorMaxShareOfTotalRisk: 0.5,
};

export const FIXED_SECTORS_META = [
  { id: 'third_gen_semi', name: '第三代半導體', tickers: ['2340', '3016', '3105', '3518', '3707', '4991', '6182', '6488', '8121'] },
  { id: 'thermal', name: '散熱', tickers: ['2421', '3017', '3324', '3653'] },
  { id: 'ai_server', name: 'AI 伺服器', tickers: ['2301', '2308', '2317', '2357', '2376', '2382', '3231', '6669'] },
  { id: 'offshore_wind', name: '離岸風電', tickers: ['2013', '2031', '2208', '3708', '6806', '9958'] },
  { id: 'container_shipping', name: '貨櫃航運', tickers: ['2603', '2609', '2615'] },
  { id: 'cpo_silicon_photonics', name: '矽光子 / CPO', tickers: ['2330', '3081', '3163', '3363', '3450', '4977', '4979', '4991'] },
  { id: 'silicon_wafer', name: '矽晶圓', tickers: ['1560', '3016', '3532', '5483', '6182', '6488', '8028'] },
  { id: 'heavy_electric', name: '重電四雄', tickers: ['1503', '1513', '1514', '1519'] },
  { id: 'cybersecurity', name: '資安', tickers: ['2453', '2468', '2480', '3029', '3664', '6112', '6148', '6214', '6245', '6689', '6690', '6752', '6865', '7765'] },
  { id: 'advanced_packaging', name: '先進封裝', tickers: ['2330', '2449', '3131', '3374', '3680', '3711', '6187', '6239', '6515', '6640'] },
  { id: 'memory', name: '記憶體', tickers: ['2337', '2344', '2408', '2451', '3006', '3135', '3260', '4967', '4973', '5289', '5351', '6770', '8088', '8112', '8271', '8277', '8299'] },
  { id: 'pcb', name: 'PCB 供應鏈', tickers: ['2313', '2368', '2383', '3037', '3189', '4958', '6213', '6274', '8046'] },
  { id: 'ccl', name: 'CCL 銅箔基板', tickers: ['1303', '2383', '6213', '6274', '6672'] },
  { id: 'probe_card', name: '探針卡', tickers: ['3581', '6217', '6223', '6510', '6515', '6683', '7828', '8155'] },
  { id: 'abf', name: 'ABF 載板', tickers: ['3037', '3189', '8046'] },
] as const;

export const STATIC_STOCK_NAMES: Record<string, string> = {
  '1303': '南亞', '1503': '士電', '1513': '中興電', '1514': '亞力', '1519': '華城',
  '1560': '中砂', '2013': '中鋼構', '2031': '新光鋼', '2208': '台船', '2301': '光寶科',
  '2308': '台達電', '2313': '華通', '2317': '鴻海', '2330': '台積電', '2337': '旺宏',
  '2340': '台亞', '2344': '華邦電', '2357': '華碩', '2368': '金像電', '2376': '技嘉',
  '2382': '廣達', '2383': '台光電', '2408': '南亞科', '2421': '建準', '2449': '京元電子',
  '2451': '創見', '2453': '凌群', '2468': '華經', '2480': '敦陽科', '2603': '長榮',
  '2609': '陽明', '2615': '萬海', '3006': '晶豪科', '3016': '嘉晶', '3017': '奇鋐',
  '3029': '零壹', '3037': '欣興', '3081': '聯亞', '3105': '穩懋', '3131': '弘塑',
  '3135': '凌航', '3163': '波若威', '3189': '景碩', '3231': '緯創', '3260': '威剛',
  '3324': '雙鴻', '3363': '上詮', '3374': '精材', '3450': '聯鈞', '3518': '柏騰',
  '3532': '台勝科', '3581': '博磊', '3653': '健策', '3664': '安瑞-KY', '3680': '家登',
  '3707': '漢磊', '3708': '上緯投控', '3711': '日月光投控', '4958': '臻鼎-KY', '4967': '十銓',
  '4973': '廣穎', '4977': '眾達-KY', '4979': '華星光', '4991': '環宇-KY', '5289': '宜鼎',
  '5351': '鈺創', '5483': '中美晶', '6112': '邁達特', '6148': '驊宏資', '6182': '合晶',
  '6187': '萬潤', '6213': '聯茂', '6214': '精誠', '6217': '中探針', '6223': '旺矽',
  '6239': '力成', '6245': '立端', '6274': '台燿', '6488': '環球晶', '6510': '精測',
  '6515': '穎威', '6640': '均華', '6669': '緯穎', '6672': '騰輝電子-KY', '6683': '雍智科技',
  '6689': '伊雲谷', '6690': '安碁資訊', '6752': '叡揚', '6770': '力積電', '6806': '森崴能源',
  '6865': '偉康科技', '7765': '中華資安', '7828': '創新板探針', '8028': '昇陽半導體', '8046': '南電',
  '8088': '品安', '8112': '至上', '8121': '越峰', '8155': '博智', '8271': '宇瞻',
  '8277': '商丞', '8299': '群聯', '9958': '世紀鋼',
};

export const BUILTIN_BOSS_QUOTES: BossQuote[] = [
  {
    id: 'q_bias',
    trigger: 'bias_overheated',
    severity: 'red',
    category: '波段逆勢',
    title: '乖離過大 / 箱中硬買',
    quote: '不到位置，不急著做。寧可錯過，也不要勉強進場，別一股腦衝進去當繼父。',
    enabled: true,
  },
  {
    id: 'q_bear_knife',
    trigger: 'bear_catching_knife',
    severity: 'red',
    category: '波段逆勢',
    title: '空頭排列 / 急跌想接刀',
    quote: '跌幅大，本身不構成進場理由。覺得便宜就接刀沒有失效依據，不做。',
    enabled: true,
  },
  {
    id: 'q_weak_sector',
    trigger: 'single_stock_weak_sector',
    severity: 'yellow',
    category: '波段逆勢',
    title: '單股強但族群廣度不足',
    quote: '單一股票強只是候選訊號；同族群沒跟進，今天保留現金就是完成工作。',
    enabled: true,
  },
  {
    id: 'q_stop_broken',
    trigger: 'stop_loss_broken',
    severity: 'red',
    category: '風控紀律',
    title: '跌破停損或想換線守',
    quote: '停損是交易邏輯的結束，不能跌破 MA20 就改等 MA60。多數人不會一次畢業，都是一次凹一個大的畢業了。',
    enabled: true,
  },
  {
    id: 'q_change_reason',
    trigger: 'changing_reason_when_trapped',
    severity: 'red',
    category: '風控紀律',
    title: '套牢想找基本面理由',
    quote: '不要因為交易失敗，就半路偷換理由。先問自己：現在空手的話，還會照規則買嗎？',
    enabled: true,
  },
  {
    id: 'q_avg_down',
    trigger: 'averaging_down',
    severity: 'red',
    category: '風控紀律',
    title: '虧損想向下攤平',
    quote: '越跌買越多，部位最大的時候，正是判斷最沒被證實的時候。市場證明才加碼，絕不向下攤平。',
    enabled: true,
  },
  {
    id: 'q_feeling_size',
    trigger: 'feeling_position_size',
    severity: 'red',
    category: '風控紀律',
    title: '憑感覺填張數',
    quote: '感覺是魔鬼，總是讓你墜入深淵。先決定能虧多少，再決定買多少，部位不是靠信心決定的。',
    enabled: true,
  },
  {
    id: 'q_profit_anchor',
    trigger: 'profit_target_anchor',
    severity: 'yellow',
    category: '風控紀律',
    title: '獲利達標怕賣飛',
    quote: '別被低成本錨定了，優勢在於你已經把獲利存在手上。活下去比什麼都重要。',
    enabled: true,
  },
  {
    id: 'q_mom_laggard',
    trigger: 'momentum_laggard',
    severity: 'yellow',
    category: '飆股戰法',
    title: '飆股選到族群後段班',
    quote: '做飆股必須做大哥二哥三弟，堂兄弟姊妹請放棄。',
    enabled: true,
  },
  {
    id: 'q_mom_break_prev',
    trigger: 'momentum_break_prev_close',
    severity: 'red',
    category: '飆股戰法',
    title: '飆股走弱或破前一日收盤',
    quote: '靈活像鹿，不對就是得閃人；唯一基準就是你的對帳單。',
    enabled: true,
  },
  {
    id: 'q_mom_avg',
    trigger: 'momentum_averaging_down',
    severity: 'red',
    category: '飆股戰法',
    title: '飆股套牢想攤平',
    quote: '攤提交易是史上最爛交易沒有之一，一套套兩三年正常。',
    enabled: true,
  },
  {
    id: 'q_mom_vol',
    trigger: 'momentum_volumeless',
    severity: 'red',
    category: '飆股戰法',
    title: '飆股無量硬拉或量能異常',
    quote: '沒有量的飆股別叫飆股，不能玩成一個人的武林。',
    enabled: true,
  },
  {
    id: 'q_resilient',
    trigger: 'market_down_stock_resilient',
    severity: 'green',
    category: '飆股戰法',
    title: '大盤破底但個股抗跌盤整',
    quote: '大盤破底它還盤著，那肯定有些什麼東西，要不然就一起下去了。',
    enabled: true,
  },
];

export const TRIGGER_OPTIONS: { value: BossQuote['trigger']; label: string }[] = [
  { value: 'bias_overheated', label: '乖離過大 / 箱中硬買' },
  { value: 'bear_catching_knife', label: '空頭排列 / 急跌接刀' },
  { value: 'single_stock_weak_sector', label: '單股強但族群廣度不足 (<50%)' },
  { value: 'stop_loss_broken', label: '跌破停損或想換線守' },
  { value: 'changing_reason_when_trapped', label: '套牢想找基本面理由' },
  { value: 'averaging_down', label: '虧損想向下攤平' },
  { value: 'feeling_position_size', label: '憑感覺填張數' },
  { value: 'profit_target_anchor', label: '獲利達標怕賣飛' },
  { value: 'momentum_laggard', label: '飆股選到後段班（非前3名）' },
  { value: 'momentum_break_prev_close', label: '飆股破前一日收盤 / 轉弱' },
  { value: 'momentum_averaging_down', label: '飆股套牢想攤平' },
  { value: 'momentum_volumeless', label: '飆股無量硬拉或量能萎縮' },
  { value: 'market_down_stock_resilient', label: '大盤破底個股抗跌領先' },
  { value: 'always_checklist', label: '常駐核心提醒（進場必看）' },
];

export const DEFAULT_THESIS_ITEMS = (): ContrarianThesisItem[] => [
  { key: 'mass_production', label: '新產品量產與出貨進度', status: 'tracking', note: '' },
  { key: 'revenue_growth', label: '月營收與動能維持成長', status: 'tracking', note: '' },
  { key: 'gross_margin', label: '毛利率與營益率改善', status: 'tracking', note: '' },
  { key: 'eps_upgrade', label: '法人預估 EPS 維持上修', status: 'tracking', note: '' },
  { key: 'valuation_overheat', label: '估值尚未進入過熱區間', status: 'tracking', note: '' },
];

export const EIGHT_CHECKLIST_ITEMS = [
  '1. 市場環境：已確認當下環境與現股/風險上限',
  '2. 關鍵位置：價格處於規劃區間而非箱中追價',
  '3. 符合盤前劇本：價格走勢確實觸發做多/做空條件',
  '4. 進場確認：站穩均線或量價結構與 OBV/RS 配合',
  '5. 失效條件：已寫下明確停損價位與時間停損天數',
  '6. 單筆風險：虧損金額嚴格小於等於環境單筆上限 R',
  '7. 部位大小合理：張數由 R ÷ (P - S + B) 算出，非憑感覺',
  '8. 出場方式：已鎖定對應均線或移動停利策略，不臨時換線',
];
