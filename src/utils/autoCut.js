// FILE: src/utils/autoCut.js
import fs from "fs";
import path from "path";
import { spawnSync, spawn, execSync } from "child_process";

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

// --- [MỚI] HÀM XỬ LÝ KẾT QUẢ & LẤY THÔNG TIN FILE ---
function processSrtResult(mp3Path, fileName) {
    const srtPath = mp3Path.replace(".mp3", ".srt");
    const lastSeg = getLastSegmentFromSRT(srtPath);
    if (fs.existsSync(srtPath)) fs.unlinkSync(srtPath);

    // Lấy thông tin file hiện tại để lưu vào cache
    let fileStats = { size: 0, mtime: 0 };
    try {
        const stats = fs.statSync(mp3Path);
        fileStats.size = stats.size;
        fileStats.mtime = stats.mtimeMs; // Thời gian sửa đổi (dạng số)
    } catch {}

    if (lastSeg) {
        const currentKeywords = getKeywords();
        const textLower = lastSeg.text.toLowerCase();
        const isSuspected = currentKeywords.some(k => textLower.includes(k.toLowerCase()));
        
        return {
            fileName: fileName,
            filePath: mp3Path,
            lastText: lastSeg.text,
            cutTime: lastSeg.startTimeSec,
            timeStr: lastSeg.startTimeStr,
            isSuspected: isSuspected,
            checkedAt: new Date().toISOString(),
            // [MỚI] Lưu thêm dấu vân tay của file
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
    analyzeFileAsync(mp3Path).then(resultItem => {
        if (resultItem) {
            const currentCache = readCache(projectPath);
            const newCache = currentCache.filter(i => i.fileName !== resultItem.fileName);
            newCache.push(resultItem);
            newCache.sort((a, b) => a.fileName.localeCompare(b.fileName));
            writeCache(projectPath, newCache);
            if (resultItem.isSuspected) console.log(`🚩 [AutoCut-BG] PHÁT HIỆN: ${resultItem.fileName}`);
        }
    });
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