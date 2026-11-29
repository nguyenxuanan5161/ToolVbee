// FILE: src/vbee/steps/loginStep.js
// import { openAndLoginGmail } from "./loginGmail.js";
// import { fetchVbeeOtp, fetchVbeeOtpFromBrowser } from "../../utils/mailOtp.js";

const STUDIO_URL = "https://studio.vbee.vn/studio/text-to-speech";
const FLEET_OTP_API_URL = process.env.FLEET_OTP_API_URL || "http://localhost:8000/api/v1/gmail/otp/fetch";
const FLEET_API_KEY = process.env.FLEET_API_KEY || "dev-admin-key";
const FLEET_MASTER_EMAIL = process.env.FLEET_MASTER_EMAIL || "linhthai200513@gmail.com";

async function fetchOtpFromFleetManager(toEmail, { sender = "vbee", timeoutSeconds = 45 } = {}) {
    console.log(
        `📩 Đang gọi Gmail Fleet Manager API lấy mã OTP cho ${toEmail} (hộp thư tổng: ${FLEET_MASTER_EMAIL})...`
    );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), (timeoutSeconds + 15) * 1000);
    try {
        const res = await fetch(FLEET_OTP_API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-API-Key": FLEET_API_KEY,
            },
            body: JSON.stringify({
                email: FLEET_MASTER_EMAIL,
                to_email: toEmail,
                sender,
                since_seconds: 300,
                timeout_seconds: timeoutSeconds,
                poll_interval_seconds: 3,
            }),
            signal: controller.signal,
        });

        if (!res.ok) {
            const errText = await res.text().catch(() => "");
            throw new Error(`HTTP ${res.status}: ${errText}`);
        }

        const data = await res.json();
        if (data.found && data.code) {
            return String(data.code).trim();
        }
        console.log(`⚠️ Không tìm thấy mã OTP từ API (${data.status}): ${data.detail || ""}`);
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function isOnStudio(url) {
    return url.includes("studio.vbee.vn/studio/text-to-speech");
}

function isLoginPage(url) {
    return (
        url.includes("accounts.vbee.vn") ||
        url.includes("/auth/login") ||
        url.includes("login")
    );
}

async function fillOtpAndSubmit(page, otp) {
    // Tìm các ô input hiển thị (loại trừ username/password/hidden/checkbox)
    const inputs = page.locator(
        'input:visible:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not(#username):not(#password)'
    );
    const count = await inputs.count();

    if (count >= 6) {
        // Dạng 6 ô riêng lẻ mỗi ô 1 chữ số
        for (let i = 0; i < 6; i++) {
            await inputs.nth(i).click();
            await inputs.nth(i).fill(otp[i]);
        }
    } else if (count >= 1) {
        // Dạng 1 ô nhập liền 6 chữ số
        const firstInput = inputs.first();
        await firstInput.click();
        await firstInput.fill("");
        await firstInput.type(otp, { delay: 60 });
    } else {
        // Fallback: gõ trực tiếp qua bàn phím nếu focus đã nằm sẵn ở ô OTP
        await page.keyboard.type(otp, { delay: 80 });
    }

    // Chờ nhẹ xem Vbee có tự submit khi đủ 6 số không
    await page.waitForTimeout(1500);
    if (isOnStudio(page.url())) return;

    // Nếu chưa tự chuyển trang thì bấm nút Xác nhận / Xác minh / Tiếp tục
    const submitBtn = page
        .locator(
            'button:visible:not([disabled]):has-text("Xác nhận"), button:visible:not([disabled]):has-text("Xác minh"), button:visible:not([disabled]):has-text("Tiếp tục"), button:visible:not([disabled])[type="submit"]'
        )
        .first();

    if (await submitBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await submitBtn.click();
    }
}

