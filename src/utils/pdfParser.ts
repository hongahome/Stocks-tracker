import * as pdfjsLib from 'pdfjs-dist';
import { ParsedClosingPdf, ParsedNightPdf, PdfSectorRank } from '../types/warroom';

// 使用 Vite 原生靜態資源 URL 載入 PDF.js worker，完全純前端解析且支援 GitHub Pages 相對路徑
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

function parseNum(raw?: string | null): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[,，\s%％+點口億元檔]/g, '').replace('−', '-');
  if (!cleaned || cleaned === '-' || cleaned === '--') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

async function extractPdfPageLines(file: File): Promise<string[][]> {
  const buf = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
  const pagesLines: string[][] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const rows = new Map<number, { x: number; text: string }[]>();

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 3) * 3;
      const x = item.transform[4];
      const bucket = rows.get(y) ?? [];
      bucket.push({ x, text: item.str.trim() });
      rows.set(y, bucket);
    }

    const sortedYs = Array.from(rows.keys()).sort((a, b) => b - a);
    const lines = sortedYs.map((y) => {
      const items = rows.get(y)!.sort((a, b) => a.x - b.x);
      return items.map((i) => i.text).join(' ');
    });
    pagesLines.push(lines);
  }
  return pagesLines;
}

const SECTOR_MATCH_LIST = [
  { key: '第三代半導體', regex: /第三代半導體/ },
  { key: '散熱', regex: /^散熱|\b散熱\s+[+-]?\d/ },
  { key: 'AI 伺服器', regex: /AI\s*伺服器/ },
  { key: '離岸風電', regex: /離岸風電/ },
  { key: '貨櫃航運', regex: /貨櫃航運/ },
  { key: '矽光子 / CPO', regex: /矽光子\s*[／/]\s*CPO/ },
  { key: '矽晶圓', regex: /矽晶圓/ },
  { key: '重電四雄', regex: /重電四雄/ },
  { key: '資安', regex: /資安/ },
  { key: '先進封裝', regex: /先進封裝/ },
  { key: '記憶體', regex: /記憶體/ },
  { key: 'PCB 供應鏈', regex: /PCB\s*供應鏈/ },
  { key: 'CCL 銅箔基板', regex: /CCL\s*銅箔基板/ },
  { key: '探針卡', regex: /探針卡/ },
  { key: 'ABF 載板', regex: /ABF\s*載板/ },
];

