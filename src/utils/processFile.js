import path from "path";
import { loginStep } from "../vbee/steps/loginStep.js";
import { extractDocxText } from "./fileHelper.js";
import { processTextToMp3ByAPI } from "../api/vbeeApi.js";

export async function processFile(driver, filePath, account, logCallback) {
  const baseName = path.basename(filePath, ".docx").replace(/_/g, " ");
  const dirName = path.dirname(filePath);
  
  // Hàm wrapper để log báo cáo về socket
  const logWrapper = (name, email, success, msg) => {
      if (logCallback) logCallback(name, email, success, msg);
      else console.log(`${name} | ${email} | ${success ? 'OK' : 'FAIL'} | ${msg}`);
  };

  try {
    // 1️⃣ BƯỚC 1: Đăng nhập & Lấy Token (Dùng Selenium)
    // Hàm loginStep đã được sửa để tự lưu token vào account.token và file json
    await loginStep(driver, account);

    if (!account.token) {
        throw new Error("❌ Không bắt được Token từ Network. Vui lòng kiểm tra lại đăng nhập.");
    }

    // 2️⃣ BƯỚC 2: Có Token rồi -> TẮT TRÌNH DUYỆT NGAY (Giải phóng RAM)
    await driver.quit(); 
    console.log(`   🔌 [${account.email}] Đã tắt trình duyệt, chuyển sang chế độ API ngầm.`);

    // 3️⃣ BƯỚC 3: Đọc nội dung file DOCX
    let fullText = "";
    try {
        fullText = await extractDocxText(filePath);
    } catch (e) {
        throw new Error("Lỗi đọc file Word: " + e.message);
    }

    if (!fullText || fullText.trim().length === 0) {
        throw new Error("File Word rỗng!");
    }

    // 4️⃣ BƯỚC 4: Chia văn bản thành 3 phần cân đối
    const chunks = splitTextInto3BalancedParts(fullText);
    console.log(`   ✂️  File "${baseName}" được chia thành ${chunks.length} phần (API Mode).`);

    // 5️⃣ BƯỚC 5: Gửi API từng phần
    let successCount = 0;
    
    for (let i = 0; i < chunks.length; i++) {
        const chunkText = chunks[i];
        if (!chunkText.trim()) continue;

        // Đặt tên file theo yêu cầu: TenGoc_part1.mp3
        // path.basename(filePath, ".docx") lấy tên file gốc bỏ đuôi
        const fileNameOriginal = path.basename(filePath, ".docx"); 
        const mp3FileName = `${fileNameOriginal}_part${i + 1}.mp3`;
        const mp3Path = path.join(dirName, mp3FileName);

        console.log(`   🚀 [Part ${i + 1}/${chunks.length}] Đang gọi API Vbee...`);
        
        // Gọi hàm API (đã có sẵn tính năng chờ xử lý và tải về)
        await processTextToMp3ByAPI(account.token, chunkText, mp3Path);
        
        successCount++;

        // Delay nhẹ 3s giữa các part để server kịp thở
        if (i < chunks.length - 1) {
            await new Promise(r => setTimeout(r, 3000));
        }
    }

    // 6️⃣ Tổng kết
    logWrapper(baseName, account.email, true, `API Success (${successCount} parts)`);

  } catch (err) {
    console.error(`❌ Lỗi [${baseName}]: ${err.message}`);
    
    // Nếu driver chưa tắt (do lỗi ở bước 1) thì tắt nó đi
    try { await driver.quit(); } catch {}

    logWrapper(baseName, account.email, false, err.message);
  }
}

/**
 * Hàm tách văn bản thành 3 phần cân đối (Giống Tool 2)
 */
function splitTextInto3BalancedParts(text) {
  // Regex tìm câu kết thúc bằng dấu chấm, chấm than, hỏi chấm hoặc xuống dòng
  // Giữ lại dấu câu
  const allSentences = text.match(/[^.?!…。”」\n]+[.?!…。”」\n]+["']?|[^.?!…。”」\n]+$/g);

  if (!allSentences || allSentences.length === 0) return [text];

  const totalLength = text.length;
  // Mục tiêu: Chia đều độ dài cho 3
  const targetLengthPerPart = Math.ceil(totalLength / 3);
  
  const parts = ["", "", ""];
  let currentPartIndex = 0;

  for (const sentence of allSentences) {
    // Logic chuyển bucket:
    // Nếu chưa phải bucket cuối (index 2)
    // VÀ (độ dài hiện tại + câu mới > mục tiêu)
    // VÀ bucket hiện tại không được rỗng
    if (
      currentPartIndex < 2 &&
      (parts[currentPartIndex].length + sentence.length > targetLengthPerPart) &&
      parts[currentPartIndex].length > 0 
    ) {
      currentPartIndex++; 
    }
    
    parts[currentPartIndex] += sentence;
  }

  // Lọc bỏ các part rỗng
  return parts.filter(p => p.trim().length > 0);
}