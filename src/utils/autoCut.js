import fs from "fs";
import path from "path";
import { spawnSync, execSync } from "child_process";

// CẤU HÌNH: Điền đường dẫn thư mục chứa MP3 cần xử lý
const TARGET_FOLDER = `D:\\Workspace\\Tools\\ToolVbeePro\\projects\\20251213_1443_Story`;

// Các từ khóa cần tìm để xóa (viết thường)
const KEYWORDS = ["vb chấm vn", "vbee", "công nghệ ai", "tổng hợp từ"];

/**
 * Hàm đổi timestamp SRT (00:00:25,940) sang giây (25.94)
 */
function srtTimeToSeconds(srtTime) {
    const parts = srtTime.split(":");
    const secondsParts = parts[2].split(",");
    
    const h = parseInt(parts[0]);
    const m = parseInt(parts[1]);
    const s = parseInt(secondsParts[0]);
    const ms = parseInt(secondsParts[1]);

    return (h * 3600) + (m * 60) + s + (ms / 1000);
}

/**
 * Hàm phân tích file SRT để lấy câu cuối cùng
 */
function getLastSegmentFromSRT(srtPath) {
    if (!fs.existsSync(srtPath)) return null;
    
    const content = fs.readFileSync(srtPath, "utf-8").trim();
    if (!content) return null;

    // Tách các block bằng 2 dấu xuống dòng
    const blocks = content.split(/\n\s*\n/);
    const lastBlock = blocks[blocks.length - 1];

    if (!lastBlock) return null;

    // Cấu trúc block: 
    // Dòng 1: Index
    // Dòng 2: Time --> Time
    // Dòng 3+: Text
    const lines = lastBlock.split("\n");
    if (lines.length < 3) return null;

    const timeLine = lines[1]; // Vd: 00:00:25,940 --> 00:00:29,940
    const textLines = lines.slice(2).join(" "); // Nối các dòng text lại

    // Lấy thời gian bắt đầu
    const startTimeStr = timeLine.split("-->")[0].trim();
    
    return {
        startTimeStr: startTimeStr,
        startTimeSec: srtTimeToSeconds(startTimeStr),
        text: textLines.trim()
    };
}

async function processFolder() {
    const dirPath = path.resolve(TARGET_FOLDER);
    
    if (!fs.existsSync(dirPath)) {
        console.error("❌ Không tìm thấy thư mục:", dirPath);
        return;
    }

    const files = fs.readdirSync(dirPath).filter(f => f.endsWith(".mp3"));
    console.log(`📂 Tìm thấy ${files.length} file MP3. Bắt đầu xử lý...`);
    console.log("---------------------------------------------------");

    for (const file of files) {
        const mp3Path = path.join(dirPath, file);
        const srtPath = path.join(dirPath, file.replace(".mp3", ".srt"));
        const scriptPath = path.resolve("py_scripts/gen_srt.py");

        console.log(`\n🎧 Đang xử lý: ${file}`);

        // BƯỚC 1: Gọi Python để tạo SRT
        // (Dùng spawnSync để đợi Python chạy xong mới làm tiếp)
        console.log("   ➤ Đang tạo SRT...");
        const pyResult = spawnSync("python", [scriptPath, mp3Path], { encoding: "utf-8" });
        
        if (pyResult.error || pyResult.status !== 0) {
            console.log("   ⚠️ Lỗi tạo SRT. Bỏ qua file này.");
            continue;
        }

        // BƯỚC 2: Đọc file SRT vừa tạo và lấy câu cuối
        const lastSeg = getLastSegmentFromSRT(srtPath);
        if (!lastSeg) {
            console.log("   ⚠️ File SRT rỗng hoặc lỗi.");
            continue;
        }

        console.log(`   📝 Câu cuối: [${lastSeg.startTimeStr}] "${lastSeg.text}"`);

        // BƯỚC 3: Kiểm tra từ khóa
        const textLower = lastSeg.text.toLowerCase();
        const hasKeyword = KEYWORDS.some(k => textLower.includes(k));

        if (hasKeyword) {
            console.log(`   🚨 PHÁT HIỆN WATERMARK ("${lastSeg.text}") -> CẮT!`);
            
            // BƯỚC 4: Cắt file bằng FFmpeg
            const cutTime = lastSeg.startTimeSec; // Cắt ngay tại điểm bắt đầu câu nói
            const tempPath = mp3Path.replace(".mp3", "_temp.mp3");

            try {
                // Lệnh ffmpeg: -ss 0 -t [giây] -c copy
                const cmd = `ffmpeg -y -v quiet -i "${mp3Path}" -ss 0 -t ${cutTime} -c copy "${tempPath}"`;
                execSync(cmd);

                // Ghi đè file gốc
                fs.unlinkSync(mp3Path);
                fs.renameSync(tempPath, mp3Path);
                console.log(`   ✅ Đã cắt xong file gốc.`);
            } catch (e) {
                console.error("   ❌ Lỗi khi cắt ffmpeg:", e.message);
            }

        } else {
            console.log("   ✅ Sạch (Không chứa từ khóa). Skip.");
        }

        // Dọn dẹp: Xóa file SRT cho gọn
        if (fs.existsSync(srtPath)) fs.unlinkSync(srtPath);
    }

    console.log("\n🎉 HOÀN TẤT TOÀN BỘ!");
}

processFolder();