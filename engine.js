import fs from "fs";
import path from "path";
import { createDriver } from "./src/vbee/driver.js";
import { runWithAccount } from "./src/vbee/vbeeActions.js";
import { getSortedDocxFiles, extractDocxText, logResult } from "./src/utils/fileHelper.js";
import { checkMp3Status } from "./src/checkMp3Status.js";
import { markAccountAsUsed } from "./src/utils/accountManager.js"; // ✅ Import mới

function logToWeb(socket, message) {
  console.log(message);
  if (socket) socket.emit("log_message", message);
}

function wrapLogResult(socket, fileName, email, success, error) {
  logResult(fileName, email, success, error);
  const status = success ? "✅ Thành công" : `❌ Thất bại (${error || ''})`;
  if (socket) socket.emit("log_message", `KETQUA: ${fileName} | ${email} | ${status}`);
}

// ✅ Sửa hàm nhận tham số accounts (thay vì tự đọc file)
export async function startAutomation(socket, selectedAccounts) {
  try {
    logToWeb(socket, "🚀 Bắt đầu tiến trình...");
    
    const files = getSortedDocxFiles("result");
    fs.writeFileSync("report.txt", "📄 Báo cáo kết quả\n\n", "utf-8");

    if (selectedAccounts.length < files.length) {
       logToWeb(socket, `⚠️ Cảnh báo: Thiếu tài khoản (Có ${selectedAccounts.length} acc / ${files.length} file).`);
    }

    const len = Math.min(selectedAccounts.length, files.length);

    for (let i = 0; i < len; i++) {
      const acc = selectedAccounts[i];
      const filePath = files[i];
      let text = "";

      try {
        text = await extractDocxText(filePath);
      } catch {
        wrapLogResult(socket, path.basename(filePath), acc.email, false, "Không đọc được file Word");
        continue;
      }

      logToWeb(socket, `⏳ Đang xử lý: ${path.basename(filePath)} với ${acc.email}`);
      const driver = await createDriver();
      
      await runWithAccount(driver, acc, text, filePath, (f, e, s, err) => {
          wrapLogResult(socket, f, e, s, err);
          if (s) {
              markAccountAsUsed(e); // ✅ Lưu trạng thái đã dùng
          }
      }, path);
    }

    logToWeb(socket, "📋 Đã hoàn tất lượt chạy.");
    const missing = await checkMp3Status("result", "output");
    if (missing.length === 0) logToWeb(socket, "🎉 Tất cả file đã có MP3!");
    
    logToWeb(socket, "🏁 HOÀN THÀNH TOÀN BỘ!");
    socket.emit("process_finished");

  } catch (error) {
    logToWeb(socket, `❌ LỖI NGHIÊM TRỌNG: ${error.message}`);
    socket.emit("process_finished");
  }
}