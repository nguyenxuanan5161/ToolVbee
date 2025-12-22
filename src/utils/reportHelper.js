// [File: src/utils/reportHelper.js]
import fs from "fs";
import path from "path";

const GLOBAL_LOG_FILE = "global_history.json";

// --- XỬ LÝ REPORT_CHECK.TXT ---

// 1. Khởi tạo report ngay khi bắt đầu chạy (lưu email ngay lập tức)
export function initReportFile(projectPath, tasks) {
    const reportPath = path.join(projectPath, "report_check.txt");
    let content = "";
    
    // Nếu file đã tồn tại, đọc nội dung cũ
    if (fs.existsSync(reportPath)) {
        content = fs.readFileSync(reportPath, "utf-8");
    } else {
        content = "📋 Báo cáo kiểm tra file MP3\n====================================\n\n";
    }

    tasks.forEach(task => {
        // Kiểm tra xem file này đã có trong report chưa
        // Regex tìm dòng bắt đầu bằng tên file
        const safeName = task.fileName.replace(/\./g, '\\.');
        const regex = new RegExp(`^${safeName}\\s+→`, "m");
        
        if (!content.match(regex)) {
            // Nếu chưa có thì thêm mới vào cuối file
            content += `${task.fileName}  →  ⏳ Đang chờ xử lý | 📧 ${task.account.email}\n`;
        } else {
            // Nếu đã có (trường hợp chạy lại), cập nhật lại trạng thái thành đang chờ và email mới (nếu có thay đổi)
            // Tuy nhiên, để giữ lịch sử, ta có thể chỉ update dòng đó
            // Ở đây tôi chọn cách update dòng cũ để người dùng biết nó đang chạy lại
            const regexLine = new RegExp(`(${safeName}.*?\\| 📧).*`, "g");
            content = content.replace(regexLine, `$1 ${task.account.email} (Retry)`);
        }
    });

    // Cập nhật lại thống kê tổng (nếu cần, hoặc chỉ ghi log)
    if (!content.includes("📊 Tổng:")) {
         content += `\n📊 Tổng: ${tasks.length} file (Initial logs)\n`;
    }

    fs.writeFileSync(reportPath, content, "utf8");
}

// 2. Cập nhật trạng thái từng dòng (dùng Regex replace)
export function updateReportLine(projectPath, fileName, email, status, mp3Name = "") {
    const reportPath = path.join(projectPath, "report_check.txt");
    if (!fs.existsSync(reportPath)) return;

    let content = fs.readFileSync(reportPath, "utf-8");
    const lines = content.split("\n");
    let updated = false;

    const newLines = lines.map(line => {
        // Tìm đúng dòng bắt đầu bằng fileName
        if (line.trim().startsWith(fileName) && line.includes("→")) {
            let icon = "⏳";
            let statusText = "Đang chạy...";
            if (status === 'success') {
                icon = "✅";
                statusText = `Có MP3 (${mp3Name})`;
            } else if (status === 'error') {
                icon = "❌";
                statusText = "Chưa có MP3";
            }

            // Giữ lại thông tin Total nếu đã có (Quan trọng!)
            let totalPartStr = "";
            const totalMatch = line.match(/\|\s*Total:\s*\d+/);
            if (totalMatch) {
                totalPartStr = " " + totalMatch[0] + " "; // Giữ nguyên cục "| Total: X"
            }
            // Format chuẩn: Tên -> Icon Status | Total? | Email
            // Nếu email truyền vào rỗng thì cố lấy email cũ từ dòng đó
            let currentEmail = email;
            if (!currentEmail) {
                const mailMatch = line.match(/📧\s*([a-zA-Z0-9@._-]+)/);
                if (mailMatch) currentEmail = mailMatch[1];
            }
            updated = true;
            return `${fileName}  →  ${icon} ${statusText}${totalPartStr}| 📧 ${currentEmail}`;
        }
        return line;
    });

    if (updated) {
        fs.writeFileSync(reportPath, newLines.join("\n"), "utf8");
    }
}

// ✅ FIX LỖI "KHÔNG RÕ TỔNG": Cập nhật tổng số phần (Dùng vòng lặp an toàn)
export function saveTotalPartsToReport(projectPath, fileName, totalParts) {
    const reportPath = path.join(projectPath, "report_check.txt");
    if (!fs.existsSync(reportPath)) return;

    let content = fs.readFileSync(reportPath, "utf-8");
    const lines = content.split("\n");
    let updated = false;

    const newLines = lines.map(line => {
        // Kiểm tra dòng bắt đầu bằng fileName
        if (line.trim().startsWith(fileName) && line.includes("→")) {
            // CASE 1: Đã có Total -> Update số
            if (line.includes("| Total:")) {
                updated = true;
                return line.replace(/\|\s*Total:\s*\d+/, `| Total: ${totalParts}`);
            } 
            // CASE 2: Chưa có Total -> Chèn vào
            else {
                updated = true;
                const parts = line.split("|");
                // parts[0]: "File.docx -> Status"
                // parts[1]: " 📧 email@..."
                
                if (parts.length >= 2) {
                    // Chèn vào giữa Status và Email
                    // Kết quả: "File... -> Status | Total: 5 | 📧 Email"
                    return `${parts[0].trim()} | Total: ${totalParts} | ${parts.slice(1).join("|").trim()}`;
                } else {
                    // Chèn vào cuối nếu định dạng lạ
                    return `${line.trim()} | Total: ${totalParts}`;
                }
            }
        }
        return line;
    });

    if (updated) {
        fs.writeFileSync(reportPath, newLines.join("\n"), "utf8");
    }
}

// --- XỬ LÝ GLOBAL SERVER LOG ---

export function addToGlobalLog(projectName, fileName, email, status, message) {
    let data = {}; // Cấu trúc mới: { "Tên_Project": [Array logs], ... }
    
    if (fs.existsSync(GLOBAL_LOG_FILE)) {
        try {
            const raw = fs.readFileSync(GLOBAL_LOG_FILE, "utf-8");
            // Kiểm tra nếu file cũ là Array (dạng cũ) thì reset thành Object
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) data = parsed;
        } catch {}
    }

    const safeProjName = path.basename(projectName); // Lấy tên folder
    if (!data[safeProjName]) data[safeProjName] = [];

    const newLog = {
        time: new Date().toLocaleString("vi-VN"),
        file: fileName,
        email: email,
        status: status,
        message: message
    };

    data[safeProjName].unshift(newLog); // Thêm vào đầu mảng của project đó

    // (Tùy chọn) Giới hạn mỗi project 500 dòng log
    if (data[safeProjName].length > 500) data[safeProjName] = data[safeProjName].slice(0, 500);

    fs.writeFileSync(GLOBAL_LOG_FILE, JSON.stringify(data, null, 2), "utf-8");
}

export function getGlobalLogs() {
    if (!fs.existsSync(GLOBAL_LOG_FILE)) return {}; // Trả về Object rỗng
    try {
        const data = JSON.parse(fs.readFileSync(GLOBAL_LOG_FILE, "utf-8"));
        return Array.isArray(data) ? {} : data; // Nếu là data cũ (Array) thì trả về rỗng để tránh lỗi UI
    } catch { return {}; }
}