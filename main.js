import fs from "fs";
import path from "path";
import { createDriver } from "./src/vbee/driver.js";
import { runWithAccount } from "./src/vbee/vbeeActions.js";
import { loadAccounts, getSortedDocxFiles, extractDocxText, logResult } from "./src/utils/fileHelper.js";
import { checkMp3Status } from "./src/checkMp3Status.js";
import { processFile } from "./src/utils/processFile.js";

(async function main() {
  const accounts = loadAccounts("accounts.csv");
  const files = getSortedDocxFiles("result");
  fs.writeFileSync("report.txt", "📄 Báo cáo kết quả\n\n", "utf-8");

  const len = Math.min(accounts.length, files.length);

  
  for (let i = 0; i < len; i++) {
    const acc = accounts[i];
    const filePath = files[i];
    let text = "";
    
    try {
      text = await extractDocxText(filePath);
    } catch {
      logResult(path.basename(filePath), acc.email, false, "Không đọc được file Word");
      continue;
    }
    
    const driver = await createDriver();
    await runWithAccount(driver, acc, text, filePath, logResult, path);
  }

  console.log("📋 Đã ghi xong báo cáo vào report.txt");
  console.log("🚀 Kiểm tra file thiếu MP3...");

  const missing = await checkMp3Status("result", "output");
  if (missing.length === 0) return console.log("🎉 Tất cả file đã có MP3!");

  console.log(`⚠️ Có ${missing.length} file chưa có MP3. Đang xử lý lại...`);
  for (const f of missing) {
    // tìm tài khoản tương ứng theo email
    const acc = accounts.find(a => a.email === f.email);
    if (!acc) {
      console.log(`⚠️ Không tìm thấy tài khoản cho ${f.email}`);
      continue;
    }

    const driver = await createDriver();
    await driver.manage().window().maximize();
    await processFile(driver, f.path, acc);
  }

})();
