import zlib from "zlib";
import ExcelJS from "exceljs";

export type AnswerKey = "A" | "B" | "C" | "D";

export interface ParsedExamQuestion {
  index: number;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: AnswerKey | null;
  explanation: string | null;
  categoryCode: string | null;
}

export interface ParsedExamFileResult {
  format: "DOCX" | "XLSX" | "CSV" | "TXT";
  questions: ParsedExamQuestion[];
  warnings: string[];
}

export function suggestExamTitleFromFilename(filename: string): string {
  const base = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return "Đề thi trắc nghiệm tay nghề";
  return base.charAt(0).toUpperCase() + base.slice(1);
}

// ============================================================================
// ZIP / DOCX XML EXTRACTION (zero external dependencies)
// ============================================================================

function extractZipEntry(buf: Buffer, targetName: string): Buffer | null {
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const cdEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let ptr = cdOffset;

  for (let e = 0; e < cdEntries && ptr + 46 <= buf.length; e++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf-8");
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name !== targetName) continue;
    if (localHeaderOffset + 30 > buf.length) return null;
    if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) return null;

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compSize);

    if (method === 0) return compressed;
    if (method === 8) return zlib.inflateRawSync(compressed);
    return null;
  }

  return null;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)));
}

interface RichLine {
  text: string;
  hasStrongStyle: boolean; // underline / highlight / non-black color
  hasBold: boolean;
}

function parseDocxParagraph(pXml: string): RichLine {
  const runs = pXml.match(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g) ?? [];
  let text = "";
  let strongChars = 0;
  let boldChars = 0;
  let totalChars = 0;

  for (const r of runs) {
    const rPr = r.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
    const isBold = /<w:b(?:\s+w:val="(?:true|1)")?\s*\/>/.test(rPr) && !/<w:b\s+w:val="(?:false|0)"\s*\/>/.test(rPr);
    const isUnderline =
      /<w:u\b[^>]*>/.test(rPr) && !/<w:u\b[^>]*w:val="none"/.test(rPr);
    const isHighlight =
      /<w:highlight\b[^>]*>/.test(rPr) && !/<w:highlight\b[^>]*w:val="none"/.test(rPr);
    const colorMatch = rPr.match(/<w:color\b[^>]*w:val="([0-9A-Fa-f]{6})"/);
    const colorVal = colorMatch?.[1]?.toUpperCase() ?? "";
    const isColored = Boolean(colorVal && colorVal !== "000000" && colorVal !== "111111" && colorVal !== "222222" && colorVal !== "333333");

    // Extract text, tabs, line breaks inside run
    const pieces = r.match(/<w:t\b[^>]*>[\s\S]*?<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/g) ?? [];
    let runText = "";
    for (const piece of pieces) {
      if (piece.startsWith("<w:tab")) runText += " ";
      else if (piece.startsWith("<w:br")) runText += "\n";
      else {
        const inner = piece.replace(/^<w:t\b[^>]*>/, "").replace(/<\/w:t>$/, "");
        runText += decodeXmlEntities(inner);
      }
    }
    const trimmedLen = runText.replace(/\s+/g, "").length;
    totalChars += trimmedLen;
    if (isBold) boldChars += trimmedLen;
    if (isUnderline || isHighlight || isColored) strongChars += trimmedLen;
    text += runText;
  }

  return {
    text: text.replace(/\u00A0/g, " ").trim(),
    hasStrongStyle: totalChars > 0 && strongChars > 0,
    hasBold: totalChars > 0 && boldChars >= Math.max(1, Math.floor(totalChars * 0.5)),
  };
}

function extractDocxContent(buf: Buffer): { lines: RichLine[]; tableRows: string[][] } {
  const xmlBuf = extractZipEntry(buf, "word/document.xml");
  if (!xmlBuf) {
    throw new Error("Không đọc được nội dung tệp Word (.docx). Vui lòng kiểm tra lại tệp.");
  }
  const xml = xmlBuf.toString("utf-8");

  // Also inspect tables in case the exam is formatted as a Word table
  const tableRows: string[][] = [];
  const tables = xml.match(/<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>/g) ?? [];
  for (const tbl of tables) {
    const trs = tbl.match(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g) ?? [];
    for (const tr of trs) {
      const tcs = tr.match(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g) ?? [];
      const cells = tcs.map((tc) => {
        const ps = tc.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) ?? [];
        return ps
          .map((p) => parseDocxParagraph(p).text)
          .filter(Boolean)
          .join(" ")
          .trim();
      });
      if (cells.some(Boolean)) tableRows.push(cells);
    }
  }

  // Extract all paragraphs in document order (split soft <w:br/> newlines into separate lines)
  const paragraphs = xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) ?? [];
  const lines: RichLine[] = [];
  for (const p of paragraphs) {
    const parsed = parseDocxParagraph(p);
    if (!parsed.text) continue;
    for (const sub of parsed.text.split("\n")) {
      const t = sub.trim();
      if (t) {
        lines.push({
          text: t,
          hasStrongStyle: parsed.hasStrongStyle,
          hasBold: parsed.hasBold,
        });
      }
    }
  }

  return { lines, tableRows };
}

