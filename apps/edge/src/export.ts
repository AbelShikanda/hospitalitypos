import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export type ExportRow = Array<string | number>;

export async function buildXlsx(
  rows: ExportRow[],
  sheetName = "Report",
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31) || "Report");
  sheet.addRows(rows);
  sheet.getRow(1).font = { bold: true };
  const widths = (rows[0] ?? []).map((_, index) =>
    Math.min(
      40,
      Math.max(
        10,
        ...rows.map((row) => String(row[index] ?? "").length + 2),
      ),
    ),
  );
  sheet.columns = widths.map((width) => ({ width }));
  return workbook.xlsx.writeBuffer();
}

export async function buildPdf(
  rows: ExportRow[],
  title: string,
): Promise<ArrayBuffer> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 40;
  const lineHeight = 14;
  const fontSize = 9;
  const tableWidth = pageWidth - margin * 2;
  const columnCount = Math.max(1, rows[0]?.length ?? 1);
  const weights = Array.from({ length: columnCount }, (_, index) =>
    Math.max(
      8,
      ...rows.map((row) => String(row[index] ?? "").length),
    ),
  );
  const weightSum = weights.reduce((sum, value) => sum + value, 0);
  const columnWidths = weights.map(
    (weight) => (tableWidth * weight) / weightSum,
  );

  function truncate(value: string, width: number): string {
    const limit = Math.max(1, Math.floor(width / (fontSize * 0.52)));
    return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
  }

  let page = document.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;
  page.drawText(title, {
    x: margin,
    y,
    size: 16,
    font: bold,
    color: rgb(0.1, 0.1, 0.1),
  });
  y -= 28;

  rows.forEach((row, rowIndex) => {
    if (y < margin + lineHeight) {
      page = document.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
    let x = margin;
    row.forEach((cell, index) => {
      const width = columnWidths[index] ?? tableWidth / columnCount;
      const value = truncate(String(cell ?? ""), width);
      page.drawText(value, {
        x: x + 3,
        y,
        size: fontSize,
        font: rowIndex === 0 ? bold : font,
        color: rgb(0.15, 0.15, 0.15),
      });
      x += width;
    });
    if (rowIndex === 0) {
      page.drawLine({
        start: { x: margin, y: y - 4 },
        end: { x: margin + tableWidth, y: y - 4 },
        thickness: 0.8,
        color: rgb(0.6, 0.6, 0.6),
      });
    }
    y -= lineHeight;
  });

  const bytes = await document.save();
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}
