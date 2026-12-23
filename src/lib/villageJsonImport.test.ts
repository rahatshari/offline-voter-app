import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPreparedVillagesFromJsonGroups,
  parseVillageJsonFiles,
} from './villageJsonImport';

test('parseVillageJsonFiles parses standard exported Voter[] array JSON', () => {
  const json = JSON.stringify([
    {
      serialNo: '০০১',
      name: 'আব্দুল করিম',
      gender: 'পুরুষ',
      dob: '০১/০১/১৯৮০',
      fatherName: 'মোঃ রহিম',
      motherName: 'ফাতেমা বেগম',
      profession: 'কৃষক',
      voterId: '৭৮১২০৪০০০০০১',
      address: 'হোগলাবুনিয়া',
      villageName: 'হোগলাবুনিয়া',
      wardNo: '০৪',
    },
    {
      serialNo: '০০১',
      name: 'রহিমা খাতুন',
      gender: 'মহিলা',
      dob: '০২/০২/১৯৮৫',
      fatherName: 'মোঃ জব্বার',
      motherName: 'আয়েশা বেগম',
      profession: 'গৃহিণী',
      voterId: '৭৮১২০৪০০০০০২',
      address: 'হোগলাবুনিয়া',
      villageName: 'হোগলাবুনিয়া',
      wardNo: '০৪',
    },
  ]);

  const groups = parseVillageJsonFiles([{ fileName: 'হোগলাবুনিয়া_voters.json', text: json }]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, 'হোগলাবুনিয়া');
  assert.equal(groups[0].activeMaleCount, 1);
  assert.equal(groups[0].activeFemaleCount, 1);
  assert.equal(groups[0].migratedCount, 0);

  const { villagesMap, summary } = buildPreparedVillagesFromJsonGroups(groups);
  assert.equal(summary.villageCount, 1);
  assert.equal(summary.activeTotalCount, 2);
  assert.equal(villagesMap['হোগলাবুনিয়া'].length, 2);
  assert.equal(villagesMap['হোগলাবুনিয়া'][0]._prepared, true);
});

test('parseVillageJsonFiles parses multi-village map and bundle formats', () => {
  const mapJson = JSON.stringify({
    পাঠামারা: [
      { serialNo: '০০১', name: 'মোঃ সেলিম', gender: 'পুরুষ', voterId: '০১০৯৮৩০০০০০১' },
    ],
    গুয়াবাড়িয়া: [
      { serialNo: '০০১', name: 'মোসাঃ সালমা', gender: 'মহিলা', voterId: '০১০৯৭৬০০০০০১' },
      { serialNo: '০০২', name: 'মাইগ্রেট হয়েছে', gender: 'মহিলা', _isMigrated: true },
    ],
  });

  const groups = parseVillageJsonFiles([{ fileName: 'all-villages.json', text: mapJson }]);
  assert.equal(groups.length, 2);

  const { villagesMap, summary } = buildPreparedVillagesFromJsonGroups(groups);
  assert.equal(summary.villageCount, 2);
  assert.equal(summary.activeTotalCount, 2);
  assert.equal(summary.migratedCount, 1);
  assert.equal(villagesMap['পাঠামারা'].length, 1);
  assert.equal(villagesMap['গুয়াবাড়িয়া'].length, 2);
});

test('parseVillageJsonFiles throws clear Bengali error on invalid JSON', () => {
  assert.throws(
    () => parseVillageJsonFiles([{ fileName: 'broken.json', text: '{not json' }]),
    /সঠিক JSON নয়/
  );
});
