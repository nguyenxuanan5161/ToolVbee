// FILE: src/utils/mailOtp.js
import { ImapFlow } from "imapflow";

const VBEE_OTP_SUBJECT_REGEX = /(\d{6})\s+là mã OTP xác minh đăng nhập Vbee/i;
const GENERIC_6_DIGITS_REGEX = /\b(\d{6})\b/;

/**
 * Cách 1: Kết nối Gmail qua IMAP (dùng App Password 16 ký tự) và chờ mã OTP Vbee mới nhất.
 */
export async function fetchVbeeOtp({
    email,
    appPassword,
    sinceDate = new Date(Date.now() - 30000),
    timeoutMs = 90000,
    pollIntervalMs = 3000,
}) {
    if (!email || !appPassword) {
        throw new Error("Thiếu email hoặc app_password để đọc Gmail IMAP.");
    }

    const cleanPass = appPassword.replace(/\s+/g, "");
    const cutoffTime = sinceDate.getTime() - 15000;
    const deadline = Date.now() + timeoutMs;

    const client = new ImapFlow({
        host: "imap.gmail.com",
        port: 993,
        secure: true,
        auth: {
            user: email.trim(),
            pass: cleanPass,
        },
        logger: false,
    });

    await client.connect();

    try {
        while (Date.now() < deadline) {
            const lock = await client.getMailboxLock("INBOX");
            try {
                const total = client.mailbox?.exists || 0;
                if (total > 0) {
                    const startSeq = Math.max(1, total - 14);
                    const range = `${startSeq}:${total}`;

                    const candidates = [];
                    for await (const msg of client.fetch(range, {
                        envelope: true,
                        internalDate: true,
                    })) {
                        const msgDate = msg.internalDate
                            ? new Date(msg.internalDate).getTime()
                            : msg.envelope?.date
                              ? new Date(msg.envelope.date).getTime()
                              : 0;

                        if (msgDate < cutoffTime) continue;

                        const subject = msg.envelope?.subject || "";
                        const fromText = (msg.envelope?.from || [])
                            .map((f) => `${f.name || ""} ${f.address || ""}`)
                            .join(" ")
                            .toLowerCase();

                        const isVbee =
                            fromText.includes("vbee") ||
                            subject.toLowerCase().includes("vbee");
                        if (!isVbee) continue;

                        const match =
                            subject.match(VBEE_OTP_SUBJECT_REGEX) ||
                            subject.match(GENERIC_6_DIGITS_REGEX);

                        if (match && match[1]) {
                            candidates.push({ otp: match[1], msgDate, subject });
                        }
                    }

                    if (candidates.length > 0) {
                        candidates.sort((a, b) => b.msgDate - a.msgDate);
                        return candidates[0].otp;
                    }
                }
            } finally {
                lock.release();
            }

            await new Promise((r) => setTimeout(r, pollIntervalMs));
        }

        throw new Error(
            `Hết thời gian chờ (${Math.round(timeoutMs / 1000)}s) nhưng chưa nhận được email OTP Vbee cho ${email}.`
        );
    } finally {
        await client.logout().catch(() => {});
    }
}

/**
 * Cách 2: Mở 1 tab mới vào Gmail web (https://mail.google.com/), tự đăng nhập nếu chưa login
 * và đọc mã OTP 6 số từ email Vbee mới nhất trong Hộp thư đến.
 */
