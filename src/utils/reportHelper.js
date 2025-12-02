import fs from "fs";
import path from "path";

const GLOBAL_LOG_FILE = "global_history.json";

// --- XỬ LÝ REPORT_CHECK.TXT ---

// 1. Khởi tạo report ngay khi bắt đầu chạy (lưu email ngay lập tức)
export function initReportFile(projectPath, tasks) {
    const reportPath = path.join(projectPath, "report_check.txt");
    let content = "📋 Báo cáo kiểm tra file MP3\n====================================\n\n";
    
    tasks.forEach(task => {
        // Mặc định ghi trạng thái Pending
        content += `${task.fileName}  →  ⏳ Đang chờ xử lý | 📧 ${task.account.email}\n`;
    });

    content += `\n📊 Tổng: ${tasks.length} file | (Đang khởi tạo...)\n`;
    fs.writeFileSync(reportPath, content, "utf8");
}

// 2. Cập nhật trạng thái từng dòng (dùng Regex replace)
export function updateReportLine(projectPath, fileName, email, status, mp3Name = "") {
    const reportPath = path.join(projectPath, "report_check.txt");
    if (!fs.existsSync(reportPath)) return;

    let content = fs.readFileSync(reportPath, "utf-8");
    
    // Tìm dòng chứa fileName
    // Regex tìm: TênFile ... | 📧 EmailCũ
    const regex = new RegExp(`${fileName.replace(/\./g, '\\.')}.*?\\| 📧.*`, "g");
    
    let icon = "⏳";
    let statusText = "Đang chạy...";
    
    if (status === 'success') {
        icon = "✅";
        statusText = `Có MP3 (${mp3Name})`;
    } else if (status === 'error') {
        icon = "❌";
        statusText = "Chưa có MP3";
    }

    const newLine = `${fileName}  →  ${icon} ${statusText} | 📧 ${email}`;
    
    if (content.match(regex)) {
        content = content.replace(regex, newLine);
    } else {
        // Trường hợp chưa có thì append (hiếm)
        content += `\n${newLine}`;
    }

    fs.writeFileSync(reportPath, content, "utf8");
}

// --- XỬ LÝ GLOBAL SERVER LOG ---

export function addToGlobalLog(projectName, fileName, email, status, message) {
    let logs = [];
    if (fs.existsSync(GLOBAL_LOG_FILE)) {
        try {
            logs = JSON.parse(fs.readFileSync(GLOBAL_LOG_FILE, "utf-8"));
        } catch {}
    }

    const newLog = {
        time: new Date().toLocaleString("vi-VN"),
        project: path.basename(projectName),
        file: fileName,
        email: email,
        status: status, // 'success' | 'error'
        message: message
    };

    logs.unshift(newLog); // Thêm vào đầu

    // Giới hạn log (tùy chọn, ví dụ giữ 2000 dòng mới nhất)
    if (logs.length > 2000) logs = logs.slice(0, 2000);

    fs.writeFileSync(GLOBAL_LOG_FILE, JSON.stringify(logs, null, 2), "utf-8");
}

export function getGlobalLogs() {
    if (!fs.existsSync(GLOBAL_LOG_FILE)) return [];
    try {
        return JSON.parse(fs.readFileSync(GLOBAL_LOG_FILE, "utf-8"));
    } catch { return []; }
}