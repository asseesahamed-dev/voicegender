import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  Activity,
  AudioWaveform,
  History,
  LayoutDashboard,
  Menu,
  Mic,
  Moon,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { AppSection, HistoryRecord, ModelSummary } from './types.ts';
import {
  ApiAnalysisError,
  analyzeAudioFile,
  analyzeSampleClip,
  clearAllHistory,
  deleteHistoryItem,
  fetchHistory,
  fetchModelMetrics,
} from './utils/api.ts';
import { AnalysisHistory } from './components/AnalysisHistory.tsx';
import { AudioUpload } from './components/AudioUpload.tsx';
import { HomeDashboard } from './components/HomeDashboard.tsx';
import { PredictionResults } from './components/PredictionResults.tsx';
import { RecordingStudio } from './components/RecordingStudio.tsx';
import { VoiceAnalysis } from './components/VoiceAnalysis.tsx';

const NAV_ITEMS: { id: AppSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Home Dashboard', icon: LayoutDashboard },
  { id: 'record', label: 'Recording Studio', icon: Mic },
  { id: 'upload', label: 'Audio Upload', icon: Upload },
  { id: 'analysis', label: 'Voice Analysis', icon: AudioWaveform },
  { id: 'results', label: 'Prediction Results', icon: Activity },
  { id: 'history', label: 'Analysis History', icon: History },
];

