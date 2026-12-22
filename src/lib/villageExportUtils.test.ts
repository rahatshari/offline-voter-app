import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeExportFileName,
  buildVillageCsvContent,
  buildVillageJsonContent,
  serializeVillageVotersForExport,
} from './villageExportUtils';
import { Voter } from '../types';

const SAMPLE_VOTERS: Voter[] = [
  {
    serialNo: '০০০২',
    name: 'রহিমা বেগম',
    gender: 'মহিলা',
    dob: '১২/০৫/১৯৯০',
    fatherName: 'আব্দুল করিম',
    motherName: 'ফাতেমা বেগম',
    profession: 'গৃহিণী',
    voterId: '৭৮১২০৪০০০০০২',
    address: 'পূর্বপাড়া, হোগলাবুনিয়া',
    villageName: 'হোগলাবুনিয়া',
    wardNo: '০৪',
    _prepared: true,
    _gender: 'মহিলা',
  },
  {
    serialNo: '০০০১',
    name: 'আব্দুল রহিম',
    gender: 'পুরুষ',
    dob: '০১/০১/১৯৮৫',
    fatherName: 'মোঃ জব্বার',
    motherName: 'আয়েশা খাতুন',
    profession: 'কৃষক',
    voterId: '৭৮১২০৪০০০০০১',
    address: 'মধ্যপাড়া, "বড় বাড়ি"',
    villageName: 'হোগলাবুনিয়া',
    wardNo: '০৪',
    _prepared: true,
    _gender: 'পুরুষ',
  },
  {
    serialNo: '০০০৩',
    name: 'মাইগ্রেট হয়েছে',
    gender: 'পুরুষ',
    dob: '',
    fatherName: '',
    motherName: '',
    profession: '',
    voterId: '',
    address: '',
    villageName: 'হোগলাবুনিয়া',
    wardNo: '০৪',
    _isMigrated: true,
    _prepared: true,
  },
];

test('serializeVillageVotersForExport strips internal fields and sorts males before females by serial', () => {
  const exported = serializeVillageVotersForExport('হোগলাবুনিয়া', SAMPLE_VOTERS);
  assert.equal(exported.length, 3);
  assert.equal(exported[0].name, 'আব্দুল রহিম');
  assert.equal(exported[1].name, 'মাইগ্রেট হয়েছে');
  assert.equal(exported[1]._isMigrated, true);
  assert.equal(exported[2].name, 'রহিমা বেগম');
  assert.equal('_prepared' in exported[0], false);
  assert.equal('_gender' in exported[0], false);
  assert.equal('_isMigrated' in exported[0], false);
});

test('buildVillageJsonContent produces valid pretty JSON array compatible with voter apps', () => {
  const jsonText = buildVillageJsonContent('হোগলাবুনিয়া', SAMPLE_VOTERS);
  const parsed = JSON.parse(jsonText);
  assert.equal(Array.isArray(parsed), true);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].voterId, '৭৮১২০৪০০০০০১');
  assert.equal(parsed[0].villageName, 'হোগলাবুনিয়া');
  assert.equal(parsed[0].wardNo, '০৪');
});

test('buildVillageCsvContent includes UTF-8 BOM and properly escapes commas and quotes', () => {
  const csv = buildVillageCsvContent('হোগলাবুনিয়া', SAMPLE_VOTERS);
  assert.equal(csv.startsWith('\uFEFF'), true);
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines.length, 4); // header + 3 voters
  assert.ok(lines[0].includes('"ক্রমিক নং"'));
  assert.ok(lines[0].includes('"ভোটার নং"'));
  assert.ok(lines[1].includes('"মধ্যপাড়া, ""বড় বাড়ি"""'));
  assert.ok(lines[2].includes('"কর্তিত/মাইগ্রেট"'));
  assert.ok(lines[3].includes('"সক্রিয়"'));
});

test('buildSafeExportFileName generates clean Bengali and English filenames', () => {
  assert.equal(buildSafeExportFileName('হোগলাবুনিয়া', 'json'), 'হোগলাবুনিয়া_voters.json');
  assert.equal(buildSafeExportFileName('বড় বাদুরা / ওয়ার্ড ০৩', 'csv'), 'বড়_বাদুরা_ওয়ার্ড_০৩_voters.csv');
});
