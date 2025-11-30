import fs from "fs";
import path from "path";
import { createDriver } from "./src/vbee/driver.js";
import { logResult } from "./src/utils/fileHelper.js";
import { checkMp3Status } from "./src/checkMp3Status.js";
import { markAccountAsUsed } from "./src/utils/accountManager.js";
import { processFile } from "./src/utils/processFile.js";

function logToWeb(socket, message) {
  console.log(message);
  if (socket) socket.emit("log_message", message);
}

// Hàm gửi update trạng thái từng task cho UI vẽ bảng
function updateTaskStatus(socket, fileName, status, message = "") {
    if (socket) {
        socket.emit("task_update", { fileName, status, message });
    }
}

export async function startAutomation(socket, initialAccounts, projectPath, filesListFromClient) {
  const MAX_RETRIES = 3; 
  let attempt = 0;
  
  try {
    logToWeb(socket, `📂 Project: ${path.basename(projectPath)}`);

    // 1. MAP FILE VỚI ACCOUNT NGAY TỪ ĐẦU
    // Nếu client gửi filesList thì dùng, không thì quét lại folder
    let tasksToProcess = [];
    
    const count = Math.min(filesListFromClient.length, initialAccounts.length);
    
    for (let i = 0; i < count; i++) {
        const fileObj = filesListFromClient[i];
        tasksToProcess.push({
            filePath: fileObj.path, // Dùng path từ client hoặc quét lại
            fileName: fileObj.name,
            account: initialAccounts[i],
            status: 'pending' // pending | processing | done | error
        });
    }

    // Gửi danh sách mapping xuống Client để vẽ bảng
    socket.emit("init_tasks", tasksToProcess);

    if (initialAccounts.length < filesListFromClient.length) {
        logToWeb(socket, `⚠️ Thiếu acc: Có ${initialAccounts.length} acc / ${filesListFromClient.length} file.`);
    }

    // --- VÒNG LẶP CHÍNH ---
    while (tasksToProcess.length > 0 && attempt <= MAX_RETRIES) {
        attempt++;
        const isRetry = attempt > 1;
        const prefixLog = isRetry ? `[RETRY ${attempt-1}]` : `[LẦN ${attempt}]`;

        logToWeb(socket, `🚀 ${prefixLog} Bắt đầu xử lý ${tasksToProcess.length} file...`);

        for (let i = 0; i < tasksToProcess.length; i++) {
            const task = tasksToProcess[i];
            
            // Báo UI: Đang chạy
            updateTaskStatus(socket, task.fileName, "processing", "Đang xử lý...");
            
            const driver = await createDriver(projectPath);
            
            await processFile(driver, task.filePath, task.account, (f, e, success, msg) => {
                // Callback này chạy khi xong 1 file
                const status = success ? "success" : "error";
                updateTaskStatus(socket, task.fileName, status, msg);
                
                if (success) {
                    markAccountAsUsed(e);
                    // Log text bình thường
                    logResult(f, e, success, msg);
                } else {
                    logResult(f, e, success, msg);
                }
            });
        }

        logToWeb(socket, `📋 ${prefixLog} Xong lượt chạy. Kiểm tra kết quả...`);
        
        // --- KIỂM TRA LẠI ---
        const missing = await checkMp3Status(projectPath, projectPath, initialAccounts);

        if (missing.length === 0) {
            logToWeb(socket, "🎉 Tất cả file đã thành công!");
            break; 
        } else {
            // Cập nhật trạng thái UI cho các file bị lỗi
            missing.forEach(m => {
                updateTaskStatus(socket, path.basename(m.path), "error", "Chưa có MP3");
            });

            if (attempt < MAX_RETRIES) {
                logToWeb(socket, `⚠️ Còn ${missing.length} file lỗi. Chạy lại...`);
                // Lọc lại task list chỉ chứa file lỗi
                tasksToProcess = tasksToProcess.filter(task => 
                    missing.some(m => path.basename(m.path) === task.fileName)
                );
                await new Promise(r => setTimeout(r, 5000));
            } else {
                logToWeb(socket, `❌ Dừng sau ${MAX_RETRIES} lần thử.`);
            }
        }
    }
    
    socket.emit("process_finished");

  } catch (error) {
    logToWeb(socket, `❌ LỖI SYSTEM: ${error.message}`);
    socket.emit("process_finished");
  }
}