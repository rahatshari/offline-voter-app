import { Voter } from '../types';
import {
  convertToBengaliNumbers,
  isMigrated,
  prepareVoter,
  resolveVillageWardNo,
} from './bengaliUtils';
import { mergeVoterLists, PdfImportSummary } from './pdfImporter/pdfImportService';

export interface ParsedJsonVillageGroup {
  id: string;
  name: string;
  wardNo: string;
  voters: Voter[];
  activeMaleCount: number;
  activeFemaleCount: number;
  migratedCount: number;
  sourceFiles: string[];
}

function cleanFileNameToVillageName(fileName: string): string {
  const base = String(fileName || '')
    .replace(/\.json$/i, '')
    .replace(/[_-]*(voters|voter|list|male|female|purush|mohila)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  return base || 'অজানা গ্রাম';
}

function inferGenderFromFileName(fileName: string): 'পুরুষ' | 'মহিলা' | '' {
  const lower = String(fileName || '').toLowerCase();
  if (lower.includes('female') || lower.includes('mohila') || fileName.includes('মহিলা')) {
    return 'মহিলা';
  }
  if (lower.includes('male') || lower.includes('purush') || fileName.includes('পুরুষ')) {
    return 'পুরুষ';
  }
  return '';
}

function normalizeRawVoterRecord(
  raw: any,
  fallbackVillage: string,
  fallbackGender: string,
  fallbackWard: string
): Voter | null {
  if (!raw || typeof raw !== 'object') return null;

  const serialNo = convertToBengaliNumbers(
    String(raw.serialNo ?? raw.serial ?? '').trim()
  );
  const name = String(raw.name ?? '').trim();
  const voterId = convertToBengaliNumbers(
    String(raw.voterId ?? raw.voterNo ?? '').trim()
  );
  const migratedFlag = Boolean(raw._isMigrated || raw.isMigrated);

  if (!name && !voterId && !migratedFlag) {
    return null;
  }

  const genderRaw = String(raw.gender ?? raw._gender ?? fallbackGender ?? '').trim();
  const gender =
    genderRaw === 'মহিলা' || genderRaw.toLowerCase() === 'female'
      ? 'মহিলা'
      : genderRaw === 'পুরুষ' || genderRaw.toLowerCase() === 'male'
      ? 'পুরুষ'
      : fallbackGender || 'পুরুষ';

  const villageName = String(raw.villageName ?? fallbackVillage ?? '').trim() || fallbackVillage;
  const wardNo = convertToBengaliNumbers(
    String(
      raw.wardNo ??
        fallbackWard ??
        resolveVillageWardNo(villageName, '', voterId) ??
        ''
    ).trim()
  );

  const voter: Voter = {
    serialNo,
    name: name || (migratedFlag ? 'মাইগ্রেট হয়েছে' : ''),
    gender,
    dob: convertToBengaliNumbers(String(raw.dob ?? '').trim()),
    fatherName: String(raw.fatherName ?? raw.father ?? '').trim(),
    motherName: String(raw.motherName ?? raw.mother ?? '').trim(),
    profession: String(raw.profession ?? '').trim(),
    voterId,
    address: String(raw.address ?? '').trim(),
    villageName,
    wardNo: wardNo || undefined,
    remarks: raw.remarks ? String(raw.remarks).trim() : undefined,
  };

  if (migratedFlag || isMigrated(voter)) {
    voter._isMigrated = true;
  }

  return voter;
}

/**
 * Parses one or more JSON text payloads into grouped village voter lists.
 * Supports:
 * 1) Standard Voter[] array (exported from this app or hoglabunia-union-voter male.json / female.json)
 * 2) Multi-village object map: { "গ্রাম ১": Voter[], "গ্রাম ২": Voter[] } (or wrapped in { data / villages })
 * 3) Single village bundle: { info: { name, wardNo }, male: Voter[], female: Voter[] } or { name, voters: Voter[] }
 */
export function parseVillageJsonFiles(
  files: Array<{ fileName: string; text: string }>
): ParsedJsonVillageGroup[] {
  const byVillage = new Map<
    string,
    {
      name: string;
      wardNo: string;
      voters: Voter[];
      sourceFiles: Set<string>;
    }
  >();

  const addVoters = (
    villageNameRaw: string,
    records: any[],
    fileName: string,
    defaultGender: string,
    defaultWard = ''
  ) => {
    const fallbackVillage = villageNameRaw.trim() || cleanFileNameToVillageName(fileName);
    for (const raw of records) {
      const targetVillage = String(raw?.villageName || '').trim() || fallbackVillage;
      const normalized = normalizeRawVoterRecord(
        raw,
        targetVillage,
        defaultGender,
        defaultWard
      );
      if (!normalized) continue;

      if (!byVillage.has(targetVillage)) {
        byVillage.set(targetVillage, {
          name: targetVillage,
          wardNo: normalized.wardNo || defaultWard || '',
          voters: [],
          sourceFiles: new Set(),
        });
      }
      const bucket = byVillage.get(targetVillage)!;
      bucket.voters.push(normalized);
      bucket.sourceFiles.add(fileName);
      if (!bucket.wardNo && normalized.wardNo) {
        bucket.wardNo = normalized.wardNo;
      }
    }
  };

  for (const file of files) {
    const rawText = String(file.text || '').replace(/^\uFEFF/, '').trim();
    if (!rawText) continue;

    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error(`"${file.fileName}" ফাইলটি সঠিক JSON নয়।`);
    }

    const fileGender = inferGenderFromFileName(file.fileName);
    const fileVillage = cleanFileNameToVillageName(file.fileName);

    if (Array.isArray(parsed)) {
      addVoters(fileVillage, parsed, file.fileName, fileGender);
      continue;
    }

    if (parsed && typeof parsed === 'object') {
      // Case A: { info?: { name, wardNo }, male?: Voter[], female?: Voter[] }
      if (Array.isArray(parsed.male) || Array.isArray(parsed.female)) {
        const vName = String(parsed.info?.name || parsed.name || fileVillage).trim();
        const vWard = String(parsed.info?.wardNo || parsed.wardNo || '').trim();
        if (Array.isArray(parsed.male)) {
          addVoters(vName, parsed.male, file.fileName, 'পুরুষ', vWard);
        }
        if (Array.isArray(parsed.female)) {
          addVoters(vName, parsed.female, file.fileName, 'মহিলা', vWard);
        }
        continue;
      }

      // Case B: { name?: string, voters: Voter[] }
      if (Array.isArray(parsed.voters)) {
        const vName = String(parsed.name || parsed.villageName || fileVillage).trim();
        const vWard = String(parsed.wardNo || '').trim();
        addVoters(vName, parsed.voters, file.fileName, fileGender, vWard);
        continue;
      }

      // Case C: Multi-village object map or wrapped { villages / data: { [village]: Voter[] } }
      const mapCandidate =
        parsed.villages && typeof parsed.villages === 'object' && !Array.isArray(parsed.villages)
          ? parsed.villages
          : parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
          ? parsed.data
          : parsed;

      let matchedAny = false;
      for (const [key, val] of Object.entries(mapCandidate)) {
        if (Array.isArray(val)) {
          matchedAny = true;
          addVoters(key, val, file.fileName, fileGender);
        }
      }

      if (!matchedAny) {
        throw new Error(
          `"${file.fileName}" ফাইলে কোনো ভোটার তালিকা পাওয়া যায়নি।`
        );
      }
    }
  }

  const groups: ParsedJsonVillageGroup[] = [];
  let idx = 0;
  for (const bucket of byVillage.values()) {
    const deduped = mergeVoterLists([], bucket.voters);
    let activeMaleCount = 0;
    let activeFemaleCount = 0;
    let migratedCount = 0;

    for (const v of deduped) {
      if (v._isMigrated || isMigrated(v)) {
        migratedCount++;
      } else if ((v._gender || v.gender) === 'মহিলা') {
        activeFemaleCount++;
      } else {
        activeMaleCount++;
      }
    }

    const firstActive = deduped.find((v) => !v._isMigrated && v.voterId);
    const resolvedWard =
      bucket.wardNo || resolveVillageWardNo(bucket.name, '', firstActive?.voterId) || '';

    groups.push({
      id: `json_grp_${idx++}_${bucket.name}`,
      name: bucket.name,
      wardNo: resolvedWard,
      voters: deduped,
      activeMaleCount,
      activeFemaleCount,
      migratedCount,
      sourceFiles: Array.from(bucket.sourceFiles),
    });
  }

  return groups;
}

