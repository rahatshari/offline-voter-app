import { decodeEcBangla, isEcEncodedBangla, toEnglishDigits } from './decoder.js';

/**
 * Reconstruct readable lines from a PDF.js textContent object.
 * Handles both sequential EC table output and coordinate-based sorting.
 */
function extractPageLines(textContent) {
  const items = textContent.items || [];
  if (!items.length) return [];

  // EC PDFs emit cell text sequentially in box order, with EOL / y-changes between lines.
  // Group consecutive items that share nearly the same Y coordinate (within 3pt).
  const lines = [];
  let currentLine = '';
  let lastY = null;

  for (const item of items) {
    const str = item.str;
    if (str === undefined || str === null) continue;
    const y = item.transform ? item.transform[5] : null;

    if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) {
      if (currentLine.trim()) lines.push(currentLine.trim());
      currentLine = str;
    } else {
      currentLine += str;
    }

    if (item.hasEOL) {
      if (currentLine.trim()) lines.push(currentLine.trim());
      currentLine = '';
      lastY = null;
    } else {
      lastY = y;
    }
  }
  if (currentLine.trim()) lines.push(currentLine.trim());

  const pageIsEc = lines.some(line => isEcEncodedBangla(line));
  return lines.map(line => decodeEcBangla(line, pageIsEc).replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/**
 * Extract area metadata from cover page and header lines.
 */
export function extractMetadata(allPageLines, fileName) {
  const meta = {
    district: '',
    upazila: '',
    union: '',
    ward: '',
    postOffice: '',
    postCode: '',
    voterArea: '',
    voterAreaCode: '',
    pollingCenter: '',
    gender: '',
    publishDate: '',
    fileName
  };

  // Detect gender from filename or text
  const lowerFn = (fileName || '').toLowerCase();
  if (lowerFn.includes('female') || (fileName || '').includes('মহিলা')) meta.gender = 'মহিলা';
  else if (lowerFn.includes('male') || (fileName || '').includes('পুরুষ')) meta.gender = 'পুরুষ';

  // Scan first 4 pages for header/cover metadata
  const scanPages = allPageLines.slice(0, 5);
  for (const lines of scanPages) {
    const joined = lines.join('\n');

    if (!meta.gender) {
      if (/ভোটার তালিকা\s*[-–]?\s*\(?\s*মহিলা\s*\)?/.test(joined) || /^মহিলা$/m.test(joined)) {
        meta.gender = 'মহিলা';
      } else if (/ভোটার তালিকা\s*[-–]?\s*\(?\s*পুরুষ\s*\)?/.test(joined) || /^পুরুষ$/m.test(joined)) {
        meta.gender = 'পুরুষ';
      }
    }

    // Header row pattern on data pages:
    // জেলা: বাগেরহাট উপজেলা: মোড়লগঞ্জ ইউনিয়ন: হোগলাবুনিয়া ডাকঘর: ছোট বাদুরা ভোটার এলাকার কোড: ০৯৮৩ ভোটার এলাকার নাম: পাঠামারা
    const distMatch = joined.match(/জেলা\s*[:ঃ]\s*([^\n]+?)(?=\s+উপজেলা|\s+থানা|\n|$)/);
    if (distMatch && !meta.district) meta.district = distMatch[1].trim();

    const upaMatch = joined.match(/উপজেলা(?:\/থানা)?\s*[:ঃ]?\s*([^\n]+?)(?=\s+ইউনিয়ন|\s+সিটি|\n|$)/);
    if (upaMatch && !meta.upazila) {
      const val = upaMatch[1].trim();
      if (val && !val.startsWith('সিটি') && val !== ':') meta.upazila = val;
    }

    const unionMatch = joined.match(/ইউনিয়ন(?:\/ওয়ার্ড\/ক্যাঃ\s*বোঃ)?\s*[:ঃ]\s*([^\n]+?)(?=\s+ডাকঘর|\s+পোস্ট|\n|$)/);
    if (unionMatch && !meta.union) meta.union = unionMatch[1].replace(/^[:ঃ\s]+/, '').trim();

    const wardMatch = joined.match(/ওয়ার্ড নম্বর\s*\([^)]*\)\s*[:ঃ]?\s*([০-৯0-9]+)/);
    if (wardMatch && !meta.ward) meta.ward = wardMatch[1].trim();

    const poMatch = joined.match(/ডাকঘর\s*[:ঃ]\s*([^\n]+?)(?=\s+পোস্টকোড|\s+ভোটার এলাকার|\n|$)/);
    if (poMatch && !meta.postOffice) meta.postOffice = poMatch[1].trim();

    const pcMatch = joined.match(/পোস্টকোড\s*[:ঃ]\s*([০-৯0-9]+)/);
    if (pcMatch && !meta.postCode) meta.postCode = pcMatch[1].trim();

    const areaMatch = joined.match(/ভোটার এলাকার নাম\s*[:ঃ]\s*([^\n]+?)(?=\s+ভোটার এলাকার|\n|$)/);
    if (areaMatch && !meta.voterArea) meta.voterArea = areaMatch[1].trim();

    const codeMatch = joined.match(/ভোটার এলাকার (?:কোড|নম্বর)\s*[:ঃ]\s*([০-৯0-9]+)/);
    if (codeMatch && !meta.voterAreaCode) meta.voterAreaCode = codeMatch[1].trim();

    const centerMatch = joined.match(/ভোট\s*কেন্দ্র(?:ের নাম)?\s*[:ঃ]\s*([^\n]+)/);
    if (centerMatch && !meta.pollingCenter) meta.pollingCenter = centerMatch[1].trim();

    const dateMatch = joined.match(/প্রকাশের তারিখ\s*[:ঃ]\s*([০-৯0-9\/\-]+)/);
    if (dateMatch && !meta.publishDate) meta.publishDate = dateMatch[1].trim();
  }

  return meta;
}

