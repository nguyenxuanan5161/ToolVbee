//  # chờ page load, chờ element
import { until } from "selenium-webdriver";

export async function waitForPageLoad(driver, timeout = 15000) {
  await driver.wait(async () => {
    const readyState = await driver.executeScript("return document.readyState");
    return readyState === "complete";
  }, timeout);
}

export async function waitAndClick(driver, locator, timeout = 10000) {
  const el = await driver.wait(until.elementLocated(locator), timeout);
  await el.click();
}
