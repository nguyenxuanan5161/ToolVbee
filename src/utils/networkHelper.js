import { logging } from "selenium-webdriver";

/**
 * Hàm soi Network Log để lấy Token
 * @param {WebDriver} driver
 * @param {string} domainFilter Lọc theo domain (vd: "vbee.vn")
 */
export async function captureTokenFromNetwork(driver, domainFilter = "") {
  // Lấy toàn bộ log performance
  const logs = await driver.manage().logs().get(logging.Type.PERFORMANCE);
  
  for (const entry of logs) {
    const message = JSON.parse(entry.message).message;
    
    // Chỉ bắt sự kiện gửi Request (Network.requestWillBeSent)
    if (message.method === "Network.requestWillBeSent") {
      const params = message.params;
      const url = params.request.url;

      // Lọc theo domain (nếu có)
      if (domainFilter && !url.includes(domainFilter)) continue;

      const headers = params.request.headers;
      // Tìm các biến thể của header Authorization
      const authHeader =
        headers["Authorization"] ||
        headers["authorization"] ||
        headers["x-access-token"];

      if (authHeader && authHeader.includes("Bearer")) {
        // Trả về token sạch (bỏ chữ Bearer)
        const token = authHeader.replace("Bearer ", "").trim();
        return token;
      }
    }
  }
  console.log("⚠️ Không tìm thấy Token trong đợt quét này.");
  return null;
}