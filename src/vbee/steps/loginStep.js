// FILE: src/vbee/steps/loginStep.js

export async function loginStep(page, context, account) {
    console.log(`🧹 Đang tẩy rửa dữ liệu Vbee cũ cho session...`);

    // 1. Dùng CDP Session để xóa sạch Storage (LocalStorage, IndexedDB, ServiceWorker...)
    // Đây là bước quan trọng để fix lỗi "nhớ tài khoản cũ"
    const client = await context.newCDPSession(page);
    const origins = [
        'https://vbee.vn',
        'https://studio.vbee.vn',
        'https://accounts.vbee.vn'
    ];

    for (const origin of origins) {
        try {
            await client.send('Storage.clearDataForOrigin', {
                origin: origin,
                storageTypes: 'all', 
            });
        } catch (e) {}
    }

    // Xóa thêm Cookies liên quan đến vbee
    const cookies = await context.cookies();
    const vbeeCookies = cookies.filter(c => c.domain.includes('vbee.vn'));
    if (vbeeCookies.length > 0) {
        await context.clearCookies({ name: vbeeCookies.map(c => c.name) });
    }
    
    // Kiểm tra nếu vẫn còn dính login (phòng hờ) -> Logout tay
    if (page.url().includes('/studio/')) {
        await page.goto('https://studio.vbee.vn/auth/logout');
        await page.waitForTimeout(2000);
        await page.goto('https://studio.vbee.vn/auth/login');
    }

    console.log(`✅ Đã Clean dữ liệu cũ. Bắt đầu Login: ${account.email}`);

    await page.goto('https://vbee.vn/', { waitUntil: 'domcontentloaded' });

    await page.locator('#login-button:visible').click();
    
    // 2. Bắt đầu quy trình Login
    try {
        await page.waitForSelector('#username', { timeout: 10000 });
        
        // Clear input kỹ trước khi nhập
        await page.click('#username', { clickCount: 3 }); 
        await page.keyboard.press('Backspace');
        await page.type('#username', account.email, { delay: 80 });
        
        await page.click('#password', { clickCount: 3 });
        await page.keyboard.press('Backspace');
        await page.type('#password', account.password, { delay: 80 });
        
        await page.click(`//button[.//p[text()='Đăng nhập']]`);
        
        console.log("🔐 Đăng nhập thành công!");
    } catch (e) {
        console.log('⚠️ Lỗi thao tác: ' + e.message);
    }

    // 4. Đợi điều hướng vào trong (Check url hoặc element)
    try {
        await page.waitForURL('https://studio.vbee.vn/studio/text-to-speech', { timeout: 30000 });
        console.log("🔐 Vào trang text_to_speech thành công!");
    } catch (e) {
        console.log("Lỗi truy cập https://studio.vbee.vn/studio/text-to-speech: ", e);
    }
    
    // Đóng popup quảng cáo nếu có
    await closePopup(page);
}

async function closePopup(page) {
    try {
        const closeBtn = page.locator('.brz-popup2__close, button.close-icon').first();
        if (await closeBtn.isVisible({ timeout: 3000 })) {
            await closeBtn.click();
            console.log("❎ Đã đóng popup quảng cáo.");
        }
    } catch {}
}