export async function fetchVbeeOtpFromBrowser(
    context,
    { email, password, timeoutMs = 120000 }
) {
    const mailPage = await context.newPage();

    try {
        console.log(`📧 Mở tab Gmail mới cho: ${email}...`);
        await mailPage.goto("https://mail.google.com/mail/u/0/#inbox", {
            waitUntil: "domcontentloaded",
        });
        await mailPage.waitForTimeout(2500);

        // Nếu bị chuyển sang trang đăng nhập Google -> tự điền email & mật khẩu
        if (mailPage.url().includes("accounts.google.com")) {
            console.log(`🔑 Đang đăng nhập Gmail: ${email}...`);

            // Bước nhập Email
            const emailInput = mailPage.locator('input[type="email"]');
            if (await emailInput.isVisible({ timeout: 5000 }).catch(() => false)) {
                await emailInput.fill(email.trim());
                await mailPage.keyboard.press("Enter");
                await mailPage.waitForTimeout(2500);
            }

            // Bước nhập Mật khẩu
            const passInput = mailPage.locator('input[type="password"]:visible');
            if (await passInput.isVisible({ timeout: 10000 }).catch(() => false)) {
                await passInput.fill(password);
                await mailPage.keyboard.press("Enter");
                await mailPage.waitForTimeout(2500);
            }

            // Nếu Google yêu cầu xác minh bổ sung -> chờ người dùng xác nhận trên tab Gmail
            if (!mailPage.url().includes("mail.google.com/mail")) {
                console.log(
                    "⏳ Nếu Google hỏi xác minh bảo mật, vui lòng xác nhận trên tab Gmail (chờ tối đa 2 phút)..."
                );
                await mailPage.waitForURL("**/mail.google.com/mail/**", {
                    timeout: timeoutMs,
                });
            }
        }

        console.log("📥 Đã vào Hộp thư đến Gmail. Đang chờ email OTP từ Vbee...");
        const deadline = Date.now() + timeoutMs;

        while (Date.now() < deadline) {
            // Ưu tiên kiểm tra thư chưa đọc (tr.zA.zE) trước để tránh lấy nhầm mã cũ
            const unreadRows = mailPage.locator("tr.zA.zE");
            const unreadCount = await unreadRows.count().catch(() => 0);

            for (let i = 0; i < Math.min(unreadCount, 10); i++) {
                const row = unreadRows.nth(i);
                const text = (await row.innerText().catch(() => "")) || "";
                if (!text.toLowerCase().includes("vbee")) continue;

                const match =
                    text.match(VBEE_OTP_SUBJECT_REGEX) ||
                    text.match(GENERIC_6_DIGITS_REGEX);

                if (match && match[1]) {
                    // Click mở thư để đánh dấu đã đọc (lần sau không lấy trùng mã cũ)
                    await row.click().catch(() => {});
                    await mailPage.waitForTimeout(800);
                    return match[1];
                }
            }

            // Nếu không thấy thư chưa đọc, kiểm tra thư đầu tiên (phòng trường hợp đã mở sẵn)
            const topRows = mailPage.locator("tr.zA");
            const topCount = await topRows.count().catch(() => 0);
            if (topCount > 0) {
                const firstText = (await topRows.first().innerText().catch(() => "")) || "";
                if (
                    firstText.toLowerCase().includes("vbee") &&
                    VBEE_OTP_SUBJECT_REGEX.test(firstText)
                ) {
                    const match = firstText.match(VBEE_OTP_SUBJECT_REGEX);
                    // Chỉ lấy từ thư đã đọc nếu đã chờ > 15s mà không có thư mới chưa đọc
                    if (match && match[1] && deadline - Date.now() < timeoutMs - 15000) {
                        return match[1];
                    }
                }
            }

            // Bấm nút làm mới (Refresh) trong Gmail nếu có, hoặc đợi 4s
            const refreshBtn = mailPage
                .locator('[aria-label="Làm mới"], [aria-label="Refresh"]')
                .first();
            if (await refreshBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
                await refreshBtn.click().catch(() => {});
            } else {
                await mailPage.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
            }

            await mailPage.waitForTimeout(4000);
        }

        throw new Error(
            `Hết thời gian chờ (${Math.round(timeoutMs / 1000)}s) nhưng chưa thấy email OTP Vbee trong Gmail (${email}).`
        );
    } finally {
        await mailPage.close().catch(() => {});
    }
}
