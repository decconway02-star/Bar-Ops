import type { RoiReport } from '@barops/shared/validators/roi-report';
import { renderRoiReportHtml } from './render-html';

export interface PdfRenderResult {
  buffer: Buffer;
  contentType: 'application/pdf';
}

export async function renderRoiReportPdf(report: RoiReport): Promise<PdfRenderResult> {
  const puppeteer = await import('puppeteer').catch(() => null);
  if (!puppeteer) {
    throw new Error(
      'PDF rendering requires the `puppeteer` package. Install it or request the HTML variant.',
    );
  }

  const html = renderRoiReportHtml(report);
  const browser = await puppeteer.default.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const buffer = await page.pdf({
      format: 'Letter',
      printBackground: true,
      margin: { top: '0.5in', bottom: '0.5in', left: '0.5in', right: '0.5in' },
    });
    return { buffer: Buffer.from(buffer), contentType: 'application/pdf' };
  } finally {
    await browser.close();
  }
}
