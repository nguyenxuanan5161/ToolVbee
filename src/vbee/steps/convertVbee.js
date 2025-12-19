// # hành động chính trên web (login, upload, set speed,...)
import path from "path";
import { pressESC } from "../../utils/waitHelper.js";

export async function convertVbee(
  page,
  account,
  text,
  filePath,
  logWrapper,
  partIndex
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

  // 3. Click nút "Chuyển văn bản"
  await page.click("#convert-tts");
  await pressESC(page);

  // 4. Xử lý Download
  // Playwright xử lý download sự kiện rất mượt
  console.log(`⬇️ [Part ${partIndex + 1}] Đang đợi nút Download...`);

  try {
    const downloadBtn = page.locator(".download-button").first();
    // Đợi nút xuất hiện (tối đa 60s) [cite: 675]
    await downloadBtn.waitFor({ state: "visible", timeout: 60000 });

    // Setup sự kiện đợi download (phải setup TRƯỚC khi click)
    const downloadPromise = page.waitForEvent("download");

    // --- LOGIC CLICK AN TOÀN (RETRY VỚI ESC) ---
    let isClicked = false;
    // Thử 2 lần click thường, nếu bị che thì nhấn ESC
    for (let i = 0; i < 2; i++) {
      try {
        // Click thường với timeout ngắn (3s) để phát hiện sớm nếu bị che
        await downloadBtn.click({ timeout: 3000 });
        isClicked = true;
        break; // Click thành công -> thoát vòng lặp
      } catch (e) {
        console.log(
          `⚠️ Download bị che khuất (Lần ${i + 1}). Đang nhấn ESC...`
        );
        // Nhấn ESC để đóng popup đang che [cite: 691]
        await pressESC(page);
      }
    }

    // Nếu sau 2 lần vẫn chưa click được -> Dùng force: true (Click xuyên qua) [cite: 676]
    if (!isClicked) {
      console.log("⚠️ Dùng Force Click (biện pháp cuối)...");
      await downloadBtn.click({ force: true });
    }
    // ---------------------------------------------

    const download = await downloadPromise; // Đợi download bắt đầu

    // Lưu file
    const saveDir = path.dirname(filePath);
    const savePath = path.join(saveDir, `${partName}.mp3`);
    await download.saveAs(savePath); // [cite: 679]

    await page.waitForTimeout(3000);

    console.log(
      `✅ [Part ${partIndex + 1}] Download thành công: ${path.basename(
        savePath
      )}`
    );
  } catch (e) {
    console.error(`❌ [Part ${partIndex + 1}] Lỗi download: ${e.message}`);
    throw e;
  }

  console.log(`✅ Tải xong Part ${partIndex + 1} cho: ${account.email}`);
}

export async function setVoiceSpeed(page) {
  const speedValue = "1.15";
  try {
    // Mở menu speed
    await page.click('[data-id="custom-voice-speed"] .MuiIconButton-root');

    // Chọn giá trị
    const option = page.locator(
      `li[data-speed='${speedValue}'], li:has-text('${speedValue}x')`
    );
    await option.click();
    console.log(`⚡ Đã set tốc độ: ${speedValue}`);
  } catch (e) {
    // Fallback nhập tay
    try {
      const input = page.locator('[data-id="custom-voice-speed"] input');
      await input.fill(`${speedValue}x`);
      await input.press("Enter");
    } catch (err) {
      console.log("⚠️ Không set được tốc độ.");
    }
  }
}