function parseClosingOverviewPdf(fileName: string, pages: string[][]): ParsedClosingPdf {
  const allText = pages.map((p) => p.join('\n')).join('\n');
  const p1 = (pages[0] || []).join('\n');
  const p2 = (pages[1] || []).join('\n');
  const p3 = (pages[2] || []).join('\n');
  const p4 = (pages[3] || []).join('\n');
  const p5 = (pages[4] || []).join('\n');
  const p6 = (pages[5] || []).join('\n');

  const dateMatch = allText.match(/(20\d{2}\/\d{2}\/\d{2})/);
  const reportDate = dateMatch ? dateMatch[1].replace(/\//g, '-') : null;

  // 第 1 頁：加權與櫃買指數
  const twiiBlock = p1.match(/加權指數[\s\S]{0,120}?([\d,]+\.\d+)\s*([+-]?\d+\.\d+%)\s*\/\s*([+-]?[\d,.]+)\s*點[\s\S]{0,80}?成交值\s*([\d,]+\.\d+)\s*億元/);
  const twoiiBlock = p1.match(/櫃買指數[\s\S]{0,120}?([\d,]+\.\d+)\s*([+-]?\d+\.\d+%)\s*\/\s*([+-]?[\d,.]+)\s*點[\s\S]{0,80}?成交值\s*([\d,]+\.\d+)\s*億元/);

  // 第 2 頁：普通股有效樣本與漲跌停 (優先以第 2 頁為主)
  const limitUpRow = p2.match(/漲停\s+(\d+)\s+(\d+)\s+(\d+)/);
  const limitDownRow = p2.match(/跌停\s+(\d+)\s+(\d+)\s+(\d+)/);
  const validSampleRow = p2.match(/有效樣本\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)/);
  const twoMktPct = p2.match(/兩市合計[\s\S]{0,80}?漲\s*([\d.]+)%\s*平\s*([\d.]+)%\s*跌\s*([\d.]+)%/);

  // 第 3 頁：15 族群成交值加權排行 + 家數與成交值表
  const sectorMap = new Map<string, PdfSectorRank>();
  for (const s of SECTOR_MATCH_LIST) {
    sectorMap.set(s.key, {
      name: s.key,
      changePct: null,
      valueBillion: null,
      upCount: null,
      flatCount: null,
      downCount: null,
      includedCount: null,
      totalCount: null,
    });
  }

  for (const line of pages[2] || []) {
    for (const s of SECTOR_MATCH_LIST) {
      if (!s.regex.test(line)) continue;
      const entry = sectorMap.get(s.key)!;
      // 檢查是否有「+7.88%」或「-3.89%」
      const pctMatch = line.match(/([+-]\d+\.\d+)%/);
      if (pctMatch) {
        entry.changePct = parseNum(pctMatch[1]);
      }
      // 檢查家數表：「1 第三代半導體 244.61 8 / 1 / 0 9/9」
      const tblMatch = line.match(/([\d,]+\.\d{2})\s+(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)\s+(\d+)\s*\/\s*(\d+)/);
      if (tblMatch) {
        entry.valueBillion = parseNum(tblMatch[1]);
        entry.upCount = parseNum(tblMatch[2]);
        entry.flatCount = parseNum(tblMatch[3]);
        entry.downCount = parseNum(tblMatch[4]);
        entry.includedCount = parseNum(tblMatch[5]);
        entry.totalCount = parseNum(tblMatch[6]);
      }
    }
  }

  const sectorRanks = Array.from(sectorMap.values());
  const concentrationAlerts: string[] = [];

  // 擷取第 3 頁與第 4 頁集中度提示（如「穩懋占該組成交值 76.2%」「欣興權重 53.31%」）
  const concRegex1 = /([^\s，。]+占該組成交值\s*[\d.]+%)/g;
  let m1: RegExpExecArray | null;
  while ((m1 = concRegex1.exec(p3 + '\n' + p4)) !== null) {
    concentrationAlerts.push(m1[1]);
  }
  const concRegex2 = /([^\s，。]+權重\s*[\d.]+%[^\n。]*)/g;
  while ((m1 = concRegex2.exec(p4)) !== null) {
    const pct = m1[1].match(/([\d.]+)%/);
    if (pct && Number(pct[1]) >= 40) {
      concentrationAlerts.push(m1[1]);
    }
  }

  const allDownSectors = sectorRanks
    .filter((s) => s.upCount === 0 && (s.downCount ?? 0) > 0)
    .map((s) => s.name);

  // 第 5 頁：兩市法人淨交易
  const twoMktInst = p5.match(/兩市\s+([+-]?[\d,.]+)\s+([+-]?[\d,.]+)\s+([+-]?[\d,.]+)/);

  // 第 6 頁：台指期、外資大台淨空、台指 VIX、Put/Call
  const txCloseMatch = p6.match(/TX\s*\d+\s*([\d,]+)\s*([+-]?[\d,]+)\s*點\s*\/\s*([+-]?\d+\.\d+)%/);
  const netShortMatch = p6.match(/外資大台淨空[\s\S]{0,80}?([\d,]+)\s*口[\s\S]{0,40}?較前日\s*([+-]?[\d,]+)\s*口/);
  const vixMatch = p6.match(/台指\s*VIX[\s\S]{0,60}?(\d+\.\d+)\s*([+-]?\d+\.\d+)\s*點/);
  const pcVolMatch = p6.match(/成交量\s+[\d,]+\s+[\d,]+\s+([\d.]+)%/);
  const pcOiMatch = p6.match(/未平倉量\s+[\d,]+\s+[\d,]+\s+([\d.]+)%/);

  return {
    type: 'closing_overview',
    fileName,
    reportDate,
    twiiClose: parseNum(twiiBlock?.[1]),
    twiiChangePct: parseNum(twiiBlock?.[2]),
    twiiTurnoverBillion: parseNum(twiiBlock?.[4]),
    twoiiClose: parseNum(twoiiBlock?.[1]),
    twoiiChangePct: parseNum(twoiiBlock?.[2]),
    twoiiTurnoverBillion: parseNum(twoiiBlock?.[4]),
    ordinarySampleTotal: parseNum(validSampleRow?.[3]),
    ordinaryLimitUp: parseNum(limitUpRow?.[3]),
    ordinaryLimitDown: parseNum(limitDownRow?.[3]),
    ordinaryUpPct: parseNum(twoMktPct?.[1]),
    ordinaryFlatPct: parseNum(twoMktPct?.[2]),
    ordinaryDownPct: parseNum(twoMktPct?.[3]),
    twseOrdinarySample: parseNum(validSampleRow?.[1]),
    tpexOrdinarySample: parseNum(validSampleRow?.[2]),
    foreignNetBillion: parseNum(twoMktInst?.[1]),
    trustNetBillion: parseNum(twoMktInst?.[2]),
    dealerNetBillion: parseNum(twoMktInst?.[3]),
    txClose: parseNum(txCloseMatch?.[1]),
    txChangePct: parseNum(txCloseMatch?.[3]),
    foreignBigTaifexNetShort: parseNum(netShortMatch?.[1]),
    foreignBigTaifexNetShortDelta: parseNum(netShortMatch?.[2]),
    taifexVix: parseNum(vixMatch?.[1]),
    taifexVixChange: parseNum(vixMatch?.[2]),
    putCallVolPct: parseNum(pcVolMatch?.[1]),
    putCallOiPct: parseNum(pcOiMatch?.[1]),
    sectorRanks,
    concentrationAlerts,
    allDownSectors,
    missingNote: null,
  };
}

