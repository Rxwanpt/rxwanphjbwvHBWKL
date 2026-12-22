import type { KpiDirection, BonusRevenueType, BonusSplitMode } from "@prisma/client";
import type { KpiConfigJson, BonusConfigJson, PracticalRubricJson, LaborConfigJson, PracticalScoreEntry } from "./config-types";
import { round2, roundVnd } from "./utils";

// ============================================================================
// 1. KPI FORMULAS (2-WAY + CAP + ZERO TARGET)
// ============================================================================

export interface KpiItemCalcResult {
  achievementPct: number | null;
  cappedScorePct: number | null;
  ratingCode: string;
  ratingLabel: string;
  ratingColor: string;
}

export function getKpiRating(score: number | null, config: KpiConfigJson): { code: string; label: string; color: string } {
  if (score === null || !Number.isFinite(score)) {
    return { code: "CHUA_NHAP", label: "Chưa nhập", color: "slate" };
  }
  const bands = [...config.rating_bands].sort((a, b) => a.min_pct - b.min_pct);
  for (const band of bands) {
    const gteMin = score >= band.min_pct;
    const ltMax = band.max_pct_exclusive === null ? true : score < band.max_pct_exclusive;
    if (gteMin && ltMax) {
      return { code: band.code, label: band.label, color: band.color };
    }
  }
  const last = bands[bands.length - 1];
  return last ? { code: last.code, label: last.label, color: last.color } : { code: "CHUA_NHAP", label: "Chưa nhập", color: "slate" };
}

export function calculateKpiItem(
  direction: KpiDirection,
  targetValue: number | null | undefined,
  actualValue: number | null | undefined,
  config: KpiConfigJson
): KpiItemCalcResult {
  if (
    targetValue === null ||
    targetValue === undefined ||
    actualValue === null ||
    actualValue === undefined ||
    !Number.isFinite(targetValue) ||
    !Number.isFinite(actualValue)
  ) {
    return {
      achievementPct: null,
      cappedScorePct: null,
      ratingCode: "CHUA_NHAP",
      ratingLabel: "Chưa nhập",
      ratingColor: "slate",
    };
  }

  const cap = config.max_score_cap_pct;
  let rawPct = 0;

  if (direction === "HIGHER_IS_BETTER") {
    if (targetValue > 0) {
      rawPct = (actualValue / targetValue) * 100;
    } else if (targetValue === 0) {
      rawPct = actualValue > 0 ? cap : actualValue === 0 ? 100 : 0;
    } else {
      rawPct = 0;
    }
  } else {
    // LOWER_IS_BETTER
    if (targetValue > 0) {
      if (actualValue <= 0) {
        rawPct = config.lower_is_better_zero_actual_mode === "CAP" ? cap : 100;
      } else {
        rawPct = (targetValue / actualValue) * 100;
      }
    } else {
      // targetValue === 0
      if (actualValue <= 0) {
        rawPct = 100;
      } else {
        const rule = config.zero_target_lower_is_better_rule;
        if (rule.mode === "ZERO_ON_ANY") {
          rawPct = rule.min_pct;
        } else {
          rawPct = Math.max(rule.min_pct, 100 - actualValue * rule.penalty_pct_per_unit);
        }
      }
    }
  }

  const achievementPct = round2(Math.max(0, rawPct));
  const cappedScorePct = round2(Math.min(achievementPct, cap));
  const rating = getKpiRating(cappedScorePct, config);

  return {
    achievementPct,
    cappedScorePct,
    ratingCode: rating.code,
    ratingLabel: rating.label,
    ratingColor: rating.color,
  };
}

