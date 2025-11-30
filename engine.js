import fs from "fs";
import path from "path";
import { createDriver } from "./src/vbee/driver.js";
import { runWithAccount } from "./src/vbee/vbeeActions.js";
import { loadAccounts, getSortedDocxFiles, extractDocxText, logResult } from "./src/utils/fileHelper.js";
import { checkMp3Status } from "./src/checkMp3Status.js";
import { processFile } from "./src/utils/processFile.js";

// Hàm helper để gửi log về web
function logToWeb(socket, message) {
  console.log(message); // Vẫn hiện ở terminal cũ
  if (socket) socket.emit("log_message", message); // Gửi lên web
}

// Wrapper cho hàm logResult cũ để gửi lên web
function wrapLogResult(socket, fileName, email, success, error) {
  logResult(fileName, email, success, error); // Gọi hàm gốc ghi file
  const status = success ? "✅ Thành công" : `❌ Thất bại (${error || ''})`;
  if (socket) socket.emit("log_message", `KETQUA: ${fileName} | ${email} | ${status}`);
}

// Hàm chính export ra để server gọi
export async function startAutomation(socket) {
  try {
    logToWeb(socket, "🚀 Bắt đầu tiến trình...");
    
    const accounts = loadAccounts("accounts.csv");
    const files = getSortedDocxFiles("result");
    fs.writeFileSync("report.txt", "📄 Báo cáo kết quả\n\n", "utf-8");

    const len = Math.min(accounts.length, files.length);

    for (let i = 0; i < len; i++) {
      // Kiểm tra xem client có yêu cầu dừng không (nếu muốn làm chức năng Stop)
      // if (socket.disconnected) break; 

      const acc = accounts[i];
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
      
      // Chúng ta cần truyền socket vào để trong process con có thể log nếu cần (cần sửa sâu hơn nếu muốn log chi tiết từ bên trong, tạm thời log ở level này)
      await runWithAccount(driver, acc, text, filePath, (f, e, s, err) => wrapLogResult(socket, f, e, s, err), path);
    }

    logToWeb(socket, "📋 Đã ghi xong báo cáo vào report.txt");
    logToWeb(socket, "🚀 Kiểm tra file thiếu MP3...");

    const missing = await checkMp3Status("result", "output");
    
    // Gửi log missing lên web
    if (missing.length === 0) {
        logToWeb(socket, "🎉 Tất cả file đã có MP3!");
    } else {
        logToWeb(socket, `⚠️ Có ${missing.length} file chưa có MP3. Đang xử lý lại...`);
        for (const f of missing) {
            const acc = accounts.find(a => a.email === f.email);
            if (!acc) {
                logToWeb(socket, `⚠️ Không tìm thấy tài khoản cho ${f.email}`);
                continue;
            }
            const driver = await createDriver();
            await driver.manage().window().maximize();
            await processFile(driver, f.path, acc);
        }
    }
    logToWeb(socket, "🏁 HOÀN THÀNH TOÀN BỘ!");
    socket.emit("process_finished");

  } catch (error) {
    logToWeb(socket, `❌ LỖI NGHIÊM TRỌNG: ${error.message}`);
    socket.emit("process_finished");
  }
}