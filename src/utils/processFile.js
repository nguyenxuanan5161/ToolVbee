import { loginStep } from "../vbee/steps/loginStep.js";
import path from "path";
import { extractDocxText } from "./fileHelper.js";
import { convertVbee, setVoiceSpeed } from "../vbee/steps/convertVbee.js";
import { pressESC } from "./waitHelper.js";
import { saveTotalPartsToReport } from "./reportHelper.js";
import { analyzeMp3Background } from "./autoCut.js";

// ✅ Cập nhật: Nhận thêm tham số logCallback để báo cáo về Web/Socket
export async function processFile(
  driverObj,
  filePath,
  account,
  speed,
  logCallback
) {
  const { context, page } = driverObj;
  // ==================================================================
  // 🛡️ LÁ CHẮN MẠNG V3: CHIẾN THUẬT "HỒN TRƯƠNG BA, DA HÀNG THỊT"
  // ==================================================================
  
  await page.route('**/*', async route => {
      const url = route.request().url();
      
      // 1. NẾU ĐỊNH VÀO PAYMENT -> MỞ TAB MỚI CHO NÓ, TAB CŨ GIỮ NGUYÊN
      if (url.includes('/studio/payments') || url.includes('utm_source')) {
          console.log(`🎭 DECOY: Vbee muốn sang Payment -> Mở tab mới cho nó, mình ở lại!`);
          
          // A. Mở tab mới (Decoy) load trang đó cho hệ thống vui
          // Không dùng await để nó chạy ngầm, không chặn luồng chính
          context.newPage().then(async (newPage) => {
              try {
                  // Load trang payment ở tab phụ
                  await newPage.goto(url);
                  // Đợi 5s cho nó load xong rồi tắt đi cho đỡ nặng máy
                  await newPage.waitForTimeout(5000);
                  await newPage.close();
                  console.log("🗑️ Đã đóng tab Decoy (Payment).");
              } catch (e) {}
          });

          // B. QUAN TRỌNG: Trả về 204 No Content cho trang hiện tại
          // Trình duyệt sẽ hiểu là: "Yêu cầu thành công nhưng không có nội dung mới, hãy ở lại trang cũ."
          // => Bot tiếp tục chạy mượt mà ở trang Studio, không bị reload, không bị lỗi ERR_FAILED.
          return route.fulfill({
              status: 204,
              body: ''
          });
      }

      // 2. Chặn các Script theo dõi (Giữ nguyên)
      if (url.includes('google-analytics') || 
          url.includes('facebook.net') || 
          url.includes('hotjar') ||
          url.includes('googletagmanager')) {
           return route.abort(); 
      }

      // Các request khác cho qua
      return route.continue();
  });
  // ==================================================================
  const baseName = path.basename(filePath, ".docx").replace(/_/g, " ");
  const saveDir = path.dirname(filePath); // Lấy thư mục để lưu file tải về
  console.log(`🔍 Kiểm tra file đã tồn tại trên Vbee: ${baseName}`);

  // Hàm wrapper để log vừa console vừa callback (socket)
  const logWrapper = (name, email, success, msg) => {
    if (logCallback) logCallback(name, email, success, msg);
    else
      console.log(`${name} | ${email} | ${success ? "OK" : "FAIL"} | ${msg}`);
  };

  try {
    // 1️⃣ Đăng nhập
    await loginStep(page, context, account);
    try {
      const skipBtn = page.locator('[role="alertdialog"] [data-action="skip"]');
      await skipBtn.click({ timeout: 5000 });
      console.log("✅ Đã đóng popup hướng dẫn.");
    } catch (e) {}

    // Đề phòng popup loại khác, nhấn ESC nhẹ một cái (không chờ đợi)
    await pressESC(page).catch(() => {});

    // 2️⃣ Set tốc độ
    await setVoiceSpeed(page, speed);
    // 3️⃣ Đọc và chia nhỏ file
    let fullText = "";
    try {
      fullText = await extractDocxText(filePath);
    } catch (e) {
      logWrapper(
        baseName,
        account.email,
        false,
        "Lỗi đọc file Word: " + e.message
      );
      return;
    }

    if (!fullText || fullText.trim().length === 0) {
      throw new Error("File Word rỗng!");
    }

    // Tách thành mảng các câu
    const chunks = splitIntoChunks(fullText, 3000);
    console.log(`📦 File chia làm ${chunks.length} phần (Max 3000 chars/phần).`);

    // ✅ [MỚI] Ghi ngay số lượng phần vào Report để checkMp3Status dùng làm mốc so sánh
    // Tham số thứ 1 là projectPath (chính là saveDir nếu cấu trúc thư mục chuẩn)
    // Hoặc bạn truyền projectPath từ engine xuống. Ở đây ta dùng saveDir tạm.
    saveTotalPartsToReport(saveDir, path.basename(filePath), chunks.length);

    // 4️⃣ Vòng lặp gửi từng phần
    let successCount = 0;
    let errorDetails = []; // Lưu lại lỗi chi tiết của từng phần

    for (let i = 0; i < chunks.length; i++) {
      const chunkText = chunks[i].trim();
      const partName = `${baseName}_part_${i + 1}`; 
      const savePath = path.join(saveDir, `${partName}.mp3`);

      console.log(`⏳ Đang xử lý Phần ${i + 1}/${chunks.length}...`);

      try {
        await pressESC(page).catch(() => {});
        // [cite_start]; 🔍 KIỂM TRA LỊCH SỬ TRƯỚC (Logic mới thêm vào) [cite: 615]
        // Nếu tìm thấy file trùng tên partName -> Tải luôn -> Bỏ qua bước convert
        const isExist = await checkAndDownloadIfExists(
          page,
          partName,
          savePath
        );

        if (isExist) {
          logWrapper(
            partName,
            account.email,
            true,
            "Đã tìm thấy trong lịch sử & Tải về OK."
          );
          successCount++;
          await page.waitForTimeout(2000);
          
          // [MỚI] Kích hoạt phân tích ngầm ngay khi tải xong
          console.log(`⚙️ [Auto] Đẩy ${partName}.mp3 vào Queue xử lý SRT...`);
          analyzeMp3Background(savePath, saveDir);

          continue; // 👉 Sang part tiếp theo luôn, không convert nữa
        }

        // ============================================================
        // 🛡️ CHỐT CHẶN CỨU HỘ (Logic mới)
        // ============================================================
        // Vì Bot thao tác nhanh nên thường bị đá sang Payment ở bước này.
        // Nếu phát hiện URL sai, ta cưỡng ép quay lại làm việc ngay.
        
        if (page.url().includes("payments") || page.url().includes("utm_campaign")) {
             console.log(`🚨 BỊ REDIRECT (Phần ${i + 1}): Hệ thống đang cưỡng ép quay lại Studio...`);
             
             // 1. Quay lại trang studio
             await page.goto('https://studio.vbee.vn/studio/text-to-speech', { waitUntil: 'domcontentloaded' });
             
             // 2. Chờ 3 giây để ổn định (Thay vì bạn phải đợi 2 phút)
             await page.waitForTimeout(3000);
             
             // 3. Tắt popup nếu nó hiện lại trêu ngươi
             try {
                const closeBtn = page.locator('.brz-popup2__close, button.close-icon').first();
                if (await closeBtn.isVisible({ timeout: 2000 })) await closeBtn.click();
             } catch {}

             console.log("✅ Đã quay lại bàn làm việc. Tiếp tục convert...");
        }
        // ============================================================

        // Nếu không có trong lịch sử thì mới Convert
        await convertVbee(page, account, chunkText, filePath, logWrapper, i, speed);

        console.log(`⚙️ [Auto] Đẩy ${partName}.mp3 vào Queue xử lý SRT...`);
        analyzeMp3Background(savePath, saveDir);

        successCount++;
      } catch (err) {
        console.log(`❌ Lỗi Phần ${i + 1}: ${err.message}`);
        errorDetails.push(`P${i + 1}: ${err.message}`);
      }
    }

    // --- GIAI ĐOẠN 3: TỔNG KẾT (QUAN TRỌNG NHẤT) ---

    // CASE 1: HOÀN HẢO (100%)
    if (successCount === chunks.length) {
      logWrapper(
        baseName, 
        account.email, 
        true, // STATUS: SUCCESS (XANH)
        `✅ Đã tải đủ ${successCount}/${chunks.length} phần.`
      );
    } 
    // CASE 2: THIẾU FILE (PARTIAL SUCCESS) -> BÁO LỖI ĐỂ RETRY
    else if (successCount > 0 && successCount < chunks.length) {
      logWrapper(
        baseName, 
        account.email, 
        false, // STATUS: ERROR (ĐỎ) - Quan trọng để hiện nút Retry
        `⚠️ THIẾU FILE: Chỉ được ${successCount}/${chunks.length} phần. (Lỗi: ${errorDetails.join(', ')})`
      );
    } 
    // CASE 3: THẤT BẠI TOÀN TẬP (0%)
    else {
      logWrapper(
        baseName, 
        account.email, 
        false, // STATUS: ERROR (ĐỎ)
        `❌ Thất bại toàn bộ (${errorDetails[0] || 'Lỗi không xác định'})`
      );
    }
  } catch (err) {
    console.log("❌ Lỗi trong quá trình processFile:", err.message);
    logWrapper(baseName, account.email, false, `Sys Err: ${err.message}`);
  } finally {
    // Đóng driver sau khi xong 1 file
    await context.close();
  }
}

