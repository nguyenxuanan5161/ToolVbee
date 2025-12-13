// FILE: src/utils/autoCut.js
import fs from "fs";
import path from "path";
import { spawnSync, execSync } from "child_process";

// Các từ khóa cần tìm để xóa (viết thường)
const KEYWORDS = ["vb chấm vn", "vbee", "công nghệ ai", "tổng hợp từ"];

function srtTimeToSeconds(srtTime) {
    const parts = srtTime.split(":");
    const secondsParts = parts[2].split(",");
    const h = parseInt(parts[0]);
    const m = parseInt(parts[1]);
    const s = parseInt(secondsParts[0]);
    const ms = parseInt(secondsParts[1]);
    return (h * 3600) + (m * 60) + s + (ms / 1000);
}

function getLastSegmentFromSRT(srtPath) {
    if (!fs.existsSync(srtPath)) return null;
    const content = fs.readFileSync(srtPath, "utf-8").trim();
    if (!content) return null;

    const blocks = content.split(/\n\s*\n/);
    const lastBlock = blocks[blocks.length - 1];
    if (!lastBlock) return null;

    const lines = lastBlock.split("\n");
    if (lines.length < 3) return null;

    const timeLine = lines[1];
    const textLines = lines.slice(2).join(" ");
    const startTimeStr = timeLine.split("-->")[0].trim();
    
    return {
        startTimeStr: startTimeStr,
        startTimeSec: srtTimeToSeconds(startTimeStr),
        text: textLines.trim()
    };
}

// 🔥 SỬA ĐỔI CHÍNH: Export hàm và nhận tham số targetDir
export async function startAutoCut(targetDir) {
    const dirPath = path.resolve(targetDir);
    
    if (!fs.existsSync(dirPath)) {
        throw new Error(`❌ Không tìm thấy thư mục: ${dirPath}`);
    }

    const files = fs.readdirSync(dirPath).filter(f => f.endsWith(".mp3"));
    let logMessage = `📂 [AutoCut] Tìm thấy ${files.length} file MP3 tại: ${path.basename(dirPath)}\n`;
    
    console.log(logMessage);

    let cutCount = 0;

    for (const file of files) {
        const mp3Path = path.join(dirPath, file);
        const srtPath = path.join(dirPath, file.replace(".mp3", ".srt"));
        
        // Lưu ý: Đảm bảo đường dẫn script Python đúng với thư mục gốc dự án
        const scriptPath = path.resolve("py_scripts/gen_srt.py");

        // BƯỚC 1: Gọi Python để tạo SRT
        const pyResult = spawnSync("python", [scriptPath, mp3Path], { encoding: "utf-8" });
        
        if (pyResult.error || pyResult.status !== 0) {
            console.log(`   ⚠️ Lỗi tạo SRT cho ${file}. Skip.`);
            continue;
        }

        // BƯỚC 2: Đọc file SRT vừa tạo
        const lastSeg = getLastSegmentFromSRT(srtPath);
        if (!lastSeg) {
            // Dọn dẹp srt lỗi
            if (fs.existsSync(srtPath)) fs.unlinkSync(srtPath);
            continue;
        }

        // BƯỚC 3: Kiểm tra từ khóa
        const textLower = lastSeg.text.toLowerCase();
        const hasKeyword = KEYWORDS.some(k => textLower.includes(k));

        if (hasKeyword) {
            console.log(`   🚨 PHÁT HIỆN WATERMARK: "${lastSeg.text}" -> CẮT FILE ${file}`);
            logMessage += `✂️ Cắt: ${file} (Detect: "${lastSeg.text.substring(0,20)}...")\n`;

            // BƯỚC 4: Cắt file bằng FFmpeg
            const cutTime = lastSeg.startTimeSec;
            const tempPath = mp3Path.replace(".mp3", "_temp.mp3");
            try {
                const cmd = `ffmpeg -y -v quiet -i "${mp3Path}" -ss 0 -t ${cutTime} -c copy "${tempPath}"`;
                execSync(cmd);

                fs.unlinkSync(mp3Path);
                fs.renameSync(tempPath, mp3Path);
                cutCount++;
            } catch (e) {
                console.error(`   ❌ Lỗi FFmpeg ${file}:`, e.message);
            }
        }

        // Dọn dẹp
        if (fs.existsSync(srtPath)) fs.unlinkSync(srtPath);
    }

    const finalMsg = `🎉 Hoàn tất AutoCut! Đã xử lý ${cutCount} file chứa watermark.`;
    console.log(finalMsg);
    return logMessage + finalMsg;
}