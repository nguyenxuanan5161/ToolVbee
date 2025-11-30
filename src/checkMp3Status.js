import fs from "fs";
import path from "path";

// Tham số thứ 3: accountsList dùng để tra cứu email
export async function checkMp3Status(docxDir, mp3Dir, accountsList = []) {
  const resolvedDocxDir = path.isAbsolute(docxDir) ? docxDir : path.resolve(docxDir);
  const resolvedMp3Dir = path.isAbsolute(mp3Dir) ? mp3Dir : path.resolve(mp3Dir);

  if (!fs.existsSync(resolvedDocxDir)) return [];
  if (!fs.existsSync(resolvedMp3Dir)) return [];

  const docxFiles = fs.readdirSync(resolvedDocxDir).filter(f => f.endsWith(".docx"));
  const mp3Files = fs.readdirSync(resolvedMp3Dir).filter(f => f.endsWith(".mp3"));

  const getIndex = (filename) => {
    const match = filename.match(/^(\d{2})/);
    return match ? match[1] : null;
  };

  let foundCount = 0;
  let report = "📋 Báo cáo kiểm tra file MP3\n====================================\n\n";

  const missingFiles = [];

  for (let i = 0; i < docxFiles.length; i++) {
    const docx = docxFiles[i];
    const indexStr = getIndex(docx);
    const indexNum = parseInt(indexStr) - 1; // File 01 -> Index 0
    
    const matched = mp3Files.find(mp3 => mp3.startsWith(indexStr + "_"));
    
    // Lấy email từ danh sách (nếu có)
    const email = (accountsList[indexNum] && accountsList[indexNum].email) 
                  ? accountsList[indexNum].email 
                  : "Unknown";

    if (matched) {
      report += `${docx}  →  ✅ Có MP3 (${matched}) | 📧 ${email}\n`;
      foundCount++;
    } else {
      report += `${docx}  →  ❌ Chưa có MP3 | 📧 ${email}\n`;
      missingFiles.push({
        name: docx,
        path: path.join(resolvedDocxDir, docx),
        email: email // Trả về email để engine dùng lệnh .find()
      });
    }
  }

  report += `\n📊 Tổng: ${docxFiles.length} file | ✅ ${foundCount} có MP3 | ❌ ${missingFiles.length} chưa có\n`;
  
  const reportPath = path.join(resolvedDocxDir, "report_check.txt");
  fs.writeFileSync(reportPath, report, "utf8");
  
  console.log(report);
  return missingFiles;
}