// ============================================================================
// FLEXIBLE TEXT / DOCX EXAM PARSER
// ============================================================================

function normalizeAnswerKey(raw: string): AnswerKey | null {
  const m = raw.toUpperCase().match(/\b([ABCD])\b/) ?? raw.toUpperCase().match(/^[^A-Z]*([ABCD])/);
  const k = m?.[1];
  return k === "A" || k === "B" || k === "C" || k === "D" ? k : null;
}

/**
 * Splits lines that put multiple options on the same line, e.g.:
 * "A. Option 1   B. Option 2   C. Option 3   D. Option 4"
 */
function expandInlineOptions(line: RichLine): RichLine[] {
  // Only split when we see at least 2 distinct option markers on one line
  const markerRe = /(?:^|\s{2,}|\t)(\*?[A-Da-d]\*?\s*[.)](?:\s+))/g;
  const matches = [...line.text.matchAll(markerRe)];
  if (matches.length < 2) {
    // Also check single-space separation for standard "A. ... B. ... C. ... D. ..."
    const tightRe = /(?:^|\s)(\*?[A-D]\*?[.)]\s+)/g;
    const tight = [...line.text.matchAll(tightRe)];
    const letters = new Set(tight.map((m) => m[1]!.replace(/[^A-D]/g, "")));
    if (letters.size >= 2 && letters.has("A") && letters.has("B")) {
      const out: RichLine[] = [];
      for (let i = 0; i < tight.length; i++) {
        const start = (tight[i]!.index ?? 0) + (tight[i]![0]!.startsWith(" ") ? 1 : 0);
        const end = i + 1 < tight.length ? (tight[i + 1]!.index ?? line.text.length) : line.text.length;
        const chunk = line.text.slice(start, end).trim();
        if (chunk) out.push({ text: chunk, hasStrongStyle: false, hasBold: false });
      }
      if (out.length >= 2) return out;
    }
    return [line];
  }

  const out: RichLine[] = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i]!;
    const leadWs = m[0]!.length - m[1]!.length;
    const start = (m.index ?? 0) + leadWs;
    const end = i + 1 < matches.length ? (matches[i + 1]!.index ?? line.text.length) : line.text.length;
    const chunk = line.text.slice(start, end).trim();
    if (chunk) out.push({ text: chunk, hasStrongStyle: false, hasBold: false });
  }
  return out.length >= 2 ? out : [line];
}

interface DraftQuestion {
  num: number | null;
  questionLines: string[];
  options: Partial<Record<AnswerKey, string>>;
  optionStrong: Partial<Record<AnswerKey, boolean>>;
  optionBold: Partial<Record<AnswerKey, boolean>>;
  explicitAnswer: AnswerKey | null;
  explanationLines: string[];
}

