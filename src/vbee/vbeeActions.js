// # hành động chính trên web (login, upload, set speed,...)
import { By, until, Key } from "selenium-webdriver";
import clipboard from "clipboardy";
import { closePopupLoop } from "./popupHandler.js";
import { waitForPageLoad } from "../utils/waitHelper.js";

export async function runWithAccount(driver, account, text, filePath, logResult, path) {
  await clipboard.writeSync(text);
  try {
    await driver.get("https://vbee.vn/text-to-speech");
    await waitForPageLoad(driver);

    console.log(`🔐 Đăng nhập với: ${account.email}`);

    try {
      const closeBtn = await driver.wait(
        until.elementLocated(By.xpath("//button[contains(text(), '×')]")),
        3000
      );
      await closeBtn.click();
    } catch { }

    await driver.findElement(By.id("btn-try-for-free-banner")).click();
    await waitForPageLoad(driver);

    await driver.findElement(By.xpath("//p[text()='Đăng nhập']/parent::a")).click();
    await waitForPageLoad(driver);

    await driver.findElement(By.id("username")).sendKeys(account.email);
    await driver.findElement(By.id("password")).sendKeys(account.password);
    await driver.findElement(By.xpath("//button[.//p[text()='Đăng nhập']]")).click();
    console.log("✅ Đã nhấn nút Đăng nhập");

    await waitForPageLoad(driver);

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

    await driver.sleep(3000);
    await setVoiceSpeed(driver);

    const contentInput = await driver.findElement(By.className("public-DraftStyleDefault-block"));
    await contentInput.click();
    await driver.actions().keyDown(Key.CONTROL).sendKeys("v").keyUp(Key.CONTROL).perform();

    const fileName = path.basename(filePath, ".docx").replace(/_/g, " ");
    try {
      const inputWrapper = await driver.findElement(By.css("div.input-wrapper input.size-input"));
      await inputWrapper.clear();
      await inputWrapper.sendKeys(fileName);
    } catch { }

    await driver.findElement(By.id("convert-tts")).click();

    const stopSignal = { stop: false };
    closePopupLoop(driver, stopSignal);

    const downloadBtn = await driver.wait(
      until.elementLocated(By.className("download-button")),
      40000
    );
    await downloadBtn.click();

    console.log(`✅ Tải xong cho: ${account.email}`);
    await driver.sleep(3000); // đợi tải
    logResult(path.basename(filePath), account.email, true);

  } catch (err) {
    logResult(path.basename(filePath), account.email, false, err.message);
  } finally {
    await driver.quit();
  }
}

// Thiết lập tốc độ giọng nói với xử lý che khuất
async function setVoiceSpeed(driver) {
  const speedValue = "1.15"; // 🔧 chỉ cần thay giá trị này 1 lần

  let attempts = 0;
  while (attempts < 2) {
    try {
      // 1) Mở combobox tốc độ
      const openBtn = await driver.findElement(
        By.css('[data-id="custom-voice-speed"] .MuiIconButton-root')
      );
      await openBtn.click();

      // 2) Chọn tốc độ từ menu xổ xuống
      const option = await driver.wait(
        until.elementLocated(
          By.xpath(`//li[contains(@data-speed, '${speedValue}') or .='${speedValue}x']`)
        ),
        5000
      );
      await option.click();
      console.log(`✅ Đã chọn tốc độ ${speedValue}x từ danh sách.`);
      return;
    } catch (err) {
      if (err.name === "ElementClickInterceptedError") {
        attempts++;
        console.log(`⚠️ Click bị chặn – thử nhấn ESC lần ${attempts}`);
        await driver.actions().sendKeys("\uE00C").perform(); // ESC
        await driver.sleep(1000);
      } else {
        console.log("⚠️ Lỗi khi chọn tốc độ:", err.message);
        break;
      }
    }
  }

  // Nếu không chọn được từ danh sách, nhập trực tiếp
  try {
    const speedInput = await driver.findElement(
      By.css('[data-id="custom-voice-speed"] input')
    );
    await speedInput.clear();
    await speedInput.sendKeys(`${speedValue}x`);
    await speedInput.sendKeys("\uE007"); // ENTER
    console.log(`✅ Đã nhập trực tiếp tốc độ ${speedValue}x.`);
  } catch (e) {
    console.log("❌ Không thể thiết lập tốc độ giọng nói.");
  }
}
