// # đọc csv, docx, log, đọc thư mục
import fs from "fs";
import path from "path";
import { parse } from "csv-parse/sync";
import mammoth from "mammoth";

export function toNonAccentVietnamese(str) {
  return str.normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "") // xóa dấu
            .replace(/đ/g, "d")
            .replace(/Đ/g, "D");
}

export function loadAccounts(csvPath) {
  const csvContent = fs.readFileSync(csvPath);
  return parse(csvContent, { columns: true, skip_empty_lines: true });
}

export function getSortedDocxFiles(dir) {
  return fs.readdirSync(dir)
    .filter(f => f.endsWith(".docx"))
    .sort((a, b) => a.localeCompare(b))
    .map(f => path.join(dir, f));
}

export async function extractDocxText(filePath) {
  const result = await mammoth.extractRawText({ path: filePath });
  return result.value.trim();
}

export function logResult(fileName, email, success, error = "") {
  const status = success ? "✅ Thành công" : `❌ Thất bại (${error})`;
  fs.appendFileSync("report.txt", `${fileName} | ${email} | ${status}\n`, "utf-8");
}
