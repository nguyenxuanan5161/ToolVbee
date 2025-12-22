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

  // 1. ĐỌC REPORT CŨ ĐỂ LẤY LỊCH SỬ EMAIL (QUAN TRỌNG)
  const reportPath = path.join(resolvedDocxDir, "report_check.txt");
  let emailMap = {};

  if (fs.existsSync(reportPath)) {
    const content = fs.readFileSync(reportPath, "utf-8");
      const lines = content.split("\n");
      lines.forEach(line => {
          // Regex lấy tên file ở đầu dòng và email
          const fileMatch = line.match(/^(.+?\.docx)/);
          const emailMatch = line.match(/📧\s*([a-zA-Z0-9@._-]+)/);          
          
          if (fileMatch && emailMatch) {
              const fName = fileMatch[1].trim();
              emailMap[fName] = emailMatch[1].trim();
          }
      });
  }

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

    // Tìm file MP3 tương ứng
    const matched = mp3Files.find(mp3 => {
        // Kiểm tra xem mp3 có bắt đầu bằng "01_" hoặc "01 " không
        return mp3.startsWith(indexStr + "_") || mp3.startsWith(indexStr + " ");
    });
    // 2. LOGIC XÁC ĐỊNH EMAIL (FIXED)
    let email = "Unknown";
    // Ưu tiên 1: Lấy từ report cũ (Chính xác nhất vì engine đã update realtime)
    if (emailMap[docx]) {
        email = emailMap[docx];
    }
    // Ưu tiên 2: Chỉ lấy từ accountsList nếu ĐÂY LÀ LẦN CHẠY FULL (số acc >= số file)
    // Nếu là Retry (số acc < số file), việc lấy theo index [i] là SAI LẦM
    else if (accountsList.length >= docxFiles.length && accountsList[i]) {
        email = accountsList[i].email;
    }

    if (matched) {
      report += `${docx}  →  ✅ Có MP3 (${matched}) | 📧 ${email}\n`;
      foundCount++;
    } else {
      report += `${docx}  →  ❌ Chưa có MP3 | 📧 ${email}\n`;
      missingFiles.push({
        name: docx,
        path: path.join(resolvedDocxDir, docx),
        email: email 
      });
    }
  }

  report += `\n📊 Tổng: ${docxFiles.length} file | ✅ ${foundCount} có MP3 | ❌ ${missingFiles.length} chưa có\n`;
  
  // Ghi đè lại file report với thông tin đầy đủ và đúng vị trí
  fs.writeFileSync(reportPath, report, "utf8");
  
  console.log(report);
  return missingFiles;
}