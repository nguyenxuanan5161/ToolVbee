import fs from "fs";
import path from "path";
import { createDriver } from "./vbee/driver.js";
import { logResult } from "./utils/fileHelper.js";
import { checkMp3Status } from "./checkMp3Status.js";
import { markAccountAsUsed } from "./utils/accountManager.js";
import { processFile } from "./utils/processFile.js";
import { initReportFile, updateReportLine, addToGlobalLog } from "./utils/reportHelper.js";

function logToWeb(socket, message) {
  console.log(message);
  if (socket) socket.emit("log_message", message);
}

function updateTaskStatus(socket, fileName, status, message = "") {
    if (socket) socket.emit("task_update", { fileName, status, message });
}

// CẬP NHẬT: Nhận thêm tham số stopSignal (Object tham chiếu)
export async function startAutomation(socket, initialAccounts, projectPath, filesListFromClient, concurrencyLimit = 1, speed = 1.15, stopSignal) {  const MAX_RETRIES = 2; 
  let attempt = 0;
  
  try {
    logToWeb(socket, `📂 Project: ${path.basename(projectPath)}`);

    // 1. Mapping File - Account
    let tasksToProcess = [];
    const count = Math.min(filesListFromClient.length, initialAccounts.length);
    
    for (let i = 0; i < count; i++) {
        tasksToProcess.push({
            filePath: filesListFromClient[i].path,
            fileName: filesListFromClient[i].name,
            account: initialAccounts[i],
            status: 'pending' 
        });
    }

    // ✅ MỚI: Ghi file report ngay lập tức với Email đã gán
    initReportFile(projectPath, tasksToProcess);
    logToWeb(socket, "📝 Đã khởi tạo file Report với danh sách Email.");

    socket.emit("init_tasks", tasksToProcess);

    // --- MAIN LOOP (RETRY) ---
    while (tasksToProcess.length > 0 && attempt <= MAX_RETRIES) {

        // --- LOGIC PAUSE MỚI ---
        while (stopSignal && stopSignal.pause) {
            // Nếu đang pause, lặp vô tận mỗi 1s để chờ
            if (stopSignal.stop) break; // Ưu tiên lệnh stop
            await new Promise(r => setTimeout(r, 1000));
            // Có thể emit log 'Đang tạm dừng...' nếu muốn, nhưng đừng spam log
        }
        // -----------------------
        
        // 🛑 KIỂM TRA STOP TRƯỚC KHI CHẠY LOOP
        if (stopSignal && stopSignal.stop) {
            logToWeb(socket, "🛑 Đã dừng theo yêu cầu (Vòng lặp ngoài).");
            socket.emit("process_stopped");
            return;
        }

        attempt++;
        const isRetry = attempt > 1;
        const prefixLog = isRetry ? `[RETRY ${attempt-1}]` : `[LẦN ${attempt}]`;

        logToWeb(socket, `🚀 ${prefixLog} Bắt đầu xử lý ${tasksToProcess.length} file...`);

        // --- ASYNC POOL IMPLEMENTATION ---
        const executing = [];
        const results = [];

        const runTask = async (task) => {
            // 🛑 Kiểm tra Stop trước khi mở trình duyệt
            if (stopSignal && stopSignal.stop) return false;

            updateTaskStatus(socket, task.fileName, "processing", "Đang xử lý...");
            
            // Playwright Driver trả về { context, page }
            // Truyền email vào để tạo Profile riêng biệt nếu cần (hoặc dùng chung)
            // Ở đây tôi truyền task.account.email để mỗi acc có thể có profile folder riêng (tùy chọn)
            // Nếu muốn dùng chung 1 profile cho nhẹ máy thì bỏ tham số email đi.
            const driverObj = await createDriver(projectPath);
            let taskResult = false;

            try {
                // 🛑 Kiểm tra lần nữa trước khi logic chính (để đóng trình duyệt ngay nếu vừa bấm stop)
                if (stopSignal && stopSignal.stop) {
                    await driverObj.context.close();
                    return false; 
                }

                await processFile(driverObj, task.filePath, task.account, speed, (f, e, success, msg) => {
                    const status = success ? "success" : "error";
                    updateTaskStatus(socket, task.fileName, status, msg);

                    // ✅ MỚI: Cập nhật Report Text & Global Log ngay khi xong 1 file
                    updateReportLine(projectPath, task.fileName, e, status, success ? "MP3_OK" : "");
                    addToGlobalLog(projectPath, task.fileName, e, status, msg);
                    
                    if (success) {
                        markAccountAsUsed(e);
                        taskResult = true;
                    }
                    logResult(f, e, success, msg);
                });
            } catch (err) {
                // ✅ MỚI: Log lỗi cũng update report
                updateTaskStatus(socket, task.fileName, "error", err.message);
                updateReportLine(projectPath, task.fileName, task.account.email, "error");
                addToGlobalLog(projectPath, task.fileName, task.account.email, "error", err.message);
                await driverObj.context.close();
                logResult(task.fileName, task.account.email, false, err.message);
            }
            return taskResult;
        };

        for (const task of tasksToProcess) {
            // 🛑 KIỂM TRA STOP NGAY TRONG VÒNG LẶP ĐẨY TASK
            if (stopSignal && stopSignal.stop) {
                logToWeb(socket, "⚠️ Đang dừng: Không nạp thêm tác vụ mới...");
                break; // Thoát khỏi vòng for, không push thêm task nữa
            }

            const p = runTask(task).then(res => {
                executing.splice(executing.indexOf(p), 1);
                return res; 
            });

            executing.push(p);
            results.push(p);

            if (executing.length >= concurrencyLimit) {
                await Promise.race(executing);
            }
        }

        // Đợi các task ĐANG CHẠY DỞ hoàn thành nốt
        await Promise.all(results);

        // 🛑 CHECK STOP SAU KHI CHẠY XONG POOL
        if (stopSignal && stopSignal.stop) {
            logToWeb(socket, "🛑 Đã dừng hoàn toàn.");
            socket.emit("process_stopped");
            return; // Thoát hẳn hàm
        }

        logToWeb(socket, `📋 ${prefixLog} Hoàn tất lượt chạy. Đang kiểm tra MP3...`);
        
        // --- KIỂM TRA LẠI ---
        const missing = await checkMp3Status(projectPath, projectPath, initialAccounts);

        if (missing.length === 0) {
            logToWeb(socket, "🎉 Tất cả file đã thành công!");
            break; 
        } else {
            // Update UI
            missing.forEach(m => updateTaskStatus(socket, path.basename(m.path), "error", "Chưa có MP3"));

            if (attempt <= MAX_RETRIES) {
                logToWeb(socket, `⚠️ Còn ${missing.length} file lỗi. Chạy lại sau 5s...`);
                tasksToProcess = tasksToProcess.filter(task => 
                    missing.some(m => path.basename(m.path) === task.fileName)
                );
                
                // Chờ 5s nhưng vẫn check stop
                for(let k=0; k<50; k++) {
                    if(stopSignal.stop) { socket.emit("process_stopped"); return; }
                    await new Promise(r => setTimeout(r, 100));
                }
            } else {
                logToWeb(socket, `❌ Dừng sau ${MAX_RETRIES} lần thử.`);
            }
        }
    }
    
    socket.emit("process_finished");

  } catch (error) {
    console.error(error);
    logToWeb(socket, `❌ LỖI SYSTEM: ${error.message}`);
    socket.emit("process_finished");
  }
}