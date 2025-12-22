import fs from "fs";
import path from "path";

export async function checkMp3Status(docxDir, mp3Dir, accountsList = []) {
  const resolvedDocxDir = path.isAbsolute(docxDir) ? docxDir : path.resolve(docxDir);
  const resolvedMp3Dir = path.isAbsolute(mp3Dir) ? mp3Dir : path.resolve(mp3Dir);

  if (!fs.existsSync(resolvedDocxDir)) return [];

  const docxFiles = fs.readdirSync(resolvedDocxDir).filter(f => f.endsWith(".docx"));
  const mp3Files = fs.readdirSync(resolvedMp3Dir).filter(f => f.endsWith(".mp3"));

  const reportPath = path.join(resolvedDocxDir, "report_check.txt");
  
  // Map lưu thông tin từ Report cũ: { "ten_file.docx": { email: "...", total: 4 } }
  let reportInfoMap = {};

  if (fs.existsSync(reportPath)) {
    const content = fs.readFileSync(reportPath, "utf-8");
    const lines = content.split("\n");
    lines.forEach(line => {
        const fileMatch = line.match(/^(.+?\.docx)/);
        if (fileMatch) {
            const fName = fileMatch[1].trim();
            const emailMatch = line.match(/📧\s*([a-zA-Z0-9@._-]+)/);
            // ✅ [FIX] Regex bắt Total mạnh mẽ hơn (không phân biệt hoa thường, khoảng cách)
            const totalMatch = line.match(/Total:\s*(\d+)/i);

            reportInfoMap[fName] = {
                email: emailMatch ? emailMatch[1].trim() : "Unknown",
                total: totalMatch ? parseInt(totalMatch[1]) : 0 // Nếu không có thì = 0 (Check lỏng)
            };
        }
    });
  }

  const getIndex = (filename) => {
    const match = filename.match(/^(\d{2})/);
    return match ? match[1] : null;
  };

  let foundCount = 0;
  let report = "📋 Báo cáo kiểm tra file MP3 (Strict Mode)\n====================================\n\n";
  const missingFiles = [];

  for (let i = 0; i < docxFiles.length; i++) {
    const docx = docxFiles[i];
    const indexStr = getIndex(docx);
    
    // 1. Tìm các file MP3 thực tế trên ổ cứng
    const relatedMp3s = mp3Files.filter(mp3 => 
        mp3.startsWith(indexStr + "_") || mp3.startsWith(indexStr + " ")
    );

    // 2. Lấy thông tin kỳ vọng (Expected)
    let email = "Unknown";
    let expectedTotal = 0;

    if (reportInfoMap[docx]) {
        email = reportInfoMap[docx].email;
        expectedTotal = reportInfoMap[docx].total;
    } else if (accountsList[i]) {
        email = accountsList[i].email;
    }

    // 3. SO SÁNH (Logic quan trọng nhất)
    const actualCount = relatedMp3s.length;
    let statusLine = "";
    let isSuccess = false;

    if (expectedTotal > 0) {
        // ✅ CHẾ ĐỘ CHẶT CHẼ (Biết chính xác cần bao nhiêu file)
        if (actualCount >= expectedTotal) {
            statusLine = `✅ Đủ bộ ${actualCount}/${expectedTotal} phần`;
            isSuccess = true;
        } else if (actualCount > 0) {
            statusLine = `❌ THIẾU FILE: Mới có ${actualCount}/${expectedTotal} phần`;
            isSuccess = false;
        } else {
            statusLine = `❌ Chưa có file nào (0/${expectedTotal})`;
            isSuccess = false;
        }
    } else {
        // ⚠️ CHẾ ĐỘ LỎNG (Cho các file cũ chưa có thông tin Total)
        if (actualCount > 0) {
            statusLine = `✅ Tìm thấy ${actualCount} phần (Không rõ tổng)`;
            isSuccess = true; // Tạm chấp nhận
        } else {
            statusLine = `❌ Chưa có MP3`;
            isSuccess = false;
        }
    }

    // 4. Ghi Report & Push list thiếu
    // Lưu lại cả Total vào report mới để lần sau check tiếp
    const totalStr = expectedTotal > 0 ? `| Total: ${expectedTotal} ` : "";
    report += `${docx}  →  ${statusLine} ${totalStr}| 📧 ${email}\n`;

    if (isSuccess) {
        foundCount++;
    } else {
        missingFiles.push({
            name: docx,
            path: path.join(resolvedDocxDir, docx),
            email: email,
            status: 'missing_parts'
        });
    }
  }

  report += `\n📊 Tổng: ${docxFiles.length} file | ✅ ${foundCount} Đủ bộ | ❌ ${missingFiles.length} Lỗi/Thiếu\n`;
  fs.writeFileSync(reportPath, report, "utf8");
  
  console.log(report);
  return missingFiles;
}