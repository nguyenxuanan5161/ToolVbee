// FILE: src/utils/autoCut.js
import fs from "fs";
import path from "path";
import { spawnSync, spawn, execSync } from "child_process";
import { toNonAccentVietnamese } from "./fileHelper.js";

// --- CẤU HÌNH ---
const CACHE_FILE = "watermark_cache.json";
const KEYWORDS_FILE = path.resolve("src/configs/watermark_keywords.json");
let MAX_CONCURRENT = 2; // Giới hạn số luồng chạy cùng lúc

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
  analyzeOneFile(mp3Path).then((result) => {
    if (result && result.hasWatermark) {
      console.log(
        `   ⚠️ [Auto] Phát hiện watermark: ${path.basename(
          mp3Path
        )} -> Đang cắt...`
      );
      cutSelectedFiles([result]);
    }
  });
}

export function setWorkerLimit(limit) {
  MAX_CONCURRENT = parseInt(limit) || 2;
}