function parseNightMarginPdf(fileName: string, pages: string[][]): ParsedNightPdf {
  const allText = pages.map((p) => p.join('\n')).join('\n');
  const p1 = (pages[0] || []).join('\n');
  const p3 = (pages[2] || pages[1] || []).join('\n');

  const dateMatch = allText.match(/(20\d{2}\/\d{2}\/\d{2})/);
  const reportDate = dateMatch ? dateMatch[1].replace(/\//g, '-') : null;

  const dowMatch = p1.match(/道瓊期貨[\s\S]{0,60}?([+-]?\d+\.\d+)%/);
  const spMatch = p1.match(/標普\s*500\s*期貨[\s\S]{0,60}?([+-]?\d+\.\d+)%/);
  const nqMatch = p1.match(/Nasdaq-100\s*期貨[\s\S]{0,60}?([+-]?\d+\.\d+)%/);

  const txNightMatch = p1.match(/台指期夜盤[\s\S]{0,160}?([\d,]+)\s*點[\s\S]{0,60}?([+-]?[\d,]+)\s*點[（(]([+-]?\d+\.\d+)%[）)]/);

  const marginTotalMatch = p3.match(/兩市合計\s+([\d,]+\.\d+)\s+([+-]?[\d,.]+)/);
  const twseMaintMatch = p3.match(/上市\s+[\d.]+%\s+([\d.]+)%\s+[+-]?[\d.]+/);
  const tpexMaintMatch = p3.match(/上櫃\s+[\d.]+%\s+([\d.]+)%\s+[+-]?[\d.]+/);
  const combinedMaintMatch = p3.match(/整戶擔保維持率\s+([\d.]+)%/);
  const conclusionMatch = p3.match(/盤勢結論\s*[｜|]\s*([^\n]+(?:\n[^\n]+)?)/);

  return {
    type: 'night_margin',
    fileName,
    reportDate,
    dowFuturesPct: parseNum(dowMatch?.[1]),
    spFuturesPct: parseNum(spMatch?.[1]),
    nasdaqFuturesPct: parseNum(nqMatch?.[1]),
    txNightPoint: parseNum(txNightMatch?.[1]),
    txNightDiffPct: parseNum(txNightMatch?.[3]),
    marginTotalBillion: parseNum(marginTotalMatch?.[1]),
    marginDailyChangeBillion: parseNum(marginTotalMatch?.[2]),
    twseMaintRatioPct: parseNum(twseMaintMatch?.[1]),
    tpexMaintRatioPct: parseNum(tpexMaintMatch?.[1]),
    combinedMaintRatioPct: parseNum(combinedMaintMatch?.[1]),
    conclusionText: conclusionMatch ? conclusionMatch[1].trim() : null,
  };
}

export async function parseDailyReportPdf(
  file: File,
): Promise<ParsedClosingPdf | ParsedNightPdf> {
  const pages = await extractPdfPageLines(file);
  const firstPageText = (pages[0] || []).join('\n');

  if (
    firstPageText.includes('美股盤前') ||
    firstPageText.includes('台指期夜盤') ||
    pages.some((p) => p.join('\n').includes('融資維持率估算'))
  ) {
    return parseNightMarginPdf(file.name, pages);
  }

  return parseClosingOverviewPdf(file.name, pages);
}
