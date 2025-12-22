import { loginStep } from "../vbee/steps/loginStep.js";
import path from "path";
import { extractDocxText } from "./fileHelper.js";
import { convertVbee, setVoiceSpeed } from "../vbee/steps/convertVbee.js";
import { pressESC } from "./waitHelper.js";
import { saveTotalPartsToReport } from "./reportHelper.js";

// ✅ Cập nhật: Nhận thêm tham số logCallback để báo cáo về Web/Socket
export async function processFile(
  driverObj,
  filePath,
  account,
  speed,
  logCallback
) {
  const { context, page } = driverObj;
  const baseName = path.basename(filePath, ".docx").replace(/_/g, " ");
  const saveDir = path.dirname(filePath); // Lấy thư mục để lưu file tải về
  console.log(`🔍 Kiểm tra file đã tồn tại trên Vbee: ${baseName}`);

  // Hàm wrapper để log vừa console vừa callback (socket)
  const logWrapper = (name, email, success, msg) => {
    if (logCallback) logCallback(name, email, success, msg);
    else
      console.log(`${name} | ${email} | ${success ? "OK" : "FAIL"} | ${msg}`);
  };

  try {
    // 1️⃣ Đăng nhập
    await loginStep(page, context, account);
    try {
      const skipBtn = page.locator('[role="alertdialog"] [data-action="skip"]');
      await skipBtn.click({ timeout: 5000 });
      console.log("✅ Đã đóng popup hướng dẫn.");
    } catch (e) {}

    // Đề phòng popup loại khác, nhấn ESC nhẹ một cái (không chờ đợi)
    await pressESC(page).catch(() => {});

    // 2️⃣ Set tốc độ
    await setVoiceSpeed(page, speed);
    // 3️⃣ Đọc và chia nhỏ file
    let fullText = "";
    try {
      fullText = await extractDocxText(filePath);
    } catch (e) {
      logWrapper(
        baseName,
        account.email,
        false,
        "Lỗi đọc file Word: " + e.message
      );
      return;
    }

    if (!fullText || fullText.trim().length === 0) {
      throw new Error("File Word rỗng!");
    }

    // Tách thành mảng các câu
    const chunks = splitIntoChunks(fullText, 1000);
    console.log(`📦 File chia làm ${chunks.length} phần (Max 1000 chars/phần).`);

    // ✅ [MỚI] Ghi ngay số lượng phần vào Report để checkMp3Status dùng làm mốc so sánh
    // Tham số thứ 1 là projectPath (chính là saveDir nếu cấu trúc thư mục chuẩn)
    // Hoặc bạn truyền projectPath từ engine xuống. Ở đây ta dùng saveDir tạm.
    saveTotalPartsToReport(saveDir, path.basename(filePath), chunks.length);

    // 4️⃣ Vòng lặp gửi từng phần
    let successCount = 0;
    let errorDetails = []; // Lưu lại lỗi chi tiết của từng phần

    for (let i = 0; i < chunks.length; i++) {
      const chunkText = chunks[i].trim();
      const partName = `${baseName}_part_${i + 1}`; 
      const savePath = path.join(saveDir, `${partName}.mp3`);

      console.log(`⏳ Đang xử lý Phần ${i + 1}/${chunks.length}...`);

      try {
        await pressESC(page).catch(() => {});
        // [cite_start]; 🔍 KIỂM TRA LỊCH SỬ TRƯỚC (Logic mới thêm vào) [cite: 615]
        // Nếu tìm thấy file trùng tên partName -> Tải luôn -> Bỏ qua bước convert
        const isExist = await checkAndDownloadIfExists(
          page,
          partName,
          savePath
        );

        if (isExist) {
          logWrapper(
            partName,
            account.email,
            true,
            "Đã tìm thấy trong lịch sử & Tải về OK."
          );
          successCount++;
          await page.waitForTimeout(2000);
          continue; // 👉 Sang part tiếp theo luôn, không convert nữa
        }

        // Nếu không có trong lịch sử thì mới Convert
        await convertVbee(page, account, chunkText, filePath, logWrapper, i);
        successCount++;
      } catch (err) {
        console.log(`❌ Lỗi Phần ${i + 1}: ${err.message}`);
        errorDetails.push(`P${i + 1}: ${err.message}`);
      }
    }

    // --- GIAI ĐOẠN 3: TỔNG KẾT (QUAN TRỌNG NHẤT) ---

    // CASE 1: HOÀN HẢO (100%)
    if (successCount === chunks.length) {
      logWrapper(
        baseName, 
        account.email, 
        true, // STATUS: SUCCESS (XANH)
        `✅ Đã tải đủ ${successCount}/${chunks.length} phần.`
      );
    } 
    // CASE 2: THIẾU FILE (PARTIAL SUCCESS) -> BÁO LỖI ĐỂ RETRY
    else if (successCount > 0 && successCount < chunks.length) {
      logWrapper(
        baseName, 
        account.email, 
        false, // STATUS: ERROR (ĐỎ) - Quan trọng để hiện nút Retry
        `⚠️ THIẾU FILE: Chỉ được ${successCount}/${chunks.length} phần. (Lỗi: ${errorDetails.join(', ')})`
      );
    } 
    // CASE 3: THẤT BẠI TOÀN TẬP (0%)
    else {
      logWrapper(
        baseName, 
        account.email, 
        false, // STATUS: ERROR (ĐỎ)
        `❌ Thất bại toàn bộ (${errorDetails[0] || 'Lỗi không xác định'})`
      );
    }
  } catch (err) {
    console.log("❌ Lỗi trong quá trình processFile:", err.message);
    logWrapper(baseName, account.email, false, `Sys Err: ${err.message}`);
  } finally {
    // Đóng driver sau khi xong 1 file
    await context.close();
  }
}

