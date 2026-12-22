import { describe, it, expect } from "vitest";
import {
  parseMatrixRowsToQuestions,
  parseRichLinesToQuestions,
  suggestExamTitleFromFilename,
} from "./exam-file-parser";

describe("exam-file-parser", () => {
  it("parses Vietnamese multiple-choice text with inline answers and explanations", () => {
    const raw = [
      "Câu 1: Nhiệm vụ chính của bộ điều hòa không khí trên ô tô là gì?",
      "A. Tăng tốc độ động cơ",
      "B. Làm mát, hút ẩm và lọc không khí khoang cabin",
      "C. Nạp điện cho ắc-quy",
      "D. Giảm áp suất dầu phanh",
      "Đáp án: B",
      "Giải thích: Hệ thống HVAC điều chỉnh nhiệt độ và độ ẩm cabin.",
      "Câu 2: Áp suất lốp quá thấp gây ra hiện tượng gì?",
      "A. Mòn đều giữa mặt lốp   B. Mòn hai bên vai lốp   C. Tiết kiệm nhiên liệu   D. Giảm ma sát",
      "Đáp án đúng: B",
    ].map((text) => ({ text, hasStrongStyle: false, hasBold: false }));

    const res = parseRichLinesToQuestions(raw);
    expect(res.questions).toHaveLength(2);
    expect(res.questions[0]?.correctAnswer).toBe("B");
    expect(res.questions[0]?.explanation).toContain("HVAC");
    expect(res.questions[1]?.optionA).toBe("Mòn đều giữa mặt lốp");
    expect(res.questions[1]?.optionB).toBe("Mòn hai bên vai lốp");
    expect(res.questions[1]?.correctAnswer).toBe("B");
  });

  it("detects answer from end-of-document answer key and Word bold/highlight styling", () => {
    const raw = [
      { text: "1. Điện áp tiêu chuẩn của ắc-quy ô tô con 12V khi nổ máy?", hasStrongStyle: false, hasBold: true },
      { text: "A. 10.5V", hasStrongStyle: false, hasBold: false },
      { text: "B. 13.8V – 14.4V", hasStrongStyle: true, hasBold: true },
      { text: "C. 9.0V", hasStrongStyle: false, hasBold: false },
      { text: "D. 24.0V", hasStrongStyle: false, hasBold: false },
      { text: "2. Chức năng của cảm biến ABS là gì?", hasStrongStyle: false, hasBold: true },
      { text: "A. Đo tốc độ quay từng bánh xe", hasStrongStyle: false, hasBold: false },
      { text: "B. Đo nhiệt độ nước làm mát", hasStrongStyle: false, hasBold: false },
      { text: "C. Đo áp suất nhiên liệu", hasStrongStyle: false, hasBold: false },
      { text: "D. Đo góc đánh lái", hasStrongStyle: false, hasBold: false },
      { text: "ĐÁP ÁN", hasStrongStyle: false, hasBold: true },
      { text: "1.B  2.A", hasStrongStyle: false, hasBold: false },
    ];

    const res = parseRichLinesToQuestions(raw);
    expect(res.questions).toHaveLength(2);
    expect(res.questions[0]?.correctAnswer).toBe("B");
    expect(res.questions[1]?.correctAnswer).toBe("A");
  });

  it("parses spreadsheet rows with flexible Vietnamese column headers", () => {
    const rows = [
      ["STT", "Câu hỏi", "Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D", "Đáp án đúng", "Giải thích"],
      ["1", "Dầu động cơ cần thay sau bao nhiêu km?", "1.000 km", "5.000 km", "50.000 km", "100.000 km", "B", "Theo định kỳ hãng"],
    ];
    const res = parseMatrixRowsToQuestions(rows);
    expect(res.questions).toHaveLength(1);
    expect(res.questions[0]?.correctAnswer).toBe("B");
    expect(res.questions[0]?.optionB).toBe("5.000 km");
  });

  it("creates clean Vietnamese exam titles from filenames", () => {
    expect(suggestExamTitleFromFilename("de_thi_dien_than_xe_T12.docx")).toBe("De thi dien than xe T12");
  });
});
