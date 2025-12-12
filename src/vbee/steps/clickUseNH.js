// # hành động chính trên web (login, upload, set speed,...)
import { By, until } from "selenium-webdriver";
import { waitForPageLoad } from "../../utils/waitHelper.js";

export async function clickUseNH(driver) {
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
}
