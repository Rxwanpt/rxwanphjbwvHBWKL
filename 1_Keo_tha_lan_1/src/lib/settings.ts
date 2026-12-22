import { prisma } from "./prisma";
import {
  DEFAULT_KPI_CONFIG,
  kpiConfigJsonSchema,
  practicalRubricJsonSchema,
  laborConfigJsonSchema,
  bonusConfigJsonSchema,
  userGuideJsonSchema,
  type KpiConfigJson,
  type PracticalRubricJson,
  type LaborConfigJson,
  type BonusConfigJson,
  type UserGuideJson,
} from "./config-types";
import type { CompanyInfo } from "@/components/shared/print-header";

export interface ParsedCompanySetting {
  company: CompanyInfo;
  schemaVersion: string;
  kpiConfig: KpiConfigJson;
  practicalRubric: PracticalRubricJson;
  laborConfig: LaborConfigJson;
  bonusConfig: BonusConfigJson;
  userGuide: UserGuideJson;
}

export async function getCompanySetting(): Promise<ParsedCompanySetting> {
  const row = await prisma.companySetting.findUnique({ where: { id: "default" } });
  if (!row) {
    return {
      company: {
        name: "CÔNG TY CỔ PHẦN ĐẦU TƯ Ô TÔ ĐÔNG NAM",
        department: "Phòng Dịch vụ / Xưởng Dịch vụ",
        address: "Km số 9, đường Võ Văn Kiệt, Quang Minh, Mê Linh, Hà Nội",
        website: "autodongnam.vn",
        phone: "0984102626",
      },
      schemaVersion: "1.0.0",
      kpiConfig: DEFAULT_KPI_CONFIG,
      practicalRubric: { max_total_score: 100, rating_scale: [], level_conversion_bands: [] },
      laborConfig: {
        title: "Quy định bình xét xếp loại lao động",
        issued_date: "2020-02-01",
        base_score: 100,
        scope: "Tất cả nhân viên phòng Dịch vụ",
        principles: [],
        rating_bands: [
          { code: "TOT", label: "Loại Tốt", min_score: 90, max_score: 100 },
          { code: "KHA", label: "Loại Khá", min_score: 80, max_score: 89 },
          { code: "TRUNG_BINH", label: "Loại Trung bình", min_score: 70, max_score: 79 },
          { code: "YEU", label: "Loại Yếu", min_score: 0, max_score: 69 },
        ],
        approval_workflow: [],
        allow_repeat_deductions: true,
      },
      bonusConfig: bonusConfigJsonSchema.parse({ title: "Mức quy định thưởng doanh số tháng" }),
      userGuide: { steps: [], rating_convention: "", reverse_kpi_note: "", recommendation: "" },
    };
  }

  return {
    company: {
      name: row.name,
      department: row.department,
      address: row.address,
      website: row.website,
      phone: row.phone,
    },
    schemaVersion: row.schemaVersion,
    kpiConfig: kpiConfigJsonSchema.parse(row.kpiConfigJson),
    practicalRubric: practicalRubricJsonSchema.parse(row.practicalRubricJson),
    laborConfig: laborConfigJsonSchema.parse(row.laborConfigJson),
    bonusConfig: bonusConfigJsonSchema.parse(row.bonusConfigJson),
    userGuide: userGuideJsonSchema.parse(row.userGuideJson),
  };
}
