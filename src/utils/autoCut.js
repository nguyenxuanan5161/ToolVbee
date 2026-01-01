// FILE: src/utils/autoCut.js
import fs from "fs";
import path from "path";
import { spawnSync, spawn, execSync } from "child_process";
import { toNonAccentVietnamese } from "./fileHelper.js";

// --- CẤU HÌNH ---
const CACHE_FILE = "watermark_cache.json";
const KEYWORDS_FILE = path.resolve("src/configs/watermark_keywords.json");
let MAX_CONCURRENT = 2; // Giới hạn số luồng chạy cùng lúc
let ACTIVE_WORKERS = 0;
const PROCESSING_QUEUE = [];
let IO_INSTANCE = null; // Biến giữ socket server
let onQueueDrainCallback = null; // Callback khi hàng đợi sạch bách

// [THÊM HÀM ĐĂNG KÝ CALLBACK]
export function setOnQueueDrain(cb) {
    onQueueDrainCallback = cb;
}

// [THÊM HÀM CHECK ĐỘ DÀI HÀNG ĐỢI]
export function getQueueLength() {
    return PROCESSING_QUEUE.length + ACTIVE_WORKERS;
}

// --- [MỚI] HÀM LẤY TRẠNG THÁI TOÀN BỘ FILE TRONG PROJECT ---
export function getProjectScanStatus(projectPath) {
    const dirPath = path.resolve(projectPath);
    if (!fs.existsSync(dirPath)) return [];

    const allMp3 = fs.readdirSync(dirPath).filter(f => f.endsWith(".mp3"));
    const cache = readCache(dirPath);

    const statusList = allMp3.map(fileName => {
        const filePath = path.join(dirPath, fileName);
        let stats = { size: 0, mtime: 0 };
        try {
            const s = fs.statSync(filePath);
            stats = { size: s.size, mtime: s.mtimeMs };
        } catch {}

        // Tìm trong cache
        const cached = cache.find(c => c.fileName === fileName);
        
        // Logic kiểm tra xem file đã được scan chưa và còn hợp lệ không
        const isScanned = cached && cached.fileSize === stats.size; // Check size thôi cho nhanh

        if (isScanned) {
            return {
                ...cached,
                status: 'done' // Đã xong
            };
        } else {
            return {
                fileName,
                filePath,
                status: 'pending', // Chưa scan
                hasWatermark: false,
                isSuspected: false,
                fullText: ""
            };
        }
    });

    // Sắp xếp: Đang chạy/Pending lên đầu, sau đó đến Suspected, cuối cùng là Clean
    // Nhưng bạn muốn Clean mờ đi và để cuối -> Sẽ xử lý sort ở Frontend cho linh hoạt
    return statusList;
}

// [MỚI] Hàm kích hoạt scan cho danh sách file được chọn thủ công
export function triggerManualScan(filePaths) {
    let count = 0;
    filePaths.forEach(p => {
        if (fs.existsSync(p)) {
            // Gọi hàm có sẵn để đẩy vào Queue
            analyzeMp3Background(p, path.dirname(p));
            count++;
        }
    });
    return count;
}

// Hàm nhận IO từ Server.js
export function setSocketIo(io) {
    IO_INSTANCE = io;
}

// --- HELPER: Cache System ---
function readCache(projectPath) {
  const cachePath = path.join(projectPath, CACHE_FILE);
  if (!fs.existsSync(cachePath)) return [];
  try {
    return JSON.parse(fs.readFileSync(cachePath, "utf-8"));
  } catch {
    return [];
  }
}

function writeCache(projectPath, data) {
  const cachePath = path.join(projectPath, CACHE_FILE);
  fs.writeFileSync(cachePath, JSON.stringify(data, null, 2), "utf-8");
}

function getKeywords() {
  const defaultKeywords = ["vb chấm vn", "vbee", "tạch tù spích"];
  if (!fs.existsSync(KEYWORDS_FILE)) return defaultKeywords;
  try {
    return JSON.parse(fs.readFileSync(KEYWORDS_FILE));
  } catch {
    return defaultKeywords;
  }
}

