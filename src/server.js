import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import path from "path";
import open, { apps } from "open";
import multer from "multer";
import mammoth from "mammoth";
import fs from "fs";
import { startAutomation } from "./engine.js";
import { splitStringText } from "./countText.js";
import {
    getAvailableAccounts,
    getAllAccounts,
    clearUsedAccounts,
    getResetHistory,
    checkAndResetOnStartup,
    getAccountsPaginated,
    addAccount,
    addAccountsBulk,
    updateAccount,
    deleteAccounts
} from "./utils/accountManager.js"
import { Document, Packer, Paragraph } from "docx"; 
import { getGlobalLogs } from "./utils/reportHelper.js";
import { toNonAccentVietnamese } from "./utils/fileHelper.js";
import { mergeMp3Files, cutSelectedFiles, setWorkerLimit, setSocketIo, getProjectScanStatus, triggerManualScan, setOnQueueDrain, getQueueLength } from "./utils/autoCut.js";
import { checkMp3Status } from "./checkMp3Status.js";
import { sendTelegramMessage } from "./utils/notification.js";

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);
const __dirname = path.resolve();
// BIẾN TOÀN CỤC QUẢN LÝ THỜI GIAN
let isForceStopped = false; // Cờ đánh dấu đã force stop hôm nay chưa
// Biến để quản lý lệnh dừng. Mỗi khi chạy mới sẽ reset object này.
let activeStopSignal = { stop: false };
let isDownloading = false; // <--- Biến mới để theo dõi tiến trình download
let currentRunningProjectPath = null; // Biến global lưu path project đang chạy

// --- HÀM KIỂM TRA ĐỂ KẾT THÚC ---
function checkAndFinish(socket) {
    const queueLen = getQueueLength();
    console.log(`📡 Check Finish: Downloading=${isDownloading} | Queue=${queueLen}`);
    
    if (!isDownloading && queueLen === 0) {
        socket.emit("process_finished");
        socket.emit("log_message", "🎉 TẤT CẢ TÁC VỤ HOÀN TẤT (Download + Scan/Cut).");

        // 2. Gửi thông báo Telegram (Chạy ngầm)
        // Kiểm tra biến global currentRunningProjectPath xem có project nào đang chạy không
        if (currentRunningProjectPath) {
            try {
                // Lấy thông tin thống kê nhanh
                const docxFiles = fs.readdirSync(currentRunningProjectPath).filter(f => f.endsWith(".docx"));
                const mp3Files = fs.readdirSync(currentRunningProjectPath).filter(f => f.endsWith(".mp3") && !f.includes("_Full")); // Trừ file gộp
                
                const total = docxFiles.length;
                const done = mp3Files.length;
                const folderName = path.basename(currentRunningProjectPath);

                // Soạn tin nhắn
                let msg = `✅ *TOOL VBEE HOÀN THÀNH*\n`;
                msg += `📂 Project: \`${folderName}\`\n`;
                msg += `📊 Kết quả: *${done}/${total}* file MP3\n`;
                
                if (done >= total) {
                    msg += `✨ Trạng thái: *Full bộ (Thành công)*`;
                } else {
                    msg += `⚠️ Trạng thái: *Thiếu ${total - done} file*`;
                }

                // Gửi đi (Không dùng await để tránh chặn luồng)
                sendTelegramMessage(msg);
                console.log("✈️ Đã bắn tín hiệu về Telegram.");

            } catch (e) {
                // Nếu lỗi logic tính toán ở trên thì log ra console, không làm chết server
                console.error("Lỗi tạo nội dung Telegram:", e.message);
            }
        }
    }
}

if (!fs.existsSync("projects")) fs.mkdirSync("projects");

const upload = multer({ storage: multer.memoryStorage() });

app.use(express.static(path.join(__dirname, "src", "public")));
app.use(express.json({ limit: '50mb' }));

