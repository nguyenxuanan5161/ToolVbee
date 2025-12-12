import { By, until } from "selenium-webdriver";
import { safeClick, waitForPageLoad } from "../utils/waitHelper.js"; // Kiểm tra lại đường dẫn này trong project của bạn
import { loginStep } from "../vbee/steps/loginStep.js";
import path from "path";
import { extractDocxText } from "./fileHelper.js";
import { convertVbee, setVoiceSpeed } from "../vbee/steps/convertVbee.js";

// ✅ Cập nhật: Nhận thêm tham số logCallback để báo cáo về Web/Socket
export async function processFile(driver, filePath, account, logCallback) {
  const baseName = path.basename(filePath, ".docx").replace(/_/g, " ");
  console.log(`🔍 Kiểm tra file đã tồn tại trên Vbee: ${baseName}`);

  // Hàm wrapper để log vừa console vừa callback (socket)
  const logWrapper = (name, email, success, msg) => {
      if (logCallback) logCallback(name, email, success, msg);
      else console.log(`${name} | ${email} | ${success ? 'OK' : 'FAIL'} | ${msg}`);
  };

  try {
    // 1️⃣ Đăng nhập
    await loginStep(driver, account);

    // Click sử dụng ngay
    await driver.wait(
      until.elementLocated(By.xpath("//div[@class='use-now-btn' and span[text()='Sử dụng ngay']]")),
      10000
    ).click();
    await waitForPageLoad(driver);

    // Đóng popup hướng dẫn (nếu có)
    try {
      const popup = await driver.wait(until.elementLocated(By.css('[role="alertdialog"]')), 3000);
      const skipBtn = await popup.findElement(By.css('[data-action="skip"]'));
      await skipBtn.click();
      console.log("✅ Đã đóng popup hướng dẫn.");
    } catch (err) { /* Bỏ qua */ }

    // 2️⃣ Cài đặt tốc độ (CHỈ LÀM 1 LẦN DUY NHẤT Ở ĐÂY)
    await setVoiceSpeed(driver);

    // 3️⃣ Đọc và chia nhỏ file
    let fullText = "";
    try {
        fullText = await extractDocxText(filePath);
    } catch (e) {
        logWrapper(baseName, account.email, false, "Lỗi đọc file Word");
        return;
    }

    // Tách thành mảng các câu
    const chunks = splitIntoChunks(fullText, 3);
    console.log(`📦 File ${baseName} (dài ${fullText.length} kí tự) được chia làm ${chunks.length} phần lớn.`);

    // 4️⃣ Vòng lặp gửi từng phần (chỉ lặp 3 lần)
    let successCount = 0;
    for (let i = 0; i < chunks.length; i++) {
      const chunkText = chunks[i].trim();
      
      // Log độ dài để kiểm soát
      console.log(`⏳ Đang xử lý Phần ${i + 1}/${chunks.length} (Độ dài: ${chunkText.length} ký tự)...`);

      try {
            // Gọi convertVbee với đoạn văn bản lớn
            await convertVbee(driver, account, chunkText, filePath, logWrapper, path, i);
            successCount++;
        } catch (err) {
            console.log(`❌ Lỗi Phần ${i+1}: ${err.message}`);
        }
    }

    // 5️⃣ Tổng kết
    if (successCount > 0) {
        logWrapper(baseName, account.email, true, `Đã tải ${successCount}/${sentences.length} phần (Tránh watermark)`);
    } else {
        logWrapper(baseName, account.email, false, "Không tải được phần nào");
    }
    
  } catch (err) {
    console.log("❌ Lỗi trong quá trình processFile:", err.message);
    logWrapper(baseName, account.email, false, err.message);
  } finally {
    // Đóng driver sau khi xong 1 file
    await driver.quit();
  }
}

// 🔎 Kiểm tra file đã có trong danh sách và tải xuống nếu có
export async function checkAndDownloadIfExists(driver, baseName) {
  try {
    await driver.sleep(2000); // đợi danh sách load
    const rows = await driver.findElements(By.css("tr.MuiTableRow-root.body-row"));
    const limit = Math.min(rows.length, 5); // Kiểm tra 5 file gần nhất

    for (let i = 0; i < limit; i++) {
      const row = rows[i];
      const nameElement = await row.findElement(By.css(".title-text p"));
      const fileName = await nameElement.getText();

      // So khớp tên (lấy 15 ký tự đầu để so sánh tương đối)
      if (fileName.startsWith(baseName.slice(0, 15))) {
        console.log(`✅ Tìm thấy file khớp trên web: ${fileName}`);

        const downloadBtn = await row.findElement(By.css('[data-id="download-req-audio"] button'));
        await driver.executeScript("arguments[0].scrollIntoView(true);", downloadBtn);
        await downloadBtn.click();

        await driver.sleep(5000); // Đợi tải lâu chút cho chắc
        console.log("💾 Đã click nút tải xuống file trùng khớp.");
        return true;
      }
    }

    console.log("⚠️ Không tìm thấy file trùng trong lịch sử.");
    await closeHistoryPanel(driver);
    return false;
  } catch (err) {
    console.log("⚠️ Lỗi khi kiểm tra lịch sử:", err.message);
    return false;
  }
}

// 📂 Mở panel danh sách
async function openHistoryPanel(driver) {
  try {
    const expandBtn = await driver.wait(until.elementLocated(By.css("button.expand-icon")), 5000);
    await driver.executeScript("arguments[0].scrollIntoView(true);", expandBtn);
    await expandBtn.click();
    await driver.wait(until.elementLocated(By.css(".audio-item, .audio-list, .MuiCollapse-entered")), 5000);
  } catch (err) { console.log("⚠️ Không thể mở lịch sử:", err.message); }
}

async function closeHistoryPanel(driver) {
  try {
    const expandBtn = await driver.wait(until.elementLocated(By.css("button.expand-icon")), 5000);
    await driver.executeScript("arguments[0].scrollIntoView(true);", expandBtn);
    await expandBtn.click();
  } catch (err) { /* Ignore */ }
}

// Hàm tách câu (dùng Regex giống countText.js)
function splitIntoSentences(text) {
    // Tách dựa trên dấu câu: . ? ! … 。 ” 」 '
    // Regex này giữ lại dấu câu ở cuối
    const sentenceRegex = /[^.?!…。”」']+[.?!…。”」']+/g;
    return text.match(sentenceRegex) || [text];
}

// Hàm chia văn bản thành n phần (không cắt giữa câu)
function splitIntoChunks(text, numberOfParts) {
    // 1. Tách toàn bộ thành các câu nhỏ trước
    const sentences = splitIntoSentences(text);
    
    const totalLength = text.length;
    const targetChunkSize = Math.ceil(totalLength / numberOfParts); // Kích thước mục tiêu mỗi phần

    let chunks = [];
    let currentChunk = "";

    for (let sentence of sentences) {
        currentChunk += sentence; // Cộng dồn câu

        // 2. Nếu độ dài cục hiện tại >= mục tiêu VÀ chưa phải cục cuối cùng
        if (currentChunk.length >= targetChunkSize && chunks.length < numberOfParts - 1) {
            chunks.push(currentChunk.trim());
            currentChunk = ""; // Reset cho cục mới
        }
    }

    // 3. Đẩy phần còn lại vào cục cuối cùng
    if (currentChunk.trim().length > 0) {
        chunks.push(currentChunk.trim());
    }

    return chunks;
}