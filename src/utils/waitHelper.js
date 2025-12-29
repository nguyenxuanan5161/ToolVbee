//  # chờ page load, chờ element

export async function pressESC(page) {
  // 1️⃣ Click ra ngoài (góc trên trái)
  try {
    await page
      .locator("body")
      .click({ force: true, position: { x: 0, y: 0 } });
  } catch (e) {}

  // 2️⃣ Nhấn ESC
  try {
    await page.keyboard.press("Escape");
  } catch (e) {}
}
