/**
 * 啟發式檢驗與同班常模統計共用模組。
 * 不依賴產品領域層，純數學與統計邏輯。
 */

export interface DivisibilityResult {
  isDivisible: boolean;
  unitPrice: number | null;
  note: string | null;
}

export interface UnitPriceRow {
  tuitionAmount: number | null;
  sessions: number | null;
}

export interface UnitPriceCheck {
  /** 此列是否為可整除、參與單價比較的列。 */
  compared: boolean;
  unitPrice: number | null;
  /** 同班常見單價；無單一多數時為 null。 */
  modeUnitPrice: number | null;
  isMismatch: boolean;
  note: string | null;
}

export interface SessionUniformityResult {
  classModeSessions: number | null;
  modeCount: number;
  totalWithSessions: number;
  isOutlier: boolean;
  notes: string[];
}

export interface ClassSessionsAnalysis {
  classModeSessions: number | null;
  modeCount: number;
  totalWithSessions: number;
  modeRatio: number;
  isOutlier: (sessions: number | null) => boolean;
  checkSession: (sessions: number | null) => SessionUniformityResult;
}

export interface AncillaryItem {
  subject: string;
  detail: string;
  amount: number | null;
}

export interface AncillaryNormResult {
  subject: string;
  normAmount: number | null;
  studentAmount: number | null;
  isAnomaly: boolean;
  note: string | null;
}

/**
 * 檢驗學費金額除以堂數是否為整數。
 * 無法整除代表平均單價具小數點，可能為插班、扣款或非標準計價。
 */
export function checkTuitionDivisibility(
  tuitionAmount: number | null,
  sessions: number | null
): DivisibilityResult {
  if (tuitionAmount == null || sessions == null || sessions <= 0) {
    return {
      isDivisible: true,
      unitPrice: null,
      note: null,
    };
  }

  const unitPrice = tuitionAmount / sessions;
  const isDivisible = tuitionAmount % sessions === 0;

  if (isDivisible) {
    return {
      isDivisible: true,
      unitPrice,
      note: null,
    };
  }

  const note = `學費 $${tuitionAmount.toLocaleString('zh-TW')} 除以 ${sessions} 堂無法整除（${unitPrice.toFixed(2)} 元）`;
  return {
    isDivisible: false,
    unitPrice,
    note,
  };
}

/**
 * 同班每堂單價一致性（Issue #238 擁有者裁決，暫行例外，#118 新增每堂單價欄位後重新評估）。
 *
 * 只比較**可整除**的學費列（不可整除者另由 `checkTuitionDivisibility` 標示）；
 * 呼叫端須只傳入按堂計價班的學費列（折扣前金額）。同班可比較列的單價應全部相同，
 * 不同即各自標為需人工確認。本函式只列出差異，不判定哪個單價才正確（D17）。
 * 若某單價恰為唯一最多且佔可比較列 >= 50%，僅偏離者被標示；否則（無多數）全部可比較列都標示。
 */
export function analyzeClassUnitPrices(rows: UnitPriceRow[]): UnitPriceCheck[] {
  const unitPriceOf = (r: UnitPriceRow): number | null => {
    if (r.tuitionAmount == null || r.sessions == null || r.sessions <= 0) return null;
    return r.tuitionAmount % r.sessions === 0 ? r.tuitionAmount / r.sessions : null;
  };
  const prices = rows.map(unitPriceOf);
  const freq = new Map<number, number>();
  for (const p of prices) {
    if (p !== null) freq.set(p, (freq.get(p) ?? 0) + 1);
  }
  const compared = prices.filter((p) => p !== null).length;

  let modeUnitPrice: number | null = null;
  if (freq.size > 1) {
    const sorted = [...freq.entries()].sort((a, b) => b[1] - a[1]);
    const [topPrice, topCount] = sorted[0];
    if (sorted[1][1] < topCount && topCount / compared >= 0.5) modeUnitPrice = topPrice;
  }

  const fmt = (n: number) => n.toLocaleString('zh-TW');
  const summary = [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([price, count]) => `${fmt(price)} 元（${count} 列）`)
    .join('、');

  return prices.map((unitPrice) => {
    if (unitPrice === null) {
      return { compared: false, unitPrice: null, modeUnitPrice: null, isMismatch: false, note: null };
    }
    const isMismatch = freq.size > 1 && (modeUnitPrice === null || unitPrice !== modeUnitPrice);
    const note = isMismatch
      ? modeUnitPrice !== null
        ? `同班每堂單價應相同：此列 ${fmt(unitPrice)} 元，同班較多數為 ${fmt(modeUnitPrice)} 元（同班各單價：${summary}），請人工確認。`
        : `同班每堂單價應相同，但同班各單價不一（${summary}），無單一多數，請人工確認。`
      : null;
    return { compared: true, unitPrice, modeUnitPrice, isMismatch, note };
  });
}

