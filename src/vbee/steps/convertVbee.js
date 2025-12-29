// # hành động chính trên web (login, upload, set speed,...)
import path from "path";
import { pressESC } from "../../utils/waitHelper.js";

export async function convertVbee(
  page,
  account,
  text,
  filePath,
  logWrapper,
  partIndex,
  speed
) {
  const baseName = path.basename(filePath, ".docx").replace(/_/g, " ");
  const partName = `${baseName}_part_${partIndex + 1}`;

  // 1. Nhập Text vào Editor
  // Vbee dùng DraftJS nên cần hack một chút bằng JS để paste nhanh và chuẩn
  await page.locator(".public-DraftStyleDefault-block").click({ force: true });
  await page.evaluate((content) => {
    const editor = document.querySelector(".public-DraftStyleDefault-block");
    if (editor) {
      editor.innerHTML = "";
      // Replace xuống dòng thành thẻ br
      editor.innerHTML = content.replace(/\n/g, "<br>");
      const evt = new Event("input", { bubbles: true });
      editor.dispatchEvent(evt);
    }
  }, text);

  // 2. Đặt tên file (nếu có input nhập tên)
  try {
    const nameInput = page.locator("div.input-wrapper input.size-input");
    if (await nameInput.isVisible()) {
      await nameInput.fill(partName);
    }
  } catch {}

  console.log(`⏳ Bắt đầu chuyển Part ${partIndex + 1} cho: ${account.email}`);

  // =========================================================================
  // kiểm tra lại tốc độ trước khi convert
  // =========================================================================
  const desiredSpeed = parseFloat(speed || 1.15); // Ép kiểu số cho chắc

  console.log(`⏳ Bắt đầu chuyển Part ${partIndex + 1}... Mong muốn tốc độ: ${desiredSpeed}`);

  try {
      // 1. Set tốc độ (Hàm setVoiceSpeed của bạn)
      await setVoiceSpeed(page, desiredSpeed);
      
      // 2. CHỐT CHẶN: Đợi cho đến khi giá trị trên web CHÍNH XÁC là số mong muốn
      // Nếu lệch quá 0.01 hoặc quá 3s không cập nhật kịp -> Ném lỗi Timeout
      await page.waitForFunction(
            ({ selector, target }) => {
                const el = document.querySelector(selector);
                if (!el) return false;
                const val = parseFloat(el.value);
                // Debug nhẹ trong console trình duyệt (F12) để xem nó đang đọc được gì
                // console.log(`AutoCheck: Web=${val} | Target=${target}`); 
                return Math.abs(val - target) < 0.01;
            },
            { 
                selector: '[data-id="custom-voice-speed"] input', 
                target: desiredSpeed 
            },
            { timeout: 3000 } // Chỉ cho phép chờ 3s để verify
      );

      console.log(`✅ Tốc độ đã chuẩn: ${desiredSpeed}`);

  } catch (err) {
      // Nếu vào đây tức là quá 3s mà số vẫn sai (TimeoutError)
      
      // Lấy giá trị hiện tại để log lỗi cho rõ
      const currentVal = await page.inputValue('[data-id="custom-voice-speed"] input').catch(() => "N/A");
      
      console.error(`❌ LỖI TỐC ĐỘ: Mong muốn ${desiredSpeed} nhưng thực tế là ${currentVal}`);
      
      // Dừng ngay lập tức, không cho chạy xuống đoạn click Download
      throw new Error(`Tốc độ không khớp (Web: ${currentVal} != Target: ${desiredSpeed}). Dừng convert.`);
  }

  // =========================================================================
  // 🛡️ CHỜ QUOTA (KÝ TỰ) CẬP NHẬT
  // =========================================================================
  try {
      // 1. Tính số ký tự cần dùng cho đoạn này
      const requiredChars = text.length; 
      
      console.log(`🔍 [Check Quota] Cần: ${requiredChars} chars. Đang đợi UI cập nhật số dư...`);

      // 2. Selector lấy từ HTML bạn cung cấp
      // Class: .wallet-package chứa thông tin ví -> tìm span có class bold
      const charCountSelector = '.wallet-package span.MuiTypography-body-16-bold';

      // 3. Hàm chờ thông minh (Lắng nghe liên tục trong 15 giây)
      await page.waitForFunction(
          ({ selector, required }) => {
              const el = document.querySelector(selector);
              if (!el) return false; // Chưa thấy element -> chờ tiếp

              // Lấy text: "33 ký tự" -> Xóa chữ -> Lấy số 33
              const textContent = el.innerText;
              const currentAvailable = parseInt(textContent.replace(/\D/g, '') || '0');

              // Debug nhẹ trong console trình duyệt để xem nó nhảy số thế nào
              // console.log(`Quota Check: Web=${currentAvailable} | Need=${required}`);

              // Điều kiện: Số dư phải lớn hơn số cần dùng
              return currentAvailable >= required;
          },
          { 
              selector: charCountSelector, 
              required: requiredChars 
          },
          { timeout: 15000 } // Chờ tối đa 15s để hệ thống load lại quota
      );

      // Nếu chạy qua được dòng trên nghĩa là Quota đã đủ
      // Lấy số dư hiện tại để log cho đẹp
      const finalChars = await page.textContent(charCountSelector);
      console.log(`✅ Đã đủ ký tự: ${finalChars} (Đủ cho ${requiredChars} chars).`);

  } catch (err) {
      // Hết 15s mà vẫn không đủ ký tự -> Ném lỗi dừng luôn
      const currentChars = await page.textContent('.wallet-package span.MuiTypography-body-16-bold').catch(() => "Unknown");
      console.error(`❌ LỖI QUOTA: Web hiển thị ${currentChars}, nhưng cần ${text.length} ký tự.`);
      throw new Error(`Không đủ ký tự (Web chưa load kịp hoặc hết quota). Dừng convert.`);
  }
  // =========================================================================

  // =========================================================================
  // 3. Click nút "Chuyển văn bản" & XỬ LÝ POPUP SỚM
  // =========================================================================
  await page.click("#convert-tts");
  await pressESC(page);

  // 4. Xử lý Download
  // Playwright xử lý download sự kiện rất mượt
  console.log(`⬇️ [Part ${partIndex + 1}] Đang đợi nút Download...`);
  console.log(`⬇️ [Part ${partIndex + 1}] Đang đợi nút Download...`);

  try {
    const downloadBtn = page.locator(".download-button").first();

    // Đợi nút xuất hiện (tối đa 90s cho các file dài xử lý lâu)
    await downloadBtn.waitFor({ state: "visible", timeout: 90000 });

    // Setup listener lắng nghe sự kiện download TRƯỚC khi click
    const downloadPromise = page.waitForEvent("download");

    // --- VÒNG LẶP CLICK THÔNG MINH ---
    // Thử click tối đa 3 lần. Nếu bị popup che -> Nhấn ESC -> Thử lại.
    let isClicked = false;

    for (let i = 0; i < 3; i++) {
      try {
        console.log(`🖱️ Thử click Download (Lần ${i + 1})...`);

        // Thử click với timeout ngắn (3s).
        // Nếu bị che bởi popup (not actionable), nó sẽ báo lỗi ngay thay vì treo mãi.
        await downloadBtn.click({ timeout: 3000 });

        isClicked = true;
        break; // Click ngon lành -> thoát vòng lặp
      } catch (e) {
        // Nếu lỗi (thường là do bị che), ta nhấn ESC để tắt cái popup đó đi
        console.log(
          `⚠️ Không click được (Lần ${
            i + 1
          }). Đang thử nhấn ESC để đóng popup...`
        );
        await pressESC(page);

        // Chờ 1 xíu cho popup tắt hẳn rồi mới lặp lại
        await page.waitForTimeout(1000);
      }
    }

    // Nếu sau 3 lần click lịch sự không được -> Dùng biện pháp mạnh (Force Click)
    if (!isClicked) {
      console.log("🔥 Dùng Force Click (Click xuyên qua popup)...");
      await downloadBtn.click({ force: true });
    }

    // Đợi quá trình tải xuống bắt đầu
    const download = await downloadPromise;

    // Lưu file
    const saveDir = path.dirname(filePath);
    const savePath = path.join(saveDir, `${partName}.mp3`);
    await download.saveAs(savePath);

    // Chờ file ghi xong hẳn (ổn định hệ thống file)
    await page.waitForTimeout(2000);

    console.log(
      `✅ [Part ${partIndex + 1}] Download thành công: ${path.basename(
        savePath
      )}`
    );
  } catch (e) {
    console.error(`❌ [Part ${partIndex + 1}] Lỗi download: ${e.message}`);

    // Nếu thất bại ở Part 3 (thường do hết ký tự thật sự hoặc lỗi web), throw lỗi để dừng process
    throw e;
  }

  console.log(`✅ Tải xong Part ${partIndex + 1} cho: ${account.email}`);
}

export async function setVoiceSpeed(page, speed = 1.15) {
  const speedValue = speed.toString();

  try {
    // Mở menu speed
    await page.click('[data-id="custom-voice-speed"] .MuiIconButton-root');

    // Chọn giá trị
    const option = page.locator(
      `li[data-speed='${speedValue}'], li:has-text('${speedValue}x')`
    );
    // Nếu có trong list thì click
    if (await option.count() > 0) {
      await option.click();
      console.log(`⚡ Đã set tốc độ (List): ${speedValue}`);
    } else {
      // Fallback: Nếu không có trong list thì nhập tay (Input)
      throw new Error("Not in list");
    }
  } catch (e) {
    // Fallback nhập tay
    try {
      const input = page.locator('[data-id="custom-voice-speed"] input');
      await input.click({ clickCount: 3 });
      await input.fill(`${speedValue}x`);
      await input.press("Enter");
      console.log(`⚡ Đã set tốc độ (Input): ${speedValue}`);
    } catch (err) {
      console.log(`⚠️ Không set được tốc độ ${speedValue}: ${err.message}`);
    }
  }
}
