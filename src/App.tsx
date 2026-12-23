import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AgeGroupFilter,
  AppScreenType,
  AppSearchFilters,
  AppSettings,
  CampaignStatusFilter,
  M3ThemePreferences,
  SavedAppState,
  SearchFieldMode,
  Voter,
  VoterAnnotation,
} from './types';
import { isMigrated, prepareVoter } from './lib/bengaliUtils';
import { LoadingScreen } from './components/LoadingScreen';
import { HomeScreen } from './components/HomeScreen';
import { SearchScreen } from './components/SearchScreen';
import { SavedVotersScreen } from './components/SavedVotersScreen';
import { AnalyticsScreen } from './components/AnalyticsScreen';
import { NavigationDock } from './components/NavigationDock';
import { Toast } from './components/Toast';
import { VoterSlipModal } from './components/VoterSlipModal';
import { ThemeSettingsSheet } from './components/ThemeSettingsSheet';
import { VoterDetailTab } from './components/VoterDetailSheet';
import { PdfPageViewerModal } from './components/PdfPageViewerModal';
import { VillageMenuOption } from './components/VillageDropdownMenu';
import { PdfImportModal } from './components/PdfImportModal';
import { JsonImportModal } from './components/JsonImportModal';
import { AppUpdateBanner } from './components/AppUpdateBanner';
import {
  loadVillagesFromOfflineCache,
  persistVillagesOffline,
} from './lib/offlineVoterCache';
import { pruneUnusedOfflinePdfFiles } from './lib/offlinePdfStore';
import { mergeVillagesData } from './lib/pdfImporter/pdfImportService';
import {
  applyThemeToDocument,
  loadThemePreferences,
  saveThemePreferences,
} from './lib/themeStore';
import {
  computeTrackerSummary,
  loadVoterAnnotations,
  setTrackerCurrentUserEmail,
} from './lib/voterTrackerStore';
import { getSlipQueue } from './lib/voterSlipUtils';
import { safeLocalGet, safeLocalRemove, safeLocalSet } from './lib/safeStorage';
import { convertToBengaliNumbers } from './lib/bengaliUtils';

const EMPTY_FILTERS: AppSearchFilters = {
  searchField: 'name',
  query: '',
  omni: '',
  serial: '',
  name: '',
  father: '',
  mother: '',
  dob: '',
  voterId: '',
  address: '',
  profession: '',
  gender: '',
  ageGroup: '',
  campaignFilter: '',
  sortBy: 'serial_asc',
};