export function calculateKpiSheetSummary(
  items: Array<{ weightPct: number; cappedScorePct: number | null }>,
  config: KpiConfigJson
): {
  weightSumPct: number;
  enteredWeightPct: number;
  totalScore: number | null;
  ratingCode: string;
  ratingLabel: string;
} {
  let weightSumPct = 0;
  let enteredWeightPct = 0;
  let weightedSum = 0;

  for (const item of items) {
    weightSumPct += item.weightPct;
    if (item.cappedScorePct !== null && Number.isFinite(item.cappedScorePct) && item.weightPct > 0) {
      enteredWeightPct += item.weightPct;
      weightedSum += item.cappedScorePct * item.weightPct;
    }
  }

  weightSumPct = round2(weightSumPct);
  enteredWeightPct = round2(enteredWeightPct);

  if (enteredWeightPct <= 0) {
    return {
      weightSumPct,
      enteredWeightPct: 0,
      totalScore: null,
      ratingCode: "CHUA_NHAP",
      ratingLabel: "Chưa nhập",
    };
  }

  const totalScore = round2(weightedSum / enteredWeightPct);
  const rating = getKpiRating(totalScore, config);
  return {
    weightSumPct,
    enteredWeightPct,
    totalScore,
    ratingCode: rating.code,
    ratingLabel: rating.label,
  };
}

// ============================================================================
// 2. PRACTICAL RUBRIC CONVERSION
// ============================================================================

export function calculatePracticalGroupScores(
  evaluations: Array<{ scores: PracticalScoreEntry[] }>
): {
  avgTotalScore: number | null;
  groupScores: Array<{ groupCode: string; groupName: string; avgScore: number; maxScore: number; pct: number }>;
} {
  if (evaluations.length === 0) return { avgTotalScore: null, groupScores: [] };

  const totals = evaluations.map((ev) => ev.scores.reduce((s, x) => s + x.rawScore * x.weight, 0));
  const avgTotalScore = round2(totals.reduce((s, v) => s + v, 0) / evaluations.length);

  const groupMap = new Map<string, { groupCode: string; groupName: string; sumScore: number; maxScore: number }>();
  const first = evaluations[0]!;
  for (const item of first.scores) {
    const existing = groupMap.get(item.groupCode);
    if (existing) {
      existing.maxScore += item.maxScore;
    } else {
      groupMap.set(item.groupCode, {
        groupCode: item.groupCode,
        groupName: item.groupName,
        sumScore: 0,
        maxScore: item.maxScore,
      });
    }
  }

  for (const ev of evaluations) {
    for (const item of ev.scores) {
      const g = groupMap.get(item.groupCode);
      if (g) g.sumScore += item.rawScore * item.weight;
    }
  }

  const groupOrder = ["I", "II", "III", "IV"];
  const groupScores = Array.from(groupMap.values())
    .sort((a, b) => groupOrder.indexOf(a.groupCode) - groupOrder.indexOf(b.groupCode))
    .map((g) => {
      const avg = round2(g.sumScore / evaluations.length);
      return {
        groupCode: g.groupCode,
        groupName: g.groupName,
        avgScore: avg,
        maxScore: g.maxScore,
        pct: g.maxScore > 0 ? round2((avg / g.maxScore) * 100) : 0,
      };
    });

  return { avgTotalScore, groupScores };
}

export function getSuggestedLevelBand(score: number | null, rubric: PracticalRubricJson) {
  if (score === null || !Number.isFinite(score)) return null;
  const rounded = Math.round(score);
  const bands = [...rubric.level_conversion_bands].sort((a, b) => b.min_score - a.min_score);
  for (const band of bands) {
    if (rounded >= band.min_score) return band;
  }
  return bands[bands.length - 1] ?? null;
}

// ============================================================================
// 3. LABOR EVALUATION (100-PT DEDUCTION)
// ============================================================================

export function getLaborRating(score: number, bands: LaborConfigJson["rating_bands"]): { code: string; label: string } {
  const sorted = [...bands].sort((a, b) => b.min_score - a.min_score);
  for (const b of sorted) {
    if (score >= b.min_score) return { code: b.code, label: b.label };
  }
  const last = sorted[sorted.length - 1];
  return last ? { code: last.code, label: last.label } : { code: "YEU", label: "Loại Yếu" };
}

