import { By, until } from "selenium-webdriver";
import { waitForPageLoad } from "../../utils/waitHelper.js";
import { captureTokenFromNetwork } from "../../utils/networkHelper.js";
import { saveAccountToken } from "../../utils/accountManager.js";

export async function loginStep(driver, account) {
    console.log(`🔐 Đăng nhập với: ${account.email}`);

    // 1. Vào trang Login
    await driver.get("https://studio.vbee.vn/auth/login");
    await waitForPageLoad(driver);

    // 2. Nhập thông tin
    try {
        await driver.findElement(By.id("username")).sendKeys(account.email);
        await driver.findElement(By.id("password")).sendKeys(account.password);
        
        const loginBtn = await driver.findElement(
            By.xpath("//button[@type='submit' or contains(., 'Đăng nhập')]")
        );
        await loginBtn.click();
        console.log("✅ Đã nhấn nút Đăng nhập");
    } catch {
        console.log("⚠️ Lỗi thao tác form login: " + e.message);
        throw e;
    };

    // 3. Chờ chuyển trang vào Studio (Dấu hiệu đăng nhập thành công)
    // Chờ URL chứa 'studio' hoặc chờ avatar xuất hiện
    try {
        await driver.wait(until.urlContains("/studio/text-to-speech"), 20000);
        console.log("✅ Đã chuyển hướng vào Studio.");
    } catch (e) {
        console.log("⚠️ Đăng nhập có vẻ lâu hoặc thất bại.");
    }

    // 4. 🔥 BẮT TOKEN NGAY TẠI ĐÂY 🔥
    // Đợi một chút để browser gửi các request khởi tạo (chứa token)
    await driver.sleep(3000);

    console.log("🔍 Đang quét Token từ Network...");
    const token = await captureTokenFromNetwork(driver, "vbee.vn");

    if (token) {
        console.log(`🎉 BẮT ĐƯỢC TOKEN: ${token.substring(0, 15)}...`);
        // Gán token vào object account để dùng cho các bước sau (API)
        account.token = token;
        
        // (Tùy chọn) Lưu token vào file json nếu muốn dùng lại như Tool 2
        saveAccountToken(account.email, account.password, token);
    } else {
        console.log("❌ Không bắt được Token (Có thể login lỗi hoặc chưa load xong).");
    }

    // Đóng popup quảng cáo nếu có (giữ lại logic cũ của Tool 1)
    try {
        const closeBtn = await driver.wait(
            until.elementLocated(By.xpath("//button[contains(text(), '×') or @data-action='skip']")),
            3000
        );
        await closeBtn.click();
    } catch { }
}
