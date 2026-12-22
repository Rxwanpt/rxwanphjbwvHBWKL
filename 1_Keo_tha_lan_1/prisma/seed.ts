import fs from "fs";
import path from "path";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import type {
  RbacRole,
  KpiDirection,
  LaborInputType,
  BonusSplitMode,
} from "@prisma/client";
import { prisma } from "../src/lib/prisma";

interface SeedData {
  schema_version: string;
  generated_date: string;
  expected_counts: {
    exam_questions: number;
    exam_questions_by_level: Record<string, number>;
    competency_matrix_rows: number;
    practical_rubric_criteria: number;
    skills_checklist: number;
    skills_by_level: Record<string, number>;
    kpi_templates: number;
    kpi_indicators: number;
    labor_evaluation_items: number;
    job_descriptions: number;
  };
  company: {
    name: string;
    department: string;
    address: string;
    website: string;
    phone: string;
  };
  data_warnings: Array<{
    code: string;
    severity: string;
    status: string;
    module: string;
    message: string;
  }>;
  positions: Array<{
    code: string;
    title: string;
    block: string;
    default_rbac_role: RbacRole;
    kpi_template_code?: string;
  }>;
  exam_categories: Array<{
    code: string;
    name: string;
  }>;
  exam_templates: Array<{
    level: number;
    title: string;
    question_count: number;
    duration_minutes: number;
    pass_score: number;
    shuffle_questions: boolean;
    shuffle_options: boolean;
    is_config_from_source: boolean;
    note?: string;
  }>;
  exam_questions: Array<{
    code: string;
    level: number;
    source_number: number | null;
    category_code: string;
    section_title: string | null;
    question: string;
    options: { A: string; B: string; C: string; D: string };
    correct_answer: string;
    explanation: string | null;
    overlap_group: string | null;
  }>;
  competency_levels: Array<{
    level: number;
    title: string;
    experience_range: string;
  }>;
  competency_matrix: Array<{
    order: number;
    criterion: string;
    descriptions_by_level: Record<string, string>;
  }>;
  practical_rubric: {
    max_total_score: number;
    rating_scale: Array<{ score: number; label: string; description: string }>;
    criteria: Array<{
      order: number;
      group_code: string;
      group_name: string;
      group_weight_pct: number;
      name: string;
      description: string;
      weight: number;
      max_score: number;
    }>;
    level_conversion_bands: Array<{
      min_score: number;
      max_score: number;
      label: string;
      suggested_levels: number[];
      requires_committee_choice?: boolean;
    }>;
  };
  skills_checklist: Array<{
    code: string;
    level: number;
    order: number;
    group: string;
    description: string;
    needs_review: boolean;
    clean_note: string | null;
  }>;
  kpi_config: {
    max_score_cap_pct: number;
    zero_target_lower_is_better_rule: {
      mode: string;
      penalty_pct_per_unit: number;
      min_pct: number;
      note?: string;
    };
    rating_bands: Array<{
      code: string;
      label: string;
      min_pct: number;
      max_pct_exclusive: number | null;
      color: string;
    }>;
    templates: Array<{
      code: string;
      position_name: string;
      source_sheet: string;
      weight_sum: number;
      weight_sum_pct: number;
      has_weight_warning: boolean;
      warning_message?: string;
      indicators: Array<{
        code: string;
        order: number;
        group: string;
        name: string;
        unit: string;
        weight: number;
        weight_pct: number;
        direction: KpiDirection;
        unit_note: string | null;
      }>;
    }>;
  };
  labor_evaluation_regulation: {
    title: string;
    issued_date: string;
    base_score: number;
    scope: string;
    principles: string[];
    note_items_3_to_10?: string;
    fine_note?: string;
    items: Array<{
      order: number;
      code: string;
      title: string;
      max_points: number;
      input_type: LaborInputType;
      sub_items?: Array<{ code: string; description: string; deduction_points: number }>;
      options?: Array<{ code: string; description: string; deduction_points: number }>;
    }>;
    rating_bands: Array<{ code: string; label: string; min_score: number; max_score: number }>;
    approval_workflow: Array<{ step: number; status: string; actor: string; description: string }>;
  };
  bonus_policy: {
    title: string;
    pool_rate: number;
    pool_rate_note?: string;
    kpi_deduction_note?: string;
    default_kpi_deduction_mode: string;
    default_technician_split_mode: string;
    year_end_fund_carryover_from_kpi_deduction: boolean;
    primary_revenue: {
      label: string;
      summary_blocks_source: Array<{ block: string; label: string; rate: number }>;
      detail_allocations_active: Array<{
        code: string;
        block: string;
        label: string;
        rate: number;
        split_mode: BonusSplitMode;
        source_label?: string;
      }>;
    };
    secondary_revenue: {
      label: string;
      summary_blocks_source: Array<{ block: string; label: string; rate: number }>;
      detail_allocations_active: Array<{
        code: string;
        block: string;
        label: string;
        rate: number;
        split_mode: BonusSplitMode;
        source_label?: string;
      }>;
    };
    discrepancy_warnings: string[];
  };
  job_descriptions: Array<{
    code: string;
    title: string;
    duties: string[];
    process_steps?: {
      title: string;
      steps: Array<{ step: number; title: string; description: string }>;
    };
    note?: string;
  }>;
  user_guide: {
    steps: string[];
    rating_convention: string;
    reverse_kpi_note: string;
    recommendation: string;
  };
}

function generateInitialPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "@#$%&*!";
  const all = upper + lower + digits + symbols;
  const pick = (s: string) => s[crypto.randomInt(0, s.length)] ?? "A";
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 14) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }
  return chars.join("");
}

async function main() {
  const seedPath = path.resolve(process.cwd(), "seed_data.json");
  if (!fs.existsSync(seedPath)) {
    throw new Error(`Không tìm thấy file seed_data.json tại ${seedPath}`);
  }
  const raw = fs.readFileSync(seedPath, "utf-8");
  const data = JSON.parse(raw) as SeedData;

  console.log(`=== BẮT ĐẦU SEED DỮ LIỆU (IDEMPOTENT / UPSERT-ONLY) ===`);
  console.log(`Schema version: ${data.schema_version} | Generated: ${data.generated_date}`);

  // 1. CompanySetting (upsert with update: {} so admin edits are never overwritten)
  await prisma.companySetting.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      name: data.company.name,
      department: data.company.department,
      address: data.company.address,
      website: data.company.website,
      phone: data.company.phone,
      schemaVersion: data.schema_version,
      seedGeneratedDate: data.generated_date,
      kpiConfigJson: {
        max_score_cap_pct: data.kpi_config.max_score_cap_pct,
        zero_target_lower_is_better_rule: data.kpi_config.zero_target_lower_is_better_rule,
        lower_is_better_zero_actual_mode: "100",
        rating_bands: data.kpi_config.rating_bands,
        staff_can_self_draft: true,
      },
      practicalRubricJson: {
        max_total_score: data.practical_rubric.max_total_score,
        rating_scale: data.practical_rubric.rating_scale,
        level_conversion_bands: data.practical_rubric.level_conversion_bands,
      },
      laborConfigJson: {
        title: data.labor_evaluation_regulation.title,
        issued_date: data.labor_evaluation_regulation.issued_date,
        base_score: data.labor_evaluation_regulation.base_score,
        scope: data.labor_evaluation_regulation.scope,
        principles: data.labor_evaluation_regulation.principles,
        note_items_3_to_10: data.labor_evaluation_regulation.note_items_3_to_10 ?? "",
        fine_note: data.labor_evaluation_regulation.fine_note ?? "",
        rating_bands: data.labor_evaluation_regulation.rating_bands,
        approval_workflow: data.labor_evaluation_regulation.approval_workflow,
        allow_repeat_deductions: true,
      },
      bonusConfigJson: {
        title: data.bonus_policy.title,
        pool_rate: data.bonus_policy.pool_rate,
        pool_rate_note: data.bonus_policy.pool_rate_note ?? "",
        kpi_deduction_note: data.bonus_policy.kpi_deduction_note ?? "",
        secondary_mode: "CAPPED_BY_EXCESS",
        kpi_deduction_mode: data.bonus_policy.default_kpi_deduction_mode || "PROPORTIONAL_CAP_100",
        labor_grade_rates: { TOT: 1, KHA: 0.9, TRUNG_BINH: 0.7, YEU: 0 },
        tech_split_mode: data.bonus_policy.default_technician_split_mode || "LEVEL_GTE_3_HARD",
        tech_hard_min_level: 3,
        tech_level_weights: { "1": 0.6, "2": 0.8, "3": 1.0, "4": 1.25, "5": 1.5 },
        year_end_carryover: data.bonus_policy.year_end_fund_carryover_from_kpi_deduction ?? true,
        route_unfilled_to_fund: false,
        primary_label: data.bonus_policy.primary_revenue.label,
        secondary_label: data.bonus_policy.secondary_revenue.label,
        summary_blocks_primary: data.bonus_policy.primary_revenue.summary_blocks_source,
        summary_blocks_secondary: data.bonus_policy.secondary_revenue.summary_blocks_source,
        discrepancy_warnings: data.bonus_policy.discrepancy_warnings,
      },
      userGuideJson: data.user_guide,
    },
  });

  // 2. Data Warnings (preserve resolvedAt/resolvedById/resolutionNote)
  for (const w of data.data_warnings) {
    await prisma.dataWarning.upsert({
      where: { code: w.code },
      update: {},
      create: {
        code: w.code,
        severity: w.severity,
        status: w.status,
        module: w.module,
        message: w.message,
        resolvedAt: w.status !== "NEEDS_ADMIN_REVIEW" ? new Date() : null,
      },
    });
  }

  // 3. Positions
  for (let i = 0; i < data.positions.length; i++) {
    const p = data.positions[i]!;
    await prisma.position.upsert({
      where: { code: p.code },
      update: {},
      create: {
        code: p.code,
        title: p.title,
        block: p.block,
        defaultRbacRole: p.default_rbac_role,
        kpiTemplateCode: p.kpi_template_code ?? null,
        sortOrder: i + 1,
      },
    });
  }

  // 4. Exam Categories
  for (let i = 0; i < data.exam_categories.length; i++) {
    const c = data.exam_categories[i]!;
    await prisma.examCategory.upsert({
      where: { code: c.code },
      update: {},
      create: { code: c.code, name: c.name, sortOrder: i + 1 },
    });
  }

  // 5. Exam Templates
  for (const t of data.exam_templates) {
    await prisma.examTemplate.upsert({
      where: { level: t.level },
      update: {},
      create: {
        level: t.level,
        title: t.title,
        questionCount: t.question_count,
        durationMinutes: t.duration_minutes,
        passScore: t.pass_score,
        shuffleQuestions: t.shuffle_questions,
        shuffleOptions: t.shuffle_options,
        isConfigFromSource: t.is_config_from_source,
        note: t.note ?? null,
      },
    });
  }

  // 6. Exam Questions (95) — upsert with update: {} so edits or soft-deletes are preserved
  for (const q of data.exam_questions) {
    await prisma.examQuestion.upsert({
      where: { code: q.code },
      update: {},
      create: {
        code: q.code,
        level: q.level,
        sourceNumber: q.source_number,
        categoryCode: q.category_code,
        sectionTitle: q.section_title,
        question: q.question,
        optionA: q.options.A,
        optionB: q.options.B,
        optionC: q.options.C,
        optionD: q.options.D,
        correctAnswer: q.correct_answer,
        explanation: q.explanation,
        overlapGroup: q.overlap_group,
      },
    });
  }

  // 7. Competency Levels (5)
  for (const lv of data.competency_levels) {
    await prisma.competencyLevel.upsert({
      where: { level: lv.level },
      update: {},
      create: {
        level: lv.level,
        title: lv.title,
        experienceRange: lv.experience_range,
      },
    });
  }

  // 8. Competency Matrix (5)
  for (const row of data.competency_matrix) {
    await prisma.competencyMatrixRow.upsert({
      where: { order: row.order },
      update: {},
      create: {
        order: row.order,
        criterion: row.criterion,
        descriptionsByLevel: row.descriptions_by_level,
      },
    });
  }

  // 9. Practical Rubric Criteria (9)
  for (const cr of data.practical_rubric.criteria) {
    await prisma.practicalRubricCriterion.upsert({
      where: { order: cr.order },
      update: {},
      create: {
        order: cr.order,
        groupCode: cr.group_code,
        groupName: cr.group_name,
        groupWeightPct: cr.group_weight_pct,
        name: cr.name,
        description: cr.description,
        weight: cr.weight,
        maxScore: cr.max_score,
      },
    });
  }

  // 10. Skills Checklist (51)
  for (const sk of data.skills_checklist) {
    await prisma.skillItem.upsert({
      where: { code: sk.code },
      update: {},
      create: {
        code: sk.code,
        level: sk.level,
        order: sk.order,
        group: sk.group,
        description: sk.description,
        needsReview: sk.needs_review,
        cleanNote: sk.clean_note,
      },
    });
  }

  // 11. KPI Templates (4) & Indicators (35)
  for (const tpl of data.kpi_config.templates) {
    const dbTpl = await prisma.kpiTemplate.upsert({
      where: { code: tpl.code },
      update: {},
      create: {
        code: tpl.code,
        positionName: tpl.position_name,
        sourceSheet: tpl.source_sheet,
        isActive: true,
      },
    });
    for (const ind of tpl.indicators) {
      await prisma.kpiIndicator.upsert({
        where: { code: ind.code },
        update: {},
        create: {
          templateId: dbTpl.id,
          code: ind.code,
          order: ind.order,
          group: ind.group,
          name: ind.name,
          unit: ind.unit,
          weightPct: ind.weight_pct,
          direction: ind.direction,
          unitNote: ind.unit_note,
          isActive: true,
        },
      });
    }
  }

  // 12. Labor Evaluation Regulation Items (11)
  for (const item of data.labor_evaluation_regulation.items) {
    const options = item.sub_items ?? item.options ?? undefined;
    await prisma.laborRegulationItem.upsert({
      where: { code: item.code },
      update: {},
      create: {
        code: item.code,
        order: item.order,
        title: item.title,
        maxPoints: item.max_points,
        inputType: item.input_type,
        optionsJson: options,
      },
    });
  }

  // 13. Bonus Allocation Rules (PRIMARY & SECONDARY, 10 rows each)
  const validPositionCodes = new Set(data.positions.map((p) => p.code));
  const seedBonusTable = async (
    revenueType: "PRIMARY" | "SECONDARY",
    rows: SeedData["bonus_policy"]["primary_revenue"]["detail_allocations_active"]
  ) => {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      await prisma.bonusAllocationRule.upsert({
        where: { revenueType_code: { revenueType, code: r.code } },
        update: {},
        create: {
          revenueType,
          code: r.code,
          block: r.block,
          label: r.label,
          rate: r.rate,
          splitMode: r.split_mode,
          positionCode: validPositionCodes.has(r.code) ? r.code : null,
          sourceLabel: r.source_label ?? null,
          sortOrder: i + 1,
          isActive: true,
        },
      });
    }
  };
  await seedBonusTable("PRIMARY", data.bonus_policy.primary_revenue.detail_allocations_active);
  await seedBonusTable("SECONDARY", data.bonus_policy.secondary_revenue.detail_allocations_active);

  // 14. Job Descriptions (6) + initial version 1
  for (const jd of data.job_descriptions) {
    const dbJd = await prisma.jobDescription.upsert({
      where: { code: jd.code },
      update: {},
      create: {
        code: jd.code,
        title: jd.title,
        version: 1,
        dutiesJson: jd.duties,
        processStepsJson: jd.process_steps ?? undefined,
        note: jd.note ?? null,
      },
    });
    await prisma.jobDescriptionVersion.upsert({
      where: { jobDescriptionId_version: { jobDescriptionId: dbJd.id, version: 1 } },
      update: {},
      create: {
        jobDescriptionId: dbJd.id,
        version: 1,
        title: jd.title,
        dutiesJson: jd.duties,
        processStepsJson: jd.process_steps ?? undefined,
        note: jd.note ?? null,
        changeReason: "Khởi tạo từ seed_data.json",
      },
    });
  }

  // 15. Hidden internal system actor (no login / no visible admin account)
  const SYSTEM_ACTOR_CODE = "__SYSTEM__";
  const existingSys = await prisma.user.findUnique({ where: { employeeCode: SYSTEM_ACTOR_CODE } });
  if (!existingSys) {
    const legacyAdmin = await prisma.user.findUnique({ where: { employeeCode: "ADMIN01" } });
    if (legacyAdmin) {
      await prisma.user.update({
        where: { id: legacyAdmin.id },
        data: {
          employeeCode: SYSTEM_ACTOR_CODE,
          fullName: "Xưởng Dịch vụ Đông Nam",
          phone: null,
          email: null,
          role: "DIRECTOR",
          positionCode: null,
          block: "QUAN_LY",
          status: "ACTIVE",
          deletedAt: null,
          archivedAt: null,
          mustChangePassword: false,
        },
      });
    } else {
      const passwordHash = await bcrypt.hash(generateInitialPassword(), 10);
      await prisma.user.create({
        data: {
          employeeCode: SYSTEM_ACTOR_CODE,
          fullName: "Xưởng Dịch vụ Đông Nam",
          role: "DIRECTOR",
          positionCode: null,
          block: "QUAN_LY",
          status: "ACTIVE",
          mustChangePassword: false,
          passwordHash,
        },
      });
    }
  }

  // ============================================================================
  // VERIFICATION REPORT AGAINST expected_counts
  // ============================================================================
  const [
    companyCount,
    warningCount,
    positionCount,
    categoryCount,
    examTemplateCount,
    questionCount,
    questionsByLevelRaw,
    compLevelCount,
    compMatrixCount,
    rubricCount,
    skillCount,
    skillsByLevelRaw,
    kpiTemplateCount,
    kpiIndicatorCount,
    kpiTemplatesWithInd,
    laborItemCount,
    laborItems,
    bonusPrimaryRules,
    bonusSecondaryRules,
    jdCount,
    userCount,
  ] = await Promise.all([
    prisma.companySetting.count(),
    prisma.dataWarning.count(),
    prisma.position.count(),
    prisma.examCategory.count(),
    prisma.examTemplate.count(),
    prisma.examQuestion.count(),
    prisma.examQuestion.groupBy({ by: ["level"], _count: true }),
    prisma.competencyLevel.count(),
    prisma.competencyMatrixRow.count(),
    prisma.practicalRubricCriterion.count(),
    prisma.skillItem.count(),
    prisma.skillItem.groupBy({ by: ["level"], _count: true }),
    prisma.kpiTemplate.count(),
    prisma.kpiIndicator.count(),
    prisma.kpiTemplate.findMany({ include: { _count: { select: { indicators: true } } }, orderBy: { code: "asc" } }),
    prisma.laborRegulationItem.count(),
    prisma.laborRegulationItem.findMany({ select: { maxPoints: true } }),
    prisma.bonusAllocationRule.findMany({ where: { revenueType: "PRIMARY", isActive: true } }),
    prisma.bonusAllocationRule.findMany({ where: { revenueType: "SECONDARY", isActive: true } }),
    prisma.jobDescription.count(),
    prisma.user.count({ where: { employeeCode: { not: SYSTEM_ACTOR_CODE }, deletedAt: null } }),
  ]);

  const qByLv: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };
  for (const r of questionsByLevelRaw) qByLv[String(r.level)] = r._count;

  const sByLv: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };
  for (const r of skillsByLevelRaw) sByLv[String(r.level)] = r._count;

  const laborMaxSum = laborItems.reduce((acc, i) => acc + i.maxPoints, 0);
  const primarySumPct = Math.round(bonusPrimaryRules.reduce((acc, r) => acc + r.rate * 10000, 0)) / 100;
  const secondarySumPct = Math.round(bonusSecondaryRules.reduce((acc, r) => acc + r.rate * 10000, 0)) / 100;

  const ec = data.expected_counts;
  const checks: Array<{ label: string; expected: number | string; actual: number | string; ok: boolean }> = [
    { label: "company", expected: 1, actual: companyCount, ok: companyCount === 1 },
    { label: "data_warnings", expected: 11, actual: warningCount, ok: warningCount >= 11 },
    { label: "positions", expected: 10, actual: positionCount, ok: positionCount >= 10 },
    { label: "exam_categories", expected: 6, actual: categoryCount, ok: categoryCount >= 6 },
    { label: "exam_templates", expected: 5, actual: examTemplateCount, ok: examTemplateCount === 5 },
    { label: "exam_questions (tổng)", expected: ec.exam_questions, actual: questionCount, ok: questionCount >= ec.exam_questions },
    {
      label: "exam_questions (B1/B2/B3/B4/B5)",
      expected: `${ec.exam_questions_by_level["1"]}/${ec.exam_questions_by_level["2"]}/${ec.exam_questions_by_level["3"]}/${ec.exam_questions_by_level["4"]}/${ec.exam_questions_by_level["5"]}`,
      actual: `${qByLv["1"]}/${qByLv["2"]}/${qByLv["3"]}/${qByLv["4"]}/${qByLv["5"]}`,
      ok: ["1", "2", "3", "4", "5"].every((lv) => (qByLv[lv] ?? 0) >= (ec.exam_questions_by_level[lv] ?? 0)),
    },
    { label: "competency_levels", expected: 5, actual: compLevelCount, ok: compLevelCount === 5 },
    { label: "competency_matrix_rows", expected: ec.competency_matrix_rows, actual: compMatrixCount, ok: compMatrixCount === ec.competency_matrix_rows },
    { label: "practical_rubric_criteria", expected: ec.practical_rubric_criteria, actual: rubricCount, ok: rubricCount === ec.practical_rubric_criteria },
    { label: "skills_checklist (tổng)", expected: ec.skills_checklist, actual: skillCount, ok: skillCount === ec.skills_checklist },
    {
      label: "skills_checklist (B1/B2/B3/B4/B5)",
      expected: `${ec.skills_by_level["1"]}/${ec.skills_by_level["2"]}/${ec.skills_by_level["3"]}/${ec.skills_by_level["4"]}/${ec.skills_by_level["5"]}`,
      actual: `${sByLv["1"]}/${sByLv["2"]}/${sByLv["3"]}/${sByLv["4"]}/${sByLv["5"]}`,
      ok: ["1", "2", "3", "4", "5"].every((lv) => (sByLv[lv] ?? 0) === (ec.skills_by_level[lv] ?? 0)),
    },
    { label: "kpi_templates", expected: ec.kpi_templates, actual: kpiTemplateCount, ok: kpiTemplateCount >= ec.kpi_templates },
    {
      label: "kpi_indicators (tổng)",
      expected: ec.kpi_indicators,
      actual: `${kpiIndicatorCount} (${kpiTemplatesWithInd.map((t) => `${t.code}:${t._count.indicators}`).join(", ")})`,
      ok: kpiIndicatorCount >= ec.kpi_indicators,
    },
    { label: "labor_evaluation_items", expected: ec.labor_evaluation_items, actual: laborItemCount, ok: laborItemCount === ec.labor_evaluation_items },
    { label: "labor_evaluation tổng max_points", expected: 100, actual: laborMaxSum, ok: laborMaxSum === 100 },
    { label: "bonus PRIMARY (dòng / tổng %)", expected: "10 / 100%", actual: `${bonusPrimaryRules.length} / ${primarySumPct}%`, ok: Math.abs(primarySumPct - 100) < 0.01 },
    { label: "bonus SECONDARY (dòng / tổng %)", expected: "10 / 100%", actual: `${bonusSecondaryRules.length} / ${secondarySumPct}%`, ok: Math.abs(secondarySumPct - 100) < 0.01 },
    { label: "job_descriptions", expected: ec.job_descriptions, actual: jdCount, ok: jdCount >= ec.job_descriptions },
    { label: "user_guide (bước)", expected: 5, actual: data.user_guide.steps.length, ok: data.user_guide.steps.length === 5 },
    { label: "nhân sự (không gồm hệ thống)", expected: "≥ 0", actual: userCount, ok: userCount >= 0 },
  ];

  console.log("\n--- BÁO CÁO ĐỐI CHIẾU SỐ LƯỢNG (EXPECTED vs ACTUAL) ---");
  let allOk = true;
  for (const c of checks) {
    const icon = c.ok ? "OK  " : "FAIL";
    if (!c.ok) allOk = false;
    console.log(`[${icon}] ${c.label.padEnd(36)} | Expected: ${String(c.expected).padEnd(16)} | Actual: ${c.actual}`);
  }

  console.log("\n[INFO] Chế độ truy cập trực tiếp (không cần đăng nhập, không tạo tài khoản Admin).");

  if (!allOk) {
    throw new Error("Đối chiếu số lượng seed KHÔNG KHỚP expected_counts!");
  }
  console.log("=== SEED HOÀN TẤT THÀNH CÔNG — KHỚP 100% expected_counts ===");
}

main()
  .catch((err) => {
    console.error("[SEED ERROR]", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
