// processFile.js
import { By, until } from "selenium-webdriver";
import { safeClick, waitForPageLoad } from "../utils/waitHelper.js";
import { loginStep } from "../vbee/steps/loginStep.js";
import path from "path";
import { extractDocxText, logResult } from "./fileHelper.js";
import { convertVbee } from "../vbee/steps/convertVbee.js";

export async function processFile(driver, filePath, account) {
  const baseName = path.basename(filePath, ".docx").replace(/_/g, " ");
  console.log(`🔍 Kiểm tra file đã tồn tại trên Vbee: ${baseName}`);

  try {
    // 1️⃣ Đăng nhập (nếu chưa)
    await loginStep(driver, account);

    await driver.wait(
      until.elementLocated(By.xpath("//div[@class='use-now-btn' and span[text()='Sử dụng ngay']]")),
      10000
    ).click();
    await waitForPageLoad(driver);

    try {
      const popup = await driver.wait(
        until.elementLocated(By.css('[role="alertdialog"]')),
        3000
      );
      const skipBtn = await popup.findElement(By.css('[data-action="skip"]'));
      await skipBtn.click();
      console.log("✅ Đã đóng popup hướng dẫn.");
    } catch (err) {
      console.log("⚠️ Không có popup hướng dẫn.");
    }

    await safeClick(driver, '[data-id="custom-voice-speed"] .MuiIconButton-root');

    // mở danh sách chuyển đổi
    await openHistoryPanel(driver);

    // 3️⃣ Kiểm tra xem file có tồn tại không
    const foundAndDownloaded = await checkAndDownloadIfExists(driver, baseName);

    if (foundAndDownloaded) {
      logResult(baseName, account.email, true, "Đã tải lại MP3");
      return;
    } else {
      console.log(`🆕 File '${baseName}' chưa tồn tại — tiến hành tạo mới...`);
      let text = "";
      try {
        text = await extractDocxText(filePath);
      } catch {
        logResult(path.basename(filePath), account.email, false, "Không đọc được file Word");
      }
      await convertVbee(driver, account, text, filePath, logResult, path);
    }

  } catch (err) {
    console.log("❌ Lỗi trong quá trình processFile:", err.message);
    logResult(baseName, account.email, false, err.message);
  } finally {
    await driver.quit();
  }
}

// 🔎 Kiểm tra file đã có trong danh sách và tải xuống nếu có
export async function checkAndDownloadIfExists(driver, baseName) {
  try {
    await driver.sleep(2000); // đợi danh sách load
    const rows = await driver.findElements(By.css("tr.MuiTableRow-root.body-row"));
    const limit = Math.min(rows.length, 5);

    for (let i = 0; i < limit; i++) {
      const row = rows[i];

      // Lấy tên file
      const nameElement = await row.findElement(By.css(".title-text p"));
      const fileName = await nameElement.getText();

      // So khớp tên đầu
      if (fileName.startsWith(baseName.slice(0, 15))) {
        console.log(`✅ Tìm thấy file khớp: ${fileName}`);

        // Tìm và click nút tải xuống trong hàng này
        const downloadBtn = await row.findElement(
          By.css('[data-id="download-req-audio"] button')
        );
        await driver.executeScript("arguments[0].scrollIntoView(true);", downloadBtn);
        await downloadBtn.click();

        await driver.sleep(3000); // đợi tải

        console.log("💾 Đã click nút tải xuống file trùng khớp.");
        return true;
      }
    }

    console.log("⚠️ Không tìm thấy file trùng trong 5 mục đầu tiên.");
    await closeHistoryPanel(driver);
    return false;
  } catch (err) {
    console.log("⚠️ Lỗi khi kiểm tra hoặc tải file:", err.message);
    return false;
  }
}

// 📂 Mở panel danh sách chuyển đổi (nhấn vào icon mở rộng)
async function openHistoryPanel(driver) {
  try {
    // Đợi phần tử xuất hiện
    const expandBtn = await driver.wait(
      until.elementLocated(By.css("button.expand-icon")),
      5000
    );

    // Scroll đến nút để chắc chắn có thể click
    await driver.executeScript("arguments[0].scrollIntoView(true);", expandBtn);

    // Click mở danh sách
    await expandBtn.click();
    console.log("📂 Đã nhấn mở danh sách chuyển đổi.");

    // Đợi danh sách hiển thị (có thể kiểm tra phần tử nào đó sau khi mở)
    await driver.wait(
      until.elementLocated(By.css(".audio-item, .audio-list, .MuiCollapse-entered")),
      5000
    );
  } catch (err) {
    console.log("⚠️ Không thể mở danh sách chuyển đổi:", err.message);
  }
}

async function closeHistoryPanel(driver) {
  try {
    // Đợi phần tử xuất hiện
    const expandBtn = await driver.wait(
      until.elementLocated(By.css("button.expand-icon")),
      5000
    );

    // Scroll đến nút để chắc chắn có thể click
    await driver.executeScript("arguments[0].scrollIntoView(true);", expandBtn);

    // Click mở danh sách
    await expandBtn.click();
    console.log("📂 Đã nhấn đóng danh sách chuyển đổi.");
  } catch (err) {
    console.log("⚠️ Không thể đóng danh sách chuyển đổi:", err.message);
  }
}
