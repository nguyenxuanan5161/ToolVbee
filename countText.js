import fs from "fs";
import path from "path";
import mammoth from "mammoth";
import { Document, Packer, Paragraph } from "docx";

const MAX_CHARS = 3000;
const OUTPUT_DIR = "result";
const INPUT_FILE = "input.docx";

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
    fs.mkdirSync(dirPath);
  } else {
    fs.readdirSync(dirPath).forEach((file) => {
      if (file.endsWith(".docx")) fs.unlinkSync(path.join(dirPath, file));
    });
  }
}

// Hàm này sẽ được export để Server gọi
export async function splitDocx() {
  if (!fs.existsSync(INPUT_FILE)) {
    throw new Error("Không tìm thấy file input.docx trong thư mục gốc!");
  }

  const result = await mammoth.extractRawText({ path: INPUT_FILE });
  const fullText = result.value.replace(/\r?\n/g, " ").trim();
  
  if (!fullText) throw new Error("File input.docx rỗng!");

  const chunks = splitTextIntoChunksBySentenceSingleLine(fullText, MAX_CHARS);
  clearOutputDirectory(OUTPUT_DIR);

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

  return createdFiles; // Trả về số lượng file đã tạo
}