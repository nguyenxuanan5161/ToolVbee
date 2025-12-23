// FILE: src/utils/autoCut.js
import fs from "fs";
import path from "path";
import { spawnSync, spawn, execSync } from "child_process";

// --- CẤU HÌNH QUEUE ---
let MAX_CONCURRENT_WORKERS = 2; // ⚡ Giới hạn 2 file chạy cùng lúc
let activeWorkers = 0;
const processingQueue = []; // Hàng đợi chứa các file cần xử lý
const KEYWORDS_FILE = path.resolve("src/configs/watermark_keywords.json");
const CACHE_FILE = "watermark_cache.json";

// --- CÁC HÀM HELPER GIỮ NGUYÊN ---
function getKeywords() {
    const defaultKeywords = ["vb chấm vn", "vbee", "tạch tù spích"];
    if (!fs.existsSync(KEYWORDS_FILE)) return defaultKeywords;
    try { return JSON.parse(fs.readFileSync(KEYWORDS_FILE)); } catch { return defaultKeywords; }
}

function srtTimeToSeconds(srtTime) {
    if(!srtTime) return 0;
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

function readCache(projectPath) {
    const cachePath = path.join(projectPath, CACHE_FILE);
    if (!fs.existsSync(cachePath)) return [];
    try { return JSON.parse(fs.readFileSync(cachePath, "utf-8")); } catch { return []; }
}

function writeCache(projectPath, newCacheData) {
    const cachePath = path.join(projectPath, CACHE_FILE);
    fs.writeFileSync(cachePath, JSON.stringify(newCacheData, null, 2), "utf-8");
}

// --- [UPDATED] XỬ LÝ KẾT QUẢ QUÉT ---
function processSrtResult(mp3Path, fileName) {
    const srtPath = mp3Path.replace(".mp3", ".srt");
    
    // 1. Parse toàn bộ SRT
    const segments = parseFullSrt(srtPath);
    
    // Xóa file SRT sau khi đọc xong để đỡ rác (hoặc comment dòng này nếu muốn giữ)
    if (fs.existsSync(srtPath)) fs.unlinkSync(srtPath);

    let fileStats = { size: 0, mtime: 0 };
    try {
        const stats = fs.statSync(mp3Path);
        fileStats.size = stats.size;
        fileStats.mtime = stats.mtimeMs;
    } catch {}

    if (segments.length > 0) {
        const keywords = getKeywords();
        let isSuspected = false;
        let suggestedCutTime = 0;
        let detectedKeyword = "";

        // 2. Ghép toàn bộ nội dung để hiển thị trên UI
        const fullTextContent = segments.map(s => s.text).join(" ");
        const textLower = fullTextContent.toLowerCase();

        // 3. Quét watermark
        // Logic: Tìm đoạn NÀO chứa watermark đầu tiên -> Đề xuất cắt tại đó
        for (const segment of segments) {
            const segTextLower = segment.text.toLowerCase();
            const foundKey = keywords.find(k => segTextLower.includes(k.toLowerCase()));
            
            if (foundKey) {
                isSuspected = true;
                detectedKeyword = foundKey;
                suggestedCutTime = segment.startSec; // Lấy thời gian bắt đầu của câu chứa WM
                break; // Tìm thấy cái đầu tiên là dừng để lấy điểm cắt an toàn nhất
            }
        }

        // Nếu không tìm thấy keyword cụ thể nhưng muốn lấy đoạn cuối làm default (như logic cũ)
        // thì giữ nguyên suggestedCutTime = 0 hoặc gán bằng segments cuối.
        // Ở đây ta chỉ flag isSuspected khi thực sự khớp từ khóa.

        return {
            fileName: fileName,
            filePath: mp3Path,
            fullText: fullTextContent, // Trả về nội dung đầy đủ
            cutTime: suggestedCutTime, // Thời điểm xuất hiện watermark (để cắt bỏ đoạn sau nó)
            timeStr: isSuspected ? new Date(suggestedCutTime * 1000).toISOString().substr(11, 8) : "N/A",
            isSuspected: isSuspected,
            detectedKeyword: detectedKeyword,
            checkedAt: new Date().toISOString(),
            fileSize: fileStats.size,
            fileMtime: fileStats.mtime
        };
    }
    return null;
}

// --- 1. SYNC ANALYZE (Cho nút bấm) ---
function analyzeFileSync(mp3Path) {
    const fileName = path.basename(mp3Path);
    const scriptPath = path.resolve("py_scripts/gen_srt.py");
    const pyResult = spawnSync("python", [scriptPath, mp3Path], { encoding: "utf-8" });
    if (pyResult.status !== 0) return null;
    return processSrtResult(mp3Path, fileName);
}

// --- 2. ASYNC ANALYZE (Cho chạy ngầm) ---
function analyzeFileAsync(mp3Path) {
    return new Promise((resolve) => {
        const fileName = path.basename(mp3Path);
        const scriptPath = path.resolve("py_scripts/gen_srt.py");
        const pyProcess = spawn("python", [scriptPath, mp3Path]);

        pyProcess.on("close", (code) => {
            if (code !== 0) resolve(null);
            else resolve(processSrtResult(mp3Path, fileName));
        });
        pyProcess.on("error", () => resolve(null));
    });
}

// --- USE CASE 1: BACKGROUND (KHI DOWNLOAD) ---
export function analyzeMp3Background(mp3Path, projectPath) {
    // 1. Đẩy vào hàng đợi
    processingQueue.push({ mp3Path, projectPath });
    console.log(`📥 [Queue] Đã thêm vào hàng đợi: ${path.basename(mp3Path)} (Pending: ${processingQueue.length})`);
    
    // 2. Kích hoạt xử lý
    processQueue();
}

// --- USE CASE 2: MANUAL SCAN (NÚT BẤM - ĐÃ SỬA LOGIC CHECK THAY ĐỔI) ---
export async function scanForWatermarks(targetDir) {
    const dirPath = path.resolve(targetDir);
    const realFiles = fs.readdirSync(dirPath).filter(f => f.endsWith(".mp3"));
    let cache = readCache(dirPath);
    
    // Danh sách các file cần quét lại (Thiếu hoặc Đã thay đổi)
    const filesToScan = [];

    realFiles.forEach(file => {
        const fullPath = path.join(dirPath, file);
        const cachedItem = cache.find(c => c.fileName === file);
        
        // Lấy thông tin file thực tế trên ổ cứng
        let currentStats = { size: -1, mtime: -1 };
        try {
            const s = fs.statSync(fullPath);
            currentStats.size = s.size;
            currentStats.mtime = s.mtimeMs;
        } catch {}

        // Kiểm tra điều kiện
        if (!cachedItem) {
            // Case 1: Chưa có trong cache
            filesToScan.push(file);
        } else {
            // Case 2: Có trong cache nhưng file đã bị đổi (khác size hoặc khác thời gian sửa)
            if (cachedItem.fileSize !== currentStats.size || cachedItem.fileMtime !== currentStats.mtime) {
                console.log(`♻️ File thay đổi: ${file} (Cũ: ${cachedItem.fileSize}b, Mới: ${currentStats.size}b)`);
                filesToScan.push(file);
            }
        }
    });

    if (filesToScan.length > 0) {
        console.log(`🕵️‍♀️ [Manual Scan] Quét ${filesToScan.length} file (Mới hoặc Thay đổi)...`);
        
        for (const file of filesToScan) {
            const fullPath = path.join(dirPath, file);
            // Xóa cache cũ của file này đi (nếu có)
            cache = cache.filter(c => c.fileName !== file);
            
            // Quét lại (Sync)
            const result = analyzeFileSync(fullPath);
            if (result) cache.push(result);
        }
        
        cache.sort((a, b) => a.fileName.localeCompare(b.fileName));
        writeCache(dirPath, cache);
    }

    // Dọn rác (xóa cache của file đã bị xóa khỏi ổ cứng)
    const validCache = cache.filter(item => fs.existsSync(item.filePath));
    if (validCache.length !== cache.length) writeCache(dirPath, validCache);

    return validCache;
}

// --- CUT FUNCTION ---
export async function cutSelectedFiles(filesToCut) {
    let successCount = 0;
    let errors = [];
    for (const item of filesToCut) {
        const { filePath, cutTime, fileName } = item;
        if (!fs.existsSync(filePath)) { errors.push(`${fileName}: 404`); continue; }
        const tempPath = filePath.replace(".mp3", "_temp.mp3");
        try {
            const cmd = `ffmpeg -y -v quiet -i "${filePath}" -ss 0 -t ${cutTime} -c copy "${tempPath}"`;
            execSync(cmd);
            
            fs.unlinkSync(filePath);
            fs.renameSync(tempPath, filePath);
            
            // [QUAN TRỌNG] Sau khi cắt xong, file bị thay đổi -> Cần update lại cache ngay
            // Nếu không lần sau scan nó lại báo file thay đổi và quét lại (dư thừa)
            const newStats = fs.statSync(filePath);
            
            // Tìm item trong cache và update stat mới
            // Lưu ý: Cần phải làm việc này trên file cache gốc, ở đây để đơn giản ta chỉ update logic cắt
            // Thực tế khi user bấm "Scan" lại lần nữa, nó sẽ tự update.
            
            successCount++;
        } catch (e) {
            errors.push(`${fileName}: FFmpeg Err`);
            if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
        }
    }
    return { successCount, errors };
}

/**
 * [MỚI] Hàm đọc toàn bộ file SRT và trả về mảng các câu
 * Return: Array [{ startSec: 10.5, text: "Nội dung câu..." }]
 */
function parseFullSrt(srtPath) {
    if (!fs.existsSync(srtPath)) return [];
    const content = fs.readFileSync(srtPath, "utf-8").trim();
    if (!content) return [];

    // Tách các block dựa trên dòng trống kép (đặc trưng của SRT)
    const blocks = content.split(/\n\s*\n/);
    const parsedData = [];

    blocks.forEach(block => {
        const lines = block.split("\n");
        if (lines.length >= 3) {
            // Dòng 1: Index (bỏ qua)
            // Dòng 2: Time (00:00:00,000 --> 00:00:05,000)
            const timeLine = lines[1];
            // Dòng 3 trở đi: Text
            const textLines = lines.slice(2).join(" ").trim();
            
            const startTimeStr = timeLine.split("-->")[0].trim();
            
            if (textLines) {
                parsedData.push({
                    startSec: srtTimeToSeconds(startTimeStr),
                    timeStr: startTimeStr,
                    text: textLines
                });
            }
        }
    });

    return parsedData;
}

// --- CORE: HỆ THỐNG QUEUE ---

// [MỚI] Hàm cập nhật giới hạn worker từ bên ngoài
export function setWorkerLimit(limit) {
    const newLimit = parseInt(limit);
    if (newLimit > 0) {
        MAX_CONCURRENT_WORKERS = newLimit;
        console.log(`⚙️ [AutoCut] Đã cập nhật giới hạn luồng AI: ${MAX_CONCURRENT_WORKERS}`);
        // Kích hoạt lại queue ngay lập tức (phòng trường hợp đang bị tắc do limit cũ thấp)
        processQueue();
    }
}

// Hàm xử lý hàng đợi
async function processQueue() {
    // Nếu số worker đang chạy >= Giới hạn HOẶC Hàng đợi rỗng -> Dừng
    if (activeWorkers >= MAX_CONCURRENT_WORKERS || processingQueue.length === 0) {
        return;
    }

    // Lấy 1 task ra khỏi hàng đợi
    const task = processingQueue.shift();
    activeWorkers++;

    try {
        const { mp3Path, projectPath } = task;
        
        // Chạy phân tích (Tạo SRT + Scan watermark)
        const resultItem = await analyzeFileAsync(mp3Path);

        if (resultItem) {
            // Cập nhật Cache ngay lập tức
            const currentCache = readCache(projectPath);
            // Xóa kết quả cũ nếu có
            const newCache = currentCache.filter(i => i.fileName !== resultItem.fileName);
            newCache.push(resultItem);
            newCache.sort((a, b) => a.fileName.localeCompare(b.fileName));
            writeCache(projectPath, newCache);

            if (resultItem.isSuspected) {
                console.log(`🚩 [AutoCut] PHÁT HIỆN WATERMARK: ${resultItem.fileName}`);
            }
        }
    } catch (e) {
        console.error("Queue Error:", e);
    } finally {
        activeWorkers--;
        // Gọi đệ quy để xử lý task tiếp theo trong hàng đợi
        processQueue(); 
    }
}