function srtTimeToSeconds(srtTime) {
  if (!srtTime || typeof srtTime !== "string") return 0;
  try {
    const parts = srtTime.split(":");
    if (parts.length < 3) return 0;
    const secondsParts = parts[2].split(",");
    if (secondsParts.length < 1) return 0;
    const h = parseInt(parts[0]) || 0;
    const m = parseInt(parts[1]) || 0;
    const s = parseInt(secondsParts[0]) || 0;
    const ms = parseInt(secondsParts[1]) || 0;
    return h * 3600 + m * 60 + s + ms / 1000;
  } catch (e) {
    return 0;
  }
}

// --- HELPER: Parse SRT ---
function parseFullSrt(srtPath) {
  if (!fs.existsSync(srtPath)) return [];
  try {
    const content = fs.readFileSync(srtPath, "utf-8").trim();
    if (!content) return [];
    const blocks = content.split(/\n\s*\n/);
    const parsedData = [];
    blocks.forEach((block) => {
      const lines = block.split("\n");
      if (lines.length >= 3) {
        const timeLine = lines[1];
        if (timeLine && timeLine.includes("-->")) {
          const [startStr, endStr] = timeLine.split("-->").map((t) => t.trim());
          const textLines = lines.slice(2).join(" ").trim();
          if (textLines) {
            parsedData.push({
              start: srtTimeToSeconds(startStr),
              end: srtTimeToSeconds(endStr),
              text: textLines,
              timeStr: timeLine, // <--- THÊM DÒNG NÀY (QUAN TRỌNG)
            });
          }
        }
      }
    });
    return parsedData;
  } catch (e) {
    console.error(`⚠️ Lỗi đọc file SRT: ${path.basename(srtPath)}`, e.message);
    return [];
  }
}

// --- CORE 1: PHÂN TÍCH 1 FILE ---
async function analyzeOneFile(mp3Path) {
  const fileName = path.basename(mp3Path);
  const srtPath = mp3Path.replace(".mp3", ".srt");
  const scriptPath = path.resolve("py_scripts/gen_srt.py");
  const startTime = Date.now();

  // Lấy thông tin file để lưu cache (size + mtime)
  let stats = { size: 0, mtime: 0 };
  try {
    const s = fs.statSync(mp3Path);
    stats.size = s.size;
    stats.mtime = s.mtimeMs;
  } catch (e) {
    return null;
  }

  // 1. Chạy Python Gen SRT
  const runPython = () =>
    new Promise((resolve) => {
      const pyProcess = spawn("python", [scriptPath, mp3Path]);
      pyProcess.on("close", (code) => resolve(code === 0));
      pyProcess.on("error", () => resolve(false));
    });

  const isSuccess = await runPython();
  if (!isSuccess) return null;

  // 2. Đọc SRT & Check Watermark
  const segments = parseFullSrt(srtPath);
  const keywords = getKeywords();
  const removeRanges = [];

  let fullTextArr = [];

  segments.forEach((seg) => {
    fullTextArr.push(seg.text);
    const found = keywords.some((k) =>
      seg.text.toLowerCase().includes(k.toLowerCase())
    );
    if (found) {
      removeRanges.push({
        start: seg.start,
        end: seg.end,
        text: seg.text,
        timeStr: seg.timeStr,
      });
    }
  });

  const endTime = Date.now();
  const duration = ((endTime - startTime) / 1000).toFixed(2);

  if (removeRanges.length > 0) {
    console.log(
      `🚩 [New Scan] ${fileName} (${duration}s) - ${removeRanges.length} lỗi.`
    );
  }

  return {
    fileName,
        filePath: mp3Path,
        fileSize: stats.size,   
        fileMtime: stats.mtime, 
        removeRanges,
        
        // 👇 CÁC TRƯỜNG QUAN TRỌNG CẦN BỔ SUNG 👇
        hasWatermark: removeRanges.length > 0,
        isSuspected: removeRanges.length > 0, 
        timeStr: removeRanges.length > 0 ? removeRanges[0].timeStr.split('-->')[0].trim() : "N/A",
        fullText: fullTextArr.join("\n"), // Dòng này giờ đã đúng cú pháp
        checkedAt: new Date().toISOString()
  };
}

