import { BrowserWindow } from "electron";
import { writeFile, rename, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  accountStatementHTML,
  type AccountStatement,
} from "./account-statement";

/** Chromium preserves Unicode names, wraps long notes and paginates every bill. */
export async function saveAccountStatementPDF(
  filename: string,
  data: AccountStatement,
) {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const temporary = `${filename}.${randomUUID()}.partial`;
  const htmlFile = `${temporary}.html`;
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  try {
    // A local document also supports accounts too large for a data: URL.
    await writeFile(htmlFile, accountStatementHTML(data), "utf8");
    await win.loadFile(htmlFile);
    await win.webContents.executeJavaScript(
      "document.fonts.ready.then(() => true)",
    );
    const pdf = await win.webContents.printToPDF({
      pageSize: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate:
        '<div style="font:8px Arial;width:100%;margin:0 35px;color:#675e66;display:flex;justify-content:space-between"><span>Full khata | All saved history | PKR</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>',
      margins: { top: 0.45, bottom: 0.55, left: 0.45, right: 0.45 },
    });
    await writeFile(temporary, pdf);
    await rename(temporary, filename);
  } finally {
    win.destroy();
    await Promise.all(
      [temporary, htmlFile].map((file) => unlink(file).catch(() => {})),
    );
  }
}
