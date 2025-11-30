import fs from "fs";
import path from "path";
import { Document, Packer, Paragraph } from "docx";

const MAX_CHARS = 3000;

function splitTextIntoChunksBySentenceSingleLine(text, maxChars) {
  const sentenceRegex = /[^.?!…。”」']+[.?!…。”」']+/g;
  const sentences = text.match(sentenceRegex) || [text];
  const chunks = [];
  let currentChunk = "";

  for (const sentence of sentences) {
    const trimmed = sentence.trim().replace(/\s+/g, " ");
    if ((currentChunk + trimmed).length <= maxChars) {
      currentChunk += trimmed + " ";
    } else {
      if (currentChunk.trim().length > 0) chunks.push(currentChunk.trim());
      currentChunk = trimmed + " ";
    }
  }
  if (currentChunk.trim().length > 0) chunks.push(currentChunk.trim());
  return chunks;
}

function sanitizeFilenamePart(text) {
  return text.replace(/[^a-zA-Z0-9\u00C0-\u1EF9\s_-]/g, "").trim().replace(/\s+/g, "_").substring(0, 30);
}

// ✅ Cập nhật: Trả về danh sách object file thay vì số lượng
export async function splitStringText(textStr, outputDir) {
  if (!textStr || !textStr.trim()) throw new Error("Nội dung trống!");

  if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
  }

  const chunks = splitTextIntoChunksBySentenceSingleLine(textStr, MAX_CHARS);
  const createdFiles = []; // Mảng chứa thông tin file

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const filename = `${String(i + 1).padStart(2, "0")}_${sanitizeFilenamePart(chunk)}.docx`;
    const fullPath = path.join(outputDir, filename);

    const doc = new Document({
      sections: [{ children: [new Paragraph(chunk)] }],
    });

    const buffer = await Packer.toBuffer(doc);
    fs.writeFileSync(fullPath, buffer);
    
    // Lưu thông tin để trả về UI
    createdFiles.push({
        index: i,
        name: filename,
        path: fullPath,
        contentPreview: chunk.substring(0, 100) + "..." // Lấy 1 đoạn để xem trước
    });
  }

  return createdFiles;
}