// --- CORE 2: LIMITER ---
async function mapWithLimit(items, limit, asyncFn) {
  const results = [];
  const executing = [];
  for (const item of items) {
    const p = asyncFn(item).then((res) => results.push(res));
    executing.push(p);
    const clean = () => executing.splice(executing.indexOf(p), 1);
    p.then(clean).catch(clean);
    if (executing.length >= limit) await Promise.race(executing);
  }
  await Promise.all(executing);
  return results;
}

// --- CORE 3: FFmpeg FILTER ---
function generateFFmpegFilter(removeRanges) {
  removeRanges.sort((a, b) => a.start - b.start);
  let keepSegments = [];
  let currentCursor = 0;
  removeRanges.forEach((range) => {
    if (range.start > currentCursor) {
      keepSegments.push({ start: currentCursor, end: range.start });
    }
    currentCursor = range.end;
  });
  keepSegments.push({ start: currentCursor, end: null });

  let filterParts = [];
  let concatInputs = [];
  keepSegments.forEach((seg, index) => {
    const label = `a${index}`;
    let trimCmd = `[0:a]atrim=${seg.start}`;
    if (seg.end !== null) trimCmd += `:${seg.end}`;
    filterParts.push(`${trimCmd},asetpts=PTS-STARTPTS[${label}]`);
    concatInputs.push(`[${label}]`);
  });
  const concatCmd = `${concatInputs.join("")}concat=n=${
    keepSegments.length
  }:v=0:a=1[out]`;
  return `${filterParts.join(";")};${concatCmd}`;
}

// ============================================================
// PUBLIC API (LOGIC CHUẨN)
// ============================================================

export async function scanForWatermarks(targetDir) {
  const dirPath = path.resolve(targetDir);
  if (!fs.existsSync(dirPath)) return [];

  const allFiles = fs.readdirSync(dirPath).filter((f) => f.endsWith(".mp3"));
  let cache = readCache(dirPath);

  const filesToScan = []; // Danh sách cần chạy AI
  const filesUsingCache = []; // Danh sách dùng lại kết quả cũ

  // 1. Phân loại file (Scan mới hay dùng Cache)
  allFiles.forEach((file) => {
    const fullPath = path.join(dirPath, file);
    try {
      const stats = fs.statSync(fullPath);
      const cachedItem = cache.find((c) => c.fileName === file);

      // Logic: Nếu KHÔNG CÓ trong cache HOẶC (CÓ nhưng khác size/mtime)
      if (
        !cachedItem ||
        cachedItem.fileSize !== stats.size ||
        cachedItem.fileMtime !== stats.mtimeMs
      ) {
        filesToScan.push(fullPath);
      } else {
        // File chưa đổi -> Dùng Cache
        filesUsingCache.push(cachedItem);
      }
    } catch {}
  });

  console.log(
    `📊 Tổng: ${allFiles.length} | Dùng Cache: ${filesUsingCache.length} | Quét Mới: ${filesToScan.length}`
  );

  let newResults = [];

  // 2. Chạy quét cho những file cần thiết
  if (filesToScan.length > 0) {
    console.log(
      `⏱️ Bắt đầu quét ${filesToScan.length} file mới (Max: ${MAX_CONCURRENT})...`
    );
    const totalStart = Date.now();

    newResults = await mapWithLimit(
      filesToScan,
      MAX_CONCURRENT,
      analyzeOneFile
    );

    const totalEnd = Date.now();
    console.log(
      `🏁 Quét mới hoàn tất trong ${((totalEnd - totalStart) / 1000).toFixed(
        2
      )}s`
    );
  }

  // 3. Gộp kết quả (Cache cũ + Kết quả mới)
  // Lưu ý: newResults có thể chứa null nếu lỗi, cần filter
  const validNewResults = newResults.filter((r) => r !== null);

  // Cập nhật Cache: Xóa những entry cũ của file vừa quét lại, thêm entry mới
  validNewResults.forEach((newItem) => {
    cache = cache.filter((c) => c.fileName !== newItem.fileName); // Xóa cũ
    cache.push(newItem); // Thêm mới
  });

  // Sắp xếp và lưu file cache
  cache.sort((a, b) => a.fileName.localeCompare(b.fileName));
  writeCache(dirPath, cache);

  // Dọn dẹp cache (bỏ những file không còn trên ổ cứng)
  const finalCache = cache.filter((item) => fs.existsSync(item.filePath));
  if (finalCache.length !== cache.length) writeCache(dirPath, finalCache);

  // [QUAN TRỌNG] Trả về DANH SÁCH ĐẦY ĐỦ các file có watermark (từ cả Cache và Scan mới)
  // Để giao diện hiển thị danh sách đầy đủ cho người dùng
  const filesWithWatermark = finalCache.filter((item) => item.hasWatermark);

  console.log(
    `✅ Trả về giao diện: ${filesWithWatermark.length} file có watermark.`
  );
  return filesWithWatermark;
}

