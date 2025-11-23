// # hành động chính trên web (login, upload, set speed,...)
import { By, until, Key } from "selenium-webdriver";
import clipboard from "clipboardy";
import { closePopupLoop } from "./popupHandler.js";
import { waitForPageLoad } from "../utils/waitHelper.js";
import { loginStep } from "./steps/loginStep.js";
import { convertVbee } from "./steps/convertVbee.js";
import { clickUseNH } from "./steps/clickUseNH.js";

export async function runWithAccount(driver, account, text, filePath, logResult, path) {
  // await clipboard.writeSync(text);
  try {
    await loginStep(driver, account);

    await waitForPageLoad(driver);

    // nhấn sử dụng ngay
    await clickUseNH(driver);

    await convertVbee(driver, account, text, filePath, logResult, path);

  } catch (err) {
    logResult(path.basename(filePath), account.email, false, err.message);
  } finally {
    await driver.quit();
  }
}
