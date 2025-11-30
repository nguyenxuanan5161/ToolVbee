// # hành động chính trên web (login, upload, set speed,...)
import { By, until, Key } from "selenium-webdriver";
import { closePopupLoop } from "../popupHandler.js";

export async function convertVbee(
  driver,
  account,
  text,
  filePath,
  logResult,
  path
) {

  await driver.sleep(3000);
  await setVoiceSpeed(driver);

  const contentInput = await driver.findElement(
    By.className("public-DraftStyleDefault-block")
  );
  await contentInput.click();

  await driver.executeScript(`
  const editor = document.querySelector(".public-DraftStyleDefault-block");
  if (editor) {
    editor.innerHTML = arguments[0]
      .replace(/\\n/g, "<br>");
    const evt = new Event('input', { bubbles: true });
    editor.dispatchEvent(evt);
  }
`, text);

  const fileName = path.basename(filePath, ".docx").replace(/_/g, " ");
  try {
    const inputWrapper = await driver.findElement(
      By.css("div.input-wrapper input.size-input")
    );
    await inputWrapper.clear();
    await inputWrapper.sendKeys(fileName);
  } catch {}

  await driver.findElement(By.id("convert-tts")).click();

  const stopSignal = { stop: false };
  closePopupLoop(driver, stopSignal);

  // nhấn nút esc khi thấy bị che
  const isDownloaded = await clickDownloadWithRetry(driver);

  if (!isDownloaded) {
    console.log("❌ Không thể click download sau khi thử ESC.");
    logResult(path.basename(filePath), account.email, false);
    return;
  }

  // const downloadBtn = await driver.wait(
  //     until.elementLocated(By.className("download-button")),
  //     40000
  // );
  // await downloadBtn.click();

  console.log(`✅ Tải xong cho: ${account.email}`);
  await driver.sleep(3000); // đợi tải
  logResult(path.basename(filePath), account.email, true);
}

// --- Xử lý download có che khuất giống setVoiceSpeed() ---
async function clickDownloadWithRetry(driver) {
  const MAX_ATTEMPTS = 2;
  let attempts = 0;

  while (attempts < MAX_ATTEMPTS) {
    try {
      const downloadBtn = await driver.wait(
        until.elementLocated(By.className("download-button")),
        40000
      );

      await driver.wait(until.elementIsEnabled(downloadBtn), 5000);
      await driver.wait(until.elementIsVisible(downloadBtn), 5000);

      await downloadBtn.click();
      console.log("✅ Đã click nút download.");
      return true;
    } catch (err) {
      if (err.name === "ElementClickInterceptedError") {
        attempts++;
        console.log(`⚠️ Download bị che – nhấn ESC lần ${attempts}...`);
        await driver.actions().sendKeys("\uE00C").perform(); // ESC
        await driver.sleep(800);
      } else {
        console.log("❌ Lỗi khi download:", err.message);
        break;
      }
    }
  }
  return false;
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
          By.xpath(
            `//li[contains(@data-speed, '${speedValue}') or .='${speedValue}x']`
          )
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
