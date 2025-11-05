import { By, until } from "selenium-webdriver";
import { waitForPageLoad } from "../../utils/waitHelper.js";

export async function loginStep(driver, account) {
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
}
