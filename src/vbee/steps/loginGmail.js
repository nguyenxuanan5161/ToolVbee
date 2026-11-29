const GMAIL_LOGIN_URL =
    "https://accounts.google.com/ServiceLogin?service=mail&continue=https%3A%2F%2Fmail.google.com%2Fmail%2F";

const VBEE_OTP_SUBJECT_REGEX = /(\d{6})\s+là mã OTP xác minh đăng nhập Vbee/i;
const GENERIC_6_DIGITS_REGEX = /\b(\d{6})\b/;

/**
 * Kiểm tra xem URL thực sự đang ở trang Hộp thư Gmail hay không
 * (dùng hostname để tránh nhầm với tham số ?continue=https://mail.google.com/mail/ trên accounts.google.com).
 */
function isOnGmailInbox(url) {
    try {
        const parsed = new URL(url);
        return (
            parsed.hostname === "mail.google.com" &&
            parsed.pathname.startsWith("/mail")
        );
    } catch {
        return false;
    }
}

/**
 * Chờ 1 locator hiển thị thực sự (Playwright isVisible() không chờ theo timeout).
 */
async function waitVisible(locator, timeout = 15000) {
    try {
        await locator.waitFor({ state: "visible", timeout });
        return true;
    } catch {
        return false;
    }
}

/**
 * Bỏ qua các màn hình gợi ý bảo mật của Google sau khi đăng nhập
 * (ví dụ: "Bảo vệ quyền truy cập vào tài khoản bằng video selfie" -> nhấn "Để sau" / "Not now").
 */
async function dismissPostLoginPrompts(mailPage, maxChecks = 4) {
    for (let i = 0; i < maxChecks; i++) {
        if (isOnGmailInbox(mailPage.url())) return;

        const skipBtn = mailPage
            .locator(
                'button:has-text("Để sau"), button:has-text("Not now"), [role="button"]:has-text("Để sau"), [role="button"]:has-text("Not now")'
            )
            .first();

        if (await waitVisible(skipBtn, 4000)) {
            console.log('⏭️ Phát hiện màn hình gợi ý Google -> nhấn "Để sau"...');
            await skipBtn.click();
            await mailPage.waitForTimeout(2500);
            await mailPage.waitForLoadState("networkidle").catch(() => {});
        } else {
            break;
        }
    }
}

/**
 * Tìm email mới nhất trong Hộp thư đến có dạng "<6 số> là mã OTP xác minh đăng nhập Vbee..."
 * và trả về mã OTP 6 chữ số.
 */
async function findLatestVbeeOtp(mailPage, timeoutMs = 90000) {
    console.log("🔎 Đang tìm email OTP Vbee mới nhất trong Hộp thư đến...");
    const deadline = Date.now() + timeoutMs;

    // Đảm bảo danh sách thư đã load
    await mailPage.locator("tr.zA").first().waitFor({ state: "visible", timeout: 20000 }).catch(() => {});

    while (Date.now() < deadline) {
        // Ưu tiên thư chưa đọc (tr.zA.zE) trước, sau đó kiểm tra tất cả thư (tr.zA) từ mới nhất trở xuống
        for (const selector of ["tr.zA.zE", "tr.zA"]) {
            const rows = mailPage.locator(selector);
            const count = await rows.count().catch(() => 0);

            for (let i = 0; i < Math.min(count, 15); i++) {
                const row = rows.nth(i);
                const text = (await row.innerText().catch(() => "")) || "";
                const lower = text.toLowerCase();

                if (!lower.includes("vbee")) continue;

                const match =
                    text.match(VBEE_OTP_SUBJECT_REGEX) ||
                    (lower.includes("otp") ? text.match(GENERIC_6_DIGITS_REGEX) : null);

                if (match && match[1]) {
                    const otp = match[1];
                    await row.click().catch(() => {});
                    await mailPage.waitForTimeout(800);
                    console.log(`✅ Đã lấy được mã OTP Vbee mới nhất: ${otp}`);
                    return otp;
                }
            }
        }

        // Chưa thấy -> bấm Làm mới / Refresh và chờ 4s
        const refreshBtn = mailPage
            .locator('[aria-label="Làm mới"], [aria-label="Refresh"]')
            .first();
        if (await waitVisible(refreshBtn, 1000)) {
            await refreshBtn.click().catch(() => {});
        } else {
            await mailPage.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
        }

        await mailPage.waitForTimeout(4000);
    }

    console.log("⚠️ Hết thời gian chờ nhưng không tìm thấy email OTP Vbee.");
    return null;
}