export function parseRichLinesToQuestions(rawLines: RichLine[]): {
  questions: ParsedExamQuestion[];
  warnings: string[];
} {
  const expanded: RichLine[] = [];
  for (const l of rawLines) {
    expanded.push(...expandInlineOptions(l));
  }

  const drafts: DraftQuestion[] = [];
  const answerKeyMap = new Map<number, AnswerKey>();
  let current: DraftQuestion | null = null;
  let lastOptionKey: AnswerKey | null = null;
  let inExplanation = false;
  let inAnswerKeyBlock = false;

  const flush = () => {
    if (current) {
      drafts.push(current);
      current = null;
      lastOptionKey = null;
      inExplanation = false;
    }
  };

  const questionStartRe = /^(?:câu|bài|question|q)\s*(\d+)\s*[:.)-]\s*(.*)$/i;
  const numberedStartRe = /^(\d{1,3})\s*[.):]\s+(.+)$/;
  const optionRe = /^(\*)?\s*\(?([A-Da-d])\)?(\*)?\s*[.):-]\s*(.+)$/;
  const answerLineRe = /^(?:đáp\s*án(?:\s*đúng)?|đa|answer|key|chọn)\s*[:=\-–>]*\s*(.+)$/i;
  const explanationRe = /^(?:giải\s*thích|hướng\s*dẫn|lưu\s*ý|note)\s*[:=\-–]\s*(.*)$/i;
  const answerBlockHeaderRe = /^(?:bảng\s+)?đáp\s*án(?:\s+tham\s+khảo|\s+đề\s+thi)?\s*:?$/i;

  for (const line of expanded) {
    const t = line.text.trim();
    if (!t) continue;

    // Detect end-of-document Answer Key section
    if (drafts.length > 0 || (current && Object.keys(current.options).length >= 2)) {
      if (answerBlockHeaderRe.test(t)) {
        flush();
        inAnswerKeyBlock = true;
        continue;
      }
    }

    if (inAnswerKeyBlock) {
      // Parse pairs like "1.A 2.B 3-C 4:D" or "Câu 1: A"
      const pairRe = /(?:câu\s*)?(\d{1,3})\s*[:.\-\s)]\s*([ABCD])\b/gi;
      for (const m of t.matchAll(pairRe)) {
        const qNum = Number(m[1]);
        const ans = m[2]!.toUpperCase() as AnswerKey;
        if (qNum > 0) answerKeyMap.set(qNum, ans);
      }
      continue;
    }

    // Inline answer line (for current question)
    const ansMatch = t.match(answerLineRe);
    if (current && ansMatch) {
      const k = normalizeAnswerKey(ansMatch[1] ?? "");
      if (k) {
        current.explicitAnswer = k;
        inExplanation = false;
        continue;
      }
    }

    // Inline explanation line
    const expMatch = t.match(explanationRe);
    if (current && expMatch) {
      const rest = (expMatch[1] ?? "").trim();
      if (rest) current.explanationLines.push(rest);
      inExplanation = true;
      continue;
    }

    // Explicit "Câu N:" / "Question N:" header
    const qMatch = t.match(questionStartRe);
    if (qMatch) {
      flush();
      const num = Number(qMatch[1]);
      const rest = (qMatch[2] ?? "").trim();
      current = {
        num: Number.isFinite(num) ? num : null,
        questionLines: rest ? [rest] : [],
        options: {},
        optionStrong: {},
        optionBold: {},
        explicitAnswer: null,
        explanationLines: [],
      };
      continue;
    }

    // Option A/B/C/D line
    const optMatch = t.match(optionRe);
    if (current && optMatch) {
      const starPrefix = Boolean(optMatch[1]);
      const key = optMatch[2]!.toUpperCase() as AnswerKey;
      const starSuffix = Boolean(optMatch[3]);
      let optText = (optMatch[4] ?? "").trim();
      let markedByTag = starPrefix || starSuffix;

      if (/\(đúng\)|\[đúng\]|\(correct\)/i.test(optText)) {
        markedByTag = true;
        optText = optText.replace(/\s*(?:\(đúng\)|\[đúng\]|\(correct\))/gi, "").trim();
      }

      current.options[key] = optText;
      current.optionStrong[key] = line.hasStrongStyle;
      current.optionBold[key] = line.hasBold;
      if (markedByTag) current.explicitAnswer = key;
      lastOptionKey = key;
      inExplanation = false;
      continue;
    }

    // Bare numbered question "1. Nội dung câu hỏi..." (when no active question or previous question already has options)
    const numMatch = t.match(numberedStartRe);
    if (numMatch && (!current || Object.keys(current.options).length >= 2)) {
      const num = Number(numMatch[1]);
      const rest = (numMatch[2] ?? "").trim();
      // Guard against short non-question headings unless followed by options later
      if (rest.length >= 6) {
        flush();
        current = {
          num,
          questionLines: [rest],
          options: {},
          optionStrong: {},
          optionBold: {},
          explicitAnswer: null,
          explanationLines: [],
        };
        continue;
      }
    }

    // Continuation text
    if (current) {
      if (inExplanation) {
        current.explanationLines.push(t);
      } else if (lastOptionKey && current.options[lastOptionKey]) {
        current.options[lastOptionKey] = `${current.options[lastOptionKey]} ${t}`;
      } else {
        current.questionLines.push(t);
      }
    }
  }
  flush();

  const questions: ParsedExamQuestion[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < drafts.length; i++) {
    const d = drafts[i]!;
    const qText = d.questionLines.join(" ").trim();
    const a = (d.options.A ?? "").trim();
    const b = (d.options.B ?? "").trim();
    const c = (d.options.C ?? "").trim();
    const dd = (d.options.D ?? "").trim();

    if (!qText || (!a && !b && !c && !dd)) continue;
    if (!a || !b || !c || !dd) {
      warnings.push(
        `Câu ${d.num ?? i + 1} thiếu đủ 4 phương án A/B/C/D (${qText.slice(0, 50)}...) — đã bỏ qua.`
      );
      continue;
    }

    // Determine answer priority: explicit -> end-of-file key -> unique underline/color/highlight -> unique bold
    let ans: AnswerKey | null = d.explicitAnswer;
    if (!ans && d.num && answerKeyMap.has(d.num)) {
      ans = answerKeyMap.get(d.num) ?? null;
    }
    if (!ans && answerKeyMap.has(questions.length + 1)) {
      ans = answerKeyMap.get(questions.length + 1) ?? null;
    }
    if (!ans) {
      const strongKeys = (["A", "B", "C", "D"] as const).filter((k) => d.optionStrong[k]);
      if (strongKeys.length === 1) ans = strongKeys[0]!;
    }
    if (!ans) {
      const boldKeys = (["A", "B", "C", "D"] as const).filter((k) => d.optionBold[k]);
      if (boldKeys.length === 1) ans = boldKeys[0]!;
    }

    questions.push({
      index: questions.length + 1,
      question: qText,
      optionA: a,
      optionB: b,
      optionC: c,
      optionD: dd,
      correctAnswer: ans,
      explanation: d.explanationLines.join(" ").trim() || null,
      categoryCode: null,
    });
  }

  return { questions, warnings };
}

