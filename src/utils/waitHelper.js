//  # chờ page load, chờ element
import { By, until, Key } from "selenium-webdriver";

export async function waitForPageLoad(driver, timeout = 15000) {
  await driver.wait(async () => {
    const readyState = await driver.executeScript("return document.readyState");
    return readyState === "complete";
  }, timeout);
}

export async function waitAndClick(driver, locator, timeout = 10000) {
  const el = await driver.wait(until.elementLocated(locator), timeout);
  await el.click();
}

export async function pressESC(page) {
  // 1️⃣ Click ra ngoài (góc trên trái)
  try {
    await page
      .locator("body")
      .click({ force: true, position: { x: 0, y: 0 } });
  } catch (e) {}

  // 2️⃣ Nhấn ESC
  try {
    await page.keyboard.press("Escape");
  } catch (e) {}
}

/**
 * Nhấn click an toàn, tự động ESC nếu bị che khuất
 * @param {WebDriver} driver - đối tượng selenium
 * @param {string|By} selector - CSS selector hoặc đối tượng By
 * @param {number} retries - số lần thử lại (mặc định 2)
 */
export async function safeClick(driver, selector, retries = 2) {
  let attempts = 0;
  while (attempts < retries) {
    try {
      const element =
        typeof selector === "string"
          ? await driver.wait(until.elementLocated(By.css(selector)), 5000)
          : await driver.wait(until.elementLocated(selector), 5000);

      await driver.executeScript("arguments[0].scrollIntoView(true);", element);
      await driver.wait(until.elementIsVisible(element), 3000);

      await element.click();
      console.log(`✅ Click thành công: ${selector}`);
      return true;
    } catch (err) {
      if (err.name === "ElementClickInterceptedError") {
        attempts++;
        console.log(`⚠️ Click bị chặn (lần ${attempts}) — thử nhấn ESC để đóng popup...`);
        await driver.actions().sendKeys(Key.ESCAPE).perform();
        await driver.sleep(1000); // đợi popup đóng
      } else {
        console.log(`⚠️ Lỗi khi click '${selector}':`, err.message);
        break;
      }
    }
  }

  console.log(`❌ Không thể click phần tử: ${selector}`);
  return false;
}