// 🔎 Kiểm tra file và tải xuống (Playwright Version)
export async function checkAndDownloadIfExists(page, searchName, savePath) {
  try {
    console.log(`🔎 Đang tìm trong lịch sử: ${searchName}...`);
    await openHistoryPanel(page);

    // Đợi danh sách load một chút
    await page.waitForTimeout(2000);

    // Lấy danh sách các dòng (Playwright locator)
    const rows = page.locator("tr.MuiTableRow-root.body-row");
    const count = await rows.count();
    const limit = Math.min(count, 5); // Kiểm tra 5 file gần nhất

    for (let i = 0; i < limit; i++) {
      const row = rows.nth(i);
      const nameEl = row.locator(".title-text p");
      const fileName = await nameEl.textContent();

      // So khớp tên (searchName là partName đầy đủ)
      // Dùng includes cho an toàn, hoặc startsWith
      if (fileName && fileName.trim().includes(searchName.trim())) {
        console.log(`✅ Tìm thấy file khớp trên web: ${fileName}`);

        // Tìm nút download trong dòng đó
        const downloadBtn = row.locator(
          '[data-id="download-req-audio"] button'
        );

        // Chuẩn bị bắt sự kiện download
        const downloadPromise = page.waitForEvent("download");

        // Click nút tải
        await downloadBtn.click();

        // Chờ tải xong và lưu
        const download = await downloadPromise;
        await download.saveAs(savePath);

        console.log("💾 Đã tải xuống file từ lịch sử.");

        // Đóng panel lịch sử cho gọn
        await closeHistoryPanel(page);
        return true;
      }
    }

    console.log("⚠️ Không tìm thấy file trong lịch sử.");
    await closeHistoryPanel(page);
    return false;
  } catch (err) {
    console.log("⚠️ Lỗi khi kiểm tra lịch sử:", err.message);
    // Nếu lỗi cũng đóng panel lại để không che giao diện
    await closeHistoryPanel(page).catch(() => {});
    return false;
  }
}

// 📂 Mở panel danh sách
async function openHistoryPanel(page) {
  try {
    const expandBtn = page.locator("button.expand-icon");
    // Nếu nút hiển thị thì click
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
      // Đợi list hiện ra (dựa vào class đặc trưng của Vbee khi mở list)
      await page
        .waitForSelector(".audio-list, .MuiCollapse-entered", { timeout: 3000 })
        .catch(() => {});
    }
  } catch (err) {
    console.log("⚠️ Không thể mở lịch sử:", err.message);
  }
}

// 📂 Đóng panel danh sách
async function closeHistoryPanel(page) {
  try {
    // Logic của Vbee: Click lại nút expand-icon sẽ đóng
    const expandBtn = page.locator("button.expand-icon");
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
      await page.waitForTimeout(500);
    }
  } catch (err) {
    /* Ignore */
  }
}

// Hàm tách câu (dùng Regex giống countText.js)
function splitIntoSentences(text) {
  // Tách dựa trên dấu câu: . ? ! … 。 ” 」 '
  // Regex này giữ lại dấu câu ở cuối
  const sentenceRegex = /[^.?!…。”」']+[.?!…。”」']+/g;
  return text.match(sentenceRegex) || [text];
}

// Hàm chia văn bản thành các phần dựa trên giới hạn ký tự (Smart Split)
function splitIntoChunks(text, maxChars = 1000) {
  // 1. Tách toàn bộ thành các câu nhỏ trước
  const sentences = splitIntoSentences(text);

  let chunks = [];
  let currentChunk = "";

  for (let sentence of sentences) {
    // Nếu cộng thêm câu này mà vượt quá giới hạn thì đẩy chunk cũ đi, tạo chunk mới
    if ((currentChunk + sentence).length > maxChars) {
      if (currentChunk.trim().length > 0) {
        chunks.push(currentChunk.trim());
      }
      currentChunk = sentence; // Bắt đầu chunk mới với câu hiện tại
    } else {
      currentChunk += sentence; // Cộng dồn nếu chưa vượt quá
    }
  }

  // 3. Đẩy phần còn lại vào cục cuối cùng
  if (currentChunk.trim().length > 0) {
    chunks.push(currentChunk.trim());
  }

  return chunks;
}
