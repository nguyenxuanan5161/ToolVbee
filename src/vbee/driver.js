// # tạo driver, config chrome

import { Builder } from "selenium-webdriver";
import * as chrome from "selenium-webdriver/chrome.js";
import fs from "fs";
import path from "path";

export async function createDriver() {
  const options = new chrome.Options();

  if (!fs.existsSync("output")) fs.mkdirSync("output", { recursive: true });
  const downloadDir = path.resolve("output");

  options.addArguments(
    "--disable-infobars",
    "--disable-notifications",
    "--disable-popup-blocking"
  );
  options.setUserPreferences({
    "download.default_directory": downloadDir,
    "download.prompt_for_download": false,
    "download.directory_upgrade": true,
    "profile.password_manager_enabled": false,
    "profile.default_content_setting_values.notifications": 2,
  });

  return new Builder()
    .forBrowser("chrome")
    .setChromeOptions(options)
    .build();
}
