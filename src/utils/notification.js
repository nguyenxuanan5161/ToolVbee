// FILE: src/utils/notification.js
import https from 'https';

// ============================================
// CẤU HÌNH BOT (Lấy từ file cũ của bạn)
const TELEGRAM_TOKEN = "8524145883:AAFmlEvNQC6sHsQJ1IBUJEmWd9SBHevsZLw";
const TELEGRAM_CHAT_ID = "6883516022"; 
// ============================================

/**
 * Gửi tin nhắn Telegram bất đồng bộ (Fire-and-forget)
 * Không làm chặn luồng chính của NodeJS
 */
export function sendTelegramMessage(text) {
    // Nếu thiếu config thì bỏ qua luôn cho nhẹ nợ
    if (!TELEGRAM_TOKEN || !TELEGRAM_CHAT_ID) return;

    try {
        const payload = JSON.stringify({
            chat_id: TELEGRAM_CHAT_ID,
            text: text,
            parse_mode: 'Markdown'
        });

        const options = {
            hostname: 'api.telegram.org',
            port: 443,
            path: `/bot${TELEGRAM_TOKEN}/sendMessage`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                // ✅ QUAN TRỌNG: Tính độ dài Bytes để không lỗi tiếng Việt
                'Content-Length': Buffer.byteLength(payload, 'utf8')
            },
            // Timeout ngắn (5s) để không treo connect nếu mạng lag
            timeout: 5000 
        };

        const req = https.request(options, (res) => {
            // Không cần đọc response body để tiết kiệm tài nguyên
            // Chỉ cần biết nó đã gửi đi là được
            if (res.statusCode !== 200) {
                console.error(`⚠️ Telegram Error Code: ${res.statusCode}`);
            }
        });

        // Xử lý lỗi mạng (DNS, Timeout...) để không crash app
        req.on('error', (e) => {
            console.error(`⚠️ Lỗi gửi Telegram: ${e.message}`);
        });
        
        // Xử lý timeout
        req.on('timeout', () => {
            req.destroy();
            console.error('⚠️ Lỗi gửi Telegram: Request Timeout');
        });

        req.write(payload);
        req.end();

    } catch (err) {
        console.error("⚠️ Lỗi logic gửi Telegram:", err);
    }
}