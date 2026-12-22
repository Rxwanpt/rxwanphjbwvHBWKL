import { describe, it, expect } from "vitest";
import {
  calculateKpiItem,
  calculateKpiSheetSummary,
  calculateLaborStageScore,
  calculateBonusSheet,
  calculatePracticalGroupScores,
  getSuggestedLevelBand,
  type BonusRuleInput,
  type BonusEmployeeInput,
} from "./formulas";
import { DEFAULT_KPI_CONFIG, bonusConfigJsonSchema } from "./config-types";

describe("KPI 2-way formulas", () => {
  it("returns CHUA_NHAP when target or actual is missing (never 0%)", () => {
    const r1 = calculateKpiItem("HIGHER_IS_BETTER", 100, null, DEFAULT_KPI_CONFIG);
    expect(r1.ratingCode).toBe("CHUA_NHAP");
    expect(r1.cappedScorePct).toBeNull();

    const r2 = calculateKpiItem("LOWER_IS_BETTER", null, 2, DEFAULT_KPI_CONFIG);
    expect(r2.ratingCode).toBe("CHUA_NHAP");
    expect(r2.achievementPct).toBeNull();
  });

  it("calculates HIGHER_IS_BETTER and caps at 120%", () => {
    const r = calculateKpiItem("HIGHER_IS_BETTER", 100, 150, DEFAULT_KPI_CONFIG);
    expect(r.achievementPct).toBe(150);
    expect(r.cappedScorePct).toBe(120);
    expect(r.ratingCode).toBe("VUOT");

    const rLow = calculateKpiItem("HIGHER_IS_BETTER", 100, 79, DEFAULT_KPI_CONFIG);
    expect(rLow.ratingCode).toBe("KHONG_DAT");
  });

  it("calculates LOWER_IS_BETTER when target > 0 and actual = 0", () => {
    const r100 = calculateKpiItem("LOWER_IS_BETTER", 10, 0, {
      ...DEFAULT_KPI_CONFIG,
      lower_is_better_zero_actual_mode: "100",
    });
    expect(r100.cappedScorePct).toBe(100);

    const rCap = calculateKpiItem("LOWER_IS_BETTER", 10, 0, {
      ...DEFAULT_KPI_CONFIG,
      lower_is_better_zero_actual_mode: "CAP",
    });
    expect(rCap.cappedScorePct).toBe(120);

    const rWorse = calculateKpiItem("LOWER_IS_BETTER", 10, 20, DEFAULT_KPI_CONFIG);
    expect(rWorse.cappedScorePct).toBe(50);
    expect(rWorse.ratingCode).toBe("KHONG_DAT");
  });

  it("applies zero_target_lower_is_better_rule (default -50%/incident, min 0%)", () => {
    expect(calculateKpiItem("LOWER_IS_BETTER", 0, 0, DEFAULT_KPI_CONFIG).cappedScorePct).toBe(100);
    expect(calculateKpiItem("LOWER_IS_BETTER", 0, 1, DEFAULT_KPI_CONFIG).cappedScorePct).toBe(50);
    expect(calculateKpiItem("LOWER_IS_BETTER", 0, 2, DEFAULT_KPI_CONFIG).cappedScorePct).toBe(0);
    expect(calculateKpiItem("LOWER_IS_BETTER", 0, 5, DEFAULT_KPI_CONFIG).cappedScorePct).toBe(0);
  });

  it("computes weighted summary only over entered items and handles 95% total weight", () => {
    const sum = calculateKpiSheetSummary(
      [
        { weightPct: 50, cappedScorePct: 100 },
        { weightPct: 45, cappedScorePct: 80 },
      ],
      DEFAULT_KPI_CONFIG
    );
    expect(sum.weightSumPct).toBe(95);
    expect(sum.enteredWeightPct).toBe(95);
    expect(sum.totalScore).toBeCloseTo((50 * 100 + 45 * 80) / 95, 2);

    const partial = calculateKpiSheetSummary(
      [
        { weightPct: 30, cappedScorePct: 100 },
        { weightPct: 70, cappedScorePct: null },
      ],
      DEFAULT_KPI_CONFIG
    );
    expect(partial.totalScore).toBe(100);
    expect(partial.enteredWeightPct).toBe(30);

    const empty = calculateKpiSheetSummary([{ weightPct: 100, cappedScorePct: null }], DEFAULT_KPI_CONFIG);
    expect(empty.totalScore).toBeNull();
    expect(empty.ratingCode).toBe("CHUA_NHAP");
  });
});

