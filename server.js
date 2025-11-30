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
// Import docx packer để lưu lại file nếu user sửa
import { Document, Packer, Paragraph } from "docx"; 

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);
const __dirname = path.resolve();

if (!fs.existsSync("projects")) fs.mkdirSync("projects");

const upload = multer({ storage: multer.memoryStorage() });

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json({ limit: '50mb' }));

// API 1: Extract Text (Giữ nguyên)
app.post("/api/extract-text", upload.single("docxFile"), async (req, res) => {
    try {
        if (!req.file) return res.json({ success: false, message: "Chưa chọn file!" });
        const result = await mammoth.extractRawText({ buffer: req.file.buffer });
        res.json({ success: true, text: result.value.trim() });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// API 2: Cắt text & Tạo Folder Project (Đã sửa)
app.post("/api/split-text", async (req, res) => {
    try {
        const { textContent, storyName } = req.body;
        
        const now = new Date();
        const timeStr = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;
        const safeName = (storyName || "Story").replace(/[^a-zA-Z0-9]/g, "_");
        const folderName = `${timeStr}_${safeName}`;
        const projectPath = path.join("projects", folderName);

        fs.mkdirSync(projectPath, { recursive: true });

        // Nhận lại danh sách file từ hàm split
        const files = await splitStringText(textContent, projectPath); 
        
        const stats = getAvailableAccounts();
        res.json({ 
            success: true, 
            filesCount: files.length, 
            filesList: files, // Trả về danh sách file cho UI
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

// API MỚI: Cập nhật nội dung 1 file con (nếu user sửa trên UI)
app.post("/api/update-subfile", async (req, res) => {
    try {
        const { filePath, newContent } = req.body;
        // Ghi đè file docx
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

app.get("/api/account-stats", (req, res) => {
    res.json(getAvailableAccounts());
});

io.on("connection", (socket) => {
  socket.on("start_bot", async (data) => {
    const { filesList, projectPath } = data; // Nhận danh sách file từ Client gửi lên
    
    // Lấy số acc cần thiết
    const selectedAccounts = getAvailableAccounts(filesList.length || 0);
    
    if (selectedAccounts.length === 0) {
        socket.emit("log_message", "❌ HẾT TÀI KHOẢN KHẢ DỤNG!");
        socket.emit("process_finished");
        return;
    }

    socket.emit("log_message", `🚀 Kích hoạt ${selectedAccounts.length} tài khoản.`);
    
    // Truyền filesList vào engine để map chính xác
    await startAutomation(socket, selectedAccounts, projectPath, filesList);
  });
});

const PORT = 3000;
httpServer.listen(PORT, async () => {
  console.log(`Server is running at http://localhost:${PORT}`);
  await open(`http://localhost:${PORT}`);
});