export async function cutSelectedFiles(filesToCut) {
  if (!filesToCut || filesToCut.length === 0)
    return { successCount: 0, errors: [] };

  console.log(`✂️ Đang cắt ${filesToCut.length} file...`);
  let successCount = 0;
  let errors = [];

  for (const item of filesToCut) {
    const { filePath, removeRanges, fileName } = item;
    const dir = path.dirname(filePath);

    const originalName = path.basename(filePath);
    const baseName = path.parse(originalName).name;

    // base ASCII cho ffmpeg
    const safeBase = toNonAccentVietnamese(baseName);

    const inputPath = path.join(dir, `${safeBase}_input.mp3`);
    const outputPath = path.join(dir, `${safeBase}_output.mp3`);

    try {
      // 1️⃣ Rename file gốc → input ASCII
      fs.renameSync(filePath, inputPath);

      // 2️⃣ Build filter
      const complexFilter = generateFFmpegFilter(removeRanges);

      // 3️⃣ Chạy ffmpeg (ASCII only)
      const cmd = `ffmpeg -y -i "${inputPath}" -filter_complex "${complexFilter}" -map "[out]" "${outputPath}"`;
      execSync(cmd, { stdio: "pipe" });

      // 4️⃣ Xóa input ASCII
      fs.unlinkSync(inputPath);

      // 5️⃣ Trả output về tên gốc (có dấu)
      fs.renameSync(outputPath, filePath);

      successCount++;
      console.log(`   ✅ Fixed: ${fileName}`);
    } catch (e) {
      console.error(`   ❌ Error ${fileName}:`, e.message);

      // Khôi phục nếu lỗi
      if (fs.existsSync(inputPath) && !fs.existsSync(filePath)) {
        fs.renameSync(inputPath, filePath);
      }

      if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);

      errors.push(fileName);
    }
  }

  return { successCount, errors };
}

export function analyzeMp3Background(mp3Path, projectPath) {
  // Đẩy vào hàng đợi
  PROCESSING_QUEUE.push({ mp3Path, projectPath });
  console.log(`📥 [Queue] Đã thêm vào hàng đợi Scan: ${path.basename(mp3Path)}`);

  // Tính toán số lượng còn lại
  const remaining = PROCESSING_QUEUE.length;

  // Log ra console server để bạn dễ theo dõi
  console.log(`📥 [Queue] +1 File: ${path.basename(mp3Path)} (Tổng chờ: ${remaining})`);

  // Bắn socket báo UI cập nhật số lượng pending ngay lập tức
  if (IO_INSTANCE) {
      IO_INSTANCE.emit('log_message', `📥 Đã thêm vào hàng đợi Scan: ${path.basename(mp3Path)} (Còn lại: ${remaining})`);
  }

  // Kích hoạt xử lý
  processQueue();
}

export function setWorkerLimit(limit) {
    MAX_CONCURRENT = parseInt(limit) || 2;
    console.log(`⚙️ [AutoCut] Đã cập nhật giới hạn luồng AI: ${MAX_CONCURRENT}`);
    processQueue(); // Kích hoạt lại nếu đang bị tắc
}

