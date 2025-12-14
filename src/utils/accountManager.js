import fs from "fs";
import { parse } from "csv-parse/sync";

const ACCOUNTS_FILE = "listacc.csv";
const USED_FILE = "used_accounts.json";
const ACCOUNTS_JSON_PATH = "accounts.json";

// Hàm làm sạch chuỗi (xóa khoảng trắng thừa)
function cleanString(str) {
    return str ? str.toString().trim() : "";
}

export function getAllAccounts() {
    if (!fs.existsSync(ACCOUNTS_FILE)) return [];
    
    let content = fs.readFileSync(ACCOUNTS_FILE, "utf-8");
    
    // 🛠️ FIX 1: Xóa ký tự BOM (Byte Order Mark) ở đầu file nếu có
    // (Đây là nguyên nhân chính khiến code không đọc được cột 'email')
    content = content.replace(/^\uFEFF/, '');

    // 🛠️ FIX 2: Thêm option trim: true để tự động xóa khoảng trắng
    return parse(content, { 
        columns: true, 
        skip_empty_lines: true,
        trim: true 
    });
}

function getUsedEmails() {
    if (!fs.existsSync(USED_FILE)) {
        fs.writeFileSync(USED_FILE, JSON.stringify([]), "utf-8");
        return [];
    }
    try {
        const raw = fs.readFileSync(USED_FILE, "utf-8");
        const usedList = JSON.parse(raw);
        // Đảm bảo list trả về luôn sạch sẽ
        return usedList.map(e => cleanString(e));
    } catch {
        return [];
    }
}

export function getAvailableAccounts(limit = 0) {
    const all = getAllAccounts();
    const used = getUsedEmails(); // List này đã được trim sạch ở hàm trên
    
    // 🛠️ FIX 3: Logic lọc chặt chẽ hơn
    const available = all.filter(acc => !used.includes(cleanString(acc.email)));

    console.log(`📊 Stats: Tổng ${all.length} | Đã dùng ${used.length} | Khả dụng ${available.length}`);

    if (limit === 0) return { 
        total: all.length, 
        used: used.length, 
        available: available.length,
        details: all,       // Trả về full danh sách cho UI
        usedList: used      // Trả về list đã dùng
    };
    return available.slice(0, limit);
}

export function markAccountAsUsed(email) {
    if (!email) return;
    
    const cleanEmail = cleanString(email);
    const used = getUsedEmails();
    
    // Chỉ thêm nếu chưa có (so sánh chính xác tuyệt đối)
    if (!used.includes(cleanEmail)) {
        used.push(cleanEmail);
        fs.writeFileSync(USED_FILE, JSON.stringify(used, null, 2), "utf-8");
        console.log(`🚫 Đã đánh dấu tài khoản đã dùng: ${cleanEmail}`);
    }
}

export function clearUsedAccounts() {
    // 1. Đọc danh sách hiện tại trước khi xóa
    const currentUsed = getUsedEmails();
    
    if (currentUsed.length > 0) {
        // 2. Lưu vào file lịch sử backup (account_reset_history.json)
        const HISTORY_FILE = "account_reset_history.json";
        let history = [];
        if (fs.existsSync(HISTORY_FILE)) {
            try { history = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf-8")); } catch {}
        }

        history.unshift({
            time: new Date().toLocaleString("vi-VN"),
            count: currentUsed.length,
            accounts: currentUsed
        });

        // Giữ lại 50 lần reset gần nhất
        if (history.length > 50) history = history.slice(0, 50);
        fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2), "utf-8");
        console.log(`💾 Đã backup ${currentUsed.length} acc vào lịch sử.`);
    }

    // 3. Xóa danh sách used
    fs.writeFileSync(USED_FILE, JSON.stringify([]), "utf-8");
    console.log("♻️ Đã reset danh sách tài khoản đã dùng.");
}

// [Thêm hàm mới ngay bên dưới để lấy lịch sử backup]
export function getResetHistory() {
    const HISTORY_FILE = "account_reset_history.json";
    if (!fs.existsSync(HISTORY_FILE)) return [];
    try { return JSON.parse(fs.readFileSync(HISTORY_FILE, "utf-8")); } catch { return []; }
}

/**
 * Hàm lưu hoặc cập nhật thông tin tài khoản (Token) vào file JSON
 * (Code được mang sang từ Tool 2)
 */
export function saveAccountToken(email, password, token) {
    let accounts = [];
    
    // 1. Đọc file cũ nếu có
    if (fs.existsSync(ACCOUNTS_JSON_PATH)) {
        try {
            const raw = fs.readFileSync(ACCOUNTS_JSON_PATH, 'utf-8');
            accounts = JSON.parse(raw);
        } catch (e) {
            accounts = [];
        }
    }

    // 2. Tìm xem email này đã có chưa
    const index = accounts.findIndex(acc => acc.email === email);
    const now = new Date().toISOString();

    if (index !== -1) {
        // [CẬP NHẬT] Nếu đã có -> Update token mới
        accounts[index].token = token;
        accounts[index].password = password;
        accounts[index].last_updated = now;
        console.log(`   💾 [SYSTEM] Đã cập nhật Token vào accounts.json cho: ${email}`);
    } else {
        // [THÊM MỚI] Nếu chưa có -> Thêm vào list
        accounts.push({
            email: email,
            password: password,
            token: token,
            last_updated: now
        });
        console.log(`   💾 [SYSTEM] Đã thêm mới tài khoản vào JSON: ${email}`);
    }

    // 3. Ghi lại vào file
    fs.writeFileSync(ACCOUNTS_JSON_PATH, JSON.stringify(accounts, null, 4), 'utf-8');
}