import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import path from "path";
import open from "open";
import multer from "multer";
import mammoth from "mammoth";
import fs from "fs";
import { startAutomation } from "./engine.js";
import { splitStringText } from "./countText.js";
import { getAvailableAccounts } from "./src/utils/accountManager.js";
import { Document, Packer, Paragraph } from "docx"; 

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);
const __dirname = path.resolve();

// Đảm bảo thư mục projects tồn tại
if (!fs.existsSync("projects")) fs.mkdirSync("projects");

const upload = multer({ storage: multer.memoryStorage() });

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json({ limit: '50mb' }));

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

// --- API 2: Cắt text & Tạo Folder Project ---
app.post("/api/split-text", async (req, res) => {
    try {
        const { textContent, storyName } = req.body;
        
        const now = new Date();
        const timeStr = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;
        const safeName = (storyName || "Story").replace(/[^a-zA-Z0-9]/g, "_");
        const folderName = `${timeStr}_${safeName}`;
        const projectPath = path.join("projects", folderName);

        fs.mkdirSync(projectPath, { recursive: true });

        // Cắt file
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

// --- API 3: Cập nhật nội dung file con ---
app.post("/api/update-subfile", async (req, res) => {
    try {
        const { filePath, newContent } = req.body;
        const doc = new Document({
            sections: [{ children: [new Paragraph(newContent)] }],
        });
        const buffer = await Packer.toBuffer(doc);
        fs.writeFileSync(filePath, buffer);
        res.json({ success: true, message: "Đã lưu thay đổi!" });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// --- API 4: Lấy danh sách Project cũ ---
app.get("/api/projects", (req, res) => {
    try {
        const projectsDir = path.join(__dirname, "projects");
        if (!fs.existsSync(projectsDir)) return res.json([]);
        
        const projects = fs.readdirSync(projectsDir)
            .filter(file => fs.statSync(path.join(projectsDir, file)).isDirectory())
            .sort().reverse(); // Mới nhất lên đầu
            
        res.json(projects);
    } catch (e) {
        res.json([]);
    }
});

// --- API 5: Load dữ liệu Project cũ ---
app.post("/api/load-project", async (req, res) => {
    try {
        const { folderName } = req.body;
        const projectPath = path.join(__dirname, "projects", folderName);
        
        if (!fs.existsSync(projectPath)) {
            return res.json({ success: false, message: "Project không tồn tại" });
        }

        // 1. Quét file docx
        const files = fs.readdirSync(projectPath).filter(f => f.endsWith(".docx")).sort();
        const filesList = [];

        // 2. Đọc file report để lấy trạng thái cũ
        const reportPath = path.join(projectPath, "report_check.txt");
        let reportData = {}; 

        if (fs.existsSync(reportPath)) {
            const content = fs.readFileSync(reportPath, "utf-8");
            const lines = content.split("\n");
            
            lines.forEach(line => {
                // Parse dòng: "01_Name.docx → ✅ Có MP3 | 📧 email..."
                if (!line.includes("→")) return;

                const parts = line.split("→");
                const fileName = parts[0].trim();
                const rest = parts[1]; 

                let email = "";
                let status = "pending";
                let msg = "";

                // Regex lấy email
                const emailMatch = rest.match(/📧\s*([a-zA-Z0-9@._-]+)/);
                if (emailMatch) email = emailMatch[1];

                if (rest.includes("✅")) {
                    status = "success";
                    msg = "Đã có MP3";
                } else if (rest.includes("❌")) {
                    status = "error";
                    msg = "Chưa có MP3";
                }
                reportData[fileName] = { email, status, msg };
            });
        }

        // 3. Map dữ liệu
        for (const file of files) {
            const fullPath = path.join(projectPath, file);
            let preview = "(Chưa load nội dung)";
            
            // Đọc nhanh text để preview (tùy chọn, có thể bỏ nếu chậm)
            try {
                const result = await mammoth.extractRawText({ path: fullPath });
                preview = result.value.substring(0, 80) + "...";
            } catch {}

            const info = reportData[file] || { email: "", status: "pending", msg: "" };

            filesList.push({
                name: file,
                path: fullPath,
                contentPreview: preview,
                assignedEmail: info.email, // Email từ report
                lastStatus: info.status,   // Status từ report
                lastMsg: info.msg
            });
        }

        const stats = getAvailableAccounts();
        
        res.json({
            success: true,
            filesList: filesList,
            projectPath: projectPath,
            folderName: folderName,
            availableAcc: stats.available
        });

    } catch (e) {
        console.error(e);
        res.json({ success: false, message: e.message });
    }
});

app.get("/api/account-stats", (req, res) => {
    res.json(getAvailableAccounts());
});

// --- SOCKET IO ---
io.on("connection", (socket) => {
  
  // 1. Chạy tất cả (Lần đầu hoặc chạy lại toàn bộ)
  socket.on("start_bot", async (data) => {
    const { filesList, projectPath } = data;
    const selectedAccounts = getAvailableAccounts(filesList.length || 0);
    
    if (selectedAccounts.length === 0) {
        socket.emit("log_message", "❌ HẾT TÀI KHOẢN KHẢ DỤNG!");
        socket.emit("process_finished");
        return;
    }

    socket.emit("log_message", `🚀 Kích hoạt ${selectedAccounts.length} tài khoản.`);
    await startAutomation(socket, selectedAccounts, projectPath, filesList);
  });

  // 2. Chạy lại (Retry) các file được chọn
  socket.on("retry_bot", async (data) => {
    const { filesList, projectPath } = data;
    
    // Lấy tài khoản MỚI cho những file retry
    const selectedAccounts = getAvailableAccounts(filesList.length || 0);

    if (selectedAccounts.length === 0) {
        socket.emit("log_message", "❌ KHÔNG CÒN TÀI KHOẢN KHẢ DỤNG ĐỂ RETRY!");
        socket.emit("process_finished");
        return;
    }

    socket.emit("log_message", `🔄 RETRY: Chạy lại ${filesList.length} file với tài khoản mới...`);
    await startAutomation(socket, selectedAccounts, projectPath, filesList);
  });

});

const PORT = 3000;
httpServer.listen(PORT, async () => {
  console.log(`Server is running at http://localhost:${PORT}`);
  await open(`http://localhost:${PORT}`);
});