// --- LOGIC HÀNG ĐỢI ---
async function processQueue() {
  // Cập nhật số lượng lên UI mỗi khi hàm này chạy (bất kể thêm vào hay lấy ra)
  if (IO_INSTANCE) {
      const totalPending = PROCESSING_QUEUE.length + ACTIVE_WORKERS;
      IO_INSTANCE.emit('queue_update', totalPending);
  }

  // 1. Kiểm tra điều kiện dừng
    if (PROCESSING_QUEUE.length === 0) {
      // Nếu không còn worker nào đang chạy -> Hàng đợi sạch sành sanh
        if (ACTIVE_WORKERS === 0 && onQueueDrainCallback) {
            onQueueDrainCallback(); 
        }
        // Nếu queue rỗng nhưng vẫn còn worker đang chạy (ACTIVE_WORKERS > 0) thì chưa gọi callback vội
        return;
    }

    if (ACTIVE_WORKERS >= MAX_CONCURRENT) return;

    // 2. Lấy task
    const task = PROCESSING_QUEUE.shift();
    ACTIVE_WORKERS++;

    try {
      const fileName = path.basename(task.mp3Path);
      // Báo Client: Đang chạy file này
      if (IO_INSTANCE) {
          IO_INSTANCE.emit('scan_status', { 
            status: 'running', 
            fileName: fileName,
        });

        IO_INSTANCE.emit('queue_update', PROCESSING_QUEUE.length + ACTIVE_WORKERS);
      }

      // 3. Xử lý (Analyze)
      // Lưu ý: analyzeOneFile là hàm có sẵn ở code cũ, trả về object kết quả
      const result = await analyzeOneFile(task.mp3Path);

      // 4. Lưu Cache ngay lập tức
      if (result) {
        let cache = readCache(task.projectPath);
        // Xóa cũ thêm mới
        cache = cache.filter(c => c.fileName !== result.fileName);
        cache.push(result);
        writeCache(task.projectPath, cache);

        // 5. Báo Client: Xong file này -> Update UI Table ngay
        if (IO_INSTANCE) {
          IO_INSTANCE.emit('scan_update', { success: true, data: result });
        }
      }
    } catch (e) {
        console.error("Lỗi Queue:", e);
        if (IO_INSTANCE) IO_INSTANCE.emit('scan_update', { 
            success: false, 
            fileName: path.basename(task.mp3Path), 
            error: e.message 
        });
    } finally {
      ACTIVE_WORKERS--;
      // Đệ quy gọi tiếp để xử lý file sau
      // Sử dụng setImmediate để đảm bảo Node.js có thời gian thở, tránh bị block event loop
      setImmediate(() => processQueue());
    }
}

// [MỚI] Hàm nối file MP3
export async function mergeMp3Files(filePaths, outputDir, outputName) {
    const listFile = path.join(outputDir, "concat_list.txt");
    const finalOutput = path.join(outputDir, outputName);
    
    try {
        // 1. Tạo file list cho FFmpeg (Format: file 'path/to/file.mp3')
        // Lưu ý: Cần escape dấu nháy đơn trong tên file nếu có
        const fileContent = filePaths.map(p => {
            // 1. Chuyển sang đường dẫn tuyệt đối (D:\Workspace\...)
            const absPath = path.resolve(p);
            // 2. Thay thế dấu \ (Windows) thành / (Chuẩn FFmpeg) để tránh lỗi escape
            const safePath = absPath.replace(/\\/g, '/');
            
            return `file '${safePath.replace(/'/g, "'\\''")}'`;
        }).join('\n');
        
        fs.writeFileSync(listFile, fileContent, 'utf8');

        console.log(`🔗 Đang nối ${filePaths.length} file vào: ${outputName}`);

        // 2. Chạy lệnh FFmpeg Concat
        // -f concat: dùng demuxer nối
        // -safe 0: cho phép đường dẫn tuyệt đối
        // -c copy: copy stream, KHÔNG encode lại (siêu nhanh)
        const cmd = `ffmpeg -y -f concat -safe 0 -i "${listFile}" -c copy "${finalOutput}"`;
        execSync(cmd, { stdio: 'pipe' });

        // 3. Dọn dẹp file list tạm
        if (fs.existsSync(listFile)) fs.unlinkSync(listFile);

        return { success: true, path: finalOutput };
    } catch (e) {
        console.error("Lỗi merge:", e);
        return { success: false, error: e.message };
    }
}