export interface MonthlyFeeRowCheck {
  isMismatch: boolean;
  note: string | null;
}

export interface MonthlyFeeAnalysis {
  isLikelyMonthly: boolean;
  /** 同班多數學費（疑似月費）；非疑似月費班時為 null。 */
  modeAmount: number | null;
  modeCount: number;
  /** 參與判定的列數（有學費金額與堂數者）。 */
  total: number;
  rows: MonthlyFeeRowCheck[];
}

/** 疑似月費班的最少「同額且除不盡」列數（Issue #275 擁有者裁決：同班大量相同除不盡）。 */
export const MONTHLY_FEE_MIN_INDIVISIBLE_ROWS = 3;

/**
 * 疑似月費班判定（Issue #275 擁有者裁決 2026-12-06）。
 *
 * 米豆奶對月費班也寫堂數，無法從明細文字分辨；也不得以班名猜測（§9.0）。改依報表數字：
 * 同班學費眾數為唯一最多、佔可判定列 >= 50%，且該金額除不盡堂數的列 >= 3 → 疑似月費班。
 * 疑似月費班改檢查同班月費一致：學費不等於眾數者標示。只列出差異，不判定哪個金額正確（D17）。
 * 呼叫端須只傳入按堂計價班的學費列（折扣前金額）。
 */
export function analyzeMonthlyFeeClass(rows: UnitPriceRow[]): MonthlyFeeAnalysis {
  const usable = (r: UnitPriceRow) => r.tuitionAmount != null && r.sessions != null && r.sessions > 0;
  const freq = new Map<number, number>();
  for (const r of rows) {
    if (usable(r)) freq.set(r.tuitionAmount!, (freq.get(r.tuitionAmount!) ?? 0) + 1);
  }
  const total = [...freq.values()].reduce((a, b) => a + b, 0);
  const none: MonthlyFeeAnalysis = {
    isLikelyMonthly: false, modeAmount: null, modeCount: 0, total,
    rows: rows.map(() => ({ isMismatch: false, note: null })),
  };
  const sorted = [...freq.entries()].sort((a, b) => b[1] - a[1]);
  if (!sorted.length) return none;
  const [modeAmount, modeCount] = sorted[0];
  if ((sorted[1]?.[1] ?? 0) >= modeCount || modeCount / total < 0.5) return none;
  const indivisible = rows.filter((r) => usable(r) && r.tuitionAmount === modeAmount && modeAmount % r.sessions! !== 0).length;
  if (indivisible < MONTHLY_FEE_MIN_INDIVISIBLE_ROWS) return none;

  const fmt = (n: number) => n.toLocaleString('zh-TW');
  return {
    isLikelyMonthly: true,
    modeAmount,
    modeCount,
    total,
    rows: rows.map((r) => {
      if (r.tuitionAmount == null || r.tuitionAmount === modeAmount) return { isMismatch: false, note: null };
      return {
        isMismatch: true,
        note: `疑似月費班：同班多數學費為 ${fmt(modeAmount)} 元（${modeCount}／${total} 列），此列 ${fmt(r.tuitionAmount)} 元，月費和同班其他人不同，請人工確認。`,
      };
    }),
  };
}

/**
 * 同班堂數眾數與偏離分析。
 * 若某堂數佔全班 >= 50%，定義為常規堂數；少數偏離者標示為 outlier。
 */
export function analyzeClassSessions(
  classRecords: Array<{ sessions: number | null }>
): ClassSessionsAnalysis {
  const validSessions = classRecords
    .map(r => r.sessions)
    .filter((s): s is number => typeof s === 'number' && s > 0);

  const totalWithSessions = validSessions.length;
  if (totalWithSessions === 0) {
    return {
      classModeSessions: null,
      modeCount: 0,
      totalWithSessions: 0,
      modeRatio: 0,
      isOutlier: () => false,
      checkSession: () => ({
        classModeSessions: null,
        modeCount: 0,
        totalWithSessions: 0,
        isOutlier: false,
        notes: [],
      }),
    };
  }

  const freq = new Map<number, number>();
  for (const s of validSessions) {
    freq.set(s, (freq.get(s) ?? 0) + 1);
  }

  let maxCount = 0;
  let candidateMode: number | null = null;
  for (const [s, count] of freq.entries()) {
    if (count > maxCount) {
      maxCount = count;
      candidateMode = s;
    }
  }

  const modeRatio = maxCount / totalWithSessions;
  const classModeSessions = modeRatio >= 0.5 ? candidateMode : null;
  const modeCount = classModeSessions !== null ? maxCount : 0;

  const isOutlier = (sessions: number | null): boolean => {
    if (sessions == null || classModeSessions == null) return false;
    return sessions !== classModeSessions;
  };

  const checkSession = (sessions: number | null): SessionUniformityResult => {
    const outlier = isOutlier(sessions);
    const notes: string[] = [];
    if (outlier && sessions != null && classModeSessions != null) {
      notes.push(
        `同班常規堂數為 ${classModeSessions} 堂（佔 ${Math.round(modeRatio * 100)}%），此生為 ${sessions} 堂，堂數偏離常模。`
      );
    }
    return {
      classModeSessions,
      modeCount,
      totalWithSessions,
      isOutlier: outlier,
      notes,
    };
  };

  return {
    classModeSessions,
    modeCount,
    totalWithSessions,
    modeRatio,
    isOutlier,
    checkSession,
  };
}

