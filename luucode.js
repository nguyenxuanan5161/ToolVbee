const { Builder, By, until, Key } = await import("selenium-webdriver");
const fs = await import("fs");
const { parse } = await import("csv-parse/sync");
import clipboard from "clipboardy";
const mammoth = await import("mammoth");
import * as chrome from "selenium-webdriver/chrome.js";
import path from "path";
import { readdirSync, writeFileSync, appendFileSync } from "fs";

async function waitForPageLoad(driver, timeout = 15000) {
  await driver.wait(async () => {
    const readyState = await driver.executeScript("return document.readyState");
    return readyState === "complete";
  }, timeout);
}

function loadAccounts(path) {
  const csvContent = fs.readFileSync(path);
  const records = parse(csvContent, {
    columns: true,
    skip_empty_lines: true,
  });
  return records;
}

function closePopupLoop(driver, stopSignal) {
  const selectors = [
  ".brz-popup2__close",
  "[data-action='skip']",
  "button[aria-label='close']", // ✅ popup Material UI
  "button[aria-label='Close']",
  "button.close",
  ".popup-close",
  ".modal-close",
  ".close-popup",
  ".brz-popup2--opened .brz-popup2__close",
  ".MuiDialog-root button.close-icon", // ✅ thêm class đặc trưng
];

  const interval = setInterval(async () => {
    if (stopSignal.stop) {
      clearInterval(interval);
      return;
    }

    for (const selector of selectors) {
      try {
        const closeBtns = await driver.findElements(By.css(selector));
        for (const btn of closeBtns) {
          await btn.click();
          console.log(`🔇 Đã đóng popup với selector: ${selector}`);
        }
      } catch (e) {
        // Không tìm thấy thì bỏ qua
      }
    }
  }, 1000);
}

function logResult(fileName, email, success, error = "") {
  const status = success ? "✅ Thành công" : `❌ Thất bại (${error})`;
  const logLine = `${fileName} | ${email} | ${status}\n`;
  appendFileSync("report.txt", logLine, "utf-8");
}

function getSortedDocxFiles(dir) {
  return readdirSync(dir)
    .filter((file) => file.endsWith(".docx"))
    .sort((a, b) => a.localeCompare(b))
    .map((file) => path.join(dir, file));
}

async function runWithAccount(account, text, filePath) {
  const options = new chrome.Options();
  options.addArguments(
    "--disable-infobars",
    "--disable-notifications",
    "--disable-popup-blocking"
  );
  options.setUserPreferences({
    "profile.password_manager_enabled": false,
    credentials_enable_service: false,
    "profile.default_content_setting_values.notifications": 2,
  });

  const driver = await new Builder()
    .forBrowser("chrome")
    .setChromeOptions(options)
    .build();

  await clipboard.writeSync(text);

  try {
    await driver.get("https://vbee.vn/text-to-speech");
    await waitForPageLoad(driver);

    const stopSignal = { stop: false };
    closePopupLoop(driver, stopSignal);

    console.log(`🔐 Đăng nhập với: ${account.email}`);

    await driver.findElement(By.id("btn-try-for-free-banner")).click();
    await waitForPageLoad(driver);
    closePopupLoop(driver, stopSignal);

    await driver
      .findElement(By.xpath("//p[text()='Đăng nhập']/parent::a"))
      .click();
    await waitForPageLoad(driver);
    closePopupLoop(driver, stopSignal);

    await driver.findElement(By.id("username")).sendKeys(account.email);
    await driver.findElement(By.id("password")).sendKeys(account.password);
    await driver
      .findElement(By.xpath("//button[.//p[text()='Đăng nhập']]"))
      .click();
    console.log("✅ Đã nhấn nút Đăng nhập");

    await waitForPageLoad(driver);
    closePopupLoop(driver, stopSignal);

    await driver
      .wait(
        until.elementLocated(
          By.xpath("//div[@class='use-now-btn' and span[text()='Sử dụng ngay']]")
        ),
        10000
      )
      .click();
    await waitForPageLoad(driver);
    closePopupLoop(driver, stopSignal);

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

    await driver
      .findElement(By.css('[data-id="custom-voice-speed"] .MuiIconButton-root'))
      .click();

    await driver
      .wait(
        until.elementLocated(
          By.xpath("//li[contains(@data-speed, '1.1') or .='1.1x']")
        ),
        5000
      )
      .click();

    try {
      const speedInput = await driver.findElement(
        By.css('[data-id="custom-voice-speed"] input')
      );
      await speedInput.clear();
      await speedInput.sendKeys("1.1x");
      await speedInput.sendKeys(Key.ENTER);
    } catch (e) {
      console.log("⚠️ Không tìm thấy ô nhập tốc độ – đã bỏ qua.");
    }

    const contentInput = await driver.findElement(
      By.className("public-DraftStyleDefault-block")
    );
    await contentInput.click();
    await driver
      .actions()
      .keyDown(Key.CONTROL)
      .sendKeys("v")
      .keyUp(Key.CONTROL)
      .perform();

    try {
      const inputWrapper = await driver.findElement(
        By.css("div.input-wrapper input.size-input")
      );
      await inputWrapper.clear();
      const rawFileName = path.basename(filePath, ".docx");
      const newFileName = rawFileName.replace(/_/g, " ");
      await inputWrapper.sendKeys(newFileName);
      console.log(`✏️ Đã đổi tên file thành: ${newFileName}`);
    } catch (err) {
      console.log("⚠️ Không tìm thấy ô đổi tên file.");
    }

    await driver.wait(until.elementLocated(By.id("convert-tts")), 1000).click();
    await waitForPageLoad(driver);
    closePopupLoop(driver, stopSignal);

    try {
      const downloadBtn = await driver.wait(
        until.elementLocated(By.className("download-button")),
        40000
      );
      await downloadBtn.click();
      console.log(`✅ Tải xong cho: ${account.email}`);
      await driver.sleep(3000);
      logResult(path.basename(filePath), account.email, true);
    } catch (err) {
      logResult(
        path.basename(filePath),
        account.email,
        false,
        "Không tìm thấy hoặc không click được nút Tải xuống"
      );
    }

    stopSignal.stop = true;
  } catch (err) {
    console.error(`❌ Lỗi với tài khoản ${account.email}:`, err);
  } finally {
    await driver.quit();
  }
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
    } catch (err) {
      logResult(path.basename(filePath), account.email, false, err.message);
    }
  }

  console.log("📋 Đã ghi xong báo cáo vào report.txt");
})();