// HÀM KIỂM TRA THỜI GIAN (Chạy mỗi phút)
function startScheduler(io) {
    setInterval(() => {
        // Lấy giờ VN
        const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
        const h = now.getHours();
        const m = now.getMinutes();

        // 1. MỐC 23:58:00 -> FORCE STOP (Case 1)
        if (h === 23 && m === 58 && !isForceStopped) {
            console.log("🛑 [SCHEDULE] Đã đến 23:58. Kích hoạt Force Stop để bảo toàn Acc.");
            
            // Set cờ dừng toàn cục
            activeStopSignal.stop = true; 
            isForceStopped = true; // Đánh dấu đã chạy để không spam log

            // Bắn socket báo client
            io.emit("process_stopped"); // Dùng lại event stop cũ [cite: 334]
            io.emit("log_message", "🛑 [SYSTEM] 23:58: Hệ thống TỰ ĐỘNG DỪNG để chuẩn bị qua ngày mới.");
            io.emit("force_stop_warning", { message: "Đã đến giờ giới nghiêm (23:58). Vui lòng đợi qua 00:00." });
        }

        // 2. MỐC 00:00:00 -> AUTO RESET (Case 3, 4)
        if (h === 0 && m === 0) {
            console.log("♻️ [SCHEDULE] Đã sang ngày mới. Reset tài khoản.");
            
            clearUsedAccounts(); // Hàm này đã có logic backup [cite: 466]
            
            // Reset lại cờ Force Stop cho ngày mới
            isForceStopped = false; 
            activeStopSignal.stop = false;

            // Báo client refresh UI
            io.emit("log_message", "✅ [SYSTEM] Đã sang ngày mới. Reset danh sách tài khoản.");
            io.emit("refresh_stats"); // Sự kiện mới để client reload Acc list
        }

    }, 60000); // Check mỗi 60 giây
}

