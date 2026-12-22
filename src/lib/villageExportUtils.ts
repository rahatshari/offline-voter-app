import { Voter } from '../types';
import {
  convertToBengaliNumbers,
  convertToEnglishNumbers,
  isMigrated,
  resolveVillageWardNo,
} from './bengaliUtils';
import { saveTextFileCrossPlatform } from './nativeBridge';

export interface ExportableVoterRecord {
  serialNo: string;
  name: string;
  gender: string;
  dob: string;
  fatherName: string;
  motherName: string;
  profession: string;
  voterId: string;
  address: string;
  villageName: string;
  wardNo: string;
  _isMigrated?: boolean;
}

function escapeCsvCell(value: string): string {
  const s = String(value ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

function parseSerialNumber(serialNo?: string): number {
  const digits = convertToEnglishNumbers(String(serialNo || '')).replace(/\D/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

/**
 * Strips internal runtime search fields so exported JSON is 100% compatible
 * with other voter apps (such as hoglabunia-union-voter).
 */
export function serializeVillageVotersForExport(
  villageName: string,
  voters: Voter[]
): ExportableVoterRecord[] {
  const list = Array.isArray(voters) ? voters : [];
  const resolvedWard = resolveVillageWardNo(
    villageName,
    list[0]?.wardNo,
    list[0]?.voterId
  );

  const sorted = [...list].sort((a, b) => {
    const ga = (a._gender || a.gender || '').trim();
    const gb = (b._gender || b.gender || '').trim();
    if (ga !== gb) {
      if (ga === 'পুরুষ') return -1;
      if (gb === 'পুরুষ') return 1;
      return ga.localeCompare(gb, 'bn');
    }
    return parseSerialNumber(a.serialNo) - parseSerialNumber(b.serialNo);
  });

  return sorted.map((v) => {
    const migrated = v._isMigrated !== undefined ? Boolean(v._isMigrated) : isMigrated(v);
    const ward =
      String(v.wardNo || '').trim() ||
      resolveVillageWardNo(v.villageName || villageName, v.wardNo, v.voterId) ||
      resolvedWard;

    const record: ExportableVoterRecord = {
      serialNo: convertToBengaliNumbers(String(v.serialNo || '').trim()),
      name: String(v.name || '').trim(),
      gender: String(v._gender || v.gender || '').trim(),
      dob: convertToBengaliNumbers(String(v.dob || '').trim()),
      fatherName: String(v.fatherName || '').trim(),
      motherName: String(v.motherName || '').trim(),
      profession: String(v.profession || '').trim(),
      voterId: convertToBengaliNumbers(String(v.voterId || '').trim()),
      address: String(v.address || '').trim(),
      villageName: String(v.villageName || villageName || '').trim(),
      wardNo: convertToBengaliNumbers(ward),
    };

    if (migrated) {
      record._isMigrated = true;
    }

    return record;
  });
}

export function buildVillageJsonContent(villageName: string, voters: Voter[]): string {
  const cleanRecords = serializeVillageVotersForExport(villageName, voters);
  return `${JSON.stringify(cleanRecords, null, 2)}\n`;
}

export function buildVillageCsvContent(villageName: string, voters: Voter[]): string {
  const cleanRecords = serializeVillageVotersForExport(villageName, voters);
  const headers = [
    'ক্রমিক নং',
    'নাম',
    'লিঙ্গ',
    'জন্ম তারিখ',
    'পিতার নাম',
    'মাতার নাম',
    'পেশা',
    'ভোটার নং',
    'ঠিকানা',
    'গ্রাম',
    'ওয়ার্ড নং',
    'স্ট্যাটাস',
  ];

  const rows = cleanRecords.map((r) =>
    [
      r.serialNo,
      r.name,
      r.gender,
      r.dob,
      r.fatherName,
      r.motherName,
      r.profession,
      r.voterId,
      r.address,
      r.villageName,
      r.wardNo,
      r._isMigrated ? 'কর্তিত/মাইগ্রেট' : 'সক্রিয়',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function buildSafeExportFileName(
  villageName: string,
  extension: 'json' | 'csv'
): string {
  const safeBase = String(villageName || 'village')
    .trim()
    .replace(/[^\u0980-\u09FFa-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = safeBase || 'village';
  return `${base}_voters.${extension}`;
}

export function downloadVillageJson(villageName: string, voters: Voter[]): boolean {
  const jsonContent = buildVillageJsonContent(villageName, voters);
  const fileName = buildSafeExportFileName(villageName, 'json');
  return saveTextFileCrossPlatform(jsonContent, fileName, 'application/json;charset=utf-8;');
}

export function downloadVillageCsv(villageName: string, voters: Voter[]): boolean {
  const csvContent = buildVillageCsvContent(villageName, voters);
  const fileName = buildSafeExportFileName(villageName, 'csv');
  return saveTextFileCrossPlatform(csvContent, fileName, 'text/csv;charset=utf-8;');
}