// 🔎 Kiểm tra file và tải xuống (Playwright Version)
export async function checkAndDownloadIfExists(page, searchName, savePath) {
  try {
    console.log(`🔎 Đang tìm trong lịch sử: ${searchName}...`);
    await openHistoryPanel(page);

    // Đợi danh sách load một chút
    await page.waitForTimeout(2000);

    // Lấy danh sách các dòng
    const rows = page.locator("tr.MuiTableRow-root.body-row");
    const count = await rows.count();
    const limit = Math.min(count, 5); // Kiểm tra 5 file gần nhất

    for (let i = 0; i < limit; i++) {
      const row = rows.nth(i);
      const nameEl = row.locator(".title-text p");
      const fileName = await nameEl.textContent();

      // So khớp tên
      if (fileName && fileName.trim().includes(searchName.trim())) {
        console.log(`✅ Tìm thấy file khớp trên web: ${fileName}`);

        try {
            const downloadBtn = row.locator('[data-id="download-req-audio"] button');
            
            // Sử dụng Promise.all để gom việc Chờ và Click lại làm một
            // Nếu click lỗi hoặc chờ lỗi, nó đều sẽ throw error ngay tại đây để catch bắt được
            const [download] = await Promise.all([
                // 1. Chờ sự kiện download (Tăng lên 10s cho an toàn mạng lag)
                page.waitForEvent("download", { timeout: 10000 }),
                
                // 2. Click nút (Thêm force: true để click xuyên qua nếu nút bị che/lag)
                downloadBtn.click({ timeout: 5000, force: true })
            ]);

            // 3. Lưu file
            await download.saveAs(savePath);
            
            console.log("💾 Đã tải xuống file từ lịch sử.");
            await closeHistoryPanel(page);
            return true; // Thành công

        } catch (downloadErr) {
            // Lỗi ở đây có thể là do không click được HOẶC click được nhưng không tải về
            console.warn(`⚠️ Lỗi tải từ lịch sử (File: ${fileName}): ${downloadErr.message}`);
            
            // Đóng panel và Return false để ra ngoài convert mới
            await closeHistoryPanel(page).catch(() => {});
            return false; 
        }
      }
    }

    console.log("⚠️ Không tìm thấy file trong lịch sử.");
    await closeHistoryPanel(page);
    return false;
  } catch (err) {
    console.log("⚠️ Lỗi chung khi kiểm tra lịch sử:", err.message);
    await closeHistoryPanel(page).catch(() => {});
    return false;
  }
}

