import fs from "fs";
import path from "path";
import { Document, Packer, Paragraph } from "docx";
// import mammoth ở server.js để đọc file upload, ở đây chỉ cần logic cắt

const MAX_CHARS = 3000;
const OUTPUT_DIR = "result";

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

function clearOutputDirectory(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  } else {
    fs.readdirSync(dirPath).forEach((file) => {
      if (file.endsWith(".docx")) fs.unlinkSync(path.join(dirPath, file));
    });
  }
}

// Hàm mới: Nhận textStr trực tiếp từ Web
export async function splitStringText(textStr) {
  if (!textStr || !textStr.trim()) throw new Error("Nội dung trống!");

  clearOutputDirectory(OUTPUT_DIR);

  const chunks = splitTextIntoChunksBySentenceSingleLine(textStr, MAX_CHARS);
  let createdFiles = 0;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const filename = `${String(i + 1).padStart(2, "0")}_${sanitizeFilenamePart(chunk)}.docx`;
    
    const doc = new Document({
      sections: [{ children: [new Paragraph(chunk)] }],
    });

    const buffer = await Packer.toBuffer(doc);
    fs.writeFileSync(path.join(OUTPUT_DIR, filename), buffer);
    createdFiles++;
  }

  return createdFiles;
}