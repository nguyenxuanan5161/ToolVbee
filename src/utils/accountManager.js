import fs from "fs";
import { parse } from "csv-parse/sync";

const ACCOUNTS_FILE = "listacc.csv";
const USED_FILE = "used_accounts.json";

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
    const available = all.filter(acc => {
        // Lấy email và xóa khoảng trắng
        const email = cleanString(acc.email);
        
        // Nếu dòng này không có email -> Bỏ qua (coi như đã dùng để không lấy vào)
        if (!email) return false;

        // Chỉ lấy những email KHÔNG nằm trong danh sách used
        return !used.includes(email);
    });
    
    console.log(`📊 Stats: Tổng ${all.length} | Đã dùng ${used.length} | Khả dụng ${available.length}`);

    if (limit === 0) return { total: all.length, used: used.length, available: available.length };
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

// Hàm xóa danh sách đã dùng (API gọi)
export function clearUsedAccounts() {
    fs.writeFileSync(USED_FILE, JSON.stringify([]), "utf-8");
    console.log("♻️ Đã reset danh sách tài khoản đã dùng.");
}