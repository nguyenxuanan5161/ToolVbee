import fs from "fs";
import { parse } from "csv-parse/sync";

const ACCOUNTS_FILE = "listacc.csv";
const USED_FILE = "used_accounts.json";

// Hàm làm sạch chuỗi (xóa khoảng trắng thừa)
function cleanString(str) {
    return str ? str.toString().trim() : "";
}

function escapeCsvField(value) {
    const str = cleanString(value);
    if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function saveAllAccounts(accounts) {
    const lines = ["email,password,app_password"];
    for (const acc of accounts) {
        const email = escapeCsvField(acc.email);
        const password = escapeCsvField(acc.password);
        const appPassword = escapeCsvField(acc.app_password || "");
        if (appPassword) {
            lines.push(`${email},${password},${appPassword}`);
        } else {
            lines.push(`${email},${password}`);
        }
    }
    fs.writeFileSync(ACCOUNTS_FILE, lines.join("\n") + "\n", "utf-8");
}

function saveUsedEmails(usedList) {
    const unique = [...new Set(usedList.map(e => cleanString(e)).filter(Boolean))];
    fs.writeFileSync(USED_FILE, JSON.stringify(unique, null, 2), "utf-8");
}

export function getAllAccounts() {
    if (!fs.existsSync(ACCOUNTS_FILE)) return [];
    
    let content = fs.readFileSync(ACCOUNTS_FILE, "utf-8");
    
    // 🛠️ FIX 1: Xóa ký tự BOM (Byte Order Mark) ở đầu file nếu có
    // (Đây là nguyên nhân chính khiến code không đọc được cột 'email')
    content = content.replace(/^\uFEFF/, '');

    // 🛠️ FIX 2: Thêm option trim: true & relax_column_count để hỗ trợ cột tùy chọn app_password
    const records = parse(content, { 
        columns: true, 
        skip_empty_lines: true,
        trim: true,
        relax_column_count: true
    });

    return records
        .map(r => ({
            email: cleanString(r.email),
            password: cleanString(r.password),
            app_password: cleanString(r.app_password)
        }))
        .filter(r => r.email);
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
            try { history = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf-8"));
            } catch {}
        }

        // [SỬA ĐOẠN NÀY] Dùng toISOString() để chuẩn hóa dữ liệu, tránh lỗi NaN
        history.unshift({
            time: new Date().toISOString(), // <--- SỬA THÀNH DÒNG NÀY (Chuẩn ISO: 2025-12-27T...)
            displayTime: new Date().toLocaleString("vi-VN"), // (Optional) Thêm dòng này nếu muốn hiện đẹp ở UI sau này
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

// Thêm hàm lấy thời gian VN chuẩn
function getVNDateString() {
    return new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" });
}

// [SỬA HÀM NÀY] Hàm lấy ngày (DD/MM/YYYY) từ chuỗi thời gian
function getDatePart(dateStr) {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    // Nếu ngày lỗi (NaN) thì trả về null để không crash
    if (isNaN(d.getTime())) return null; 
    return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

// [MỚI] Hàm kiểm tra startup: Nếu qua ngày mới thì reset
export function checkAndResetOnStartup() {
    const USED_FILE = "used_accounts.json";
    const HISTORY_FILE = "account_reset_history.json";
    
    // 1. Nếu không có acc nào đã dùng thì thôi, khỏi check
    if (!fs.existsSync(USED_FILE)) return false;
    const used = JSON.parse(fs.readFileSync(USED_FILE, "utf-8") || "[]");
    if (used.length === 0) return false;

    // 2. Lấy thời gian hiện tại
    const nowStr = getVNDateString();
    const todayDate = getDatePart(nowStr);

    // 3. Lấy thời gian reset lần cuối từ history
    let lastResetDate = "";
    if (fs.existsSync(HISTORY_FILE)) {
        try {
            const history = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf-8"));
            if (history.length > 0) {
                // History lưu dạng object { time: "...", ... } [cite: 469]
                lastResetDate = getDatePart(history[0].time); // Lấy phần tử mới nhất (index 0)
            }
        } catch {}
    }

    // 4. SO SÁNH: Nếu ngày hôm nay KHÁC ngày reset cuối cùng
    // Tức là từ lần reset cuối đến giờ đã bước sang ngày mới
    if (todayDate !== lastResetDate) {
        console.log(`📅 Phát hiện ngày mới (${todayDate}) khác lần reset cuối (${lastResetDate}).`);
        console.log("♻️ Đang thực hiện Reset bù cho lúc 00:00...");
        clearUsedAccounts(); // Gọi hàm reset có sẵn [cite: 466]
        return true; // Trả về true để báo là ĐÃ reset
    }

    return false;
}

// ============================================================
// QUẢN LÝ TÀI KHOẢN VBEE (CRUD + PHÂN TRANG + XÓA NHIỀU)
// ============================================================

export function getAccountsPaginated({ page = 1, limit = 20, search = "", status = "all" } = {}) {
    const all = getAllAccounts();
    const used = getUsedEmails();
    const usedSet = new Set(used.map(e => e.toLowerCase()));

    const enriched = all.map((acc, index) => ({
        index: index + 1,
        email: acc.email,
        password: acc.password,
        app_password: acc.app_password || "",
        isUsed: usedSet.has(acc.email.toLowerCase())
    }));

    const keyword = cleanString(search).toLowerCase();
    let filtered = enriched;

    if (keyword) {
        filtered = filtered.filter(acc => acc.email.toLowerCase().includes(keyword));
    }

    if (status === "available") {
        filtered = filtered.filter(acc => !acc.isUsed);
    } else if (status === "used") {
        filtered = filtered.filter(acc => acc.isUsed);
    }

    const safeLimit = Math.max(1, Math.min(200, parseInt(limit, 10) || 20));
    const totalPages = Math.max(1, Math.ceil(filtered.length / safeLimit));
    const safePage = Math.max(1, Math.min(totalPages, parseInt(page, 10) || 1));
    const startIdx = (safePage - 1) * safeLimit;
    const items = filtered.slice(startIdx, startIdx + safeLimit);

    const usedCount = enriched.filter(a => a.isUsed).length;

    return {
        items,
        page: safePage,
        limit: safeLimit,
        totalPages,
        filteredTotal: filtered.length,
        stats: {
            total: all.length,
            used: usedCount,
            available: all.length - usedCount
        }
    };
}

export function addAccount({ email, password, app_password = "" }) {
    const cleanEmail = cleanString(email);
    const cleanPassword = cleanString(password);
    const cleanAppPassword = cleanString(app_password);

    if (!cleanEmail) throw new Error("Email không được để trống.");
    if (!cleanPassword) throw new Error("Mật khẩu không được để trống.");

    const all = getAllAccounts();
    const exists = all.some(acc => acc.email.toLowerCase() === cleanEmail.toLowerCase());
    if (exists) throw new Error(`Tài khoản "${cleanEmail}" đã tồn tại trong danh sách.`);

    all.push({
        email: cleanEmail,
        password: cleanPassword,
        app_password: cleanAppPassword
    });

    saveAllAccounts(all);
    return { email: cleanEmail, password: cleanPassword, app_password: cleanAppPassword };
}

export function addAccountsBulk(accountsList = []) {
    if (!Array.isArray(accountsList) || accountsList.length === 0) {
        throw new Error("Danh sách tài khoản trống.");
    }

    const all = getAllAccounts();
    const existingSet = new Set(all.map(acc => acc.email.toLowerCase()));

    let addedCount = 0;
    let skippedCount = 0;
    const skippedReasons = [];

    for (const item of accountsList) {
        const cleanEmail = cleanString(item?.email);
        const cleanPassword = cleanString(item?.password);
        const cleanAppPassword = cleanString(item?.app_password);

        if (!cleanEmail || !cleanPassword) {
            skippedCount++;
            continue;
        }

        const key = cleanEmail.toLowerCase();
        if (existingSet.has(key)) {
            skippedCount++;
            skippedReasons.push(cleanEmail);
            continue;
        }

        existingSet.add(key);
        all.push({
            email: cleanEmail,
            password: cleanPassword,
            app_password: cleanAppPassword
        });
        addedCount++;
    }

    if (addedCount > 0) {
        saveAllAccounts(all);
    }

    return {
        addedCount,
        skippedCount,
        duplicateEmails: skippedReasons
    };
}

export function updateAccount(originalEmail, { email, password, app_password = "" }) {
    const origKey = cleanString(originalEmail).toLowerCase();
    const cleanEmail = cleanString(email);
    const cleanPassword = cleanString(password);
    const cleanAppPassword = cleanString(app_password);

    if (!origKey) throw new Error("Thiếu email gốc cần cập nhật.");
    if (!cleanEmail) throw new Error("Email mới không được để trống.");
    if (!cleanPassword) throw new Error("Mật khẩu không được để trống.");

    const all = getAllAccounts();
    const idx = all.findIndex(acc => acc.email.toLowerCase() === origKey);
    if (idx === -1) throw new Error(`Không tìm thấy tài khoản "${originalEmail}".`);

    // Kiểm tra trùng nếu đổi email
    if (cleanEmail.toLowerCase() !== origKey) {
        const dup = all.some((acc, i) => i !== idx && acc.email.toLowerCase() === cleanEmail.toLowerCase());
        if (dup) throw new Error(`Email "${cleanEmail}" đã tồn tại.`);
    }

    all[idx] = {
        email: cleanEmail,
        password: cleanPassword,
        app_password: cleanAppPassword
    };

    saveAllAccounts(all);

    // Đồng bộ used_accounts.json nếu email bị đổi
    if (cleanEmail.toLowerCase() !== origKey) {
        const used = getUsedEmails();
        let changed = false;
        const nextUsed = used.map(u => {
            if (u.toLowerCase() === origKey) {
                changed = true;
                return cleanEmail;
            }
            return u;
        });
        if (changed) saveUsedEmails(nextUsed);
    }

    return all[idx];
}

export function deleteAccounts(emails = []) {
    if (!Array.isArray(emails) || emails.length === 0) {
        throw new Error("Chưa chọn tài khoản nào để xóa.");
    }

    const deleteSet = new Set(emails.map(e => cleanString(e).toLowerCase()).filter(Boolean));
    if (deleteSet.size === 0) {
        throw new Error("Danh sách email cần xóa không hợp lệ.");
    }

    const all = getAllAccounts();
    const remaining = all.filter(acc => !deleteSet.has(acc.email.toLowerCase()));
    const deletedCount = all.length - remaining.length;

    if (deletedCount > 0) {
        saveAllAccounts(remaining);

        // Xóa khỏi used_accounts.json nếu có
        const used = getUsedEmails();
        const remainingUsed = used.filter(u => !deleteSet.has(u.toLowerCase()));
        if (remainingUsed.length !== used.length) {
            saveUsedEmails(remainingUsed);
        }
    }

    return { deletedCount, remainingTotal: remaining.length };
}