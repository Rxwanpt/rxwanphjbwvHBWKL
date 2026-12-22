-- CreateTable
CREATE TABLE IF NOT EXISTS "CompanySetting" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "name" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "website" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "schemaVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "seedGeneratedDate" TEXT,
    "kpiConfigJson" JSONB NOT NULL,
    "practicalRubricJson" JSONB NOT NULL,
    "laborConfigJson" JSONB NOT NULL,
    "bonusConfigJson" JSONB NOT NULL,
    "userGuideJson" JSONB NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DataWarning" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "resolvedAt" DATETIME,
    "resolvedById" TEXT,
    "resolutionNote" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "DataWarning_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EvaluationPeriod" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "lockedAt" DATETIME,
    "lockedById" TEXT,
    "unlockedAt" DATETIME,
    "unlockedById" TEXT,
    "unlockReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EvaluationPeriod_lockedById_fkey" FOREIGN KEY ("lockedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "EvaluationPeriod_unlockedById_fkey" FOREIGN KEY ("unlockedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "beforeJson" JSONB,
    "afterJson" JSONB,
    "reason" TEXT,
    "ipAddress" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BackupSnapshot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "filename" TEXT NOT NULL,
    "schemaVersion" TEXT NOT NULL,
    "checksumSha256" TEXT NOT NULL,
    "recordCountsJson" JSONB NOT NULL,
    "type" TEXT NOT NULL,
    "payloadJson" JSONB,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Position" (
    "code" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "block" TEXT NOT NULL,
    "defaultRbacRole" TEXT NOT NULL,
    "kpiTemplateCode" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeeCode" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'STAFF',
    "positionCode" TEXT,
    "block" TEXT,
    "currentLevel" INTEGER,
    "lastPromotedAt" DATETIME,
    "joinedAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "deletedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "User_positionCode_fkey" FOREIGN KEY ("positionCode") REFERENCES "Position" ("code") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ExamCategory" (
    "code" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ExamTemplate" (
    "level" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "title" TEXT NOT NULL,
    "questionCount" INTEGER NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "passScore" INTEGER NOT NULL,
    "shuffleQuestions" BOOLEAN NOT NULL DEFAULT true,
    "shuffleOptions" BOOLEAN NOT NULL DEFAULT true,
    "isConfigFromSource" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ExamQuestion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "sourceNumber" INTEGER,
    "categoryCode" TEXT NOT NULL,
    "sectionTitle" TEXT,
    "question" TEXT NOT NULL,
    "optionA" TEXT NOT NULL,
    "optionB" TEXT NOT NULL,
    "optionC" TEXT NOT NULL,
    "optionD" TEXT NOT NULL,
    "correctAnswer" TEXT NOT NULL,
    "explanation" TEXT,
    "overlapGroup" TEXT,
    "deletedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ExamQuestion_categoryCode_fkey" FOREIGN KEY ("categoryCode") REFERENCES "ExamCategory" ("code") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ExamSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "questionCount" INTEGER NOT NULL,
    "selectionMode" TEXT NOT NULL DEFAULT 'ALL',
    "passScore" INTEGER NOT NULL DEFAULT 75,
    "shuffleQuestions" BOOLEAN NOT NULL DEFAULT true,
    "shuffleOptions" BOOLEAN NOT NULL DEFAULT true,
    "showExplanationAfterSubmit" BOOLEAN NOT NULL DEFAULT true,
    "trackTabSwitches" BOOLEAN NOT NULL DEFAULT true,
    "accessPin" TEXT,
    "maxAttempts" INTEGER NOT NULL DEFAULT 1,
    "startsAt" DATETIME,
    "endsAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "sourceFilename" TEXT,
    "customQuestionsJson" JSONB,
    "createdById" TEXT NOT NULL,
    "deletedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ExamSession_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ExamSessionParticipant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "addedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExamSessionParticipant_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ExamSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExamSessionParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ExamAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "submittedAt" DATETIME,
    "tabSwitchCount" INTEGER NOT NULL DEFAULT 0,
    "score" REAL,
    "correctCount" INTEGER,
    "totalQuestions" INTEGER NOT NULL,
    "passed" BOOLEAN,
    "categoryBreakdownJson" JSONB,
    "configSnapshotJson" JSONB NOT NULL,
    "deletedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ExamAttempt_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ExamSession" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ExamAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ExamAttemptAnswer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "attemptId" TEXT NOT NULL,
    "questionId" TEXT,
    "displayOrder" INTEGER NOT NULL,
    "optionOrderJson" JSONB NOT NULL,
    "questionSnapshotJson" JSONB NOT NULL,
    "selectedOption" TEXT,
    "isFlagged" BOOLEAN NOT NULL DEFAULT false,
    "isCorrect" BOOLEAN,
    "answeredAt" DATETIME,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ExamAttemptAnswer_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "ExamAttempt" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ExamAttemptAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ExamQuestion" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CompetencyLevel" (
    "level" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "title" TEXT NOT NULL,
    "experienceRange" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CompetencyMatrixRow" (
    "order" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "criterion" TEXT NOT NULL,
    "descriptionsByLevel" JSONB NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PracticalRubricCriterion" (
    "order" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "groupCode" TEXT NOT NULL,
    "groupName" TEXT NOT NULL,
    "groupWeightPct" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "weight" INTEGER NOT NULL,
    "maxScore" INTEGER NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SkillItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "order" INTEGER NOT NULL,
    "group" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "cleanNote" TEXT
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "UserSkillProgress" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NOT_MET',
    "assessedById" TEXT,
    "assessedAt" DATETIME,
    "note" TEXT,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserSkillProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "UserSkillProgress_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "SkillItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "UserSkillProgress_assessedById_fkey" FOREIGN KEY ("assessedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PracticalAssessmentRound" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "targetLevel" INTEGER,
    "currentLevelSnapshot" INTEGER,
    "examAttemptId" TEXT,
    "theoryScoreSnapshot" REAL,
    "theorySnapshotJson" JSONB,
    "checklistPctSnapshot" REAL,
    "checklistSnapshotJson" JSONB,
    "avgPracticalScore" REAL,
    "groupScoresJson" JSONB,
    "suggestedBandLabel" TEXT,
    "suggestedLevelsJson" JSONB,
    "approvedLevel" INTEGER,
    "committeeNote" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approvedById" TEXT,
    "approvedAt" DATETIME,
    "deletedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PracticalAssessmentRound_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PracticalAssessmentRound_examAttemptId_fkey" FOREIGN KEY ("examAttemptId") REFERENCES "ExamAttempt" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PracticalAssessmentRound_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PracticalEvaluation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "roundId" TEXT NOT NULL,
    "evaluatorId" TEXT NOT NULL,
    "totalScore" REAL NOT NULL DEFAULT 0,
    "note" TEXT,
    "scoresSnapshotJson" JSONB NOT NULL,
    "submittedAt" DATETIME,
    "deletedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PracticalEvaluation_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "PracticalAssessmentRound" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PracticalEvaluation_evaluatorId_fkey" FOREIGN KEY ("evaluatorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PromotionHistory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "fromLevel" INTEGER,
    "toLevel" INTEGER NOT NULL,
    "roundId" TEXT,
    "effectiveDate" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PromotionHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PromotionHistory_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "PracticalAssessmentRound" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PromotionHistory_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KpiTemplate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "positionName" TEXT NOT NULL,
    "sourceSheet" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KpiIndicator" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "templateId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "group" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "weightPct" REAL NOT NULL,
    "direction" TEXT NOT NULL,
    "unitNote" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KpiIndicator_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "KpiTemplate" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KpiSheet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "periodYear" INTEGER NOT NULL,
    "periodMonth" INTEGER NOT NULL,
    "templateCode" TEXT NOT NULL,
    "templateName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "totalScore" REAL,
    "ratingCode" TEXT,
    "ratingLabel" TEXT,
    "weightSumPct" REAL NOT NULL,
    "enteredWeightPct" REAL NOT NULL DEFAULT 0,
    "configSnapshotJson" JSONB NOT NULL,
    "approvedById" TEXT,
    "approvedAt" DATETIME,
    "note" TEXT,
    "deletedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KpiSheet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "KpiSheet_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KpiSheetItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sheetId" TEXT NOT NULL,
    "indicatorCode" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "group" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "weightPct" REAL NOT NULL,
    "direction" TEXT NOT NULL,
    "unitNote" TEXT,
    "targetValue" REAL,
    "actualValue" REAL,
    "achievementPct" REAL,
    "cappedScorePct" REAL,
    "ratingCode" TEXT,
    "rootCauseNote" TEXT,
    "actionNote" TEXT,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KpiSheetItem_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "KpiSheet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LaborRegulationItem" (
    "code" TEXT NOT NULL PRIMARY KEY,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "maxPoints" INTEGER NOT NULL,
    "inputType" TEXT NOT NULL,
    "optionsJson" JSONB
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LaborEvaluation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "periodYear" INTEGER NOT NULL,
    "periodMonth" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "baseScore" INTEGER NOT NULL DEFAULT 100,
    "allowRepeatSnapshot" BOOLEAN NOT NULL DEFAULT true,
    "ratingBandsSnapshotJson" JSONB NOT NULL,
    "selfTotalDeduction" REAL NOT NULL DEFAULT 0,
    "selfFinalScore" REAL NOT NULL DEFAULT 100,
    "selfRatingCode" TEXT,
    "selfRatingLabel" TEXT,
    "managerTotalDeduction" REAL,
    "managerFinalScore" REAL,
    "managerRatingCode" TEXT,
    "managerRatingLabel" TEXT,
    "selfSubmittedAt" DATETIME,
    "managerReviewedById" TEXT,
    "managerReviewedAt" DATETIME,
    "managerComment" TEXT,
    "hrApprovedById" TEXT,
    "hrApprovedAt" DATETIME,
    "hrComment" TEXT,
    "publishedById" TEXT,
    "publishedAt" DATETIME,
    "returnedReason" TEXT,
    "returnedById" TEXT,
    "returnedAt" DATETIME,
    "deletedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LaborEvaluation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LaborEvaluation_managerReviewedById_fkey" FOREIGN KEY ("managerReviewedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LaborEvaluation_hrApprovedById_fkey" FOREIGN KEY ("hrApprovedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "LaborEvaluation_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LaborEvaluationEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "evaluationId" TEXT NOT NULL,
    "itemCode" TEXT NOT NULL,
    "subItemCode" TEXT,
    "itemTitleSnapshot" TEXT NOT NULL,
    "subItemDescSnapshot" TEXT,
    "inputTypeSnapshot" TEXT NOT NULL,
    "maxPointsSnapshot" INTEGER NOT NULL,
    "actorStage" TEXT NOT NULL,
    "deductionPoints" REAL NOT NULL,
    "occurredAt" DATETIME,
    "reason" TEXT,
    "evidenceFileId" TEXT,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LaborEvaluationEntry_evaluationId_fkey" FOREIGN KEY ("evaluationId") REFERENCES "LaborEvaluation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "LaborEvaluationEntry_evidenceFileId_fkey" FOREIGN KEY ("evidenceFileId") REFERENCES "EvidenceFile" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EvidenceFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BLOB NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EvidenceFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BonusAllocationRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "revenueType" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "block" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "rate" REAL NOT NULL,
    "splitMode" TEXT NOT NULL,
    "positionCode" TEXT,
    "sourceLabel" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BonusSheet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "periodYear" INTEGER NOT NULL,
    "periodMonth" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "targetRevenue" DECIMAL NOT NULL,
    "actualTotalRevenue" DECIMAL NOT NULL,
    "secondaryRevenue" DECIMAL NOT NULL,
    "excessRevenue" DECIMAL NOT NULL,
    "secondaryExcess" DECIMAL NOT NULL,
    "primaryExcess" DECIMAL NOT NULL,
    "poolRate" REAL NOT NULL DEFAULT 0.15,
    "totalPool" DECIMAL NOT NULL,
    "primaryPool" DECIMAL NOT NULL,
    "secondaryPool" DECIMAL NOT NULL,
    "kpiSurplusToFund" DECIMAL NOT NULL DEFAULT 0,
    "unfilledToFund" DECIMAL NOT NULL DEFAULT 0,
    "totalDistributed" DECIMAL NOT NULL DEFAULT 0,
    "configSnapshotJson" JSONB NOT NULL,
    "note" TEXT,
    "finalizedById" TEXT,
    "finalizedAt" DATETIME,
    "deletedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BonusSheet_finalizedById_fkey" FOREIGN KEY ("finalizedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BonusAllocationLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sheetId" TEXT NOT NULL,
    "revenueType" TEXT NOT NULL,
    "ruleCode" TEXT NOT NULL,
    "lineKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "block" TEXT NOT NULL,
    "splitMode" TEXT NOT NULL,
    "userId" TEXT,
    "employeeNameSnapshot" TEXT,
    "positionSnapshot" TEXT,
    "techLevelSnapshot" INTEGER,
    "rate" REAL NOT NULL,
    "headcountInGroup" INTEGER NOT NULL DEFAULT 0,
    "shareWeight" REAL NOT NULL DEFAULT 1,
    "maxBonus" DECIMAL NOT NULL,
    "kpiScoreSnapshot" REAL,
    "laborGradeSnapshot" TEXT,
    "kpiFactor" REAL NOT NULL DEFAULT 1,
    "afterKpiBonus" DECIMAL NOT NULL,
    "kpiDeductionSurplus" DECIMAL NOT NULL DEFAULT 0,
    "manualAdjustment" DECIMAL NOT NULL DEFAULT 0,
    "adjustmentReason" TEXT,
    "finalBonus" DECIMAL NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BonusAllocationLine_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "BonusSheet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "BonusAllocationLine_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "YearEndFundLedger" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "periodYear" INTEGER NOT NULL,
    "periodMonth" INTEGER,
    "entryType" TEXT NOT NULL,
    "bonusSheetId" TEXT,
    "amount" DECIMAL NOT NULL,
    "description" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "deletedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "YearEndFundLedger_bonusSheetId_fkey" FOREIGN KEY ("bonusSheetId") REFERENCES "BonusSheet" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "YearEndFundLedger_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "JobDescription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "dutiesJson" JSONB NOT NULL,
    "processStepsJson" JSONB,
    "note" TEXT,
    "updatedById" TEXT,
    "deletedAt" DATETIME,
    "archivedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "JobDescription_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "JobDescriptionVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobDescriptionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "dutiesJson" JSONB NOT NULL,
    "processStepsJson" JSONB,
    "note" TEXT,
    "changedById" TEXT,
    "changeReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JobDescriptionVersion_jobDescriptionId_fkey" FOREIGN KEY ("jobDescriptionId") REFERENCES "JobDescription" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "JobDescriptionVersion_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "JobDescriptionAck" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobDescriptionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "acknowledgedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JobDescriptionAck_jobDescriptionId_fkey" FOREIGN KEY ("jobDescriptionId") REFERENCES "JobDescription" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "JobDescriptionAck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "DataWarning_code_key" ON "DataWarning"("code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EvaluationPeriod_status_idx" ON "EvaluationPeriod"("status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "EvaluationPeriod_year_month_key" ON "EvaluationPeriod"("year", "month");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_actorId_idx" ON "AuditLog"("actorId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_action_idx" ON "AuditLog"("action");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BackupSnapshot_createdAt_idx" ON "BackupSnapshot"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BackupSnapshot_type_idx" ON "BackupSnapshot"("type");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_employeeCode_key" ON "User"("employeeCode");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_status_idx" ON "User"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_positionCode_idx" ON "User"("positionCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_deletedAt_idx" ON "User"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ExamQuestion_code_key" ON "ExamQuestion"("code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamQuestion_level_idx" ON "ExamQuestion"("level");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamQuestion_categoryCode_idx" ON "ExamQuestion"("categoryCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamQuestion_overlapGroup_idx" ON "ExamQuestion"("overlapGroup");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamQuestion_deletedAt_idx" ON "ExamQuestion"("deletedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamSession_level_idx" ON "ExamSession"("level");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamSession_status_idx" ON "ExamSession"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamSession_deletedAt_idx" ON "ExamSession"("deletedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamSessionParticipant_userId_idx" ON "ExamSessionParticipant"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ExamSessionParticipant_sessionId_userId_key" ON "ExamSessionParticipant"("sessionId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamAttempt_userId_idx" ON "ExamAttempt"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamAttempt_status_idx" ON "ExamAttempt"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamAttempt_deletedAt_idx" ON "ExamAttempt"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ExamAttempt_sessionId_userId_attemptNumber_key" ON "ExamAttempt"("sessionId", "userId", "attemptNumber");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ExamAttemptAnswer_attemptId_idx" ON "ExamAttemptAnswer"("attemptId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ExamAttemptAnswer_attemptId_displayOrder_key" ON "ExamAttemptAnswer"("attemptId", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SkillItem_code_key" ON "SkillItem"("code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SkillItem_level_idx" ON "SkillItem"("level");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SkillItem_level_order_key" ON "SkillItem"("level", "order");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserSkillProgress_userId_idx" ON "UserSkillProgress"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "UserSkillProgress_userId_skillId_key" ON "UserSkillProgress"("userId", "skillId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PracticalAssessmentRound_userId_idx" ON "PracticalAssessmentRound"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PracticalAssessmentRound_status_idx" ON "PracticalAssessmentRound"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PracticalAssessmentRound_deletedAt_idx" ON "PracticalAssessmentRound"("deletedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PracticalEvaluation_roundId_idx" ON "PracticalEvaluation"("roundId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "PracticalEvaluation_roundId_evaluatorId_key" ON "PracticalEvaluation"("roundId", "evaluatorId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PromotionHistory_userId_idx" ON "PromotionHistory"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PromotionHistory_effectiveDate_idx" ON "PromotionHistory"("effectiveDate");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KpiTemplate_code_key" ON "KpiTemplate"("code");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KpiIndicator_code_key" ON "KpiIndicator"("code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KpiIndicator_templateId_order_idx" ON "KpiIndicator"("templateId", "order");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KpiSheet_periodYear_periodMonth_idx" ON "KpiSheet"("periodYear", "periodMonth");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KpiSheet_status_idx" ON "KpiSheet"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KpiSheet_deletedAt_idx" ON "KpiSheet"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KpiSheet_userId_periodYear_periodMonth_key" ON "KpiSheet"("userId", "periodYear", "periodMonth");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KpiSheetItem_sheetId_order_idx" ON "KpiSheetItem"("sheetId", "order");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KpiSheetItem_sheetId_indicatorCode_key" ON "KpiSheetItem"("sheetId", "indicatorCode");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "LaborRegulationItem_order_key" ON "LaborRegulationItem"("order");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LaborEvaluation_periodYear_periodMonth_idx" ON "LaborEvaluation"("periodYear", "periodMonth");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LaborEvaluation_status_idx" ON "LaborEvaluation"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LaborEvaluation_deletedAt_idx" ON "LaborEvaluation"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "LaborEvaluation_userId_periodYear_periodMonth_key" ON "LaborEvaluation"("userId", "periodYear", "periodMonth");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "LaborEvaluationEntry_evidenceFileId_key" ON "LaborEvaluationEntry"("evidenceFileId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LaborEvaluationEntry_evaluationId_actorStage_idx" ON "LaborEvaluationEntry"("evaluationId", "actorStage");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LaborEvaluationEntry_itemCode_idx" ON "LaborEvaluationEntry"("itemCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BonusAllocationRule_revenueType_sortOrder_idx" ON "BonusAllocationRule"("revenueType", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BonusAllocationRule_revenueType_code_key" ON "BonusAllocationRule"("revenueType", "code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BonusSheet_deletedAt_idx" ON "BonusSheet"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BonusSheet_periodYear_periodMonth_key" ON "BonusSheet"("periodYear", "periodMonth");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BonusAllocationLine_sheetId_sortOrder_idx" ON "BonusAllocationLine"("sheetId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BonusAllocationLine_sheetId_revenueType_ruleCode_lineKey_key" ON "BonusAllocationLine"("sheetId", "revenueType", "ruleCode", "lineKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "YearEndFundLedger_periodYear_periodMonth_idx" ON "YearEndFundLedger"("periodYear", "periodMonth");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "YearEndFundLedger_deletedAt_idx" ON "YearEndFundLedger"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "YearEndFundLedger_bonusSheetId_entryType_key" ON "YearEndFundLedger"("bonusSheetId", "entryType");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "JobDescription_code_key" ON "JobDescription"("code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobDescription_deletedAt_idx" ON "JobDescription"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "JobDescriptionVersion_jobDescriptionId_version_key" ON "JobDescriptionVersion"("jobDescriptionId", "version");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobDescriptionAck_userId_idx" ON "JobDescriptionAck"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "JobDescriptionAck_jobDescriptionId_version_userId_key" ON "JobDescriptionAck"("jobDescriptionId", "version", "userId");