/**
 * 是否為車資項（Issue #236 擁有者裁決 2）。
 *
 * 辨識規則：品項的**科目或明細文字含「車資」**。取自報表品項文字，不寫死任何學生資料；
 * 不猜測其他寫法（如「車費」「交通」）——報表出現新寫法時在此一處補規則。
 */
export function isFareItem(item: Pick<AncillaryItem, 'subject' | 'detail'>): boolean {
  return (item.subject ?? '').includes('車資') || (item.detail ?? '').includes('車資');
}

/**
 * 同班附加費用常模統計與偏離檢驗。
 * 若同班有 >= 50% 學生收取特定非零金額，該金額即為常模。
 *
 * 車資項（`isFareItem`）不計入學生合計與常模；車資另表呈現（#241）。
 */
export function analyzeClassAncillaryNorms(
  classStudentFees: Map<string, AncillaryItem[]>
): Map<string, AncillaryNormResult[]> {
  const result = new Map<string, AncillaryNormResult[]>();
  const totalStudents = classStudentFees.size;
  if (totalStudents === 0) return result;

  // 1. 整理每個學生在各科目的金額彙總
  const studentSubjectMap = new Map<string, Map<string, { totalAmount: number; details: string[] }>>();
  const allSubjects = new Set<string>();

  for (const [studentName, items] of classStudentFees.entries()) {
    const subjectMap = new Map<string, { totalAmount: number; details: string[] }>();
    for (const item of items) {
      if (!item.subject || isFareItem(item)) continue;
      allSubjects.add(item.subject);
      const existing = subjectMap.get(item.subject) ?? { totalAmount: 0, details: [] };
      existing.totalAmount += item.amount ?? 0;
      if (item.detail) existing.details.push(item.detail);
      subjectMap.set(item.subject, existing);
    }
    studentSubjectMap.set(studentName, subjectMap);
    result.set(studentName, []);
  }

  // 2. 對每個科目計算常模
  const subjectNorms = new Map<string, { normAmount: number | null; count: number }>();
  for (const subject of allSubjects) {
    const amountFreq = new Map<number, number>();
    for (const studentName of classStudentFees.keys()) {
      const studentFee = studentSubjectMap.get(studentName)?.get(subject);
      const amt = studentFee?.totalAmount ?? 0;
      if (amt > 0) {
        amountFreq.set(amt, (amountFreq.get(amt) ?? 0) + 1);
      }
    }

    let normAmount: number | null = null;
    let maxCount = 0;
    for (const [amt, count] of amountFreq.entries()) {
      if (count > maxCount) {
        maxCount = count;
        if (count / totalStudents >= 0.5) {
          normAmount = amt;
        }
      }
    }
    subjectNorms.set(subject, { normAmount, count: maxCount });
  }

  // 3. 對每位學生比對常模
  for (const studentName of classStudentFees.keys()) {
    const studentList = result.get(studentName)!;
    const subjectMap = studentSubjectMap.get(studentName);

    for (const subject of allSubjects) {
      const normInfo = subjectNorms.get(subject);
      const normAmount = normInfo?.normAmount ?? null;
      const studentFee = subjectMap?.get(subject);
      const studentAmount = studentFee?.totalAmount ?? 0;
      const details = studentFee?.details.join('、') ?? '';

      if (normAmount !== null) {
        if (studentAmount === normAmount) {
          studentList.push({
            subject,
            normAmount,
            studentAmount,
            isAnomaly: false,
            note: null,
          });
        } else {
          const note = studentAmount === 0
            ? `同班${subject}常模為 $${normAmount.toLocaleString('zh-TW')}，此生為 $0（未收取），請確認是否自備教材或漏收。`
            : `同班${subject}常模為 $${normAmount.toLocaleString('zh-TW')}，此生為 $${studentAmount.toLocaleString('zh-TW')}，金額偏離常模。`;
          studentList.push({
            subject,
            normAmount,
            studentAmount,
            isAnomaly: true,
            note,
          });
        }
      } else if (studentAmount > 0) {
        // 非常模項目（例如少數人領取的商品）
        const detailPart = details ? `${details} ` : '';
        const note = `此生另有${subject}明細：${detailPart}($${studentAmount.toLocaleString('zh-TW')})`;
        studentList.push({
          subject,
          normAmount: null,
          studentAmount,
          isAnomaly: false,
          note,
        });
      }
    }
  }

  return result;
}
