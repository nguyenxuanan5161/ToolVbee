const { Builder, By, until } = await import("selenium-webdriver");
const fs = await import("fs");
const { parse } = await import("csv-parse/sync");
import clipboard from "clipboardy";
const mammoth = await import("mammoth");
import * as chrome from "selenium-webdriver/chrome.js";

async function waitForPageLoad(driver, timeout = 15000) {
  await driver.wait(async () => {
    const readyState = await driver.executeScript("return document.readyState");
    return readyState === "complete";
  }, timeout);
}

// 🔄 Đọc file CSV chứa email, password
function loadAccounts(path) {
  const csvContent = fs.readFileSync(path);
  const records = parse(csvContent, {
    columns: true,
    skip_empty_lines: true,
  });
  return records;
}

async function runWithAccount(account, text, filePath) {
  // ⚙️ Cấu hình chrome để tắt thông báo và popup
  const options = new chrome.Options();

  // ✅ Tắt thông báo quản lý mật khẩu và lưu mật khẩu
  if (!fs.existsSync("output")) {
    fs.mkdirSync("output", { recursive: true });
  }
  const downloadDir = path.resolve("output");
  options.addArguments(
    "--disable-infobars",
    "--disable-notifications",
    "--disable-popup-blocking"
  );
  options.setUserPreferences({
    "download.default_directory": downloadDir, // ✅ Lưu file mp3 vào /output
    "download.prompt_for_download": false,
    "download.directory_upgrade": true,
    "profile.password_manager_enabled": false,
    credentials_enable_service: false,
    "profile.default_content_setting_values.notifications": 2,
  });

  // --------------------

  const driver = await new Builder()
    .forBrowser("chrome")
    .setChromeOptions(options)
    .build();

  // Dán nội dung vào clipboard trước
  await clipboard.writeSync(text);

  try {
    await driver.get("https://vbee.vn/text-to-speech");
    await waitForPageLoad(driver);

    console.log(`🔐 Đăng nhập với: ${account.email}`);

    // ✖️ Tắt popup nếu có
    try {
      const closeBtn = await driver.wait(
        until.elementLocated(
          By.xpath(
            "//div[contains(@class, 'fixed') and contains(@class, 'z-')]" +
            "//button[contains(text(), '×')]"
          )
        ),
        3000
      );
      await closeBtn.click();
      console.log("✅ Đã đóng popup quảng cáo.");
    } catch (e) {
      console.log("⚠️ Không có popup quảng cáo.");
    }

    await waitForPageLoad(driver);

    await driver.findElement(By.id("btn-try-for-free-banner")).click();
    await waitForPageLoad(driver);

    await driver
      .findElement(By.xpath("//p[text()='Đăng nhập']/parent::a"))
      .click();
    await waitForPageLoad(driver);

    await driver.findElement(By.id("username")).sendKeys(account.email);
    await driver.findElement(By.id("password")).sendKeys(account.password);
    await driver
      .findElement(By.xpath("//button[.//p[text()='Đăng nhập']]"))
      .click();
    console.log("✅ Đã nhấn nút Đăng nhập");

    // await driver.sleep(600000); // đợi tải

    await waitForPageLoad(driver);

    await driver
      .wait(
        until.elementLocated(
          By.xpath(
            "//div[@class='use-now-btn' and span[text()='Sử dụng ngay']]"
          )
        ),
        10000
      )
      .click();
    await waitForPageLoad(driver);

    try {
      const popup = await driver.wait(
        until.elementLocated(By.css('[role="alertdialog"]')),
        3000
      );
      await popup.findElement(By.css('[data-action="skip"]')).click();
      console.log("✅ Đã đóng popup.");
    } catch (err) {
      console.log("⚠️ Không có popup.");
    }

    // chờ load
    await driver.sleep(3000); // đợi tải
    // 

    // ======================
    // speed ở đây
    await setVoiceSpeed(driver);
    // ======================

    const contentInput = await driver.findElement(
      By.className("public-DraftStyleDefault-block")
    );

    // Click vào ô nhập rồi dán bằng phím tắt
    await contentInput.click();
    await driver
      .actions()
      .keyDown("\uE009")
      .sendKeys("v")
      .keyUp("\uE009")
      .perform(); // Ctrl + V

    try {
      const inputWrapper = await driver.findElement(
        By.css("div.input-wrapper input.size-input")
      );
      await inputWrapper.clear();

      // 📝 Lấy tên file (bỏ đuôi .docx), thay _ bằng dấu cách
      const rawFileName = path.basename(filePath, ".docx");
      const newFileName = rawFileName.replace(/_/g, " ");

      await inputWrapper.sendKeys(newFileName);

      console.log(`✏️ Đã đổi tên file thành: ${newFileName}`);
    } catch (err) {
      console.log("⚠️ Không tìm thấy ô đổi tên file.");
    }

    await driver.wait(until.elementLocated(By.id("convert-tts")), 1000).click();
    await waitForPageLoad(driver);

    try {
      const stopSignal = { stop: false };
      closePopupLoop(driver, stopSignal); // bắt đầu lặp tìm & tắt popup

      // // 👉 Thử nhấn ESC để đóng popup cứng đầu
      // const actions = driver.actions({ async: true });
      // await actions.sendKeys(Key.ESCAPE).perform();
      // console.log("🔄 Đã nhấn ESC để thử đóng popup.");

      const downloadBtn = await driver.wait(
        until.elementLocated(By.className("download-button")),
        40000 // chờ nút tải xuống xuất hiện
      );
      await downloadBtn.click();
      console.log(`✅ Tải xong cho: ${account.email}`);

      await driver.sleep(3000); // đợi tải
      logResult(path.basename(filePath), account.email, true);
    } catch (err) {
      logResult(
        path.basename(filePath),
        account.email,
        false,
        "Không tìm thấy hoặc không click được nút Tải xuống"
      );
    }
  } catch (err) {
    console.error(`❌ Lỗi với tài khoản ${account.email}:`, err);
  } finally {
    await driver.quit();
  }
}