export function calculateLaborStageScore(
  baseScore: number,
  entries: Array<{ deductionPoints: number }>,
  bands: LaborConfigJson["rating_bands"]
): { totalDeduction: number; finalScore: number; ratingCode: string; ratingLabel: string } {
  const totalDeduction = round2(entries.reduce((sum, e) => sum + Math.max(0, e.deductionPoints), 0));
  const finalScore = round2(Math.max(0, baseScore - totalDeduction));
  const rating = getLaborRating(finalScore, bands);
  return { totalDeduction, finalScore, ratingCode: rating.code, ratingLabel: rating.label };
}

// ============================================================================
// 4. MONTHLY EXCESS-REVENUE BONUS
// ============================================================================

export interface BonusRuleInput {
  revenueType: BonusRevenueType;
  code: string;
  block: string;
  label: string;
  rate: number;
  splitMode: BonusSplitMode;
  positionCode: string | null;
  sortOrder: number;
}

export interface BonusEmployeeInput {
  id: string;
  fullName: string;
  positionCode: string | null;
  positionTitle: string | null;
  role: string;
  currentLevel: number | null;
  kpiScore: number | null;
  laborGrade: string | null;
}

export interface ExistingManualAdjustment {
  manualAdjustment: number;
  adjustmentReason: string | null;
}

export interface CalculatedBonusLine {
  revenueType: BonusRevenueType;
  ruleCode: string;
  lineKey: string;
  label: string;
  block: string;
  splitMode: BonusSplitMode;
  userId: string | null;
  employeeNameSnapshot: string | null;
  positionSnapshot: string | null;
  techLevelSnapshot: number | null;
  rate: number;
  headcountInGroup: number;
  shareWeight: number;
  maxBonus: number;
  kpiScoreSnapshot: number | null;
  laborGradeSnapshot: string | null;
  kpiFactor: number;
  afterKpiBonus: number;
  kpiDeductionSurplus: number;
  manualAdjustment: number;
  adjustmentReason: string | null;
  finalBonus: number;
  sortOrder: number;
}

export interface CalculatedBonusSheet {
  excessRevenue: number;
  secondaryExcess: number;
  primaryExcess: number;
  totalPool: number;
  primaryPool: number;
  secondaryPool: number;
  kpiSurplusToFund: number;
  unfilledToFund: number;
  totalDistributed: number;
  baseFundPrimary: number;
  baseFundSecondary: number;
  lines: CalculatedBonusLine[];
}

function getKpiFactor(emp: BonusEmployeeInput, config: BonusConfigJson): number {
  if (config.kpi_deduction_mode === "BY_LABOR_GRADE") {
    if (!emp.laborGrade) return 1;
    const rate = config.labor_grade_rates[emp.laborGrade];
    return rate === undefined ? 1 : Math.min(1, Math.max(0, rate));
  }
  // PROPORTIONAL_CAP_100
  if (emp.kpiScore === null || !Number.isFinite(emp.kpiScore)) return 1;
  return round2(Math.min(100, Math.max(0, emp.kpiScore))) / 100;
}

