import { loginStep } from "../vbee/steps/loginStep.js";
import path from "path";
import { extractDocxText } from "./fileHelper.js";
import { convertVbee, setVoiceSpeed } from "../vbee/steps/convertVbee.js";
import { pressESC } from "./waitHelper.js";

// ✅ Cập nhật: Nhận thêm tham số logCallback để báo cáo về Web/Socket
export async function processFile(driverObj, filePath, account, logCallback) {
  const { context, page } = driverObj;
  const baseName = path.basename(filePath, ".docx").replace(/_/g, " ");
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
    // ⚡️ XỬ LÝ POPUP THÔNG MINH (Sửa lại phần này)
    // Không dùng waitForTimeout cứng nữa.
    try {
      // Xác định nút "Bỏ qua" hoặc nút đóng
      // Dùng selector cụ thể vào nút bấm để Playwright chờ nút đó tương tác được
      const skipBtn = page.locator('[role="alertdialog"] [data-action="skip"]');

      // Lệnh click này sẽ tự động chờ nút xuất hiện trong tối đa 5000ms (5s)
      // - Nếu popup hiện ở giây 0.2 -> Click ngay lập tức -> Code chạy tiếp (Rất nhanh).
      // - Nếu popup hiện ở giây 4.0 -> Click ngay lúc đó.
      // - Nếu sau 5s không có -> Nhảy xuống catch (coi như không có popup).
      await skipBtn.click({ timeout: 5000 });

      console.log("✅ Đã đóng popup hướng dẫn.");
    } catch (e) {
      // Lỗi này thường là TimeoutError (do không tìm thấy popup sau 5s) -> Kệ nó
      // console.log("ℹ️ Không có popup hoặc đã tự tắt.");
    }

    // Đề phòng popup loại khác, nhấn ESC nhẹ một cái (không chờ đợi)
    await pressESC(page).catch(() => {});

    // 2️⃣ Set tốc độ
    await setVoiceSpeed(page);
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
    const chunks = splitIntoChunks(fullText, 3);
    console.log(
      `📦 File ${baseName} (dài ${fullText.length} kí tự) được chia làm ${chunks.length} phần lớn.`
    );

    // 4️⃣ Vòng lặp gửi từng phần (chỉ lặp 3 lần)
    let successCount = 0;
    for (let i = 0; i < chunks.length; i++) {
      const chunkText = chunks[i].trim();

      // Log độ dài để kiểm soát
      console.log(
        `⏳ Đang xử lý Phần ${i + 1}/${chunks.length} (Độ dài: ${
          chunkText.length
        } ký tự)...`
      );

      try {
        await convertVbee(page, account, chunkText, filePath, logWrapper, i);
        successCount++;
      } catch (err) {
        console.log(`❌ Lỗi Phần ${i + 1}: ${err.message}`);
      }
    }

    // 5️⃣ Tổng kết
    if (successCount > 0) {
      logWrapper(
        baseName,
        account.email,
        true,
        `Đã tải ${successCount}/${chunks.length} phần (Tránh watermark)`
      );
    } else {
      logWrapper(baseName, account.email, false, "Không tải được phần nào");
    }
  } catch (err) {
    console.log("❌ Lỗi trong quá trình processFile:", err.message);
    logWrapper(baseName, account.email, false, err.message);
  } finally {
    // Đóng driver sau khi xong 1 file
    await context.close();
  }
}

// 🔎 Kiểm tra file đã có trong danh sách và tải xuống nếu có
// export async function checkAndDownloadIfExists(driver, baseName) {
//   try {
//     await driver.sleep(2000); // đợi danh sách load
//     const rows = await driver.findElements(By.css("tr.MuiTableRow-root.body-row"));
//     const limit = Math.min(rows.length, 5); // Kiểm tra 5 file gần nhất

//     for (let i = 0; i < limit; i++) {
//       const row = rows[i];
//       const nameElement = await row.findElement(By.css(".title-text p"));
//       const fileName = await nameElement.getText();

//       // So khớp tên (lấy 15 ký tự đầu để so sánh tương đối)
//       if (fileName.startsWith(baseName.slice(0, 15))) {
//         console.log(`✅ Tìm thấy file khớp trên web: ${fileName}`);

//         const downloadBtn = await row.findElement(By.css('[data-id="download-req-audio"] button'));
//         await driver.executeScript("arguments[0].scrollIntoView(true);", downloadBtn);
//         await downloadBtn.click();

//         await driver.sleep(5000); // Đợi tải lâu chút cho chắc
//         console.log("💾 Đã click nút tải xuống file trùng khớp.");
//         return true;
//       }
//     }

//     console.log("⚠️ Không tìm thấy file trùng trong lịch sử.");
//     await closeHistoryPanel(driver);
//     return false;
//   } catch (err) {
//     console.log("⚠️ Lỗi khi kiểm tra lịch sử:", err.message);
//     return false;
//   }
// }

// 📂 Mở panel danh sách
// async function openHistoryPanel(driver) {
//   try {
//     const expandBtn = await driver.wait(until.elementLocated(By.css("button.expand-icon")), 5000);
//     await driver.executeScript("arguments[0].scrollIntoView(true);", expandBtn);
//     await expandBtn.click();
//     await driver.wait(until.elementLocated(By.css(".audio-item, .audio-list, .MuiCollapse-entered")), 5000);
//   } catch (err) { console.log("⚠️ Không thể mở lịch sử:", err.message); }
// }

// async function closeHistoryPanel(driver) {
//   try {
//     const expandBtn = await driver.wait(until.elementLocated(By.css("button.expand-icon")), 5000);
//     await driver.executeScript("arguments[0].scrollIntoView(true);", expandBtn);
//     await expandBtn.click();
//   } catch (err) { /* Ignore */ }
// }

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
    if (
      currentChunk.length >= targetChunkSize &&
      chunks.length < numberOfParts - 1
    ) {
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
