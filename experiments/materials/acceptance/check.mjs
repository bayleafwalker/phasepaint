import { chromium } from "playwright";
import { env } from "node:process";
import { workspace } from "./workspace.mjs";
import { studio, presentation, missingData, lateResponse } from "./journey.mjs";

const work = await workspace();
let browser;
try {
  browser = await chromium.launch({
    executablePath: env.CHROME || env.TEST_CHROME || undefined,
  });
  const geometry = await studio(browser, work);
  console.log(
    "Studio saved the edited Finnish drawing. Endpoints and waiting binding preserved.",
  );
  const bytes = work.publish();
  console.log(
    "Isolated publisher and offline bundler produced",
    bytes,
    "bytes.",
  );
  for (const mode of ["web", "file"]) {
    for (const entry of ["retries", "one-try"])
      await presentation(browser, work, mode, geometry, entry);
    console.log(
      mode,
      "passed both direct entries, seek, pin reset and disconnected navigation.",
    );
  }
  await lateResponse(browser, work, geometry);
  console.log("The delayed recording could not overwrite a newer cue.");
  for (const mode of ["missing", "short", "imbalance"]) {
    await missingData(browser, work, geometry, mode);
    console.log(
      mode,
      "recording correctly distinguished Unavailable from zero and recovered.",
    );
  }
  console.log("Chromium", browser.version(), "passed. No external traffic.");
} finally {
  try {
    await browser?.close();
  } finally {
    await work.close();
  }
}