export const App: React.FC = () => {
  const [isInitializing, setIsInitializing] = useState(true);
  const [villagesData, setVillagesData] = useState<Record<string, Voter[]>>({});
  const [activeScreen, setActiveScreen] = useState<AppScreenType>('home');
  const [activeVillageKey, setActiveVillageKey] = useState<string>('');
  const [searchTitle, setSearchTitle] = useState<string>('');
  const [analyticsVillage, setAnalyticsVillage] = useState<string>('all');

  // Material Design 3 Theme State
  const [themePrefs, setThemePrefs] = useState<M3ThemePreferences>(() =>
    loadThemePreferences()
  );
  const [isThemeSheetOpen, setIsThemeSheetOpen] = useState(false);

  // Campaign Annotations & Slip Queue State (100% offline local storage)
  const [annotationsMap, setAnnotationsMap] = useState<Record<string, VoterAnnotation>>(() =>
    loadVoterAnnotations()
  );
  const [slipQueue, setSlipQueue] = useState<Voter[]>(() => getSlipQueue());

  // Voter Detail Sheet State
  const [detailVoter, setDetailVoter] = useState<Voter | null>(null);
  const [detailTab, setDetailTab] = useState<VoterDetailTab>('info');

  // State saved across reloads
  const [savedSearch, setSavedSearch] = useState<AppSearchFilters>({ ...EMPTY_FILTERS });
  const [savedSettings, setSavedSettings] = useState<AppSettings>({
    fullList: false,
    stats: false,
    migrated: false,
    viewMode: 'card',
  });

  // Modals & Notifications
  const [isPdfImportOpen, setIsPdfImportOpen] = useState(false);
  const [isJsonImportOpen, setIsJsonImportOpen] = useState(false);
  const [isSlipModalOpen, setIsSlipModalOpen] = useState(false);
  const [slipModalVoter, setSlipModalVoter] = useState<Voter | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  }, []);

  // Apply Material Design 3 theme to document & follow OS dark-mode changes when mode === 'system'
  useEffect(() => {
    applyThemeToDocument(themePrefs);
    if (themePrefs.mode !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyThemeToDocument(themePrefs);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [themePrefs]);

  const handleUpdateThemePrefs = useCallback((next: M3ThemePreferences) => {
    setThemePrefs(saveThemePreferences(next));
  }, []);

  const refreshAnnotations = useCallback(() => {
    setAnnotationsMap(loadVoterAnnotations());
  }, []);

  const refreshSlipQueue = useCallback(() => {
    setSlipQueue(getSlipQueue());
  }, []);

  useEffect(() => {
    setTrackerCurrentUserEmail('offline@local');
    window.addEventListener('voter_tracker_updated', refreshAnnotations);
    window.addEventListener('slip-queue-updated', refreshSlipQueue);
    return () => {
      window.removeEventListener('voter_tracker_updated', refreshAnnotations);
      window.removeEventListener('slip-queue-updated', refreshSlipQueue);
    };
  }, [refreshAnnotations, refreshSlipQueue]);

  // Load previously imported villages from offline IndexedDB on startup (no preloaded villages!)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cached = await loadVillagesFromOfflineCache();
        if (!cancelled && cached && Object.keys(cached).length > 0) {
          const prepared: Record<string, Voter[]> = {};
          for (const [vName, list] of Object.entries(cached)) {
            prepared[vName] = list.map((v) => (v._prepared ? v : prepareVoter(v, vName)));
          }
          setVillagesData(prepared);

          const savedRaw = safeLocalGet('voterAppSavedState');
          if (savedRaw) {
            try {
              const state: SavedAppState = JSON.parse(savedRaw);
              if (state.activeVillage) {
                if (state.activeVillage === 'all') {
                  setSearchTitle('সকল গ্রাম');
                  setActiveVillageKey('all');
                  setSavedSearch({ ...EMPTY_FILTERS, ...state.search });
                  setSavedSettings((prev) => ({ ...prev, ...state.settings }));
                  setActiveScreen('search');
                } else if (prepared[state.activeVillage]) {
                  setSearchTitle(state.activeVillage);
                  setActiveVillageKey(state.activeVillage);
                  setSavedSearch({ ...EMPTY_FILTERS, ...state.search });
                  setSavedSettings((prev) => ({ ...prev, ...state.settings }));
                  setActiveScreen('search');
                }
              }
            } catch {}
          }
        }
      } catch (e) {
        console.warn('Failed to load offline villages:', e);
      } finally {
        if (!cancelled) {
          setIsInitializing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleImportComplete = useCallback(
    async (
      importedVillages: Record<string, Voter[]>,
      summary: {
        villageCount: number;
        activeTotalCount: number;
        migratedCount: number;
        totalCount: number;
      }
    ) => {
      const merged = mergeVillagesData(villagesData, importedVillages);
      setVillagesData(merged);
      await persistVillagesOffline(merged);

      const importedNames = Object.keys(importedVillages);
      const migSuffix =
        summary.migratedCount > 0
          ? ` (+${convertToBengaliNumbers(summary.migratedCount)} কর্তিত)`
          : '';
      if (importedNames.length === 1) {
        showToast(
          `"${importedNames[0]}" গ্রাম যোগ হয়েছে — ${convertToBengaliNumbers(
            summary.activeTotalCount
          )} জন সক্রিয় ভোটার${migSuffix}!`
        );
      } else {
        showToast(
          `${convertToBengaliNumbers(
            summary.villageCount
          )} টি গ্রাম যোগ হয়েছে — ${convertToBengaliNumbers(
            summary.activeTotalCount
          )} জন সক্রিয় ভোটার${migSuffix}!`
        );
      }
    },
    [villagesData, showToast]
  );

  const handleDeleteVillage = useCallback(
    async (villageName: string) => {
      const next: Record<string, Voter[]> = {};
      for (const [k, v] of Object.entries(villagesData)) {
        if (k !== villageName) {
          next[k] = v;
        }
      }
      setVillagesData(next);
      await persistVillagesOffline(next);

      const remainingPdfIds = new Set<string>();
      Object.values(next).forEach((list) => {
        list.forEach((v) => {
          if (v._pdfFileId) remainingPdfIds.add(v._pdfFileId);
        });
      });
      pruneUnusedOfflinePdfFiles(remainingPdfIds).catch(() => {});

      if (activeVillageKey === villageName) {
        setActiveScreen('home');
        setActiveVillageKey('');
        safeLocalRemove('voterAppSavedState');
      }
      showToast(`"${villageName}" গ্রামটি মুছে ফেলা হয়েছে।`);
    },
    [villagesData, activeVillageKey, showToast]
  );

  const currentVoters = useMemo(() => {
    if (activeVillageKey === 'all') {
      return Object.values(villagesData).flat();
    }
    return villagesData[activeVillageKey] || [];
  }, [villagesData, activeVillageKey]);

  const villageMenuOptions: VillageMenuOption[] = useMemo(() => {
    const names = Object.keys(villagesData);
    let totalActive = 0;
    const items = names.map((vn) => {
      const count = (villagesData[vn] || []).filter((v) =>
        v._isMigrated !== undefined ? !v._isMigrated : !isMigrated(v)
      ).length;
      totalActive += count;
      return { key: vn, label: vn, count };
    });
    return [{ key: 'all', label: 'সকল গ্রাম', count: totalActive }, ...items];
  }, [villagesData]);

  const allVotersFlat = useMemo(
    () => Object.values(villagesData).flat(),
    [villagesData]
  );

  const trackerSummary = useMemo(
    () => computeTrackerSummary(allVotersFlat, annotationsMap),
    [allVotersFlat, annotationsMap]
  );

  const handleOpenSlipModal = (voter?: Voter | null) => {
    if (allVotersFlat.length === 0 && !voter) {
      showToast('প্রথমে PDF থেকে অন্তত একটি গ্রাম যোগ করুন!');
      setIsPdfImportOpen(true);
      return;
    }
    setSlipModalVoter(voter || null);
    setIsSlipModalOpen(true);
  };

  const handleOpenVoterDetail = useCallback(
    (voter: Voter, tab: VoterDetailTab = 'info') => {
      setDetailVoter(voter);
      setDetailTab(tab);
    },
    []
  );

  // Android Hardware Back & Browser History Handler
  useEffect(() => {
    const handleBackAction = (): boolean => {
      if (document.querySelector('[data-testid="mandatory-update-lock"]')) {
        return true;
      }
      if (isPdfImportOpen) {
        setIsPdfImportOpen(false);
        return true;
      }
      if (isJsonImportOpen) {
        setIsJsonImportOpen(false);
        return true;
      }
      if (detailVoter) {
        setDetailVoter(null);
        return true;
      }
      if (isSlipModalOpen) {
        setIsSlipModalOpen(false);
        return true;
      }
      if (isThemeSheetOpen) {
        setIsThemeSheetOpen(false);
        return true;
      }
      if (activeScreen !== 'home') {
        setActiveScreen('home');
        setActiveVillageKey('');
        safeLocalRemove('voterAppSavedState');
        return true;
      }
      return false;
    };

    const handlePopState = () => {
      handleBackAction();
    };

    (window as any).__HANDLE_ANDROID_BACK__ = handleBackAction;
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [activeScreen, detailVoter, isSlipModalOpen, isThemeSheetOpen, isPdfImportOpen, isJsonImportOpen]);

  const handleSelectVillage = (
    village: string,
    preset?: { ageGroup?: AgeGroupFilter; profession?: string }
  ) => {
    const nextSearch: AppSearchFilters = {
      ...EMPTY_FILTERS,
      searchField: preset?.profession ? 'profession' : 'name',
      query: preset?.profession || '',
      ageGroup: preset?.ageGroup || '',
    };
    setSearchTitle(village);
    setActiveVillageKey(village);
    setSavedSearch(nextSearch);
    setActiveScreen('search');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window.history.pushState({ screen: 'search', village }, 'Search', '#search');

    const state: SavedAppState = {
      activeVillage: village,
      search: nextSearch,
      settings: savedSettings,
    };
    safeLocalSet('voterAppSavedState', JSON.stringify(state));
  };

  const handleOpenGlobalSearch = (preset?: {
    searchField?: SearchFieldMode;
    query?: string;
    omni?: string;
    ageGroup?: AgeGroupFilter;
    campaignFilter?: CampaignStatusFilter;
    profession?: string;
    fullList?: boolean;
  }) => {
    const allList = Object.values(villagesData).flat();
    if (allList.length === 0) {
      showToast('কোনো গ্রাম যোগ করা হয়নি! আগে ভোটার PDF যোগ করুন।');
      setIsPdfImportOpen(true);
      return;
    }
    const resolvedField: SearchFieldMode = preset?.profession
      ? 'profession'
      : preset?.searchField || 'name';
    const resolvedQuery =
      preset?.profession || preset?.query || preset?.omni || '';

    const nextSearch: AppSearchFilters = {
      ...EMPTY_FILTERS,
      searchField: resolvedField,
      query: resolvedQuery,
      ageGroup: preset?.ageGroup || '',
      campaignFilter: preset?.campaignFilter || '',
    };
    const nextSettings: AppSettings = {
      ...savedSettings,
      fullList: preset?.fullList ?? savedSettings.fullList,
      migrated: false,
    };
    setSearchTitle('সকল গ্রাম');
    setActiveVillageKey('all');
    setSavedSearch(nextSearch);
    setSavedSettings(nextSettings);
    setActiveScreen('search');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window.history.pushState({ screen: 'search', village: 'all' }, 'Search', '#search');

    const state: SavedAppState = {
      activeVillage: 'all',
      search: nextSearch,
      settings: nextSettings,
    };
    safeLocalSet('voterAppSavedState', JSON.stringify(state));
  };

  const handleSwitchVillageInSearch = (targetKey: string) => {
    if (targetKey === 'all') {
      setSearchTitle('সকল গ্রাম');
      setActiveVillageKey('all');
    } else if (villagesData[targetKey]) {
      setSearchTitle(targetKey);
      setActiveVillageKey(targetKey);
    }
  };

  const handleOpenAnalytics = (village?: string) => {
    if (allVotersFlat.length === 0) {
      showToast('অ্যানালাইসিস দেখতে আগে PDF থেকে গ্রাম যোগ করুন!');
      setIsPdfImportOpen(true);
      return;
    }
    setAnalyticsVillage(village || 'all');
    setActiveScreen('analytics');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window.history.pushState(
      { screen: 'analytics', village: village || 'all' },
      'Analytics',
      '#analytics'
    );
  };

  const handleOpenSavedHub = () => {
    setActiveScreen('saved');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window.history.pushState({ screen: 'saved' }, 'Saved', '#saved');
  };

  const handleBackToHome = () => {
    setActiveScreen('home');
    setActiveVillageKey('');
    safeLocalRemove('voterAppSavedState');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (window.location.hash) {
      window.history.replaceState({ screen: 'home' }, 'Home', window.location.pathname);
    }
  };

  const handleDockNavigate = (screen: AppScreenType) => {
    if (screen === 'home') {
      handleBackToHome();
    } else if (screen === 'search') {
      if (activeVillageKey && (activeVillageKey === 'all' || villagesData[activeVillageKey])) {
        setActiveScreen('search');
      } else {
        handleOpenGlobalSearch();
      }
    } else if (screen === 'saved') {
      handleOpenSavedHub();
    } else if (screen === 'analytics') {
      handleOpenAnalytics(activeVillageKey || 'all');
    }
  };

  const handleStateChange = useCallback(
    (search: AppSearchFilters, settings: AppSettings) => {
      setSavedSearch(search);
      setSavedSettings(settings);
      if (activeVillageKey) {
        const state: SavedAppState = {
          activeVillage: activeVillageKey,
          search,
          settings,
        };
        safeLocalSet('voterAppSavedState', JSON.stringify(state));
      }
    },
    [activeVillageKey]
  );

  if (isInitializing) {
    return <LoadingScreen statusText="অফলাইন ভোটার ডাটা লোড হচ্ছে..." />;
  }

  const savedBadgeCount = trackerSummary.annotatedCount;

  return (
    <div className="min-h-screen w-full m3-surface flex flex-col justify-start antialiased">
      {/* Responsive Mobile-First Viewport Container */}
      <div className="w-full max-w-6xl mx-auto px-2.5 sm:px-6 lg:px-8 py-3 sm:py-5 flex-1 flex flex-col">
        <main className="flex-1 pb-safe-nav">
          {activeScreen === 'home' && (
            <HomeScreen
              userEmail={null}
              villagesData={villagesData}
              allVillagesData={villagesData}
              disabledVillages={[]}
              allowSlipPrint={true}
              annotationsMap={annotationsMap}
              onSelectVillage={(v) => handleSelectVillage(v)}
              onOpenGlobalSearch={handleOpenGlobalSearch}
              onOpenSavedHub={handleOpenSavedHub}
              onOpenAnalytics={handleOpenAnalytics}
              onOpenSlipModal={handleOpenSlipModal}
              onOpenThemeSettings={() => setIsThemeSheetOpen(true)}
              onOpenPdfImport={() => setIsPdfImportOpen(true)}
              onOpenJsonImport={() => setIsJsonImportOpen(true)}
              onOpenUpdateModal={() => window.dispatchEvent(new Event('voter_open_update_modal'))}
              onDeleteVillage={handleDeleteVillage}
              isOfflineMode={true}
              isAdmin={false}
              onLogoutClick={() => {}}
              showToast={showToast}
            />
          )}

          {activeScreen === 'search' && (
            <SearchScreen
              key={activeVillageKey || 'all'}
              villageTitle={searchTitle}
              villageKey={activeVillageKey}
              voters={currentVoters}
              villageNames={Object.keys(villagesData)}
              villageOptions={villageMenuOptions}
              onSwitchVillage={handleSwitchVillageInSearch}
              allowSlipPrint={true}
              annotationsMap={annotationsMap}
              onAnnotationsChanged={refreshAnnotations}
              onOpenVoterDetail={handleOpenVoterDetail}
              initialSearch={savedSearch}
              initialSettings={savedSettings}
              onBack={handleBackToHome}
              onOpenAnalytics={handleOpenAnalytics}
              onOpenSlipModal={handleOpenSlipModal}
              onOpenPdfImport={() => setIsPdfImportOpen(true)}
              showToast={showToast}
              onStateChange={handleStateChange}
            />
          )}

          {activeScreen === 'saved' && (
            <SavedVotersScreen
              villagesData={villagesData}
              annotationsMap={annotationsMap}
              slipQueue={slipQueue}
              allowSlipPrint={true}
              isAdmin={false}
              sharedRulesNeeded={false}
              sharedSyncSource="local"
              onAnnotationsChanged={refreshAnnotations}
              onSlipQueueChanged={refreshSlipQueue}
              onBackHome={handleBackToHome}
              onOpenSlipModal={handleOpenSlipModal}
              onOpenVoterDetail={handleOpenVoterDetail}
              showToast={showToast}
            />
          )}

          {activeScreen === 'analytics' && (
            <AnalyticsScreen
              villagesData={villagesData}
              annotationsMap={annotationsMap}
              initialVillage={analyticsVillage}
              onNavigateHome={handleBackToHome}
              onNavigateSearch={(village, preset) => {
                if (village && villagesData[village]) {
                  handleSelectVillage(village, preset);
                } else {
                  handleOpenGlobalSearch({
                    ageGroup: preset?.ageGroup,
                    profession: preset?.profession,
                    fullList: !preset?.ageGroup && !preset?.profession,
                  });
                }
              }}
            />
          )}
        </main>
      </div>

      {/* Material Design 3 Bottom Navigation Bar */}
      <NavigationDock
        activeScreen={activeScreen}
        onNavigate={handleDockNavigate}
        onOpenSlipModal={() => handleOpenSlipModal(null)}
        allowSlipPrint={true}
        isAdmin={false}
        onLogoutClick={() => {}}
        savedCount={savedBadgeCount}
        slipQueueCount={slipQueue.length}
      />

      {/* Offline PDF Importer Modal */}
      <PdfImportModal
        isOpen={isPdfImportOpen}
        onClose={() => setIsPdfImportOpen(false)}
        existingVillageNames={Object.keys(villagesData)}
        onImportComplete={handleImportComplete}
        showToast={showToast}
      />

      {/* Offline JSON Village Importer Modal */}
      <JsonImportModal
        isOpen={isJsonImportOpen}
        onClose={() => setIsJsonImportOpen(false)}
        existingVillageNames={Object.keys(villagesData)}
        onImportComplete={handleImportComplete}
        showToast={showToast}
      />

      {/* Material You Theme & Backup Settings Sheet */}
      <ThemeSettingsSheet
        isOpen={isThemeSheetOpen}
        onClose={() => setIsThemeSheetOpen(false)}
        prefs={themePrefs}
        onChangePrefs={handleUpdateThemePrefs}
        trackerStats={{
          starredCount: trackerSummary.starredCount,
          votedCount: trackerSummary.votedCount,
          notesCount: trackerSummary.notesCount,
        }}
        onTrackerChanged={refreshAnnotations}
        showToast={showToast}
        userEmail={null}
      />

      {/* Original PDF Page Viewer with Auto-Zoom to Voter Box ("মূল পৃষ্ঠা") */}
      <PdfPageViewerModal
        voter={detailVoter}
        onClose={() => setDetailVoter(null)}
        onOpenPdfImport={() => setIsPdfImportOpen(true)}
      />

      {/* Voter Slip Maker & Bluetooth Thermal Printer Modal */}
      <VoterSlipModal
        isOpen={isSlipModalOpen}
        onClose={() => {
          setIsSlipModalOpen(false);
          refreshSlipQueue();
        }}
        voter={slipModalVoter}
        allVillages={villagesData}
      />

      {/* Built-in Auto-Update & In-App Downloader (1-hour mandatory lock + auto-close) */}
      <AppUpdateBanner globalAutoUpdateEnabled={true} />

      {/* Material 3 Snackbar Toast */}
      <Toast message={toastMessage} />
    </div>
  );
};