export function calculateBonusSheet(params: {
  targetRevenue: number;
  actualTotalRevenue: number;
  secondaryRevenue: number;
  poolRate: number;
  config: BonusConfigJson;
  rules: BonusRuleInput[];
  employees: BonusEmployeeInput[];
  existingAdjustments?: Map<string, ExistingManualAdjustment>;
}): CalculatedBonusSheet {
  const { targetRevenue, actualTotalRevenue, secondaryRevenue, poolRate, config, rules, employees, existingAdjustments } = params;

  const safeTarget = Math.max(0, targetRevenue);
  const safeActual = Math.max(0, actualTotalRevenue);
  const safeSecondary = Math.max(0, secondaryRevenue);
  const safePoolRate = Math.min(1, Math.max(0, poolRate));

  let excessRevenue = 0;
  let secondaryExcess = 0;
  let primaryExcess = 0;

  if (config.secondary_mode === "INDEPENDENT") {
    const primaryActual = Math.max(0, safeActual - safeSecondary);
    primaryExcess = Math.max(0, primaryActual - safeTarget);
    secondaryExcess = safeSecondary;
    excessRevenue = primaryExcess + secondaryExcess;
  } else {
    // CAPPED_BY_EXCESS (default from spec)
    excessRevenue = Math.max(0, safeActual - safeTarget);
    secondaryExcess = Math.min(safeSecondary, excessRevenue);
    primaryExcess = Math.max(0, excessRevenue - safeSecondary);
  }

  const primaryPool = roundVnd(primaryExcess * safePoolRate);
  const secondaryPool = roundVnd(secondaryExcess * safePoolRate);
  const totalPool = primaryPool + secondaryPool;

  const lines: CalculatedBonusLine[] = [];
  let kpiSurplusToFund = 0;
  let unfilledToFund = 0;
  let totalDistributed = 0;
  let baseFundPrimary = 0;
  let baseFundSecondary = 0;

  const technicians = employees.filter((e) => e.positionCode === "KTV" || e.role === "TECHNICIAN");

  const adjKey = (rev: BonusRevenueType, ruleCode: string, lineKey: string) => `${rev}::${ruleCode}::${lineKey}`;

  const pushEmployeeLine = (
    rule: BonusRuleInput,
    emp: BonusEmployeeInput,
    headcount: number,
    shareWeight: number,
    maxBonus: number,
    effectiveRate: number,
    sortOrder: number
  ) => {
    const kpiFactor = getKpiFactor(emp, config);
    const maxRounded = roundVnd(maxBonus);
    const afterKpi = roundVnd(maxRounded * kpiFactor);
    const surplus = Math.max(0, maxRounded - afterKpi);
    const existing = existingAdjustments?.get(adjKey(rule.revenueType, rule.code, emp.id));
    const manualAdj = roundVnd(existing?.manualAdjustment ?? 0);
    const finalBonus = Math.max(0, afterKpi + manualAdj);

    kpiSurplusToFund += surplus;
    totalDistributed += finalBonus;

    lines.push({
      revenueType: rule.revenueType,
      ruleCode: rule.code,
      lineKey: emp.id,
      label: rule.label,
      block: rule.block,
      splitMode: rule.splitMode,
      userId: emp.id,
      employeeNameSnapshot: emp.fullName,
      positionSnapshot: emp.positionTitle ?? emp.positionCode,
      techLevelSnapshot: emp.currentLevel,
      rate: effectiveRate,
      headcountInGroup: headcount,
      shareWeight,
      maxBonus: maxRounded,
      kpiScoreSnapshot: emp.kpiScore,
      laborGradeSnapshot: emp.laborGrade,
      kpiFactor,
      afterKpiBonus: afterKpi,
      kpiDeductionSurplus: surplus,
      manualAdjustment: manualAdj,
      adjustmentReason: existing?.adjustmentReason ?? null,
      finalBonus,
      sortOrder,
    });
  };

  const processRevenueType = (revenueType: BonusRevenueType, pool: number) => {
    const typeRules = rules.filter((r) => r.revenueType === revenueType).sort((a, b) => a.sortOrder - b.sortOrder);
    let seq = 0;

    if (config.tech_split_mode === "BY_LEVEL_WEIGHTS") {
      const techRules = typeRules.filter((r) => r.splitMode === "BY_TECH_LEVEL_AND_HEADCOUNT");
      const otherRules = typeRules.filter((r) => r.splitMode !== "BY_TECH_LEVEL_AND_HEADCOUNT");
      const combinedTechRate = techRules.reduce((s, r) => s + r.rate, 0);

      for (const rule of otherRules) {
        seq++;
        const ruleAmount = roundVnd(pool * rule.rate);
        if (rule.splitMode === "FUND") {
          if (revenueType === "PRIMARY") baseFundPrimary += ruleAmount;
          else baseFundSecondary += ruleAmount;
          lines.push({
            revenueType,
            ruleCode: rule.code,
            lineKey: "FUND",
            label: rule.label,
            block: rule.block,
            splitMode: rule.splitMode,
            userId: null,
            employeeNameSnapshot: "Quỹ cuối năm / Khen thưởng",
            positionSnapshot: null,
            techLevelSnapshot: null,
            rate: rule.rate,
            headcountInGroup: 0,
            shareWeight: 1,
            maxBonus: ruleAmount,
            kpiScoreSnapshot: null,
            laborGradeSnapshot: null,
            kpiFactor: 1,
            afterKpiBonus: ruleAmount,
            kpiDeductionSurplus: 0,
            manualAdjustment: 0,
            adjustmentReason: null,
            finalBonus: ruleAmount,
            sortOrder: seq * 10,
          });
          continue;
        }
        const matched = employees.filter((e) => e.positionCode === (rule.positionCode ?? rule.code));
        if (matched.length === 0) {
          if (config.route_unfilled_to_fund) unfilledToFund += ruleAmount;
          lines.push({
            revenueType,
            ruleCode: rule.code,
            lineKey: "UNFILLED",
            label: rule.label,
            block: rule.block,
            splitMode: rule.splitMode,
            userId: null,
            employeeNameSnapshot: "Chưa có nhân sự",
            positionSnapshot: rule.label,
            techLevelSnapshot: null,
            rate: rule.rate,
            headcountInGroup: 0,
            shareWeight: 0,
            maxBonus: ruleAmount,
            kpiScoreSnapshot: null,
            laborGradeSnapshot: null,
            kpiFactor: 0,
            afterKpiBonus: 0,
            kpiDeductionSurplus: 0,
            manualAdjustment: 0,
            adjustmentReason: null,
            finalBonus: 0,
            sortOrder: seq * 10,
          });
        } else {
          matched.forEach((emp, idx) => {
            pushEmployeeLine(rule, emp, matched.length, 1, ruleAmount / matched.length, rule.rate / matched.length, seq * 100 + idx);
          });
        }
      }

      if (combinedTechRate > 0) {
        seq++;
        const combinedAmount = roundVnd(pool * combinedTechRate);
        const syntheticRule: BonusRuleInput = {
          revenueType,
          code: "KTV_WEIGHTED",
          block: "KY_THUAT",
          label: "Khối KTV — Chia theo hệ số bậc tay nghề (1–5)",
          rate: combinedTechRate,
          splitMode: "BY_TECH_LEVEL_AND_HEADCOUNT",
          positionCode: "KTV",
          sortOrder: seq,
        };
        const totalWeight = technicians.reduce((s, t) => s + (config.tech_level_weights[String(t.currentLevel ?? 1)] ?? 1), 0);
        if (technicians.length === 0 || totalWeight <= 0) {
          if (config.route_unfilled_to_fund) unfilledToFund += combinedAmount;
          lines.push({
            revenueType,
            ruleCode: "KTV_WEIGHTED",
            lineKey: "UNFILLED",
            label: syntheticRule.label,
            block: "KY_THUAT",
            splitMode: "BY_TECH_LEVEL_AND_HEADCOUNT",
            userId: null,
            employeeNameSnapshot: "Chưa có KTV",
            positionSnapshot: "Kỹ thuật viên",
            techLevelSnapshot: null,
            rate: combinedTechRate,
            headcountInGroup: 0,
            shareWeight: 0,
            maxBonus: combinedAmount,
            kpiScoreSnapshot: null,
            laborGradeSnapshot: null,
            kpiFactor: 0,
            afterKpiBonus: 0,
            kpiDeductionSurplus: 0,
            manualAdjustment: 0,
            adjustmentReason: null,
            finalBonus: 0,
            sortOrder: seq * 100,
          });
        } else {
          technicians.forEach((emp, idx) => {
            const w = config.tech_level_weights[String(emp.currentLevel ?? 1)] ?? 1;
            const share = w / totalWeight;
            pushEmployeeLine(syntheticRule, emp, technicians.length, w, combinedAmount * share, combinedTechRate * share, seq * 100 + idx);
          });
        }
      }
      return;
    }

    // Default: LEVEL_GTE_3_HARD
    const minHardLevel = config.tech_hard_min_level ?? 3;
    for (const rule of typeRules) {
      seq++;
      const ruleAmount = roundVnd(pool * rule.rate);
      if (rule.splitMode === "FUND") {
        if (revenueType === "PRIMARY") baseFundPrimary += ruleAmount;
        else baseFundSecondary += ruleAmount;
        lines.push({
          revenueType,
          ruleCode: rule.code,
          lineKey: "FUND",
          label: rule.label,
          block: rule.block,
          splitMode: rule.splitMode,
          userId: null,
          employeeNameSnapshot: "Quỹ cuối năm / Khen thưởng",
          positionSnapshot: null,
          techLevelSnapshot: null,
          rate: rule.rate,
          headcountInGroup: 0,
          shareWeight: 1,
          maxBonus: ruleAmount,
          kpiScoreSnapshot: null,
          laborGradeSnapshot: null,
          kpiFactor: 1,
          afterKpiBonus: ruleAmount,
          kpiDeductionSurplus: 0,
          manualAdjustment: 0,
          adjustmentReason: null,
          finalBonus: ruleAmount,
          sortOrder: seq * 100,
        });
        continue;
      }

      let matched: BonusEmployeeInput[] = [];
      if (rule.splitMode === "BY_TECH_LEVEL_AND_HEADCOUNT") {
        if (rule.code === "KTV_SENIOR") {
          matched = technicians.filter((t) => (t.currentLevel ?? 1) >= minHardLevel);
        } else if (rule.code === "KTV_JUNIOR") {
          matched = technicians.filter((t) => (t.currentLevel ?? 1) < minHardLevel);
        } else {
          matched = technicians;
        }
      } else {
        matched = employees.filter((e) => e.positionCode === (rule.positionCode ?? rule.code));
      }

      if (matched.length === 0) {
        if (config.route_unfilled_to_fund) unfilledToFund += ruleAmount;
        lines.push({
          revenueType,
          ruleCode: rule.code,
          lineKey: "UNFILLED",
          label: rule.label,
          block: rule.block,
          splitMode: rule.splitMode,
          userId: null,
          employeeNameSnapshot: "Chưa có nhân sự",
          positionSnapshot: rule.label,
          techLevelSnapshot: null,
          rate: rule.rate,
          headcountInGroup: 0,
          shareWeight: 0,
          maxBonus: ruleAmount,
          kpiScoreSnapshot: null,
          laborGradeSnapshot: null,
          kpiFactor: 0,
          afterKpiBonus: 0,
          kpiDeductionSurplus: 0,
          manualAdjustment: 0,
          adjustmentReason: null,
          finalBonus: 0,
          sortOrder: seq * 100,
        });
      } else {
        matched.forEach((emp, idx) => {
          pushEmployeeLine(rule, emp, matched.length, 1, ruleAmount / matched.length, rule.rate / matched.length, seq * 100 + idx);
        });
      }
    }
  };

  processRevenueType("PRIMARY", primaryPool);
  processRevenueType("SECONDARY", secondaryPool);

  return {
    excessRevenue: roundVnd(excessRevenue),
    secondaryExcess: roundVnd(secondaryExcess),
    primaryExcess: roundVnd(primaryExcess),
    totalPool,
    primaryPool,
    secondaryPool,
    kpiSurplusToFund: config.year_end_carryover ? roundVnd(kpiSurplusToFund) : 0,
    unfilledToFund: roundVnd(unfilledToFund),
    totalDistributed: roundVnd(totalDistributed),
    baseFundPrimary: roundVnd(baseFundPrimary),
    baseFundSecondary: roundVnd(baseFundSecondary),
    lines,
  };
}
