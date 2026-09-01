const fs = require('fs');
const path = require('path');

const MAX_TEXT_LENGTH = Number(process.env.MAX_TEXT_CHARS) || 10000;

async function parseFile(filePath, mimetype, originalName) {
  const ext = path.extname(originalName).toLowerCase();

  try {
    if (mimetype === 'application/pdf' || ext === '.pdf') {
      return await parsePDF(filePath);
    }

    if (
      mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      ext === '.docx'
    ) {
      return await parseDOCX(filePath);
    }

    if (
      mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      mimetype === 'application/vnd.ms-excel' ||
      ext === '.xlsx' || ext === '.xls'
    ) {
      return await parseXLSX(filePath);
    }

    if (
      mimetype === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
      mimetype === 'application/vnd.ms-powerpoint' ||
      ext === '.pptx' || ext === '.ppt'
    ) {
      return await parsePPTX(filePath);
    }

    if (mimetype.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext)) {
      return await parseImage(filePath, mimetype);
    }

    throw new Error(`Unsupported file type: ${ext}`);
  } catch (err) {
    if (err.message.includes('Unsupported')) throw err;
    throw new Error(`Failed to parse file: ${err.message}`);
  }
}

async function parsePDF(filePath) {
  const pdfParse = require('pdf-parse');
  const buffer = fs.readFileSync(filePath);

  let text;
  try {
    const result = await pdfParse(buffer);
    text = result.text.trim();
  } catch {
    throw new Error('This PDF could not be read. It may be corrupted or password-protected.');
  }

  if (text.length < 100) {
    throw new Error('This PDF has no selectable text, so it is most likely a scan. Upload the pages as PNG or JPEG images instead.');
  }

  return trimmed(text);
}

async function parseDOCX(filePath) {
  const mammoth = require('mammoth');
  const result = await mammoth.extractRawText({ path: filePath });
  const text = result.value.trim();

  if (text.length < 20) {
    throw new Error('Could not extract readable text from this document. It may be image-only or protected.');
  }

  return trimmed(text);
}

async function parseXLSX(filePath) {
  const ExcelJS = require('exceljs');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);

  const sections = [];

  workbook.eachSheet((sheet) => {
    const rows = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells = [];
      row.eachCell({ includeEmpty: false }, (cell) => {
        const val = cell.text || String(cell.value ?? '');
        if (val.trim()) cells.push(val.trim());
      });
      if (cells.length > 0) rows.push(cells.join('\t'));
    });

    if (rows.length > 0) {
      sections.push(`=== Sheet: ${sheet.name} ===\n${rows.slice(0, 50).join('\n')}`);
    }
  });

  if (sections.length === 0) {
    throw new Error('No readable data found in this spreadsheet.');
  }

  return trimmed(sections.join('\n\n'));
}

async function parsePPTX(filePath) {
  const JSZip = require('jszip');
  const { parseStringPromise } = require('xml2js');

  const buffer = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buffer);

  const slideFiles = Object.keys(zip.files)
    .filter(name => /^ppt\/slides\/slide[0-9]+\.xml$/.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)/)[1]);
      const numB = parseInt(b.match(/slide(\d+)/)[1]);
      return numA - numB;
    });

  if (slideFiles.length === 0) {
    throw new Error('No slides found in this presentation.');
  }

  const slideTexts = [];
  const maxSlides = Math.min(slideFiles.length, 60);

  for (let i = 0; i < maxSlides; i++) {
    const slideXml = await zip.files[slideFiles[i]].async('string');
    const parsed = await parseStringPromise(slideXml, { explicitArray: true });

    const texts = [];
    extractTextFromNode(parsed, texts);

    const slideText = texts.filter(t => t.trim().length > 0).join('\n');
    if (slideText) {
      slideTexts.push(`--- Slide ${i + 1} ---\n${slideText}`);
    }
  }

  if (slideTexts.length === 0) {
    throw new Error('No text content found in presentation slides. The file may contain only images.');
  }

  return trimmed(slideTexts.join('\n\n'));
}

function trimmed(text) {
  const clipped = text.slice(0, MAX_TEXT_LENGTH);
  return { type: 'text', text: clipped, truncated: clipped.length < text.length };
}

function extractTextFromNode(node, results) {
  if (typeof node === 'string') {
    if (node.trim()) results.push(node.trim());
    return;
  }
  if (Array.isArray(node)) {
    node.forEach(item => extractTextFromNode(item, results));
    return;
  }
  if (typeof node === 'object' && node !== null) {
    if (node['a:t']) {
      extractTextFromNode(node['a:t'], results);
    } else {
      Object.values(node).forEach(val => extractTextFromNode(val, results));
    }
  }
}

async function parseImage(filePath, mimetype) {
  const buffer = fs.readFileSync(filePath);
  const base64 = buffer.toString('base64');

  const ext = path.extname(filePath).toLowerCase();
  const mediaTypeMap = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
  };

  const mediaType = mediaTypeMap[ext] || mimetype || 'image/jpeg';
  return { type: 'vision', base64, mediaType };
}

module.exports = { parseFile };