/**
 * Mở một tab mới từ context hiện tại, đăng nhập vào Gmail bằng đúng email & mật khẩu Vbee,
 * nhấn "Để sau" nếu gặp gợi ý bảo mật, rồi tìm email OTP Vbee mới nhất và trả về mã OTP.
 */
export async function openAndLoginGmail(context, account) {
    const mailPage = await context.newPage();
    const email = account.email.trim();
    const password = account.password;

    console.log(`📧 Đang mở Gmail cho: ${email}...`);

    await mailPage.goto(GMAIL_LOGIN_URL, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
    });

    await mailPage.waitForLoadState("networkidle").catch(() => {});
    console.log("🌐 URL hiện tại:", mailPage.url());

    // Nếu chưa vào thẳng Gmail Inbox -> thực hiện đăng nhập
    if (!isOnGmailInbox(mailPage.url())) {
        // Bước 1: Kiểm tra màn hình chọn tài khoản đã lưu hoặc ô nhập Email
        const savedAccount = mailPage
            .locator(`[data-identifier="${email}"]`)
            .first();
        const emailInput = mailPage
            .locator('#identifierId, input[type="email"], input[name="identifier"]')
            .first();

        if (await waitVisible(savedAccount, 2000)) {
            await savedAccount.click();
        } else if (await waitVisible(emailInput, 15000)) {
            await emailInput.click();
            await emailInput.fill("");
            await emailInput.type(email, { delay: 60 });

            const nextBtn = mailPage.locator("#identifierNext").first();
            if (await waitVisible(nextBtn, 3000)) {
                await nextBtn.click();
            } else {
                await mailPage.keyboard.press("Enter");
            }
            console.log("✅ Đã nhập email Gmail và bấm Next:", email);
        } else {
            console.log("⚠️ Không tìm thấy ô nhập Email trên trang Google.");
            return { mailPage, otp: null };
        }

        // Bước 2: Chờ ô nhập Mật khẩu và điền mật khẩu
        const passInput = mailPage
            .locator('input[name="Passwd"], input[type="password"]')
            .first();

        if (await waitVisible(passInput, 15000)) {
            await mailPage.waitForTimeout(500);
            await passInput.click();
            await passInput.fill("");
            await passInput.type(password, { delay: 60 });

            const passNextBtn = mailPage.locator("#passwordNext").first();
            if (await waitVisible(passNextBtn, 3000)) {
                await passNextBtn.click();
            } else {
                await mailPage.keyboard.press("Enter");
            }
            console.log("🔐 Đã nhập mật khẩu Gmail và bấm Next.");
            await mailPage.waitForTimeout(3000);
        } else {
            console.log("⚠️ Không thấy ô nhập mật khẩu Gmail.");
        }

        // Bước 3: Nhấn "Để sau" / "Not now" nếu Google hiện gợi ý video selfie hoặc bảo mật
        await dismissPostLoginPrompts(mailPage);

        // Nếu vẫn chưa tự về Gmail Inbox thì chờ thêm tối đa 30s
        if (!isOnGmailInbox(mailPage.url())) {
            console.log("⏳ Đang chờ chuyển vào Hộp thư đến Gmail...");
            await mailPage
                .waitForURL((url) => isOnGmailInbox(url.toString()), { timeout: 30000 })
                .catch(() => {});
        }
    }

    if (!isOnGmailInbox(mailPage.url())) {
        console.log("⚠️ Chưa vào được Hộp thư đến Gmail. URL hiện tại:", mailPage.url());
        return { mailPage, otp: null };
    }

    console.log(`✅ Đã vào Hộp thư đến Gmail (${email})!`);

    // Bước 4: Tìm email OTP Vbee mới nhất và lấy mã 6 chữ số
    const otp = await findLatestVbeeOtp(mailPage);
    return { mailPage, otp };
}
