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
    } catch {}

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
    } catch {}

    await driver.findElement(By.id("convert-tts")).click();

    const stopSignal = { stop: false };
    closePopupLoop(driver, stopSignal);

    const downloadBtn = await driver.wait(
      until.elementLocated(By.className("download-button")),
      40000
    );
    await downloadBtn.click();

    console.log(`✅ Tải xong cho: ${account.email}`);
    logResult(path.basename(filePath), account.email, true);

  } catch (err) {
    logResult(path.basename(filePath), account.email, false, err.message);
  } finally {
    await driver.quit();
  }
}

async function setVoiceSpeed(driver) {
  try {
    const openBtn = await driver.findElement(By.css('[data-id="custom-voice-speed"] .MuiIconButton-root'));
    await openBtn.click();
    const option = await driver.wait(until.elementLocated(By.xpath("//li[contains(@data-speed, '1.1')]")), 5000);
    await option.click();
    console.log("✅ Đã chọn tốc độ 1.1x");
  } catch (e) {
    console.log("⚠️ Không chọn được tốc độ, thử nhập thủ công");
    try {
      const input = await driver.findElement(By.css('[data-id="custom-voice-speed"] input'));
      await input.clear();
      await input.sendKeys("1.1x", Key.ENTER);
    } catch {}
  }
}
