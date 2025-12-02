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

// ✅ Cập nhật: Trả về danh sách object file thay vì số lượng, Cập nhật logic đặt tên file có Timestamp
export async function splitStringText(textStr, outputDir) {
  if (!textStr || !textStr.trim()) throw new Error("Nội dung trống!");

  if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
  }

  const chunks = splitTextIntoChunksBySentenceSingleLine(textStr, MAX_CHARS);
  const createdFiles = [];

  // Tạo timestamp ngắn: ngày_giờ_phút_giây (VD: 01121630)
  const now = new Date();
  const timeStamp = `${String(now.getDate()).padStart(2, '0')}${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    // Sửa format tên file: 01_01121630_Ten_File.docx
    const filename = `${String(i + 1).padStart(2, "0")}_${timeStamp}_${sanitizeFilenamePart(chunk)}.docx`;
    const fullPath = path.join(outputDir, filename);

    const doc = new Document({
      sections: [{ children: [new Paragraph(chunk)] }],
    });

    const buffer = await Packer.toBuffer(doc);
    fs.writeFileSync(fullPath, buffer);
    
    createdFiles.push({
        index: i,
        name: filename,
        path: fullPath,
        contentPreview: chunk.substring(0, 100) + "..."
    });
  }

  return createdFiles;
}