// ============================================================================
// FLEXIBLE TABLE / EXCEL / CSV PARSER
// ============================================================================

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if ("richText" in obj && Array.isArray(obj.richText)) {
      return (obj.richText as Array<{ text?: string }>).map((r) => r.text ?? "").join("").trim();
    }
    if ("text" in obj) return String(obj.text ?? "").trim();
    if ("result" in obj) return String(obj.result ?? "").trim();
  }
  return String(val).trim();
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/)[0] ?? "";
  const delim = firstLine.split(";").length > firstLine.split(",").length ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some(Boolean)) rows.push(row);
  }
  return rows;
}

export function parseMatrixRowsToQuestions(rows: string[][]): {
  questions: ParsedExamQuestion[];
  warnings: string[];
} {
  if (rows.length < 2) return { questions: [], warnings: [] };

  // Find header row in first 5 rows
  let headerIdx = 0;
  let colQ = -1;
  let colA = -1;
  let colB = -1;
  let colC = -1;
  let colD = -1;
  let colAns = -1;
  let colExp = -1;
  let colCat = -1;

  for (let r = 0; r < Math.min(5, rows.length); r++) {
    const hdr = rows[r]!.map((c) => c.toLowerCase().trim());
    const find = (re: RegExp) => hdr.findIndex((h) => re.test(h));
    const q = find(/câu\s*hỏi|nội\s*dung|question/);
    const a = find(/đáp\s*án\s*a|phương\s*án\s*a|^a$|option\s*a/);
    const b = find(/đáp\s*án\s*b|phương\s*án\s*b|^b$|option\s*b/);
    const c = find(/đáp\s*án\s*c|phương\s*án\s*c|^c$|option\s*c/);
    const d = find(/đáp\s*án\s*d|phương\s*án\s*d|^d$|option\s*d/);
    if (q !== -1 && a !== -1 && b !== -1 && c !== -1 && d !== -1) {
      headerIdx = r;
      colQ = q;
      colA = a;
      colB = b;
      colC = c;
      colD = d;
      colAns = find(/đáp\s*án\s*(?:đúng)?(?:\s*\(a\/b\/c\/d\))?$|correct|answer|^đa$|kết\s*quả/);
      if (colAns === colA || colAns === colB || colAns === colC || colAns === colD) {
        colAns = hdr.findIndex(
          (h, idx) =>
            idx !== colA &&
            idx !== colB &&
            idx !== colC &&
            idx !== colD &&
            /đáp\s*án|correct|answer|kết\s*quả/.test(h)
        );
      }
      colExp = find(/giải\s*thích|explanation|ghi\s*chú/);
      colCat = find(/nhóm|category|chuyên\s*mục/);
      break;
    }
  }

  if (colQ === -1) return { questions: [], warnings: [] };

  const questions: ParsedExamQuestion[] = [];
  const warnings: string[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i]!;
    const qText = (r[colQ] ?? "").trim();
    const optA = (r[colA] ?? "").trim();
    const optB = (r[colB] ?? "").trim();
    const optC = (r[colC] ?? "").trim();
    const optD = (r[colD] ?? "").trim();
    if (!qText && !optA && !optB) continue;
    if (!qText || !optA || !optB || !optC || !optD) {
      warnings.push(`Dòng ${i + 1} thiếu câu hỏi hoặc 1 trong 4 đáp án A/B/C/D — đã bỏ qua.`);
      continue;
    }
    const rawAns = colAns >= 0 ? (r[colAns] ?? "") : "";
    const ans = rawAns ? normalizeAnswerKey(rawAns) : null;
    const exp = colExp >= 0 ? (r[colExp] ?? "").trim() || null : null;
    const cat = colCat >= 0 ? (r[colCat] ?? "").trim().toUpperCase() || null : null;

    questions.push({
      index: questions.length + 1,
      question: qText,
      optionA: optA,
      optionB: optB,
      optionC: optC,
      optionD: optD,
      correctAnswer: ans,
      explanation: exp,
      categoryCode: cat,
    });
  }

  return { questions, warnings };
}