/**
 * Converts edited JSON village groups into prepared Voter[] map + import summary.
 */
export function buildPreparedVillagesFromJsonGroups(
  groups: ParsedJsonVillageGroup[]
): {
  villagesMap: Record<string, Voter[]>;
  summary: PdfImportSummary;
} {
  const villagesMap: Record<string, Voter[]> = {};
  let maleCount = 0;
  let femaleCount = 0;
  let activeMaleCount = 0;
  let activeFemaleCount = 0;
  let migratedCount = 0;

  for (const grp of groups) {
    const villageName = (grp.name || 'অজানা গ্রাম').trim();
    const wardNo = convertToBengaliNumbers(String(grp.wardNo || '').trim());

    const prepared = grp.voters.map((v) =>
      prepareVoter(
        {
          ...v,
          villageName,
          wardNo: wardNo || v.wardNo,
        },
        villageName
      )
    );

    if (villagesMap[villageName]) {
      villagesMap[villageName] = mergeVoterLists(villagesMap[villageName], prepared);
    } else {
      villagesMap[villageName] = prepared;
    }
  }

  for (const list of Object.values(villagesMap)) {
    for (const v of list) {
      const mig = v._isMigrated !== undefined ? v._isMigrated : isMigrated(v);
      const isFemale = (v._gender || v.gender) === 'মহিলা';
      if (isFemale) femaleCount++;
      else maleCount++;

      if (mig) {
        migratedCount++;
      } else if (isFemale) {
        activeFemaleCount++;
      } else {
        activeMaleCount++;
      }
    }
  }

  return {
    villagesMap,
    summary: {
      villageCount: Object.keys(villagesMap).length,
      maleCount,
      femaleCount,
      activeMaleCount,
      activeFemaleCount,
      migratedCount,
      activeTotalCount: activeMaleCount + activeFemaleCount,
      totalCount: maleCount + femaleCount,
    },
  };
}
