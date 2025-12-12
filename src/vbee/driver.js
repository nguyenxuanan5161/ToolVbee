import { Builder, logging } from "selenium-webdriver";
import * as chrome from "selenium-webdriver/chrome.js";
import fs from "fs";
import path from "path";

// Thay đổi: Hàm nhận tham số customDownloadDir
export async function createDriver(customDownloadDir) {
  const options = new chrome.Options();

  // Nếu không truyền dir thì mặc định dùng 'output' (cho tương thích ngược)
  // Nhưng tốt nhất là nên truyền path tuyệt đối
  const downloadDir = customDownloadDir ? path.resolve(customDownloadDir) : path.resolve("output");

  if (!fs.existsSync(downloadDir)) {
      fs.mkdirSync(downloadDir, { recursive: true });
  }

  options.addArguments(
    "--disable-infobars",
    "--disable-notifications",
    "--disable-popup-blocking"
  );
  
  options.setUserPreferences({
    "download.default_directory": downloadDir, // 🎯 Quan trọng: Set thư mục tải về động
    "download.prompt_for_download": false,
    "download.directory_upgrade": true,
    "profile.password_manager_enabled": false,
    "profile.default_content_setting_values.notifications": 2,
    "safebrowsing.enabled": true // Tự động tải file an toàn
  });

  // 🔥 [MỚI] Bật Log Performance để bắt Token (Giống Tool 2)
  const prefs = new logging.Preferences();
  prefs.setLevel(logging.Type.PERFORMANCE, logging.Level.ALL);
  options.setLoggingPrefs(prefs);
  options.setPerfLoggingPrefs({ enableNetwork: true });

  return new Builder()
    .forBrowser("chrome")
    .setChromeOptions(options)
    .build();
}