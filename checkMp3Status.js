// checkMp3Status.js
import fs from "fs";
import path from "path";

export async function checkMp3Status(resultFolder = "result", outputFolder = "output") {
  const __dirname = path.resolve();
  const resultDir = path.join(__dirname, resultFolder);
  const outputDir = path.join(__dirname, outputFolder);

  const docxFiles = fs.readdirSync(resultDir).filter(f => f.endsWith(".docx"));
  const mp3Files = fs.readdirSync(outputDir).filter(f => f.endsWith(".mp3"));

  // Đọc email từ accounts.csv
  const csvPath = path.join(__dirname, "accounts.csv");
  const emails = fs.existsSync(csvPath)
    ? fs.readFileSync(csvPath, "utf8")
        .split("\n")
        .slice(1) // bỏ dòng header
        .map(line => line.split(",")[0].trim())
        .filter(Boolean)
    : [];

  const getIndex = (filename) => {
    const match = filename.match(/^(\d{2})/);
    return match ? match[1] : null;
  };

  let foundCount = 0;
  let report = "📋 Báo cáo kiểm tra file MP3\n====================================\n\n";

  const missingFiles = [];

  for (let i = 0; i < docxFiles.length; i++) {
    const docx = docxFiles[i];
    const index = getIndex(docx);
    const matched = mp3Files.find(mp3 => mp3.startsWith(index + "_"));
    const email = emails[i] || "Không rõ";

    if (matched) {
      report += `${docx}  →  ✅ Có MP3 (${matched}) | 📧 ${email}\n`;
      foundCount++;
    } else {
      report += `${docx}  →  ❌ Chưa có MP3 | 📧 ${email}\n`;
      missingFiles.push({
        name: docx,
        email,
        path: path.join(resultDir, docx)
      });
    }
  }

  report += `\n📊 Tổng: ${docxFiles.length} file | ✅ ${foundCount} có MP3 | ❌ ${missingFiles.length} chưa có\n`;
  report += `🎯 Tỷ lệ hoàn thành: ${(foundCount / docxFiles.length * 100).toFixed(1)}%\n`;

  const outputPath = path.resolve("report_check.txt");
  fs.writeFileSync(outputPath, report, "utf8");
  console.log(report);
  console.log(`📁 Đã lưu báo cáo tại: ${outputPath}`);

  return missingFiles;
}
