import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import path from "path";
import fs from "fs";
import open from "open";
import { startAutomation } from "./engine.js";
import { splitDocx } from "./countText.js"; // Import module vừa sửa

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);
const __dirname = path.resolve();

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json()); // Để đọc được dữ liệu JSON từ Web gửi lên

// --- API 1: Cắt file input.docx ---
app.post("/api/split-file", async (req, res) => {
    try {
        console.log("✂️ Đang tiến hành cắt file...");
        const count = await splitDocx();
        res.json({ success: true, count: count, message: `Đã cắt thành ${count} file nhỏ.` });
    } catch (error) {
        res.json({ success: false, message: error.message });
    }
});

// --- API 2: Lưu tài khoản từ Web vào accounts.csv ---
app.post("/api/save-accounts", (req, res) => {
    try {
        const { accountsText } = req.body; // Dạng text user copy paste
        
        // Xử lý text thành định dạng CSV
        // Giả sử user paste dạng: email|pass hoặc email,pass hoặc email pass
        const lines = accountsText.split('\n');
        let csvContent = "email,password\n"; // Header
        let validCount = 0;

        lines.forEach(line => {
            // Thay thế dấu | hoặc khoảng trắng bằng dấu phẩy
            let cleanLine = line.trim().replace(/[||\s]+/g, ','); 
            if (cleanLine.includes(',') && cleanLine.length > 5) {
                csvContent += cleanLine + "\n";
                validCount++;
            }
        });

        fs.writeFileSync("accounts.csv", csvContent, "utf8");
        res.json({ success: true, count: validCount, message: `Đã lưu ${validCount} tài khoản.` });
    } catch (error) {
        res.json({ success: false, message: error.message });
    }
});

// Xử lý Socket
io.on("connection", (socket) => {
  socket.on("start_bot", async () => {
    await startAutomation(socket);
  });
});

const PORT = 3000;
httpServer.listen(PORT, async () => {
  console.log(`Server is running at http://localhost:${PORT}`);
  await open(`http://localhost:${PORT}`);
});