// 📂 Mở panel danh sách
async function openHistoryPanel(page) {
  try {
    const expandBtn = page.locator("button.expand-icon");
    // Nếu nút hiển thị thì click
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
      // Đợi list hiện ra (dựa vào class đặc trưng của Vbee khi mở list)
      await page
        .waitForSelector(".audio-list, .MuiCollapse-entered", { timeout: 3000 })
        .catch(() => {});
    }
  } catch (err) {
    console.log("⚠️ Không thể mở lịch sử:", err.message);
  }
}

// 📂 Đóng panel danh sách
async function closeHistoryPanel(page) {
  try {
    // Logic của Vbee: Click lại nút expand-icon sẽ đóng
    const expandBtn = page.locator("button.expand-icon");
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
      await page.waitForTimeout(500);
    }
  } catch (err) {
    /* Ignore */
  }
}

// Hàm tách câu (dùng Regex giống countText.js)
function splitIntoSentences(text) {
  // Tách dựa trên dấu câu: . ? ! … 。 ” 」 '
  // Regex này giữ lại dấu câu ở cuối
  const sentenceRegex = /[^.?!…。”」']+[.?!…。”」']+/g;
  return text.match(sentenceRegex) || [text];
}

// Hàm chia văn bản thành các phần dựa trên giới hạn ký tự (Smart Split)
function splitIntoChunks(text, maxChars = 1000) {
  // 1. Tách toàn bộ thành các câu nhỏ trước
  const sentences = splitIntoSentences(text);

  let chunks = [];
  let currentChunk = "";

  for (let sentence of sentences) {
    // Nếu cộng thêm câu này mà vượt quá giới hạn thì đẩy chunk cũ đi, tạo chunk mới
    if ((currentChunk + sentence).length > maxChars) {
      if (currentChunk.trim().length > 0) {
        chunks.push(currentChunk.trim());
      }
      currentChunk = sentence; // Bắt đầu chunk mới với câu hiện tại
    } else {
      currentChunk += sentence; // Cộng dồn nếu chưa vượt quá
    }
  }

  // 3. Đẩy phần còn lại vào cục cuối cùng
  if (currentChunk.trim().length > 0) {
    chunks.push(currentChunk.trim());
  }

  return chunks;
}
