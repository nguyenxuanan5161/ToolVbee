import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import path from "path";
import open from "open";
import multer from "multer"; // Upload file
import mammoth from "mammoth"; // Đọc docx
import { startAutomation } from "./engine.js";
import { splitStringText } from "./countText.js"; // ✅ Import đúng hàm mới
import { getAvailableAccounts } from "./src/utils/accountManager.js"; // ✅ Import quản lý acc

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);
const __dirname = path.resolve();

// Cấu hình upload lưu vào RAM để xử lý nhanh
const upload = multer({ storage: multer.memoryStorage() });

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json({ limit: '50mb' })); 

// API 1: Upload file Docx -> Trả về Text để edit
app.post("/api/extract-text", upload.single("docxFile"), async (req, res) => {
    try {
        if (!req.file) return res.json({ success: false, message: "Chưa chọn file!" });
        const result = await mammoth.extractRawText({ buffer: req.file.buffer });
        res.json({ success: true, text: result.value.trim() });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// API 2: Cắt text từ Web gửi về
app.post("/api/split-text", async (req, res) => {
    try {
        const { textContent } = req.body;
        console.log("✂️ Đang cắt text...");
        const count = await splitStringText(textContent); // Sử dụng hàm mới từ countText.js
        
        const stats = getAvailableAccounts();
        res.json({ 
            success: true, 
            filesCount: count, 
            availableAcc: stats.available,
            message: `Đã cắt thành ${count} file.`
        });
    } catch (e) {
        res.json({ success: false, message: e.message });
    }
});

// API 3: Lấy thống kê tài khoản
app.get("/api/account-stats", (req, res) => {
    res.json(getAvailableAccounts());
});

// Socket: Chạy bot với tài khoản tự động
io.on("connection", (socket) => {
  socket.on("start_bot", async (data) => {
    const needed = data.filesCount || 0;
    const selectedAccounts = getAvailableAccounts(needed); // Tự động lấy acc
    
    if (selectedAccounts.length === 0) {
        socket.emit("log_message", "❌ HẾT TÀI KHOẢN KHẢ DỤNG!");
        socket.emit("process_finished");
        return;
    }

    socket.emit("log_message", `🤖 Hệ thống tự động lấy ${selectedAccounts.length} tài khoản.`);
    await startAutomation(socket, selectedAccounts);
  });
});

const PORT = 3000;
httpServer.listen(PORT, async () => {
  console.log(`Server is running at http://localhost:${PORT}`);
  await open(`http://localhost:${PORT}`);
});