/**
 * Parse voter records from decoded lines of a single PDF page.
 */
export function parseVotersFromPageLines(lines, pageNum, fileMeta, fileId) {
  const voters = [];

  // Filter out watermark and page header/footer noise
  const cleanLines = lines.filter(line => {
    if (!line) return false;
    if (/^চূড়ান্ত ভোটার তালিকা$/.test(line)) return false;
    if (/^ফরম-১$|^ছবি ছাড়া$|^মহিলা$|^পুরুষ$/.test(line)) return false;
    if (/^জেলা\s*[:ঃ].*উপজেলা/.test(line)) return false;
    if (/^অঞ্চল\s*[:ঃ]/.test(line)) return false;
    if (/^সিটি কর্পোরেশন/.test(line)) return false;
    if (/^ওয়ার্ড নম্বর/.test(line)) return false;
    if (/^ভোটার এলাকার নাম/.test(line)) return false;
    if (/^প্রকাশের তারিখ/.test(line)) return false;
    if (/^চূড়ান্ত ভোটার তালিকা\s+প্রকাশের তারিখ/.test(line)) return false;
    if (/^[০-৯0-9]+(?:\s+রেজিস্ট্রেশন অফিসার)?$/.test(line)) return false;
    if (/^রেজিস্ট্রেশন অফিসার$/.test(line)) return false;
    return true;
  });

  // Group lines into voter blocks starting with "<serial>."
  const blocks = [];
  let currentBlock = null;

  for (const line of cleanLines) {
    // Match start of a voter box: "০০১. নাম: ..." or "০২৬." (migrated/deleted)
    const startMatch = line.match(/^([০-৯0-9]{1,5})\.\s*(.*)$/);
    if (startMatch) {
      // Avoid false positives like "এ.বি.এম." inside a father/name line
      const rest = startMatch[2] || '';
      const isVoterStart =
        rest === '' ||
        /^নাম\s*[:ঃ]/.test(rest) ||
        /মাইগ্রেট|কর্তন/.test(rest);

      if (isVoterStart) {
        if (currentBlock) blocks.push(currentBlock);
        currentBlock = {
          serial: startMatch[1],
          lines: rest ? [rest] : []
        };
        continue;
      }
    }

    if (currentBlock) {
      currentBlock.lines.push(line);
    }
  }
  if (currentBlock) blocks.push(currentBlock);

  for (const block of blocks) {
    const joined = block.lines.join('\n');

    // Check migrated / deleted status
    if (/মাইগ্রেট\s*হয়েছে/.test(joined) || /কর্তন\s*করা\s*হয়েছে/.test(joined)) {
      const statusText = /মাইগ্রেট/.test(joined) ? 'মাইগ্রেট হয়েছে' : 'কর্তন করা হয়েছে';
      voters.push({
        id: `${fileId}-p${pageNum}-s${block.serial}`,
        fileId,
        fileName: fileMeta.fileName,
        gender: fileMeta.gender,
        pageNum,
        serial: block.serial,
        serialEn: toEnglishDigits(block.serial),
        name: statusText,
        voterNo: '',
        voterNoEn: '',
        father: '',
        mother: '',
        profession: '',
        dob: '',
        dobEn: '',
        address: '',
        isMigrated: true,
        status: statusText,
        meta: fileMeta
      });
      continue;
    }

    let name = '';
    let voterNo = '';
    let father = '';
    let mother = '';
    let profession = '';
    let dob = '';
    let address = '';
    let readingAddress = false;

    for (const ln of block.lines) {
      if (/^নাম\s*[:ঃ]/.test(ln)) {
        name = ln.replace(/^নাম\s*[:ঃ]\s*/, '').trim();
        readingAddress = false;
      } else if (/^ভোটার নং\s*[:ঃ]/.test(ln)) {
        voterNo = ln.replace(/^ভোটার নং\s*[:ঃ]\s*/, '').trim();
        readingAddress = false;
      } else if (/^(?:পিতা|স্বামী)\s*[:ঃ]/.test(ln)) {
        father = ln.replace(/^(?:পিতা|স্বামী)\s*[:ঃ]\s*/, '').trim();
        readingAddress = false;
      } else if (/^মাতা\s*[:ঃ]/.test(ln)) {
        mother = ln.replace(/^মাতা\s*[:ঃ]\s*/, '').trim();
        readingAddress = false;
      } else if (/^পেশা\s*[:ঃ]/.test(ln)) {
        // e.g. পেশা: গৃহিনী,জন্ম তারিখ:০১/০২/১৯৬২
        const m = ln.match(/^পেশা\s*[:ঃ]\s*(.*?)(?:,|\s)*জন্ম\s*তারিখ\s*[:ঃ]\s*(.*)$/);
        if (m) {
          profession = m[1].replace(/,\s*$/, '').trim();
          dob = m[2].trim();
        } else {
          profession = ln.replace(/^পেশা\s*[:ঃ]\s*/, '').trim();
        }
        readingAddress = false;
      } else if (/^জন্ম\s*তারিখ\s*[:ঃ]/.test(ln)) {
        dob = ln.replace(/^জন্ম\s*তারিখ\s*[:ঃ]\s*/, '').trim();
        readingAddress = false;
      } else if (/^ঠিকানা\s*[:ঃ]/.test(ln)) {
        address = ln.replace(/^ঠিকানা\s*[:ঃ]\s*/, '').replace(/^[,.\-\s]+/, '').trim();
        readingAddress = true;
      } else if (readingAddress) {
        address = (address + ' ' + ln).replace(/\s+/g, ' ').trim();
      }
    }

    if (name || voterNo) {
      voters.push({
        id: `${fileId}-p${pageNum}-s${block.serial}`,
        fileId,
        fileName: fileMeta.fileName,
        gender: fileMeta.gender,
        pageNum,
        serial: block.serial,
        serialEn: toEnglishDigits(block.serial),
        name,
        voterNo,
        voterNoEn: toEnglishDigits(voterNo),
        father,
        mother,
        profession,
        dob,
        dobEn: toEnglishDigits(dob),
        address,
        isMigrated: false,
        status: '',
        meta: fileMeta
      });
    }
  }

  return voters;
}

/**
 * Parse a loaded PDF.js document completely.
 */
export async function parseVoterListPdf(pdfDoc, fileName, fileId, onProgress) {
  const numPages = pdfDoc.numPages;
  const allPageLines = [];

  for (let p = 1; p <= numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const textContent = await page.getTextContent();
    const lines = extractPageLines(textContent);
    allPageLines.push({ pageNum: p, lines });
    if (onProgress) {
      onProgress(p, numPages);
    }
  }

  const meta = extractMetadata(allPageLines.map(x => x.lines), fileName);
  const voters = [];

  for (const { pageNum, lines } of allPageLines) {
    const pageVoters = parseVotersFromPageLines(lines, pageNum, meta, fileId);
    voters.push(...pageVoters);
  }

  return {
    fileId,
    fileName,
    numPages,
    meta,
    voters
  };
}