export default function App() {
  const [section, setSection] = useState<AppSection>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('voxsense-theme');
      if (saved === 'light') return false;
      if (saved === 'dark') return true;
    } catch {
      // Ignore storage access errors
    }
    return true;
  });

  const [modelSummary, setModelSummary] = useState<ModelSummary | null>(null);
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [activeRecord, setActiveRecord] = useState<HistoryRecord | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isStudioRecording, setIsStudioRecording] = useState(false);
  const [recordAction, setRecordAction] = useState<{ id: number; type: 'start' | 'stop' } | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('voxsense-theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore
    }
  }, [isDark]);

  useEffect(() => {
    let active = true;
    Promise.all([fetchModelMetrics(), fetchHistory()])
      .then(([metrics, records]) => {
        if (!active) return;
        setModelSummary(metrics);
        setHistory(records);
        if (records.length > 0) setActiveRecord(records[0]);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to reach analysis backend.');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleNavigate = (next: AppSection) => {
    setSection(next);
    setMobileOpen(false);
    setAnalysisError(null);
  };

  const handleHeaderRecordClick = () => {
    setMobileOpen(false);
    setAnalysisError(null);
    if (section !== 'record') {
      setSection('record');
      setRecordAction({ id: Date.now(), type: 'start' });
      return;
    }
    setRecordAction({
      id: Date.now(),
      type: isStudioRecording ? 'stop' : 'start',
    });
  };

  const handleAnalyzeAudio = async (
    fileOrBlob: File | Blob,
    filename: string,
    source: 'record' | 'upload',
  ) => {
    setIsAnalyzing(true);
    setAnalysisError(null);
    try {
      const record = await analyzeAudioFile(fileOrBlob, filename, source);
      setHistory((prev) => [record, ...prev]);
      setActiveRecord(record);
      setSection('results');
    } catch (err) {
      if (err instanceof ApiAnalysisError && err.record) {
        setHistory((prev) => [err.record!, ...prev]);
        setActiveRecord(err.record);
        setSection('results');
      } else {
        setAnalysisError(err instanceof Error ? err.message : 'Audio analysis failed.');
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleRunSample = async (kind: 'male' | 'female' | 'ambiguous' | 'noisy') => {
    setIsAnalyzing(true);
    setAnalysisError(null);
    try {
      const record = await analyzeSampleClip(kind);
      setHistory((prev) => [record, ...prev]);
      setActiveRecord(record);
      setSection('results');
    } catch (err) {
      if (err instanceof ApiAnalysisError && err.record) {
        setHistory((prev) => [err.record!, ...prev]);
        setActiveRecord(err.record);
        setSection('results');
      } else {
        setAnalysisError(err instanceof Error ? err.message : 'Sample analysis failed.');
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSelectRecord = (record: HistoryRecord, target: AppSection = 'results') => {
    setActiveRecord(record);
    setSection(target);
  };

  const handleDeleteRecord = async (id: string) => {
    try {
      await deleteHistoryItem(id);
      setHistory((prev) => {
        const next = prev.filter((r) => r.id !== id);
        if (activeRecord?.id === id) setActiveRecord(next[0] ?? null);
        return next;
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to delete item.');
    }
  };

  const handleClearHistory = async () => {
    try {
      await clearAllHistory();
      setHistory([]);
      setActiveRecord(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to clear history.');
    }
  };

  const activeNav = NAV_ITEMS.find((i) => i.id === section);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-[#07090E] dark:text-slate-100 transition-colors">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-slate-800/90 bg-white/80 dark:bg-[#0B0F1A]/90 backdrop-blur-md">
          <div className="h-16 px-6 flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800/90">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white shrink-0">
              <AudioWaveform className="w-4 h-4" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
              VoxSense
            </span>
          </div>

          <nav className="flex-1 p-4 space-y-1" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-r from-violet-600/15 to-blue-600/10 text-violet-700 dark:text-violet-300 border border-violet-500/25'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                  {item.id === 'history' && history.length > 0 && (
                    <span className="ml-auto font-mono text-[11px] tabular-nums text-slate-400">
                      {history.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-200 dark:border-slate-800/90 text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <div className="font-medium text-slate-700 dark:text-slate-300">Acoustic ML Pipeline</div>
            <div className="font-mono text-[11px] tabular-nums">
              RF · SVM (RBF) · LogReg
            </div>
            <div className="text-[11px]">FFmpeg PCM · 25 features</div>
          </div>
        </aside>

        {/* Mobile Drawer */}
        <AnimatePresence>
          {mobileOpen && (
            <div className="fixed inset-0 z-50 lg:hidden flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
                onClick={() => setMobileOpen(false)}
              />
              <motion.aside
                initial={{ x: -280 }}
                animate={{ x: 0 }}
                exit={{ x: -280 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="relative w-72 max-w-[82vw] h-full bg-white dark:bg-[#0B0F1A] border-r border-slate-200 dark:border-slate-800 flex flex-col"
              >
                <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white">
                      <AudioWaveform className="w-4 h-4" />
                    </div>
                    <span className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      VoxSense
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileOpen(false)}
                    aria-label="Close navigation menu"
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <nav className="p-4 space-y-1 flex-1">
                  {NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const isActive = section === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNavigate(item.id)}
                        className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-violet-600/15 text-violet-700 dark:text-violet-300'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        {/* Main Workspace */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* 3-Zone Top Bar */}
          <header className="sticky top-0 z-30 h-16 px-4 lg:px-8 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800/90 bg-white/80 dark:bg-[#07090E]/80 backdrop-blur-md">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden w-10 h-10 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="font-display text-sm lg:text-base font-semibold text-slate-900 dark:text-white truncate whitespace-nowrap">
                {activeNav?.label ?? 'VoxSense'}
              </span>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsDark((prev) => !prev)}
                aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
                className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={handleHeaderRecordClick}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs lg:text-sm font-semibold text-white transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  isStudioRecording
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500'
                }`}
              >
                <Mic className="w-4 h-4" />
                {isStudioRecording ? 'Stop Recording' : 'Record Voice'}
              </button>
            </div>
          </header>

          {/* Content Stage */}
          <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 lg:px-8 py-6 lg:py-8">
            {loadError && (
              <div className="mb-6 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-4">
                <span>{loadError}</span>
                <button
                  type="button"
                  onClick={() => setLoadError(null)}
                  className="text-rose-600 dark:text-rose-300 hover:underline shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={section}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                {section === 'dashboard' && (
                  <HomeDashboard
                    modelSummary={modelSummary}
                    history={history}
                    isDark={isDark}
                    isBusy={isAnalyzing}
                    onNavigate={handleNavigate}
                    onSelectRecord={(rec) => handleSelectRecord(rec, 'results')}
                    onRunSample={handleRunSample}
                    onModelUpdated={(summary) => setModelSummary(summary)}
                  />
                )}
                {section === 'record' && (
                  <RecordingStudio
                    isAnalyzing={isAnalyzing}
                    analysisError={analysisError}
                    onAnalyzeBlob={handleAnalyzeAudio}
                    onClearError={() => setAnalysisError(null)}
                    isDark={isDark}
                    recordAction={recordAction}
                    onRecordingStateChange={setIsStudioRecording}
                  />
                )}
                {section === 'upload' && (
                  <AudioUpload
                    isAnalyzing={isAnalyzing}
                    analysisError={analysisError}
                    onAnalyzeFile={handleAnalyzeAudio}
                    onRunSample={handleRunSample}
                    onClearError={() => setAnalysisError(null)}
                  />
                )}
                {section === 'analysis' && (
                  <VoiceAnalysis
                    record={activeRecord}
                    isDark={isDark}
                    onNavigate={handleNavigate}
                  />
                )}
                {section === 'results' && (
                  <PredictionResults
                    record={activeRecord}
                    isDark={isDark}
                    onNavigate={handleNavigate}
                  />
                )}
                {section === 'history' && (
                  <AnalysisHistory
                    records={history}
                    onSelectRecord={handleSelectRecord}
                    onDeleteRecord={handleDeleteRecord}
                    onClearHistory={handleClearHistory}
                    onNavigate={handleNavigate}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>
    </MotionConfig>
  );
}