// --- API 13: Set Worker Limit (Mới) ---
// API chỉnh luồng (Case 1)
app.post("/api/set-worker-limit", (req, res) => {
    try {
        const { limit } = req.body;
        setWorkerLimit(limit); // Gọi hàm bên autoCut
        res.json({ success: true, message: `Đã đặt giới hạn Scan ngầm: ${limit}` });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// [CẬP NHẬT] API 10: Lấy trạng thái Scan (Thay vì scanForWatermarks cũ)
app.post("/api/get-scan-status", (req, res) => {
    try {
        const { projectPath } = req.body;
        const results = getProjectScanStatus(projectPath);
        res.json({ success: true, data: results });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// [MỚI] API Trigger Scan (Cho nút "Scan bổ sung")
app.post("/api/trigger-scan-manual", (req, res) => {
    try {
        const { files } = req.body; // Array list path
        const count = triggerManualScan(files);
        res.json({ success: true, message: `Đã đẩy ${count} file vào hàng đợi Scan.` });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// --- API 11: Execute Cut ---
app.post("/api/execute-cut", async (req, res) => {
    try {
        const { filesToCut } = req.body; // Array list
        if (!filesToCut || filesToCut.length === 0) return res.json({ success: false, message: "Không có file nào được chọn!" });

        const result = await cutSelectedFiles(filesToCut);
        
        res.json({ 
            success: true, 
            message: `Đã cắt thành công ${result.successCount} file.`, 
            errors: result.errors 
        });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// --- API 1: Extract Text ---
app.post("/api/extract-text", upload.single("docxFile"), async (req, res) => {
    try {
        if (!req.file) return res.json({ success: false, message: "Chưa chọn file!" });
        const result = await mammoth.extractRawText({ buffer: req.file.buffer });
        res.json({ success: true, text: result.value.trim() });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// --- API 2: Split Text ---
app.post("/api/split-text", async (req, res) => {
    try {
        const { textContent, storyName } = req.body;
        const now = new Date();
        const timeStr = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;
        const noAccentName = toNonAccentVietnamese(storyName || "Story");
        const safeName = noAccentName.replace(/[^a-zA-Z0-9]/g, "_");
        const folderName = `${timeStr}_${safeName}`;
        const projectPath = path.join("projects", folderName);

        fs.mkdirSync(projectPath, { recursive: true });

        const files = await splitStringText(textContent, projectPath); 
        const stats = getAvailableAccounts();

        res.json({ 
            success: true, 
            filesCount: files.length, 
            filesList: files, 
            availableAcc: stats.available,
            projectPath: projectPath,
            folderName: folderName,
            message: `Đã cắt ${files.length} file vào: ${folderName}`
        });
    } catch (e) {
        console.error(e);
        res.json({ success: false, message: e.message });
    }
});

// --- API 3: Update Subfile ---
app.post("/api/update-subfile", async (req, res) => {
    try {
        const { filePath, newContent } = req.body;
        const doc = new Document({ sections: [{ children: [new Paragraph(newContent)] }] });
        const buffer = await Packer.toBuffer(doc);
        fs.writeFileSync(filePath, buffer);
        res.json({ success: true, message: "Đã lưu thay đổi!" });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// --- API 4: Get Projects ---
app.get("/api/projects", (req, res) => {
    try {
        const projectsDir = path.join(__dirname, "projects");
        if (!fs.existsSync(projectsDir)) return res.json([]);
        const projects = fs.readdirSync(projectsDir)
            .filter(file => fs.statSync(path.join(projectsDir, file)).isDirectory())
            .sort().reverse();
        res.json(projects);
    } catch (e) {
        res.json([]);
    }
});

// --- API 5: Load Project (Parse Report) ---
app.post("/api/load-project", async (req, res) => {
    try {
        const { folderName } = req.body;
        const projectPath = path.join(__dirname, "projects", folderName);
        
        if (!fs.existsSync(projectPath)) return res.json({ success: false, message: "Project không tồn tại" });

        const files = fs.readdirSync(projectPath).filter(f => f.endsWith(".docx")).sort();
        const filesList = [];
        const reportPath = path.join(projectPath, "report_check.txt");
        let reportData = {}; 

        if (fs.existsSync(reportPath)) {
            const content = fs.readFileSync(reportPath, "utf-8");
            content.split("\n").forEach(line => {
                if (!line.includes("→")) return;
                const parts = line.split("→");
                const fileName = parts[0].trim();
                const rest = parts[1]; 
                let email = "";
                let status = "pending";
                let msg = "";

                const emailMatch = rest.match(/📧\s*([a-zA-Z0-9@._-]+)/);
                if (emailMatch) email = emailMatch[1];

                if (rest.includes("✅")) { status = "success"; msg = "Đã có MP3"; }
                else if (rest.includes("❌")) { status = "error"; msg = "Chưa có MP3"; }
                reportData[fileName] = { email, status, msg };
            });
        }

        for (const file of files) {
            const fullPath = path.join(projectPath, file);
            let preview = "(...)";
            try {
                const r = await mammoth.extractRawText({ path: fullPath });
                preview = r.value.substring(0, 80) + "...";
            } catch {}

            const info = reportData[file] || { email: "", status: "pending", msg: "" };
            filesList.push({
                name: file,
                path: fullPath,
                contentPreview: preview,
                assignedEmail: info.email, 
                lastStatus: info.status,   
                lastMsg: info.msg
            });
        }
        res.json({ success: true, filesList, projectPath, folderName, availableAcc: getAvailableAccounts().available });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// API 6: Lấy Server Logs
app.get("/api/server-logs", (req, res) => {
    res.json(getGlobalLogs());
});

// API 7: Xóa danh sách Used Accounts
app.post("/api/clear-used-accounts", (req, res) => {
    try {
        clearUsedAccounts();
        res.json({ success: true, message: "Đã reset danh sách tài khoản đã dùng!" });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// API 8: Mở thư mục Project
app.post("/api/open-folder", async (req, res) => {
    try {
        const { path: folderPath } = req.body;
        if (folderPath && fs.existsSync(folderPath)) {
            await open(folderPath);
            res.json({ success: true });
        } else {
            res.json({ success: false, message: "Thư mục không tồn tại" });
        }
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// API 9: Lấy lịch sử reset acc
app.get("/api/reset-history", (req, res) => {
    res.json(getResetHistory());
});

app.get("/api/account-stats", (req, res) => res.json(getAvailableAccounts()));

// --- API QUẢN LÝ TÀI KHOẢN VBEE (PHÂN TRANG, THÊM, SỬA, XÓA 1 / XÓA NHIỀU) ---
app.get("/api/accounts", (req, res) => {
    try {
        const { page = 1, limit = 20, search = "", status = "all" } = req.query;
        const result = getAccountsPaginated({ page, limit, search, status });
        res.json({ success: true, ...result });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

app.post("/api/accounts", (req, res) => {
    try {
        const { email, password, app_password } = req.body;
        const created = addAccount({ email, password, app_password });
        res.json({ success: true, account: created, message: `Đã thêm tài khoản ${created.email}` });
    } catch (e) {
        res.status(400).json({ success: false, message: e.message });
    }
});

app.post("/api/accounts/bulk", (req, res) => {
    try {
        const { accounts } = req.body;
        const result = addAccountsBulk(accounts);
        res.json({
            success: true,
            ...result,
            message: `Đã thêm ${result.addedCount} tài khoản${result.skippedCount > 0 ? ` (bỏ qua ${result.skippedCount} dòng trùng/lỗi)` : ""}.`
        });
    } catch (e) {
        res.status(400).json({ success: false, message: e.message });
    }
});

app.put("/api/accounts", (req, res) => {
    try {
        const { originalEmail, email, password, app_password } = req.body;
        const updated = updateAccount(originalEmail, { email, password, app_password });
        res.json({ success: true, account: updated, message: `Đã cập nhật tài khoản ${updated.email}` });
    } catch (e) {
        res.status(400).json({ success: false, message: e.message });
    }
});

app.delete("/api/accounts", (req, res) => {
    try {
        const { emails } = req.body;
        const result = deleteAccounts(emails);
        res.json({
            success: true,
            ...result,
            message: `Đã xóa ${result.deletedCount} tài khoản.`
        });
    } catch (e) {
        res.status(400).json({ success: false, message: e.message });
    }
});

// --- API 12: Manual Check Status (Mới) ---
app.post("/api/check-status", async (req, res) => {
    try {
        const { projectPath } = req.body;
        if (!projectPath || !fs.existsSync(projectPath)) {
            return res.json({ success: false, message: "Project không tồn tại!" });
        }

        // Lấy danh sách account để truyền vào (phòng hờ logic fallback)
        const accounts = getAllAccounts();
        
        // Gọi hàm checkMp3Status (Hàm này sẽ tự update file report_check.txt)
        const missing = await checkMp3Status(projectPath, projectPath, accounts);

        res.json({ 
            success: true, 
            missingCount: missing.length,
            totalChecked: accounts.length, // Số liệu tượng trưng
            message: `Đã kiểm tra xong! Còn thiếu ${missing.length} file.`
        });
    } catch (e) {
        console.error(e);
        res.json({ success: false, message: e.message });
    }
});

// --- Lấy danh sách từ khóa Watermark ---
app.get("/api/get-keywords", (req, res) => {
    try {
        const keywordPath = path.resolve("src/configs/watermark_keywords.json");
        if (fs.existsSync(keywordPath)) {
            const keywords = JSON.parse(fs.readFileSync(keywordPath, "utf-8"));
            res.json(keywords);
        } else {
            // Trả về mặc định nếu file không tồn tại
            res.json(["vb chấm vn", "vbee"]);
        }
    } catch (e) {
        res.json([]);
    }
});

// --- [MỚI] API 14: Lấy nội dung Report (Có lọc file rác) ---
app.post("/api/get-report-content", (req, res) => {
    try {
        const { projectPath } = req.body;
        const reportPath = path.join(projectPath, "report_check.txt");
        if (!fs.existsSync(reportPath)) return res.json({ success: true, content: [] });

        const raw = fs.readFileSync(reportPath, "utf-8");
        const lines = raw.split("\n");
        
        // Parse từng dòng thành Object để dễ hiển thị
        const parsedLines = lines.map(line => {
            if (!line.includes("→")) return null; // Bỏ qua header/footer
            if (line.trim().startsWith("~$")) return null; // ✅ YÊU CẦU 3: Ẩn file rác

            // Line mẫu: "01.docx  →  ❌ Status | Total: 1 | 📧 abc@gmail.com"
            const parts = line.split("→");
            const fileName = parts[0].trim();
            const rest = parts[1] || "";
            
            // Lấy Email
            const emailMatch = rest.match(/📧\s*([a-zA-Z0-9@._-]+)/);
            const email = emailMatch ? emailMatch[1] : "Chưa gán";

            // Lấy Status (Icon + Text)
            let status = "Unknown";
            if (rest.includes("✅")) status = "✅ Đủ bộ";
            else if (rest.includes("❌")) status = "❌ Thiếu/Lỗi";
            else if (rest.includes("⏳")) status = "⏳ Pending";

            return { fileName, status, email, rawLine: line };
        }).filter(x => x !== null); // Lọc bỏ dòng null

        res.json({ success: true, data: parsedLines });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// --- [MỚI] API 15: Cập nhật Email trong Report ---
app.post("/api/update-report-email", (req, res) => {
    try {
        const { projectPath, fileName, newEmail } = req.body;
        const reportPath = path.join(projectPath, "report_check.txt");
        
        if (!fs.existsSync(reportPath)) return res.json({ success: false, message: "Không tìm thấy file Report" });

        let content = fs.readFileSync(reportPath, "utf-8");
        
        // Regex tìm dòng chứa fileName và thay thế phần Email
        // Tìm: (TênFile ... | 📧 ) (EmailCũ)
        const safeName = fileName.replace(/\./g, '\\.');
        const regex = new RegExp(`(^${safeName}.*?📧\\s*)([a-zA-Z0-9@._-]+|Chưa gán)`, "m");
        
        if (content.match(regex)) {
            content = content.replace(regex, `$1${newEmail}`);
            fs.writeFileSync(reportPath, content, "utf8");
            res.json({ success: true, message: "Đã cập nhật Email!" });
        } else {
            res.json({ success: false, message: "Không tìm thấy dòng tương ứng trong file." });
        }
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// [MỚI] API 16: Lấy danh sách MP3 của Project để nối
app.post("/api/get-project-mp3s", (req, res) => {
    try {
        const { projectPath } = req.body;
        if (!fs.existsSync(projectPath)) return res.json({ success: false, message: "Project không tồn tại" });

        // Lấy tất cả file .mp3
        const files = fs.readdirSync(projectPath)
            .filter(f => f.endsWith(".mp3") && !f.includes("_Full.mp3")) // Tránh lấy file đã nối trước đó
            .sort((a, b) => {
                // Sort thông minh (Part 1 < Part 2 < Part 10)
                return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
            })
            .map(f => ({
                name: f,
                path: path.join(projectPath, f),
                checked: true // Mặc định checked
            }));

        res.json({ success: true, files });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// [MỚI] API 17: Thực hiện nối file
app.post("/api/execute-merge", async (req, res) => {
    try {
        const { projectPath, filesToMerge } = req.body;
        const folderName = path.basename(projectPath);
        const outputName = `${folderName}_Full.mp3`;

        const result = await mergeMp3Files(filesToMerge, projectPath, outputName);
        
        if(result.success) {
            res.json({ success: true, message: `Đã nối xong! File: ${outputName}` });
        } else {
            res.json({ success: false, message: result.error });
        }
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// --- GLOBAL VARIABLES FOR SOCKET ---
// --- SOCKET IO LOGIC ---
io.on("connection", (socket) => {
    setSocketIo(io);

    // Đăng ký sự kiện: Khi hàng đợi Scan sạch sành sanh
    setOnQueueDrain(() => {
        // Nếu download cũng xong rồi thì báo Full Finish
        checkAndFinish(socket);
    });

    // [CASE 1 - Bổ sung] Client check giờ khi bấm Start
    socket.on("check_time_warning", () => {
         const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
         const h = now.getHours();
         const m = now.getMinutes();
         
         // Nếu từ 23:30 đến 23:57
         if (h === 23 && m >= 30 && m < 58) {
             socket.emit("time_warning_confirmed"); // Báo client hiện popup confirm
         } else if (h === 23 && m >= 58) {
             socket.emit("force_stop_warning", { message: "Hệ thống đang trong giờ đóng cửa (23:58 - 00:00). Không thể chạy." });
         } else {
             socket.emit("start_allowed"); // Cho phép chạy
         }
    });
  
  // 1. CHẠY MỚI (START)
  socket.on("start_bot", async (data) => {
    // Reset lệnh dừng
    activeStopSignal = { stop: false, pause: false }; // Reset cả pause
    isDownloading = true; // Bắt đầu download

    const { filesList, projectPath, threads, specificAccounts, speed } = data
    const speedParam = speed || 1.15; // Mặc định 1.15 nếu thiếu
    const concurrency = threads || 1;

    currentRunningProjectPath = projectPath; // Gán path project đang chạy

    let selectedAccounts = [];

    if (specificAccounts && specificAccounts.length > 0) {
        // Nếu người dùng đã chọn tay
        const all = getAllAccounts();
        selectedAccounts = all.filter(acc => specificAccounts.includes(acc.email));
        socket.emit("log_message", `🎯 Sử dụng ${selectedAccounts.length} tài khoản được chỉ định.`);
    } else {
        // Nếu không chọn thì lấy tự động như cũ
        selectedAccounts = getAvailableAccounts(filesList.length || 0);
    }
    
    if (selectedAccounts.length === 0) {
        socket.emit("log_message", "❌ HẾT TÀI KHOẢN KHẢ DỤNG!");
        socket.emit("process_finished");
        return;
    }

    socket.emit("log_message", `🚀 Kích hoạt ${concurrency} luồng song song (Account mới).`);
    // Truyền activeStopSignal xuống engine

    try {
        await startAutomation(socket, selectedAccounts, projectPath, filesList, concurrency, speedParam, activeStopSignal);
    } finally {
        isDownloading = false; // Download xong (hoặc lỗi)
            
        // Check ngay lập tức, nếu queue rỗng thì báo xong luôn
        // Nếu queue còn, thì hàm setOnQueueDrain sẽ lo phần còn lại
        if (getQueueLength() > 0) {
            socket.emit("log_message", `⏳ Download xong. Đợi xử lý nốt ${getQueueLength()} file trong hàng đợi...`);
        }
        checkAndFinish(socket);
    }
});

  // 2. CHẠY LẠI (RETRY) - DÙNG ACC CŨ
  socket.on("retry_bot", async (data) => {
    // Reset lệnh dừng
    activeStopSignal = { stop: false };

    const { filesList, projectPath, threads, speed } = data;
    const speedParam = speed || 1.15;
    const concurrency = threads || 1;
    
    // Tra cứu lại acc cũ từ CSV
    const allAccounts = getAllAccounts();
    const accountsForRetry = [];

    filesList.forEach(file => {
        const oldAccount = allAccounts.find(acc => acc.email === file.assignedEmail);
        if (oldAccount) {
            accountsForRetry.push(oldAccount);
        } else {
            const [newAcc] = getAvailableAccounts(1);
            if (newAcc) accountsForRetry.push(newAcc);
            else socket.emit("log_message", `⚠️ Không tìm thấy acc cho file: ${file.name}`);
        }
    });

    if (accountsForRetry.length === 0) {
        socket.emit("log_message", "❌ Không có tài khoản nào hợp lệ để chạy!");
        socket.emit("process_finished");
        return;
    }

    socket.emit("log_message", `🔄 RETRY: Chạy ${concurrency} luồng với ${accountsForRetry.length} tài khoản cũ...`);
    await startAutomation(socket, accountsForRetry, projectPath, filesList, concurrency, speedParam, activeStopSignal);
  });

  // 3. 🛑 LỆNH DỪNG (STOP)
  socket.on("stop_bot", () => {
      console.log("⚠️ NHẬN LỆNH DỪNG TỪ CLIENT!");
      activeStopSignal.stop = true;
      socket.emit("log_message", "⚠️ Đã nhận lệnh dừng! Đang đợi các tác vụ hiện tại kết thúc...");
  });

});

const PORT = 3000;
httpServer.listen(PORT, async () => {
  console.log(`Server is running at http://localhost:${PORT}`);

    // [CASE 5] KIỂM TRA NGAY KHI SERVER KHỞI ĐỘNG
    const didReset = checkAndResetOnStartup();
    if (didReset) {
        console.log("⚡ [STARTUP] Đã tự động reset tài khoản do phát hiện qua ngày mới.");
    }

    // Khởi chạy bộ đếm giờ
    startScheduler(io);

  await open(`http://localhost:${PORT}`, { app: { name: apps.edge } });
});