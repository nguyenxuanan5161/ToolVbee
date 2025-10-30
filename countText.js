const fs = require("fs");
const path = require("path");
const mammoth = require("mammoth");
const { Document, Packer, Paragraph } = require("docx");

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
      if (currentChunk.trim().length > 0) {
        chunks.push(currentChunk.trim());
      }
      currentChunk = trimmed + " ";
    }
  }

  if (currentChunk.trim().length > 0) {
    chunks.push(currentChunk.trim());
  }

  return chunks;
}

function sanitizeFilenamePart(text) {
  return text
    .replace(/[^a-zA-Z0-9\u00C0-\u1EF9\s_-]/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .substring(0, 30);
}

// ✅ Xóa toàn bộ thư mục và tạo lại
function clearOutputDirectory(dirPath) {
  if (fs.existsSync(dirPath)) {
    fs.readdirSync(dirPath).forEach((file) => {
      const curPath = path.join(dirPath, file);
      if (fs.lstatSync(curPath).isFile()) {
        fs.unlinkSync(curPath);
      }
    });
    console.log(`🧹 Đã dọn thư mục: ${dirPath}`);
  } else {
    fs.mkdirSync(dirPath);
    console.log(`📁 Đã tạo thư mục mới: ${dirPath}`);
  }
}

mammoth
  .extractRawText({ path: "input.docx" })
  .then(async (result) => {
    const fullText = result.value.replace(/\r?\n/g, " ").trim();
    const chunks = splitTextIntoChunksBySentenceSingleLine(fullText, MAX_CHARS);

    clearOutputDirectory(OUTPUT_DIR); // 🔄 Làm mới thư mục

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const firstWords = sanitizeFilenamePart(chunk);
      const filename = `${String(i + 1).padStart(2, "0")}_${firstWords}.docx`;

      const doc = new Document({
        creator: "Bạn",
        title: "Tách đoạn 3000 ký tự - không ngắt câu",
        sections: [
          {
            properties: {},
            children: [new Paragraph(chunk)],
          },
        ],
      });

      const buffer = await Packer.toBuffer(doc);
      const filePath = path.join(OUTPUT_DIR, filename);
      fs.writeFileSync(filePath, buffer);
      console.log(`✅ Tạo file: ${filePath}`);
    }

    console.log("🎉 Hoàn tất chia file!");
  })
  .catch((err) => {
    console.error("❌ Lỗi:", err);
  });
