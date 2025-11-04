import fs from "fs";
import path from "path";

const __dirname = path.resolve();

export function checkMp3Status(resultFolder = "result", outputFolder = "output") {
  const resultDir = path.join(__dirname, resultFolder);
  const outputDir = path.join(__dirname, outputFolder);

  const docxFiles = fs.readdirSync(resultDir).filter(f => f.endsWith(".docx"));
  const mp3Files = fs.readdirSync(outputDir).filter(f => f.endsWith(".mp3"));

  const getIndex = (filename) => {
    const match = filename.match(/^(\d{2})/); // lấy 2 số đầu (01, 02, ...)
    return match ? match[1] : null;
  };

  let foundCount = 0;
  let report = "📋 Báo cáo kiểm tra file MP3\n====================================\n\n";

  for (const docx of docxFiles) {
    const index = getIndex(docx);
    const matched = mp3Files.find(mp3 => mp3.startsWith(index + "_"));
    if (matched) {
      report += `${docx}  →  ✅ Có MP3 (${matched})\n`;
      foundCount++;
    } else {
      report += `${docx}  →  ❌ Chưa có MP3\n`;
    }
  }

  report += `\n📊 Tổng: ${docxFiles.length} file | ✅ ${foundCount} có MP3 | ❌ ${docxFiles.length - foundCount} chưa có\n`;
  report += `🎯 Tỷ lệ hoàn thành: ${(foundCount / docxFiles.length * 100).toFixed(1)}%\n`;

  // 🖨️ In ra console
  console.log(report);

  // 💾 Lưu ra file trong thư mục gốc project
  const outputPath = path.resolve("report_check.txt");
  fs.writeFileSync(outputPath, report, "utf8");
  console.log(`📁 Đã lưu báo cáo tại: ${outputPath}`);
}

// Gọi trực tiếp khi chạy file
if (import.meta.url === `file://${process.argv[1]}`) {
  checkMp3Status("result", "output");
}
