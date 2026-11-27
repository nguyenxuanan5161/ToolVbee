// FILE: src/vbee/driver.js
import { chromium } from "playwright";
import path from "path";
import fs from "fs";

// ===============================================
// CẤU HÌNH TÀI KHOẢN
// ===============================================
const GOOGLE_PROFILE = {
    email: 'truonganabcxyz@gmail.com',
    pass: 'xuanan123'
};
// ===============================================

export async function createDriver(customDownloadDir) {
    // 1. Mở Profile Chrome
    const profilePath = path.resolve(process.cwd(), 'profiles', GOOGLE_PROFILE.email);
    console.log(`📂 Đang tải Profile: ${profilePath}`);
    
    // Đường dẫn download
    const downloadPath = customDownloadDir ? path.resolve(customDownloadDir) : path.resolve("output");
    if (!fs.existsSync(downloadPath)) fs.mkdirSync(downloadPath, { recursive: true });

    const context = await chromium.launchPersistentContext(profilePath, {
        headless: false, // Chạy có giao diện
        channel: 'msedge', // Dùng Microsoft Edge thay vì Chrome
        viewport: null, // Full size
        args: [
            '--start-maximized',
            '--disable-blink-features=AutomationControlled', // Ẩn bot
            '--disable-infobars',
            "--no-default-browser-check",
            "--disable-notifications",
        ],
        downloadsPath: downloadPath, // Setup đường dẫn tải về
        acceptDownloads: true,
        permissions: []
    });

    const page = await context.pages()[0] || await context.newPage();

    return { context, page };
}