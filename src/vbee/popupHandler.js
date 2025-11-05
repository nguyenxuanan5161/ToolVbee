// # xử lý đóng popup tự động
import { By } from "selenium-webdriver";

export function closePopupLoop(driver, stopSignal) {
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
    } catch {}

    try {
      const closeBtn = await driver.findElement(By.css(".brz-popup2__close"));
      if (closeBtn) {
        await closeBtn.click();
        console.log("🔇 Đã đóng popup khác.");
      }
    } catch {}
  }, 1000);
}
