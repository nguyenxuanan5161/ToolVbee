import fs from "fs";
import path from "path";
import { analyzeMp3Background } from "../utils/autoCut.js";

// Cấu hình Endpoint
const API_SEND = "https://vbee.vn/api/v1/synthesis";
const API_CHECK = "https://vbee.vn/api/v2/requests";

/**
 * Hàm gọi API chuyển đổi text thành mp3
 * Logic mới: Định danh bằng Title (Path) thay vì bắt buộc lấy ID từ lệnh POST
 */
export async function processTextToMp3ByAPI(token, text, savePath) {
    // 1. Chuẩn bị Payload
    // Lưu ý: Title phải duy nhất để tìm lại chính xác file này
    const uniqueTitle = savePath; 

    const payload = {
        audioType: "mp3",
        bitrate: 128,
        speed: 1.15, // Tốc độ
        text: text,
        voiceCode: "hn_female_ngochuyen_full_48k-fhg", // Mã giọng (Ngọc Huyền)
        backgroundMusic: { volume: 80 }, // Nhạc nền (nếu có)
        title: uniqueTitle // 🔑 KEY QUAN TRỌNG ĐỂ TÌM LẠI FILE
    };

    // 2. Gửi lệnh chuyển đổi (POST)
    console.log("      🚀 [API] Đang gửi yêu cầu lên Vbee...");
    const sendRes = await fetch(API_SEND, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Origin: "https://vbee.vn",
            Referer: "https://vbee.vn/",
        },
        body: JSON.stringify(payload),
    });

    if (!sendRes.ok) {
        // Nếu lỗi 401/403 (Token hết hạn) hoặc 500
        const errText = await sendRes.text();
        throw new Error(`Gửi thất bại (Status ${sendRes.status}): ${errText.substring(0, 100)}`);
    }

    // Không throw lỗi ID nữa. Chỉ cần gửi thành công là vào vòng lặp tìm kiếm.
    console.log("      ⏳ [API] Đã gửi lệnh, đang đợi Server index bản ghi...");

    // 3. Chờ xử lý (Polling thông minh)
    // Delay 5s đầu tiên để đảm bảo API cập nhật danh sách
    await new Promise(r => setTimeout(r, 5000));

    let audioUrl = null;
    let foundRequest = false;

    // Lặp tối đa 60 lần (mỗi lần 5s) => Tổng chờ tối đa 5 phút
    for (let j = 0; j < 10; j++) {
        try {
            // Lấy danh sách 20 request mới nhất
            const checkRes = await fetch(`${API_CHECK}?limit=20&fields=id,status,audioLink,title,progress`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            const checkData = await checkRes.json();
            const requests = checkData.result?.requests || [];

            // 🔍 TÌM KIẾM THÔNG MINH: Tìm request có title trùng khớp
            // So sánh tương đối vì server có thể format lại đường dẫn
            const req = requests.find(r => r.title === uniqueTitle || uniqueTitle.includes(r.title));

            if (req) {
                foundRequest = true;
                
                // Hiển thị tiến độ (nếu có)
                const progress = req.progress || 0;
                
                if (req.status === "SUCCESS") {
                    if (req.audio_link) {
                        audioUrl = req.audio_link;
                        console.log(`      ✅ Tìm thấy file trên server! Link: ${audioUrl.substring(0, 30)}...`);
                        break; // Thoát vòng lặp
                    }
                } else if (req.status === "FAILED") {
                    throw new Error("❌ Vbee báo lỗi xử lý (Status: FAILED)");
                } else {
                    // Status: IN_PROGRESS, PENDING
                    console.log(`      ⏳ Đang xử lý... (${progress}%) - Status: ${req.status}`);
                }
            } else {
                console.log(`      👀 Chưa thấy file trong danh sách... (Thử lại lần ${j + 1})`);
            }
        } catch (e) {
            console.log(`      ⚠️ Lỗi mạng khi check status: ${e.message}. Thử lại...`);
        }

        // Chờ 5s trước khi check lại
        const delay = 4000 + Math.floor(Math.random() * 3000); 
        console.log(`⏳ Chờ ngẫu nhiên ${(delay / 1000).toFixed(2)}s...`);
        await new Promise(r => setTimeout(r, delay));
    }

    if (!audioUrl) {
        if (foundRequest) throw new Error("Timeout: File xử lý quá lâu (mãi không xong).");
        else throw new Error("Timeout: Không tìm thấy file đã gửi trên Server (Có thể gửi lỗi nhưng server không báo).");
    }

    // 4. Tải file về (Download logic)
    // Thêm delay ngẫu nhiên nhẹ để tránh bị chặn IP nếu tải liên tục
    const randomDelay = Math.floor(Math.random() * 2000) + 1000;
    console.log(`      ⬇️ [API] Đang tải file MP3 về (Delay ${randomDelay}ms)...`);
    await new Promise(r => setTimeout(r, randomDelay));

    const audioRes = await fetch(audioUrl);
    if (!audioRes.ok) throw new Error(`Lỗi tải file MP3: ${audioRes.status}`);

    const buffer = Buffer.from(await audioRes.arrayBuffer());
    
    // Đảm bảo thư mục tồn tại trước khi ghi
    const dir = path.dirname(savePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    fs.writeFileSync(savePath, buffer);
    console.log(`      ✅ Đã lưu file thành công: ${path.basename(savePath)}`);
    // 🔥 [MỚI] Kích hoạt quét ngầm ngay lập tức (KHÔNG DÙNG AWAIT ĐỂ TRÁNH CHẶN LUỒNG)
    // Hệ thống sẽ tự động chạy Python ở background để phân tích file này
    const projectPath = path.dirname(savePath); // Lấy thư mục project cha
    analyzeMp3Background(savePath, projectPath);
}