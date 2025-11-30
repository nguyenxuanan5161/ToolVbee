import fs from "fs";
import { parse } from "csv-parse/sync";

const ACCOUNTS_FILE = "listacc.csv";
const USED_FILE = "used_accounts.json";

function getAllAccounts() {
    if (!fs.existsSync(ACCOUNTS_FILE)) return [];
    const content = fs.readFileSync(ACCOUNTS_FILE, "utf-8");
    return parse(content, { columns: true, skip_empty_lines: true });
}

function getUsedEmails() {
    if (!fs.existsSync(USED_FILE)) {
        fs.writeFileSync(USED_FILE, JSON.stringify([]), "utf-8");
        return [];
    }
    return JSON.parse(fs.readFileSync(USED_FILE, "utf-8"));
}

// Lấy danh sách tài khoản chưa dùng
export function getAvailableAccounts(limit = 0) {
    const all = getAllAccounts();
    const used = getUsedEmails();
    const available = all.filter(acc => !used.includes(acc.email));
    
    if (limit === 0) return { total: all.length, used: used.length, available: available.length };
    return available.slice(0, limit);
}

// Đánh dấu tài khoản đã dùng
export function markAccountAsUsed(email) {
    const used = getUsedEmails();
    if (!used.includes(email)) {
        used.push(email);
        fs.writeFileSync(USED_FILE, JSON.stringify(used, null, 2), "utf-8");
    }
}