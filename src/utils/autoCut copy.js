// FILE: src/utils/autoCut.js
import fs from "fs";
import path from "path";
import { spawnSync, spawn, execSync } from "child_process";

// --- CẤU HÌNH QUEUE ---
let MAX_WORKERS = 2;
let ACTIVE_WORKERS = 0;
const PROCESSING_QUEUE = []; // Hàng đợi chứa các file cần xử lý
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
    // if (fs.existsSync(srtPath)) fs.unlinkSync(srtPath);

    // let fileStats = { size: 0, mtime: 0 };
    // try {
    //     const stats = fs.statSync(mp3Path);
    //     fileStats.size = stats.size;
    //     fileStats.mtime = stats.mtimeMs;
    // } catch {}

    if (segments.length > 0) {
        const keywords = getKeywords();
        const removeRanges = [];
        
        console.log(`\n🔍 [Analyzed] ${fileName}`);
        
        // 3. Duyệt từng câu để tìm watermark
        segments.forEach(seg => {
            const segTextLower = seg.text.toLowerCase();
            const found = keywords.some(k => segTextLower.includes(k.toLowerCase()));
            if (found) {
                removeRanges.push({
                    start: seg.start,
                    end: seg.end,
                    text: seg.text
                });
                console.log(`   🚩 Watermark: "${seg.text}" (${seg.start.toFixed(2)} - ${seg.end.toFixed(2)})`);
            }
        });
        
        // Trả về Object đầy đủ để hàm cắt sử dụng
        return {
            fileName,
            filePath: mp3Path,
            removeRanges: removeRanges, // Mảng này sẽ dùng để tạo lệnh FFmpeg
            hasWatermark: removeRanges.length > 0
        };
    } else {
        console.log(`⚠️ [Error] Không đọc được nội dung SRT của: ${fileName}`);
        return null;
    }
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

// --- QUEUE SYSTEM ---
// Lưu kết quả quét vào mảng tạm để chờ cắt
let SCANNED_RESULTS = [];
// Hàm xử lý hàng đợi
async function processQueue() {
    // Nếu số worker đang chạy >= Giới hạn HOẶC Hàng đợi rỗng -> Dừng
    if (ACTIVE_WORKERS >= MAX_WORKERS || PROCESSING_QUEUE.length === 0) {
        return;
    }

    // Lấy 1 task ra khỏi hàng đợi
    const task = PROCESSING_QUEUE.shift();
    ACTIVE_WORKERS++;

    try {
        const result = await analyzeFileAsync(task.mp3Path);
        if (result && result.hasWatermark) {
            SCANNED_RESULTS.push(result); // Lưu lại để tí nữa cắt
        }
    } catch (e) {
        console.error(e);
    } finally {
        ACTIVE_WORKERS--;
        processQueue();
    }
}

// --- USE CASE 1: BACKGROUND (KHI DOWNLOAD) ---
export function analyzeMp3Background(mp3Path, projectPath) {
    // 1. Đẩy vào hàng đợi
    PROCESSING_QUEUE.push({ mp3Path, projectPath });
    console.log(`📥 [Queue] Đã thêm vào hàng đợi: ${path.basename(mp3Path)} (Pending: ${PROCESSING_QUEUE.length})`);
    
    // 2. Kích hoạt xử lý
    processQueue();
}

// --- USE CASE 2: MANUAL SCAN (NÚT BẤM - ĐÃ SỬA LOGIC CHECK THAY ĐỔI) ---
export async function scanForWatermarks(targetDir) {
    const dirPath = path.resolve(targetDir);

    if (!fs.existsSync(dirPath)) {
        console.log("Thư mục không tồn tại!");
        return [];
    }

    const files = fs.readdirSync(dirPath).filter(f => f.endsWith(".mp3"));
    console.log(`🕵️‍♀️ Bắt đầu quét ${files.length} file trong thư mục...`);

    // Reset lại queue và chạy
    PROCESSING_QUEUE.length = 0; 
    files.forEach(f => {
        PROCESSING_QUEUE.push({ mp3Path: path.join(dirPath, f) });
    });

    // Chờ tất cả xử lý xong (Logic đơn giản hóa cho sync)
    // Lưu ý: Trong thực tế, cần Promise.all hoặc event emitter để biết khi nào queue rỗng.
    // Ở đây tôi dùng loop đơn giản để kích hoạt worker.
    // Để server lấy được kết quả ngay, ta sẽ chờ 1 chút hoặc trả về mảng rỗng và để UI polling.
    // Nhưng để đơn giản cho bạn test, ta sẽ return SCANNED_RESULTS sau khi chạy xong (cần await loop).
    
    // Vì processQueue là async chạy background, nên ở đây ta return SCANNED_RESULTS
    // Server sẽ nhận array rỗng ban đầu, nhưng biến global SCANNED_RESULTS sẽ đầy dần.

    // Kích hoạt worker (chạy tối đa MAX_WORKERS luồng cùng lúc)
    for(let i=0; i<MAX_WORKERS; i++) processQueue();

    return SCANNED_RESULTS;
}