export async function loginStep(page, context, account) {
    console.log(`🔍 Kiểm tra phiên đăng nhập sẵn cho: ${account.email}...`);

    // 1. Thử vào thẳng Studio bằng session đã lưu trong profile riêng (không xóa cookie/storage)
    await page.goto(STUDIO_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(4000);

    if (isOnStudio(page.url())) {
        console.log(`✅ Đã có sẵn phiên đăng nhập (${account.email})! Bỏ qua bước Login.`);
        await closePopup(page);
        return;
    }

    // 2. Chưa đăng nhập -> điền tài khoản & mật khẩu
    console.log(`🔑 Chưa có phiên đăng nhập. Bắt đầu Login: ${account.email}`);

    if (!isLoginPage(page.url())) {
        await page.goto("https://vbee.vn/", { waitUntil: "domcontentloaded" });
        const loginBtn = page.locator("#login-button:visible");
        if (await loginBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
            await loginBtn.click();
        }
    }

    let loginStartTime = new Date();

    try {
        await page.waitForSelector("#username", { timeout: 15000 });

        await page.click("#username", { clickCount: 3 });
        await page.keyboard.press("Backspace");
        await page.type("#username", account.email, { delay: 60 });

        await page.click("#password", { clickCount: 3 });
        await page.keyboard.press("Backspace");
        await page.type("#password", account.password, { delay: 60 });

        const submitBtn = page.locator(`//button[.//p[text()='Đăng nhập']]`);

        // Chờ người dùng tự tick Cloudflare "Verify you are human" trên cửa sổ Edge
        console.log(
            "⏳ Vui lòng tick xác minh Cloudflare trên cửa sổ Edge (tool sẽ tự bấm Đăng nhập & lấy OTP sau khi nút sáng)..."
        );

        // 4. Chờ trong 5s
        console.log("⏳ Đang chờ trong 5s...");
        await page.waitForTimeout(5000);

        await page.keyboard.press("Tab");
        await page.keyboard.press("Tab");
        await page.keyboard.press("Tab");

        await page.keyboard.press("Space");

        console.log("✅ Đã tick checkbox Cloudflare Verify.");
        await page.waitForTimeout(2000);

        const waitDeadline = Date.now() + 180000; // Chờ tối đa 3 phút
        let submitted = false;

        while (Date.now() < waitDeadline) {
            if (isOnStudio(page.url())) {
                submitted = true;
                break;
            }

            // Nếu người dùng đã tự bấm Đăng nhập và chuyển sang màn hình OTP
            const usernameStillVisible = await page
                .locator("#username")
                .isVisible()
                .catch(() => false);
            if (!usernameStillVisible) {
                submitted = true;
                break;
            }

            // Nếu nút Đăng nhập đã được kích hoạt (sau khi tick Cloudflare xong) -> bấm luôn
            const isEnabled = await submitBtn.isEnabled().catch(() => false);
            if (isEnabled) {
                loginStartTime = new Date();
                await submitBtn.click();
                submitted = true;
                console.log("🔐 Đã bấm nút Đăng nhập!");
                break;
            }

            await page.waitForTimeout(500);
        }

        if (!submitted) {
            throw new Error("Quá thời gian chờ xác minh Cloudflare (3 phút).");
        }

        // 5. Lấy mã OTP Vbee mới nhất qua Gmail Fleet Manager API (thay cho mở tab Gmail)
        await page.waitForTimeout(2000);
        if (isOnStudio(page.url())) {
            console.log("🔐 Vào trang text-to-speech thành công (không cần OTP)!");
            await closePopup(page);
            return { status: "logged_in", otp: null };
        }

        // --- Cách cũ: Mở tab mới, đăng nhập Gmail để lấy OTP ---
        // const { mailPage, otp } = await openAndLoginGmail(page.context(), account);
        // if (mailPage && !mailPage.isClosed()) {
        //     await mailPage.close().catch(() => { });
        //     console.log("❎ Đã đóng tab Gmail.");
        // }
        const otp = await fetchOtpFromFleetManager(account.email);

        if (otp) {
            console.log(`🎯 Mã OTP lấy được: ${otp}`);

            await page.bringToFront();
            await page.waitForTimeout(500);

            // 7. Nhập mã OTP xác thực 2 bước trên Vbee
            await fillOtpAndSubmit(page, otp);

            try {
                await page.waitForURL("**/studio/text-to-speech**", { timeout: 30000 });
                console.log("🔐 Xác thực 2 bước và đăng nhập Vbee Studio thành công!");
                return { status: "logged_in", otp };
            } catch {
                console.log("⚠️ Đã nhập mã OTP nhưng chưa tự chuyển vào Studio, vui lòng kiểm tra tab Vbee.");
                return { status: "otp_submitted", otp };
            }
        }

        return { status: "otp_not_found", otp: null };

    } catch (e) {
        console.log("⚠️ Lỗi bước điền đăng nhập: " + e.message);
    }

    // 3. Kiểm tra xem đã vào thẳng Studio hay đang ở màn hình xác minh 2 bước (OTP qua mail)
    try {
        await page.waitForURL("**/studio/text-to-speech**", { timeout: 8000 });
        console.log("🔐 Vào trang text-to-speech thành công (không cần OTP)!");
        await closePopup(page);
        return;
    } catch {
        // Chưa vào Studio -> khả năng cao đang ở màn hình nhập mã OTP 2 bước
    }

    // 4. Xử lý mã OTP 2 bước gửi về Gmail (gọi qua Gmail Fleet Manager API)
    if (!isOnStudio(page.url())) {
        try {
            const otp = await fetchOtpFromFleetManager(account.email);

            // --- Cách cũ: đọc qua IMAP hoặc mở tab Gmail web ---
            // let otp = null;
            // if (account.app_password && account.app_password.trim()) {
            //     otp = await fetchVbeeOtp({
            //         email: account.email,
            //         appPassword: account.app_password,
            //         sinceDate: loginStartTime,
            //         timeoutMs: 90000,
            //     });
            // } else {
            //     otp = await fetchVbeeOtpFromBrowser(context, {
            //         email: account.email,
            //         password: account.password,
            //         timeoutMs: 120000,
            //     });
            // }

            if (otp) {
                console.log(`✅ Đã lấy được mã OTP từ Gmail Fleet Manager: ${otp}`);
                await page.bringToFront();
                await fillOtpAndSubmit(page, otp);
            }
        } catch (otpErr) {
            console.log(
                `⚠️ Không tự lấy được OTP (${otpErr.message}). Vui lòng nhập tay trên cửa sổ Edge...`
            );
            await page.bringToFront().catch(() => { });
        }
    }

    // 5. Đợi điều hướng vào Studio (hỗ trợ cả trường hợp nhập tay fallback)
    try {
        await page.waitForURL("**/studio/text-to-speech**", { timeout: 120000 });
        console.log("🔐 Vào trang text-to-speech thành công!");
    } catch (e) {
        console.log("Lỗi truy cập https://studio.vbee.vn/studio/text-to-speech: ", e);
    }

    // Đóng popup quảng cáo nếu có
    await closePopup(page);
}

async function closePopup(page) {
    try {
        const closeBtn = page
            .locator(".brz-popup2__close, button.close-icon")
            .first();
        if (await closeBtn.isVisible({ timeout: 3000 })) {
            await closeBtn.click();
            console.log("❎ Đã đóng popup quảng cáo.");
        }
    } catch { }
}
