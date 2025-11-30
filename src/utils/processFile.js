import { By, until } from "selenium-webdriver";
import { safeClick, waitForPageLoad } from "../utils/waitHelper.js"; // Kiểm tra lại đường dẫn này trong project của bạn
import { loginStep } from "../vbee/steps/loginStep.js";
import path from "path";
import { extractDocxText } from "./fileHelper.js";
import { convertVbee } from "../vbee/steps/convertVbee.js";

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

    // Click setting tốc độ (để đảm bảo giao diện load xong)
    await safeClick(driver, '[data-id="custom-voice-speed"] .MuiIconButton-root');

    // Mở lịch sử
    await openHistoryPanel(driver);

    // 3️⃣ Kiểm tra xem file có tồn tại không
    // Lưu ý: Driver đã được config downloadPath là thư mục Project nên nó sẽ tải về đúng chỗ
    const foundAndDownloaded = await checkAndDownloadIfExists(driver, baseName);

    if (foundAndDownloaded) {
      logWrapper(baseName, account.email, true, "Đã có sẵn trên Web -> Tải về");
      return;
    } else {
      console.log(`🆕 File '${baseName}' chưa tồn tại — tiến hành tạo mới...`);
      let text = "";
      try {
        text = await extractDocxText(filePath);
      } catch (e) {
        logWrapper(path.basename(filePath), account.email, false, "Không đọc được file Word");
        return;
      }
      
      // Gọi convertVbee, truyền logWrapper vào để nó báo kết quả
      await convertVbee(driver, account, text, filePath, logWrapper, path);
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