function closePopupLoop(driver, stopSignal) {
  const interval = setInterval(async () => {
    if (stopSignal.stop) {
      clearInterval(interval);
      return;
    }

    try {
      const popupTitle = await driver.findElement(
        By.xpath("//span[contains(text(), '📣 Có gì mới tuần qua')]")
      );
      const closeBtn = await driver.findElement(By.css("button.close-icon"));
      if (popupTitle && closeBtn) {
        await closeBtn.click();
        console.log("🧹 Đã đóng popup 'Có gì mới tuần qua'.");
      }
    } catch (e) { }

    try {
      const closeBtn = await driver.findElement(By.css(".brz-popup2__close"));
      if (closeBtn) {
        await closeBtn.click();
        console.log("🔇 Đã đóng popup.");
      }
    } catch (e) {
      // Không tìm thấy popup thì bỏ qua
    }
  }, 1000); // kiểm tra mỗi giây
}

import path from "path";
import { readdirSync, writeFileSync, appendFileSync } from "fs";
import { checkMp3Status } from "./checkMp3Status.js";

// Ghi log kết quả chạy
function logResult(fileName, email, success, error = "") {
  const status = success ? "✅ Thành công" : `❌ Thất bại (${error})`;
  const logLine = `${fileName} | ${email} | ${status}\n`;
  appendFileSync("report.txt", logLine, "utf-8");
}

// Đọc và sắp xếp danh sách file trong thư mục /result
function getSortedDocxFiles(dir) {
  return readdirSync(dir)
    .filter((file) => file.endsWith(".docx"))
    .sort((a, b) => a.localeCompare(b))
    .map((file) => path.join(dir, file));
}

(async function runAllFromResultFolder() {
  const accounts = loadAccounts("accounts.csv");
  const filePaths = getSortedDocxFiles("result");

  const len = Math.min(accounts.length, filePaths.length);
  writeFileSync("report.txt", "📄 Báo cáo kết quả thực hiện\n\n", "utf-8");

  for (let i = 0; i < len; i++) {
    const account = accounts[i];
    const filePath = filePaths[i];
    let fileText = "";

    try {
      const result = await mammoth.extractRawText({ path: filePath });
      fileText = result.value.trim();
    } catch (err) {
      logResult(
        path.basename(filePath),
        account.email,
        false,
        "Không đọc được file Word"
      );
      continue;
    }

    try {
      await runWithAccount(account, fileText, filePath);
      // logResult(path.basename(filePath), account.email, true);
    } catch (err) {
      logResult(path.basename(filePath), account.email, false, err.message);
    }
  }

  console.log("📋 Đã ghi xong báo cáo vào report.txt");

  // ✅ Gọi kiểm tra ngay sau khi chạy xong
   console.log("🚀 Bắt đầu kiểm tra và xử lý...");
  const missingFiles = await checkMp3Status("result", "output");

  if (missingFiles.length === 0) {
    console.log("🎉 Tất cả file đã có MP3!");
    return;
  }

  console.log(`⚠️ Có ${missingFiles.length} file chưa có MP3. Đang tiến hành xử lý lại...\n`);

  for (const f of missingFiles) {
    await processFile(f.path, f.email);
  }

  console.log("✅ Hoàn tất xử lý lại các file thiếu MP3!");

})();

// 👉 Hàm giả lập tạo MP3
async function processFile(filePath, email) {
  console.log(`🔁 Đang tạo lại MP3 cho: ${filePath} | Email: ${email}`);
  // TODO: thay bằng logic thật gọi API Vbee
  await new Promise(r => setTimeout(r, 1000));
  console.log(`✅ Hoàn tất: ${filePath}`);
}

// Thiết lập tốc độ giọng nói với xử lý che khuất
async function setVoiceSpeed(driver) {
  let attempts = 0;
  while (attempts < 2) {
    try {
      // 1) Mở combobox tốc độ
      const openBtn = await driver.findElement(
        By.css('[data-id="custom-voice-speed"] .MuiIconButton-root')
      );
      await openBtn.click();

      // 2) Chọn 1.1x từ menu xổ xuống
      const option = await driver.wait(
        until.elementLocated(
          By.xpath("//li[contains(@data-speed, '1.1') or .='1.1x']")
        ),
        5000
      );
      await option.click();
      console.log("✅ Đã chọn tốc độ 1.1x từ danh sách.");
      return; // thành công, thoát khỏi hàm
    } catch (err) {
      if (err.name === "ElementClickInterceptedError") {
        attempts++;
        console.log(`⚠️ Click bị chặn – thử nhấn ESC lần ${attempts}`);
        await driver.actions().sendKeys("\uE00C").perform(); // ESC
        await driver.sleep(1000); // đợi sau ESC
      } else {
        console.log("⚠️ Lỗi không xác định khi chọn tốc độ:", err.message);
        break;
      }
    }
  }

  // Nếu không chọn được từ danh sách, thử nhập trực tiếp
  try {
    const speedInput = await driver.findElement(
      By.css('[data-id="custom-voice-speed"] input')
    );
    await speedInput.clear();
    await speedInput.sendKeys("1.1x");
    await speedInput.sendKeys("\uE007"); // ENTER
    console.log("✅ Đã nhập trực tiếp tốc độ 1.1x.");
  } catch (e) {
    console.log("❌ Không thể thiết lập tốc độ giọng nói.");
  }
}