// ============================================================================
// MAIN ENTRY POINT
// ============================================================================

export async function parseExamFile(filename: string, arrayBuffer: ArrayBuffer): Promise<ParsedExamFileResult> {
  const lower = filename.toLowerCase();
  const buf = Buffer.from(arrayBuffer);

  if (lower.endsWith(".docx")) {
    const { lines, tableRows } = extractDocxContent(buf);
    // Try structured text parser first (most Word exams are numbered paragraphs)
    const fromText = parseRichLinesToQuestions(lines);
    if (fromText.questions.length > 0) {
      return { format: "DOCX", ...fromText };
    }
    // Fallback to Word table parser if the document uses a table layout
    const fromTable = parseMatrixRowsToQuestions(tableRows);
    if (fromTable.questions.length > 0) {
      return { format: "DOCX", ...fromTable };
    }
    return {
      format: "DOCX",
      questions: [],
      warnings: [
        ...fromText.warnings,
        "Không tìm thấy câu hỏi trắc nghiệm hợp lệ (mỗi câu cần tiêu đề 'Câu 1:' hoặc '1.' và đủ 4 phương án A. B. C. D.).",
      ],
    };
  }

  if (lower.endsWith(".xlsx")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(arrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) {
      return { format: "XLSX", questions: [], warnings: ["Tệp Excel không có trang tính nào."] };
    }
    const rows: string[][] = [];
    ws.eachRow((row) => {
      const vals: string[] = [];
      const maxCols = Math.max(row.cellCount, 12);
      for (let c = 1; c <= maxCols; c++) {
        vals.push(cellToString(row.getCell(c).value));
      }
      if (vals.some(Boolean)) rows.push(vals);
    });
    const parsed = parseMatrixRowsToQuestions(rows);
    if (parsed.questions.length === 0) {
      return {
        format: "XLSX",
        questions: [],
        warnings: [
          ...parsed.warnings,
          "Không nhận diện được cột Câu hỏi và 4 cột A/B/C/D. Bạn có thể tải tệp Excel mẫu để khớp cột nhanh.",
        ],
      };
    }
    return { format: "XLSX", ...parsed };
  }

  if (lower.endsWith(".csv")) {
    const text = new TextDecoder("utf-8").decode(buf);
    const rows = parseCsvRows(text);
    const parsed = parseMatrixRowsToQuestions(rows);
    if (parsed.questions.length === 0) {
      return {
        format: "CSV",
        questions: [],
        warnings: [
          ...parsed.warnings,
          "Không nhận diện được cột Câu hỏi và 4 đáp án A/B/C/D trong tệp CSV.",
        ],
      };
    }
    return { format: "CSV", ...parsed };
  }

  if (lower.endsWith(".txt")) {
    const text = new TextDecoder("utf-8").decode(buf).replace(/^\uFEFF/, "");
    const lines: RichLine[] = text
      .split(/\r?\n/)
      .map((l) => ({ text: l.trim(), hasStrongStyle: false, hasBold: false }))
      .filter((l) => l.text.length > 0);
    const parsed = parseRichLinesToQuestions(lines);
    if (parsed.questions.length === 0) {
      return {
        format: "TXT",
        questions: [],
        warnings: [
          ...parsed.warnings,
          "Không tìm thấy câu hỏi trắc nghiệm hợp lệ (mỗi câu cần 'Câu 1:' hoặc '1.' và đủ 4 đáp án A. B. C. D.).",
        ],
      };
    }
    return { format: "TXT", ...parsed };
  }

  throw new Error("Chỉ hỗ trợ tệp Word (.docx), Excel (.xlsx), CSV (.csv) hoặc văn bản (.txt).");
}
