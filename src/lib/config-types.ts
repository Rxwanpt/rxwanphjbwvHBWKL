import { z } from "zod";

export const kpiRatingBandSchema = z.object({
  code: z.string(),
  label: z.string(),
  min_pct: z.number(),
  max_pct_exclusive: z.number().nullable(),
  color: z.string(),
});

export const kpiZeroTargetRuleSchema = z.object({
  mode: z.enum(["PENALTY_PER_INCIDENT", "ZERO_ON_ANY"]).default("PENALTY_PER_INCIDENT"),
  penalty_pct_per_unit: z.number().min(0).max(100).default(50),
  min_pct: z.number().min(0).max(100).default(0),
  note: z.string().optional(),
});

export const kpiConfigJsonSchema = z.object({
  max_score_cap_pct: z.number().min(50).max(200).default(120),
  zero_target_lower_is_better_rule: kpiZeroTargetRuleSchema,
  lower_is_better_zero_actual_mode: z.enum(["100", "CAP"]).default("100"),
  rating_bands: z.array(kpiRatingBandSchema),
  staff_can_self_draft: z.boolean().default(true),
});

export type KpiConfigJson = z.infer<typeof kpiConfigJsonSchema>;
export type KpiRatingBand = z.infer<typeof kpiRatingBandSchema>;

export const practicalRubricJsonSchema = z.object({
  max_total_score: z.number().default(100),
  rating_scale: z.array(
    z.object({
      score: z.number(),
      label: z.string(),
      description: z.string(),
    })
  ),
  level_conversion_bands: z.array(
    z.object({
      min_score: z.number(),
      max_score: z.number(),
      label: z.string(),
      suggested_levels: z.array(z.number()),
      requires_committee_choice: z.boolean().optional(),
    })
  ),
});

export type PracticalRubricJson = z.infer<typeof practicalRubricJsonSchema>;

export const laborRatingBandSchema = z.object({
  code: z.string(),
  label: z.string(),
  min_score: z.number(),
  max_score: z.number(),
});

export const laborConfigJsonSchema = z.object({
  title: z.string(),
  issued_date: z.string(),
  base_score: z.number().default(100),
  scope: z.string(),
  principles: z.array(z.string()),
  note_items_3_to_10: z.string().optional(),
  fine_note: z.string().optional(),
  rating_bands: z.array(laborRatingBandSchema),
  approval_workflow: z.array(
    z.object({
      step: z.number(),
      status: z.string(),
      actor: z.string(),
      description: z.string(),
    })
  ),
  allow_repeat_deductions: z.boolean().default(true),
});

export type LaborConfigJson = z.infer<typeof laborConfigJsonSchema>;

export const summaryBlockSchema = z.object({
  block: z.string(),
  label: z.string(),
  rate: z.number(),
});

export const bonusConfigJsonSchema = z.object({
  title: z.string(),
  pool_rate: z.number().min(0).max(1).default(0.15),
  pool_rate_note: z.string().optional(),
  kpi_deduction_note: z.string().optional(),
  secondary_mode: z.enum(["CAPPED_BY_EXCESS", "INDEPENDENT"]).default("CAPPED_BY_EXCESS"),
  kpi_deduction_mode: z.enum(["PROPORTIONAL_CAP_100", "BY_LABOR_GRADE"]).default("PROPORTIONAL_CAP_100"),
  labor_grade_rates: z
    .record(z.string(), z.number().min(0).max(1))
    .default({ TOT: 1, KHA: 0.9, TRUNG_BINH: 0.7, YEU: 0 }),
  tech_split_mode: z.enum(["LEVEL_GTE_3_HARD", "BY_LEVEL_WEIGHTS"]).default("LEVEL_GTE_3_HARD"),
  tech_hard_min_level: z.number().int().min(1).max(5).default(3),
  tech_level_weights: z
    .record(z.string(), z.number().min(0))
    .default({ "1": 0.6, "2": 0.8, "3": 1.0, "4": 1.25, "5": 1.5 }),
  year_end_carryover: z.boolean().default(true),
  route_unfilled_to_fund: z.boolean().default(false),
  primary_label: z.string().default("Doanh số chính (không bao gồm xe tai nạn)"),
  secondary_label: z.string().default("Doanh số phụ (xe tai nạn)"),
  summary_blocks_primary: z.array(summaryBlockSchema).default([]),
  summary_blocks_secondary: z.array(summaryBlockSchema).default([]),
  discrepancy_warnings: z.array(z.string()).default([]),
});

export type BonusConfigJson = z.infer<typeof bonusConfigJsonSchema>;

export const userGuideJsonSchema = z.object({
  steps: z.array(z.string()),
  rating_convention: z.string(),
  reverse_kpi_note: z.string(),
  recommendation: z.string(),
});

export type UserGuideJson = z.infer<typeof userGuideJsonSchema>;

export interface ProcessStepsJson {
  title: string;
  steps: Array<{
    step: number;
    title: string;
    description: string;
  }>;
}

export interface LaborSubItem {
  code: string;
  description: string;
  deduction_points: number;
}

export interface QuestionSnapshot {
  code: string;
  level: number;
  categoryCode: string;
  categoryName: string;
  sectionTitle: string | null;
  question: string;
  options: Record<"A" | "B" | "C" | "D", string>;
  correctAnswer: "A" | "B" | "C" | "D";
  explanation: string | null;
}

export interface PracticalScoreEntry {
  order: number;
  groupCode: string;
  groupName: string;
  name: string;
  weight: number;
  maxScore: number;
  rawScore: number; // 1..5
  weightedScore: number;
}

export const DEFAULT_KPI_CONFIG: KpiConfigJson = {
  max_score_cap_pct: 120,
  zero_target_lower_is_better_rule: {
    mode: "PENALTY_PER_INCIDENT",
    penalty_pct_per_unit: 50,
    min_pct: 0,
  },
  lower_is_better_zero_actual_mode: "100",
  rating_bands: [
    { code: "KHONG_DAT", label: "Không đạt", min_pct: 0, max_pct_exclusive: 80, color: "red" },
    { code: "CAN_CAI_THIEN", label: "Cần cải thiện", min_pct: 80, max_pct_exclusive: 95, color: "amber" },
    { code: "DAT", label: "Đạt", min_pct: 95, max_pct_exclusive: 100, color: "blue" },
    { code: "VUOT", label: "Vượt", min_pct: 100, max_pct_exclusive: null, color: "green" },
  ],
  staff_can_self_draft: true,
};