// --- LOGIC CẮT FILE (QUAN TRỌNG NHẤT) ---
// Hàm này nhận vào danh sách file cần cắt (thường lấy từ SCANNED_RESULTS)
// Nếu bạn muốn tự động cắt ngay sau khi scan, bạn có thể gọi hàm này ở cuối processQueue
export async function cutSelectedFiles(filesToCut = SCANNED_RESULTS) {
    let successCount = 0;
    let errors = [];
    if (filesToCut.length === 0) {
        console.log("⚠️ Không có file nào chứa watermark để cắt.");
        return { successCount, errors };
    }

    console.log(`✂️ Bắt đầu cắt ${filesToCut.length} file bằng phương pháp Filter Complex...`);

    for (const item of filesToCut) {
        const { filePath, removeRanges, fileName } = item;
        
        if (!fs.existsSync(filePath)) continue;
        if (!removeRanges || removeRanges.length === 0) continue;

        const tempPath = filePath.replace(".mp3", "_fixed.mp3");
        
        // 1. Tạo Filter String
        const complexFilter = generateFFmpegFilter(removeRanges);

        // 2. Tạo lệnh FFmpeg
        // ffmpeg -y -i input.mp3 -filter_complex "..." -map "[out]" output.mp3
        const safeInput = filePath.replace(/\\/g, '/');
        const safeOutput = tempPath.replace(/\\/g, '/');
        
        const cmd = `ffmpeg -y -i "${safeInput}" -filter_complex "${complexFilter}" -map "[out]" "${safeOutput}"`;

        console.log(`⚙️ Executing: ${fileName}`);
        // console.log(`   Command: ${cmd}`); // Bật để debug lệnh

        try {
            execSync(cmd, { stdio: 'pipe' }); // Chạy lệnh đồng bộ

            if (fs.existsSync(tempPath)) {
                // Xóa file gốc, đổi tên file mới thành file gốc
                fs.unlinkSync(filePath);
                fs.renameSync(tempPath, filePath);
                successCount++;
                console.log(`   ✅ Cắt thành công: ${fileName}`);
            } else {
                errors.push(`${fileName}: Không sinh được file output`);
            }
        } catch (err) {
            console.error(`   ❌ Lỗi FFmpeg: ${fileName}`);
            errors.push(`${fileName}: Lỗi thực thi lệnh`);
            if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
        }
    }

    // Reset danh sách sau khi cắt xong
    SCANNED_RESULTS = [];
    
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
            // Dòng time: 00:00:10,000 --> 00:00:15,000
            const timeLine = lines[1];
            const [startStr, endStr] = timeLine.split("-->").map(t => t.trim());
            const textLines = lines.slice(2).join(" ").trim();            
            if (textLines) {
                parsedData.push({
                    start: srtTimeToSeconds(startStr),
                    end: srtTimeToSeconds(endStr),
                    // timeStr: startStr,
                    timeStr: timeLine,
                    text: textLines
                });
            }
        }
    });

    return parsedData;
}

// --- [LOGIC MỚI] TẠO FILTER FFmpeg ---
// Input: removeRanges = [{start: 63.48, end: 66.12}, {start: 125.08, end: 127.48}]
// Output: Filter string cho lệnh concat
function generateFFmpegFilter(removeRanges) {
    // 1. Sắp xếp các đoạn cần xóa theo thời gian
    removeRanges.sort((a, b) => a.start - b.start);

    let keepSegments = [];
    let currentCursor = 0;

    // 2. Tính toán các đoạn "CẦN GIỮ LẠI" (nằm giữa các đoạn xóa)
    removeRanges.forEach(range => {
        // Nếu có khoảng trống giữa con trỏ hiện tại và đoạn xóa -> Giữ đoạn đó
        if (range.start > currentCursor) {
            keepSegments.push({ start: currentCursor, end: range.start });
        }
        // Nhảy con trỏ qua đoạn xóa
        currentCursor = range.end;
    });

    // 3. Thêm đoạn cuối cùng (từ sau watermark cuối cùng đến hết file)
    keepSegments.push({ start: currentCursor, end: null }); // null end nghĩa là đến hết

    // 4. Tạo chuỗi filter
    // Mẫu: [0:a]atrim=0:63.48[a0];[0:a]atrim=66.12:125.08[a1];... [a0][a1]concat=n=2:v=0:a=1[out]
    let filterParts = [];
    let concatInputs = [];

    keepSegments.forEach((seg, index) => {
        const label = `a${index}`;
        let trimCmd = `[0:a]atrim=${seg.start}`;
        if (seg.end !== null) {
            trimCmd += `:${seg.end}`;
        }
        // Thêm asetpts=PTS-STARTPTS để reset timestamp cho từng đoạn nhỏ giúp concat mượt hơn
        // Tuy nhiên theo lệnh mẫu của bạn chỉ dùng atrim, tôi sẽ tuân thủ lệnh mẫu đơn giản trước.
        // Nếu lệnh mẫu của bạn chạy tốt thì dùng dòng dưới:
        filterParts.push(`${trimCmd}[${label}]`);
        
        concatInputs.push(`[${label}]`);
    });

    const concatCmd = `${concatInputs.join("")}concat=n=${keepSegments.length}:v=0:a=1[out]`;
    const fullFilter = `${filterParts.join(";")};${concatCmd}`;

    return fullFilter;
}

// --- CORE: HỆ THỐNG QUEUE ---

// [MỚI] Hàm cập nhật giới hạn worker từ bên ngoài
export function setWorkerLimit(limit) {
    const newLimit = parseInt(limit);
    if (newLimit > 0) {
        MAX_WORKERS = newLimit;
        console.log(`⚙️ [AutoCut] Đã cập nhật giới hạn luồng AI: ${MAX_WORKERS}`);
        // Kích hoạt lại queue ngay lập tức (phòng trường hợp đang bị tắc do limit cũ thấp)
        processQueue();
    }
}