describe("Practical rubric & Labor evaluation formulas", () => {
  it("averages multiple evaluators and maps 50-64 to ambiguous Bậc 1-2 band", () => {
    const agg = calculatePracticalGroupScores([
      {
        scores: [
          { order: 1, groupCode: "I", groupName: "KT", name: "A", weight: 10, maxScore: 50, rawScore: 2, weightedScore: 20 },
          { order: 2, groupCode: "II", groupName: "TH", name: "B", weight: 10, maxScore: 50, rawScore: 4, weightedScore: 40 },
        ],
      },
      {
        scores: [
          { order: 1, groupCode: "I", groupName: "KT", name: "A", weight: 10, maxScore: 50, rawScore: 4, weightedScore: 40 },
          { order: 2, groupCode: "II", groupName: "TH", name: "B", weight: 10, maxScore: 50, rawScore: 2, weightedScore: 20 },
        ],
      },
    ]);
    expect(agg.avgTotalScore).toBe(60);
    const band = getSuggestedLevelBand(60, {
      max_total_score: 100,
      rating_scale: [],
      level_conversion_bands: [
        { min_score: 0, max_score: 49, label: "Không đạt", suggested_levels: [] },
        { min_score: 50, max_score: 64, label: "Đạt Bậc 1–2", suggested_levels: [1, 2], requires_committee_choice: true },
        { min_score: 65, max_score: 79, label: "Đạt Bậc 3", suggested_levels: [3] },
      ],
    });
    expect(band?.suggested_levels).toEqual([1, 2]);
  });

  it("clamps labor score at 0 and maps fractional scores without gaps", () => {
    const bands = [
      { code: "TOT", label: "Loại Tốt", min_score: 90, max_score: 100 },
      { code: "KHA", label: "Loại Khá", min_score: 80, max_score: 89 },
      { code: "TRUNG_BINH", label: "Loại Trung bình", min_score: 70, max_score: 79 },
      { code: "YEU", label: "Loại Yếu", min_score: 0, max_score: 69 },
    ];
    expect(calculateLaborStageScore(100, [{ deductionPoints: 10.5 }], bands).ratingCode).toBe("KHA");
    expect(calculateLaborStageScore(100, [{ deductionPoints: 10 }], bands).ratingCode).toBe("TOT");
    const floor = calculateLaborStageScore(100, [{ deductionPoints: 140 }], bands);
    expect(floor.finalScore).toBe(0);
    expect(floor.ratingCode).toBe("YEU");
  });
});

describe("Bonus excess-revenue calculation", () => {
  const config = bonusConfigJsonSchema.parse({ title: "Test" });
  const rules: BonusRuleInput[] = [
    { revenueType: "PRIMARY", code: "QUAN_DOC", block: "KY_THUAT", label: "Quản đốc", rate: 0.5, splitMode: "BY_ROLE", positionCode: "QUAN_DOC", sortOrder: 1 },
    { revenueType: "PRIMARY", code: "KTV_SENIOR", block: "KY_THUAT", label: "KTV cứng", rate: 0.3, splitMode: "BY_TECH_LEVEL_AND_HEADCOUNT", positionCode: null, sortOrder: 2 },
    { revenueType: "PRIMARY", code: "KTV_JUNIOR", block: "KY_THUAT", label: "KTV <3", rate: 0.1, splitMode: "BY_TECH_LEVEL_AND_HEADCOUNT", positionCode: null, sortOrder: 3 },
    { revenueType: "PRIMARY", code: "QUY_CUOI_NAM", block: "QUY_CUOI_NAM", label: "Quỹ", rate: 0.1, splitMode: "FUND", positionCode: null, sortOrder: 4 },
  ];
  const employees: BonusEmployeeInput[] = [
    { id: "qd", fullName: "QD", positionCode: "QUAN_DOC", positionTitle: "Quản đốc", role: "FOREMAN", currentLevel: null, kpiScore: 80, laborGrade: "KHA" },
    { id: "k3", fullName: "KTV3", positionCode: "KTV", positionTitle: "KTV", role: "TECHNICIAN", currentLevel: 3, kpiScore: 115, laborGrade: "TOT" },
    { id: "k2", fullName: "KTV2", positionCode: "KTV", positionTitle: "KTV", role: "TECHNICIAN", currentLevel: 2, kpiScore: null, laborGrade: null },
  ];

  it("blocks negative excess revenue", () => {
    const res = calculateBonusSheet({
      targetRevenue: 500_000_000,
      actualTotalRevenue: 400_000_000,
      secondaryRevenue: 50_000_000,
      poolRate: 0.15,
      config,
      rules,
      employees,
    });
    expect(res.excessRevenue).toBe(0);
    expect(res.totalPool).toBe(0);
    expect(res.secondaryExcess).toBe(0);
  });

  it("splits primary/secondary, places Level 3 into KTV_SENIOR, caps KPI factor at 100%, carries surplus to fund", () => {
    const res = calculateBonusSheet({
      targetRevenue: 1_000_000_000,
      actualTotalRevenue: 1_200_000_000,
      secondaryRevenue: 50_000_000,
      poolRate: 0.15,
      config,
      rules,
      employees,
    });
    expect(res.excessRevenue).toBe(200_000_000);
    expect(res.secondaryExcess).toBe(50_000_000);
    expect(res.primaryExcess).toBe(150_000_000);
    expect(res.primaryPool).toBe(22_500_000);

    const qdLine = res.lines.find((l) => l.userId === "qd")!;
    expect(qdLine.maxBonus).toBe(11_250_000);
    expect(qdLine.kpiFactor).toBe(0.8);
    expect(qdLine.afterKpiBonus).toBe(9_000_000);
    expect(qdLine.kpiDeductionSurplus).toBe(2_250_000);

    const k3Line = res.lines.find((l) => l.userId === "k3")!;
    expect(k3Line.ruleCode).toBe("KTV_SENIOR");
    expect(k3Line.kpiFactor).toBe(1); // capped at 100% despite 115% KPI
    expect(k3Line.finalBonus).toBe(6_750_000);

    const k2Line = res.lines.find((l) => l.userId === "k2")!;
    expect(k2Line.ruleCode).toBe("KTV_JUNIOR");
    expect(k2Line.kpiFactor).toBe(1); // no KPI -> 100%

    expect(res.kpiSurplusToFund).toBe(2_250_000);
    expect(res.baseFundPrimary).toBe(2_250_000);
  });
});
