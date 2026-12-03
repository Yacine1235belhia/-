import React, { useEffect, useMemo, useState } from 'react';
import {
  Layers,
  Plus,
  Trash2,
  DoorOpen,
  Printer,
  Download,
  RefreshCw,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Split,
  Users,
  Calendar,
  Sparkles,
  Unlink,
  Save,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import * as XLSX from 'xlsx';
import { api } from '../lib/api';
import { Exam, ExamGroup, Hall, HallAssignedLevel, LevelKey, SystemSettings } from '../types';
import { getHallAssignedLevel, getHallLevelShortTag } from '../lib/allocation';
import { SETTINGS_CHANGE_EVENT, unifySettingsAndExamsForLevels } from '../lib/timings';
import { printHtmlDirectly } from '../utils/printHelpers';

type SplitMode = 'two_groups' | 'whole_class';
type WizardStep = 1 | 2 | 3;

interface StreamSectionConfig {
  id: string;
  level: LevelKey;
  stream: string;
  shortPrefix: string;
  classCount: number;
  splitMode: SplitMode;
  defaultCount: number;
}

interface CohortDraft {
  id: string;
  name: string;
  level: LevelKey;
  stream: string;
  hallId: string;
  studentCount: number;
}

const STREAM_CONFIG_STORAGE_KEY = 'hirasa_manual_sections_config_v1';

const LEVEL_META: Record<LevelKey, { label: string; short: string; textColor: string }> = {
  first: { label: 'السنة الأولى ثانوي', short: '1ثا', textColor: 'text-emerald-300' },
  second: { label: 'السنة الثانية ثانوي', short: '2ثا', textColor: 'text-sky-300' },
  third: { label: 'السنة الثالثة ثانوي', short: '3ثا', textColor: 'text-purple-300' },
};

const DEFAULT_SHORT_PREFIX_MAP: Array<{
  match: (stream: string, level: LevelKey) => boolean;
  prefix: (level: LevelKey) => string;
  split: SplitMode;
  count: number;
  defaultStudents: number;
}> = [
  { match: (s, l) => l === 'first' && (s.includes('علوم') || s.includes('ع ت')), prefix: () => '1 ع', split: 'two_groups', count: 6, defaultStudents: 16 },
  { match: (s, l) => l === 'first' && (s.includes('آداب') || s.includes('اداب')), prefix: () => '1 آ', split: 'two_groups', count: 3, defaultStudents: 18 },
  { match: (s, l) => l === 'second' && s.includes('تجريبية'), prefix: () => '2 ع', split: 'two_groups', count: 3, defaultStudents: 21 },
  { match: (s, l) => l === 'second' && (s.includes('فلسفة') || s.includes('آفل')), prefix: () => '2 آفل', split: 'two_groups', count: 2, defaultStudents: 21 },
  { match: (s, l) => l === 'second' && (s.includes('تسيير') || s.includes('اقتصاد')), prefix: () => '2 ت اق', split: 'two_groups', count: 1, defaultStudents: 20 },
  { match: (s, l) => l === 'second' && s.includes('لغات'), prefix: () => '2 لغات', split: 'whole_class', count: 1, defaultStudents: 20 },
  { match: (s, l) => l === 'second' && s.includes('تقني'), prefix: () => '2 ت ر', split: 'whole_class', count: 1, defaultStudents: 15 },
  { match: (s, l) => l === 'second' && s.includes('رياضيات') && !s.includes('تقني'), prefix: () => '2 رياضيات', split: 'whole_class', count: 1, defaultStudents: 23 },
  { match: (s, l) => l === 'third' && s.includes('تجريبية'), prefix: () => '3 ع ت', split: 'whole_class', count: 2, defaultStudents: 42 },
  { match: (s, l) => l === 'third' && s.includes('تقني'), prefix: () => '3 ت ر', split: 'whole_class', count: 1, defaultStudents: 42 },
  { match: (s, l) => l === 'third' && (s.includes('تسيير') || s.includes('اقتصاد')), prefix: () => '3 ت اق', split: 'whole_class', count: 1, defaultStudents: 32 },
  { match: (s, l) => l === 'third' && (s.includes('فلسفة') || s.includes('آفل')), prefix: () => '3 آفل', split: 'whole_class', count: 1, defaultStudents: 32 },
  { match: (s, l) => l === 'third' && s.includes('لغات'), prefix: () => '3 لغات', split: 'whole_class', count: 1, defaultStudents: 25 },
  { match: (s, l) => l === 'third' && s.includes('رياضيات') && !s.includes('تقني'), prefix: () => '3 رياضيات', split: 'whole_class', count: 1, defaultStudents: 25 },
];

const STANDARD_STREAM_CHOICES: Array<{
  level: LevelKey;
  stream: string;
  shortPrefix: string;
  splitMode: SplitMode;
  defaultCount: number;
}> = [
  { level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', shortPrefix: '1 ع', splitMode: 'two_groups', defaultCount: 16 },
  { level: 'first', stream: 'أولى جذع مشترك آداب', shortPrefix: '1 آ', splitMode: 'two_groups', defaultCount: 18 },
  { level: 'second', stream: 'ثانية علوم تجريبية', shortPrefix: '2 ع', splitMode: 'two_groups', defaultCount: 21 },
  { level: 'second', stream: 'ثانية آداب وفلسفة', shortPrefix: '2 آفل', splitMode: 'two_groups', defaultCount: 21 },
  { level: 'second', stream: 'ثانية تسيير واقتصاد', shortPrefix: '2 ت اق', splitMode: 'two_groups', defaultCount: 20 },
  { level: 'second', stream: 'ثانية لغات أجنبية', shortPrefix: '2 لغات', splitMode: 'whole_class', defaultCount: 20 },
  { level: 'second', stream: 'ثانية تقني رياضي', shortPrefix: '2 ت ر', splitMode: 'whole_class', defaultCount: 15 },
  { level: 'second', stream: 'ثانية رياضيات', shortPrefix: '2 رياضيات', splitMode: 'whole_class', defaultCount: 23 },
  { level: 'third', stream: 'ثالثة علوم تجريبية', shortPrefix: '3 ع ت', splitMode: 'whole_class', defaultCount: 42 },
  { level: 'third', stream: 'ثالثة تقني رياضي', shortPrefix: '3 ت ر', splitMode: 'whole_class', defaultCount: 42 },
  { level: 'third', stream: 'ثالثة تسيير واقتصاد', shortPrefix: '3 ت اق', splitMode: 'whole_class', defaultCount: 32 },
  { level: 'third', stream: 'ثالثة آداب وفلسفة', shortPrefix: '3 آفل', splitMode: 'whole_class', defaultCount: 32 },
  { level: 'third', stream: 'ثالثة لغات أجنبية', shortPrefix: '3 لغات', splitMode: 'whole_class', defaultCount: 25 },
  { level: 'third', stream: 'ثالثة رياضيات', shortPrefix: '3 رياضيات', splitMode: 'whole_class', defaultCount: 25 },
];

function buildDefaultConfigs(): StreamSectionConfig[] {
  return [
    { id: 'cfg_1_sci', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', shortPrefix: '1 ع', classCount: 6, splitMode: 'two_groups', defaultCount: 16 },
    { id: 'cfg_1_art', level: 'first', stream: 'أولى جذع مشترك آداب', shortPrefix: '1 آ', classCount: 3, splitMode: 'two_groups', defaultCount: 18 },
    { id: 'cfg_2_sci', level: 'second', stream: 'ثانية علوم تجريبية', shortPrefix: '2 ع', classCount: 3, splitMode: 'two_groups', defaultCount: 21 },
    { id: 'cfg_2_art', level: 'second', stream: 'ثانية آداب وفلسفة', shortPrefix: '2 آفل', classCount: 2, splitMode: 'two_groups', defaultCount: 21 },
    { id: 'cfg_2_mgt', level: 'second', stream: 'ثانية تسيير واقتصاد', shortPrefix: '2 ت اق', classCount: 1, splitMode: 'two_groups', defaultCount: 20 },
    { id: 'cfg_2_lng', level: 'second', stream: 'ثانية لغات أجنبية', shortPrefix: '2 لغات', classCount: 2, splitMode: 'whole_class', defaultCount: 20 },
    { id: 'cfg_2_mth', level: 'second', stream: 'ثانية رياضيات', shortPrefix: '2 رياضيات', classCount: 1, splitMode: 'whole_class', defaultCount: 23 },
    { id: 'cfg_2_tch', level: 'second', stream: 'ثانية تقني رياضي', shortPrefix: '2 ت ر', classCount: 3, splitMode: 'whole_class', defaultCount: 13 },
    { id: 'cfg_3_sci', level: 'third', stream: 'ثالثة علوم تجريبية', shortPrefix: '3 ع ت', classCount: 2, splitMode: 'whole_class', defaultCount: 42 },
    { id: 'cfg_3_tch', level: 'third', stream: 'ثالثة تقني رياضي', shortPrefix: '3 ت ر', classCount: 1, splitMode: 'whole_class', defaultCount: 42 },
    { id: 'cfg_3_mgt', level: 'third', stream: 'ثالثة تسيير واقتصاد', shortPrefix: '3 ت اق', classCount: 1, splitMode: 'whole_class', defaultCount: 32 },
    { id: 'cfg_3_art', level: 'third', stream: 'ثالثة آداب وفلسفة', shortPrefix: '3 آفل', classCount: 1, splitMode: 'whole_class', defaultCount: 32 },
    { id: 'cfg_3_lng', level: 'third', stream: 'ثالثة لغات أجنبية', shortPrefix: '3 لغات', classCount: 1, splitMode: 'whole_class', defaultCount: 25 },
    { id: 'cfg_3_mth', level: 'third', stream: 'ثالثة رياضيات', shortPrefix: '3 رياضيات', classCount: 1, splitMode: 'whole_class', defaultCount: 25 },
  ];
}

function inferExamLevel(ex: Exam): LevelKey {
  if (ex.targetLevel === 'first' || ex.targetLevel === 'second' || ex.targetLevel === 'third') {
    return ex.targetLevel;
  }
  const s = String(ex.stream || '');
  if (s.includes('ثالثة') || s.includes('3')) return 'third';
  if (s.includes('ثانية') || s.includes('2')) return 'second';
  return 'first';
}

function inferShortPrefix(stream: string, level: LevelKey): { shortPrefix: string; splitMode: SplitMode; defaultCount: number } {
  const found = DEFAULT_SHORT_PREFIX_MAP.find(item => item.match(stream, level));
  if (found) {
    return {
      shortPrefix: found.prefix(level),
      splitMode: found.split,
      defaultCount: found.defaultStudents,
    };
  }
  const lvlNum = level === 'first' ? '1' : level === 'second' ? '2' : '3';
  const cleaned = stream.replace(/^(أولى|ثانية|ثالثة)\s+/, '').trim();
  return {
    shortPrefix: `${lvlNum} ${cleaned}`,
    splitMode: level === 'third' ? 'whole_class' : 'two_groups',
    defaultCount: level === 'third' ? 32 : 18,
  };
}

function getHallSortRank(hallName: string): number {
  const n = hallName.trim();
  const numMatch = n.match(/^(?:قاعة|القاعة)?\s*(\d+)$/);
  if (numMatch) {
    return parseInt(numMatch[1], 10);
  }
  if (n.includes('المحاضرات')) return 1000;
  if (n.includes('الفيزياء')) {
    const m = n.match(/(\d+)/);
    return 1100 + (m ? parseInt(m[1], 10) : 0);
  }
  if (n.includes('العلوم')) {
    const m = n.match(/(\d+)/);
    return 1200 + (m ? parseInt(m[1], 10) : 0);
  }
  return 2000;
}

function sortHallsNaturally(list: Hall[]): Hall[] {
  return [...list].sort((a, b) => {
    const rA = getHallSortRank(a.name || '');
    const rB = getHallSortRank(b.name || '');
    if (rA !== rB) return rA - rB;
    return (a.name || '').localeCompare(b.name || '', 'ar', { numeric: true });
  });
}

function formatHallDisplayName(name: string): string {
  const n = (name || '').trim();
  if (!n) return '-';
  if (n.includes('قاعة') || n.includes('مخبر') || n.includes('ورشة')) return n;
  return `قاعة ${n}`;
}

export default function ClassesAndCohortsPage({ onGoToProctoring }: { onGoToProctoring?: () => void }) {
  const [configs, setConfigs] = useState<StreamSectionConfig[]>(() => {
    try {
      const raw = localStorage.getItem(STREAM_CONFIG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore invalid storage
    }
    return buildDefaultConfigs();
  });

  const [currentStep, setCurrentStep] = useState<WizardStep>(1);
  const [configsDirty, setConfigsDirty] = useState(false);

  const [cohorts, setCohorts] = useState<CohortDraft[]>([]);
  const [halls, setHalls] = useState<Hall[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [settings, setSettings] = useState<Partial<SystemSettings>>({
    institutionName: 'ثانوية محمد بلخير - البيض',
    wilaya: 'البيض',
    schoolYear: '2026/2027',
    selectedTerm: 'الفصل الأول',
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Step 1 filters & add custom stream
  const [configLevelTab, setConfigLevelTab] = useState<'all' | LevelKey>('all');
  const [newStreamLevel, setNewStreamLevel] = useState<LevelKey>('second');
  const [newStreamName, setNewStreamName] = useState('');

  // Step 2 filters & inline quick tools
  const [hallStatusFilter, setHallStatusFilter] = useState<'all' | 'assigned' | 'empty'>('all');
  const [unassignedLevelFilter, setUnassignedLevelFilter] = useState<'all' | LevelKey>('all');
  const [expandedMergeHalls, setExpandedMergeHalls] = useState<Record<string, boolean>>({});
  const [newHallName, setNewHallName] = useState('');
  const [newCohortName, setNewCohortName] = useState('');
  const [newCohortLevel, setNewCohortLevel] = useState<LevelKey>('second');
  const [newCohortStream, setNewCohortStream] = useState('ثانية تقني رياضي');

  // Step 3 sync options
  const [excludeEmptyHalls, setExcludeEmptyHalls] = useState(true);
  const [autoUnifyMergedTimings, setAutoUnifyMergedTimings] = useState(true);
  const [secretariatLocation, setSecretariatLocation] = useState('المكتبة');

  useEffect(() => {
    try {
      localStorage.setItem(STREAM_CONFIG_STORAGE_KEY, JSON.stringify(configs));
    } catch {
      // ignore
    }
  }, [configs]);

  const refreshHallsFromServer = async () => {
    try {
      const hData = await api.get('/api/halls');
      if (Array.isArray(hData)) {
        setHalls(sortHallsNaturally(hData));
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/api/halls').catch(() => []),
      api.get('/api/exam_groups').catch(() => []),
      api.get('/api/exams').catch(() => []),
      api.get('/api/settings').catch(() => null),
    ])
      .then(([hData, gData, eData, sData]) => {
        if (!active) return;
        const loadedHalls = Array.isArray(hData) ? hData : [];
        const loadedGroups: ExamGroup[] = Array.isArray(gData) ? gData : [];
        const loadedExams: Exam[] = Array.isArray(eData) ? eData : [];

        setHalls(sortHallsNaturally(loadedHalls));
        setExams(loadedExams);
        if (sData && typeof sData === 'object') {
          setSettings(prev => ({ ...prev, ...sData }));
        }

        if (loadedGroups.length > 0) {
          setCohorts(
            loadedGroups.map((g, idx) => ({
              id: g.id || `grp_${idx}_${Date.now()}`,
              name: g.name || '',
              level: (g.level === 'first' || g.level === 'second' || g.level === 'third' ? g.level : 'first') as LevelKey,
              stream: g.stream || '',
              hallId: g.hallId ? String(g.hallId) : '',
              studentCount: Number(g.studentCount) || 0,
            }))
          );
          setConfigsDirty(false);
        }
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const sortedHalls = useMemo(() => sortHallsNaturally(halls), [halls]);

  const cohortsByHallId = useMemo(() => {
    const map = new Map<string, CohortDraft[]>();
    cohorts.forEach(c => {
      if (!c.hallId) return;
      if (!map.has(c.hallId)) map.set(c.hallId, []);
      map.get(c.hallId)!.push(c);
    });
    return map;
  }, [cohorts]);

  const unassignedCohorts = useMemo(
    () => cohorts.filter(c => !c.hallId),
    [cohorts]
  );

  const filteredUnassignedCohorts = useMemo(
    () => unassignedCohorts.filter(c => unassignedLevelFilter === 'all' || c.level === unassignedLevelFilter),
    [unassignedCohorts, unassignedLevelFilter]
  );

  const cohortsByLevel = useMemo(
    () => ({
      first: cohorts.filter(c => c.level === 'first'),
      second: cohorts.filter(c => c.level === 'second'),
      third: cohorts.filter(c => c.level === 'third'),
    }),
    [cohorts]
  );

  const mergedMixedHallsCount = useMemo(() => {
    let count = 0;
    cohortsByHallId.forEach(list => {
      const has1 = list.some(c => c.level === 'first');
      const has2 = list.some(c => c.level === 'second');
      if (has1 && has2) count++;
    });
    return count;
  }, [cohortsByHallId]);

  const assignedHallsCount = useMemo(() => {
    let count = 0;
    sortedHalls.forEach(h => {
      const hid = String(h.id || '');
      if ((cohortsByHallId.get(hid) || []).length > 0) count++;
    });
    return count;
  }, [sortedHalls, cohortsByHallId]);

  const totalConfiguredSections = useMemo(
    () => configs.reduce((sum, c) => sum + (Number(c.classCount) || 0), 0),
    [configs]
  );

  const totalEstimatedCohortsFromConfig = useMemo(
    () => configs.reduce((sum, c) => sum + (Number(c.classCount) || 0) * (c.splitMode === 'two_groups' ? 2 : 1), 0),
    [configs]
  );

  const totalEstimatedStudents = useMemo(
    () => cohorts.reduce((sum, c) => sum + (Number(c.studentCount) || 0), 0),
    [cohorts]
  );

  // Import streams directly from current Exam Schedule
  const handleImportStreamsFromSchedule = () => {
    if (exams.length === 0) {
      toast.error('لا توجد اختبارات مدرجة في جدول الاختبارات بعد. أدرج الجدول الزمني أولاً أو أضف الشعب يدوياً.');
      return;
    }

    const seen = new Set<string>();
    const imported: StreamSectionConfig[] = [];

    exams.forEach((ex, idx) => {
      const lvl = inferExamLevel(ex);
      const stream = String(ex.stream || '').trim();
      if (!stream || stream.includes('جميع') || stream.includes('كل الشعب')) return;
      const key = `${lvl}::${stream}`;
      if (seen.has(key)) return;
      seen.add(key);

      const existing = configs.find(c => c.level === lvl && c.stream === stream);
      if (existing) {
        imported.push(existing);
      } else {
        const inferred = inferShortPrefix(stream, lvl);
        imported.push({
          id: `cfg_${lvl}_${idx}_${Date.now()}`,
          level: lvl,
          stream,
          shortPrefix: inferred.shortPrefix,
          classCount: lvl === 'first' ? 4 : 1,
          splitMode: inferred.splitMode,
          defaultCount: inferred.defaultCount,
        });
      }
    });

    if (imported.length === 0) {
      toast.error('لم يتم العثور على شعب محددة داخل جدول الاختبارات');
      return;
    }

    const order: Record<LevelKey, number> = { first: 1, second: 2, third: 3 };
    imported.sort((a, b) => order[a.level] - order[b.level] || a.stream.localeCompare(b.stream, 'ar'));
    setConfigs(imported);
    setConfigsDirty(true);
    setSavedSuccess(false);
    toast.success(`تم استيراد ${imported.length} شعبة من الجدول الزمني للاختبارات`);
  };

  const handleAddStreamConfig = () => {
    const trimmed = newStreamName.trim();
    if (!trimmed) {
      toast.error('يرجى كتابة اسم الشعبة');
      return;
    }
    const exists = configs.some(c => c.level === newStreamLevel && c.stream === trimmed);
    if (exists) {
      toast.error('هذه الشعبة موجودة بالفعل في نفس المستوى');
      return;
    }
    const inferred = inferShortPrefix(trimmed, newStreamLevel);
    setConfigs(prev => [
      ...prev,
      {
        id: `cfg_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        level: newStreamLevel,
        stream: trimmed,
        shortPrefix: inferred.shortPrefix,
        classCount: 1,
        splitMode: inferred.splitMode,
        defaultCount: inferred.defaultCount,
      },
    ]);
    setConfigsDirty(true);
    setSavedSuccess(false);
    setNewStreamName('');
    toast.success('تمت إضافة الشعبة بنجاح');
  };

  const handleUpdateConfig = (id: string, patch: Partial<StreamSectionConfig>) => {
    setConfigs(prev => prev.map(c => (c.id === id ? { ...c, ...patch } : c)));
    setConfigsDirty(true);
    setSavedSuccess(false);
  };

  const handleDeleteConfig = (id: string) => {
    setConfigs(prev => prev.filter(c => c.id !== id));
    setConfigsDirty(true);
    setSavedSuccess(false);
  };

  // Generate editable cohorts from stream configs WITHOUT requiring student lists
  const generateCohortsFromConfig = (): CohortDraft[] | null => {
    const prevHallByName = new Map<string, { hallId: string; studentCount: number }>();
    cohorts.forEach(c => {
      prevHallByName.set(c.name.trim(), { hallId: c.hallId, studentCount: c.studentCount });
    });

    const activeConfigs = configs.filter(c => c.classCount > 0);
    if (activeConfigs.length === 0) {
      toast.error('يرجى تحديد عدد الأقسام (1 فأكثر) لشعبة واحدة على الأقل');
      return null;
    }

    const generated: CohortDraft[] = [];
    let seq = 1;

    activeConfigs.forEach(cfg => {
      const count = Math.max(0, Math.min(30, Number(cfg.classCount) || 0));
      const prefix = (cfg.shortPrefix || cfg.stream).trim();

      for (let clsIdx = 1; clsIdx <= count; clsIdx++) {
        const classLabel = count === 1 ? prefix : `${prefix} ${clsIdx}`;

        if (cfg.splitMode === 'two_groups') {
          [1, 2].forEach(groupNum => {
            const name = `${classLabel} * ف ${groupNum} *`;
            const prev = prevHallByName.get(name.trim());
            generated.push({
              id: `grp_man_${cfg.level}_${seq++}_${Date.now().toString(36).slice(-4)}`,
              name,
              level: cfg.level,
              stream: cfg.stream,
              hallId: prev?.hallId || '',
              studentCount: prev?.studentCount ?? cfg.defaultCount,
            });
          });
        } else {
          const name = classLabel;
          const prev = prevHallByName.get(name.trim());
          generated.push({
            id: `grp_man_${cfg.level}_${seq++}_${Date.now().toString(36).slice(-4)}`,
            name,
            level: cfg.level,
            stream: cfg.stream,
            hallId: prev?.hallId || '',
            studentCount: prev?.studentCount ?? cfg.defaultCount,
          });
        }
      }
    });

    setCohorts(generated);
    setConfigsDirty(false);
    setSavedSuccess(false);
    return generated;
  };

  const handleProceedFromStep1 = async () => {
    if (totalConfiguredSections === 0) {
      toast.error('يرجى تحديد عدد الأقسام (1 فأكثر) لشعبة واحدة على الأقل قبل الانتقال إلى الخطوة 2');
      return;
    }
    if (cohorts.length === 0 || configsDirty) {
      const generated = generateCohortsFromConfig();
      if (!generated) return;
      toast.success(`تم تجهيز ${generated.length} فوج/قسم — اختر لكل قاعة ما يناسبها الآن`);
    }
    await refreshHallsFromServer();
    setCurrentStep(2);
  };

  const handleProceedFromStep2 = () => {
    if (sortedHalls.length === 0) {
      toast.error('لا توجد قاعات مدرجة بعد. يرجى إضافة قاعة واحدة على الأقل قبل المتابعة');
      return;
    }
    if (assignedHallsCount === 0) {
      toast.error('يرجى تخصيص قاعة واحدة على الأقل بالأقسام أو الأفواج قبل الانتقال إلى المراجعة والحفظ');
      return;
    }
    setCurrentStep(3);
  };

  const isStep1Complete = totalConfiguredSections > 0 && cohorts.length > 0 && !configsDirty;
  const isStep2Complete = isStep1Complete && sortedHalls.length > 0 && assignedHallsCount > 0;

  const isInnerStepUnlocked = (step: WizardStep): boolean => {
    if (step === 1) return true;
    if (step === 2) return isStep1Complete;
    return isStep2Complete;
  };

  const handleSelectWizardStep = (step: WizardStep) => {
    if (step === 1) {
      setCurrentStep(1);
      return;
    }
    if (step === 2) {
      if (!isStep1Complete) {
        toast.error(
          totalConfiguredSections === 0
            ? 'يرجى تحديد عدد الأقسام (1 فأكثر) لشعبة واحدة على الأقل في الخطوة 1 أولاً'
            : 'يرجى إكمال الخطوة 1 والضغط على «توليد الأقسام والانتقال لتخصيص القاعات» أولاً',
          { id: 'cohorts-step-lock' }
        );
        return;
      }
      setCurrentStep(2);
      return;
    }
    if (!isStep1Complete) {
      toast.error('يرجى إكمال الخطوة 1 وتوليد الأقسام أولاً قبل الانتقال إلى الخطوات التالية', {
        id: 'cohorts-step-lock',
      });
      return;
    }
    if (!isStep2Complete) {
      toast.error('لا يمكن الانتقال للمراجعة والحفظ قبل تخصيص قاعة واحدة على الأقل في الخطوة 2', {
        id: 'cohorts-step-lock',
      });
      return;
    }
    setCurrentStep(3);
  };

  // Assign or replace a specific slot (0 = primary, 1 = merged partner) inside a Hall row
  const handleAssignHallSlot = (hallId: string, slotIndex: 0 | 1, nextCohortId: string) => {
    setSavedSuccess(false);
    setCohorts(prev => {
      const currentInHall = prev.filter(c => c.hallId === hallId);
      const oldCohort = currentInHall[slotIndex];

      // First clear old slot occupant & assign nextCohortId cleanly
      const updated = prev.map(c => {
        if (oldCohort && c.id === oldCohort.id && c.id !== nextCohortId) {
          return { ...c, hallId: '' };
        }
        if (nextCohortId && c.id === nextCohortId) {
          return { ...c, hallId };
        }
        return c;
      });

      // Preserve intuitive slot order (Slot 0 first, Slot 1 second)
      if (slotIndex === 1 && nextCohortId && currentInHall[0] && currentInHall[0].id !== nextCohortId) {
        const firstIdx = updated.findIndex(c => c.id === currentInHall[0].id);
        const secondIdx = updated.findIndex(c => c.id === nextCohortId);
        if (firstIdx !== -1 && secondIdx !== -1 && secondIdx < firstIdx) {
          const [moved] = updated.splice(secondIdx, 1);
          updated.splice(firstIdx, 0, moved);
        }
      }

      return updated;
    });
  };

  // Add standard halls quickly (01..26 + قاعة المحاضرات + مخابر)
  const handleCreateStandardHalls = async () => {
    const needed: Array<{ id: string; name: string; capacity: number }> = [];
    for (let i = 1; i <= 26; i++) {
      const pad = String(i).padStart(2, '0');
      needed.push({ id: `hall_${i}`, name: `القاعة ${pad}`, capacity: 45 });
    }
    needed.push({ id: 'hall_lecture', name: 'قاعة المحاضرات', capacity: 45 });
    needed.push({ id: 'hall_phys_1', name: 'مخبر الفيزياء رقم 01', capacity: 25 });
    needed.push({ id: 'hall_phys_2', name: 'مخبر الفيزياء رقم 02', capacity: 25 });
    needed.push({ id: 'hall_phys_3', name: 'مخبر الفيزياء رقم 03', capacity: 25 });
    needed.push({ id: 'hall_sci_1', name: 'مخبر العلوم رقم 01', capacity: 25 });
    needed.push({ id: 'hall_sci_2', name: 'مخبر العلوم رقم 02', capacity: 25 });
    needed.push({ id: 'hall_sci_3', name: 'مخبر العلوم رقم 03', capacity: 25 });

    const existingByName = new Set(halls.map(h => h.name.trim()));
    const toCreate = needed
      .filter(n => !existingByName.has(n.name) && !halls.some(h => h.id === n.id))
      .map(n => ({ ...n, assignedLevel: 'first' as HallAssignedLevel, proctorsCount: null }));

    if (toCreate.length === 0) {
      toast('جميع القاعات والمخابر موجودة بالفعل');
      return;
    }

    try {
      await api.post('/api/halls/bulk', { halls: toCreate });
      const freshHalls = await api.get('/api/halls');
      setHalls(sortHallsNaturally(Array.isArray(freshHalls) ? freshHalls : [...halls, ...toCreate]));
      toast.success(`تمت إضافة ${toCreate.length} قاعة ومخبر بنجاح`);
    } catch {
      toast.error('تعذر إضافة القاعات');
    }
  };

  const handleAddSingleHall = async () => {
    const trimmed = newHallName.trim();
    if (!trimmed) {
      toast.error('أدخل اسم القاعة أولاً');
      return;
    }
    if (halls.some(h => h.name.trim() === trimmed)) {
      toast.error('هذه القاعة موجودة بالفعل');
      return;
    }
    const newHall: Hall = {
      id: `hall_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      capacity: 40,
      assignedLevel: 'first',
      proctorsCount: null,
    };
    try {
      await api.post('/api/halls', newHall);
      setHalls(prev => sortHallsNaturally([...prev, newHall]));
      setNewHallName('');
      toast.success(`تمت إضافة "${trimmed}"`);
    } catch {
      toast.error('تعذر إضافة القاعة');
    }
  };

  const handleAddExtraCohortInStep2 = () => {
    const name = newCohortName.trim();
    if (!name) {
      toast.error('أدخل اسم الفوج أو القسم');
      return;
    }
    const newItem: CohortDraft = {
      id: `grp_custom_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name,
      level: newCohortLevel,
      stream: newCohortStream.trim() || STANDARD_STREAM_CHOICES.find(s => s.level === newCohortLevel)?.stream || '',
      hallId: '',
      studentCount: 20,
    };
    setCohorts(prev => [...prev, newItem]);
    setNewCohortName('');
    setSavedSuccess(false);
    toast.success(`تمت إضافة "${name}" إلى قائمة الاختيار`);
  };

  // Load illustrative example matching the attached official distribution photo
  const handleLoadExampleFromPhoto = async () => {
    toast.loading('جاري تهيئة المثال التوضيحي مطابقاً للصورة...', { id: 'photo-template' });
    try {
      const exampleHalls: Hall[] = [
        ...Array.from({ length: 26 }, (_, i) => {
          const num = i + 1;
          const pad = String(num).padStart(2, '0');
          return {
            id: `hall_${num}`,
            name: `القاعة ${pad}`,
            capacity: 45,
            proctorsCount: null,
            assignedLevel: 'first' as HallAssignedLevel,
          };
        }),
        { id: 'hall_lecture', name: 'قاعة المحاضرات', capacity: 45, proctorsCount: null, assignedLevel: 'second' },
        { id: 'hall_phys_1', name: 'مخبر الفيزياء رقم 01', capacity: 25, proctorsCount: null, assignedLevel: 'second' },
        { id: 'hall_phys_2', name: 'مخبر الفيزياء رقم 02', capacity: 25, proctorsCount: null, assignedLevel: 'second' },
        { id: 'hall_phys_3', name: 'مخبر الفيزياء رقم 03', capacity: 25, proctorsCount: null, assignedLevel: 'second' },
        { id: 'hall_sci_1', name: 'مخبر العلوم رقم 01', capacity: 25, proctorsCount: null, assignedLevel: 'first' },
        { id: 'hall_sci_2', name: 'مخبر العلوم رقم 02', capacity: 25, proctorsCount: null, assignedLevel: 'first' },
        { id: 'hall_sci_3', name: 'مخبر العلوم رقم 03', capacity: 25, proctorsCount: null, assignedLevel: 'excluded' },
      ];

      const templateIds = new Set(exampleHalls.map(h => h.id));
      const existingCustomHalls = halls.filter(h => h.id && !templateIds.has(h.id));
      const mergedHalls = [...exampleHalls, ...existingCustomHalls];

      const sampleCohorts: CohortDraft[] = [
        // 3AS (whole classes)
        { id: 'ex_3_ct1', name: '3 ع ت 1', level: 'third', stream: 'ثالثة علوم تجريبية', hallId: 'hall_1', studentCount: 42 },
        { id: 'ex_3_ct2', name: '3 ع ت 2', level: 'third', stream: 'ثالثة علوم تجريبية', hallId: 'hall_2', studentCount: 43 },
        { id: 'ex_3_tr', name: '3 ت ر', level: 'third', stream: 'ثالثة تقني رياضي', hallId: 'hall_3', studentCount: 42 },
        { id: 'ex_3_te', name: '3 ت اق', level: 'third', stream: 'ثالثة تسيير واقتصاد', hallId: 'hall_4', studentCount: 32 },
        { id: 'ex_3_lp', name: '3 آفل', level: 'third', stream: 'ثالثة آداب وفلسفة', hallId: 'hall_5', studentCount: 32 },
        { id: 'ex_3_lg', name: '3 لغات', level: 'third', stream: 'ثالثة لغات أجنبية', hallId: 'hall_6', studentCount: 25 },
        { id: 'ex_3_mt', name: '3 رياضيات', level: 'third', stream: 'ثالثة رياضيات', hallId: 'hall_14', studentCount: 25 },

        // Q07 - Q12 (2AS f1 + 1AS f2)
        { id: 'ex_2_c1_1', name: '2 ع 1 * ف 1 *', level: 'second', stream: 'ثانية علوم تجريبية', hallId: 'hall_7', studentCount: 21 },
        { id: 'ex_1_c1_2', name: '1 ع 1 * ف 2 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_7', studentCount: 18 },

        { id: 'ex_2_c2_1', name: '2 ع 2 * ف 1 *', level: 'second', stream: 'ثانية علوم تجريبية', hallId: 'hall_8', studentCount: 21 },
        { id: 'ex_1_c2_2', name: '1 ع 2 * ف 2 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_8', studentCount: 17 },

        { id: 'ex_2_c3_1', name: '2 ع 3 * ف 1 *', level: 'second', stream: 'ثانية علوم تجريبية', hallId: 'hall_9', studentCount: 20 },
        { id: 'ex_1_c3_2', name: '1 ع 3 * ف 2 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_9', studentCount: 16 },

        { id: 'ex_2_te_1', name: '2 ت اق * ف 1 *', level: 'second', stream: 'ثانية تسيير واقتصاد', hallId: 'hall_10', studentCount: 20 },
        { id: 'ex_1_c4_2', name: '1 ع 4 * ف 2 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_10', studentCount: 10 },

        { id: 'ex_2_lp1_1', name: '2 آفل 1 * ف 1 *', level: 'second', stream: 'ثانية آداب وفلسفة', hallId: 'hall_11', studentCount: 21 },
        { id: 'ex_1_c45_2', name: '1 ع 4/5 * ف 2 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_11', studentCount: 13 },

        { id: 'ex_2_lp2_1', name: '2 آفل 2 * ف 1 *', level: 'second', stream: 'ثانية آداب وفلسفة', hallId: 'hall_12', studentCount: 20 },
        { id: 'ex_1_c6_2', name: '1 ع 6 * ف 2 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_12', studentCount: 13 },

        // Q15 - Q18 (1AS Arts, each split group in its own room)
        { id: 'ex_1_a1_1', name: '1 آ 1 * ف 1 *', level: 'first', stream: 'أولى جذع مشترك آداب', hallId: 'hall_15', studentCount: 19 },
        { id: 'ex_1_a2_1', name: '1 آ 2 * ف 1 *', level: 'first', stream: 'أولى جذع مشترك آداب', hallId: 'hall_16', studentCount: 18 },
        { id: 'ex_1_a3_1', name: '1 آ 3 * ف 1 *', level: 'first', stream: 'أولى جذع مشترك آداب', hallId: 'hall_17', studentCount: 18 },
        { id: 'ex_1_a3_2', name: '1 آ 3 * ف 2 *', level: 'first', stream: 'أولى جذع مشترك آداب', hallId: 'hall_18', studentCount: 18 },

        // Q19 - Q24 (1AS f1 + 2AS f2)
        { id: 'ex_1_c1_1', name: '1 ع 1 * ف 1 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_19', studentCount: 17 },
        { id: 'ex_2_c1_2', name: '2 ع 1 * ف 2 *', level: 'second', stream: 'ثانية علوم تجريبية', hallId: 'hall_19', studentCount: 21 },

        { id: 'ex_1_c2_1', name: '1 ع 2 * ف 1 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_20', studentCount: 16 },
        { id: 'ex_2_c2_2', name: '2 ع 2 * ف 2 *', level: 'second', stream: 'ثانية علوم تجريبية', hallId: 'hall_20', studentCount: 21 },

        { id: 'ex_1_c3_1', name: '1 ع 3 * ف 1 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_21', studentCount: 16 },
        { id: 'ex_2_c3_2', name: '2 ع 3 * ف 2 *', level: 'second', stream: 'ثانية علوم تجريبية', hallId: 'hall_21', studentCount: 21 },

        { id: 'ex_1_c4_1', name: '1 ع 4 * ف 1 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_22', studentCount: 9 },
        { id: 'ex_2_te_2', name: '2 ت اق * ف 2 *', level: 'second', stream: 'ثانية تسيير واقتصاد', hallId: 'hall_22', studentCount: 21 },

        { id: 'ex_1_c5_1', name: '1 ع 5 * ف 1 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_23', studentCount: 13 },
        { id: 'ex_2_lp1_2', name: '2 آفل 1 * ف 2 *', level: 'second', stream: 'ثانية آداب وفلسفة', hallId: 'hall_23', studentCount: 21 },

        { id: 'ex_1_c6_1', name: '1 ع 6 * ف 1 *', level: 'first', stream: 'أولى جذع مشترك علوم وتكنولوجيا', hallId: 'hall_24', studentCount: 13 },
        { id: 'ex_2_lp2_2', name: '2 آفل 2 * ف 2 *', level: 'second', stream: 'ثانية آداب وفلسفة', hallId: 'hall_24', studentCount: 21 },

        // Q25, Q26, Lecture hall & Labs
        { id: 'ex_2_lg_it', name: '2 لغات - إيطالية -', level: 'second', stream: 'ثانية لغات أجنبية', hallId: 'hall_25', studentCount: 21 },
        { id: 'ex_2_lg_de', name: '2 لغات - ألمانية -', level: 'second', stream: 'ثانية لغات أجنبية', hallId: 'hall_26', studentCount: 18 },
        { id: 'ex_2_mt', name: '2 رياضيات', level: 'second', stream: 'ثانية رياضيات', hallId: 'hall_lecture', studentCount: 23 },
        { id: 'ex_2_tr_cv', name: '2 ت ر / هـ مدنية', level: 'second', stream: 'ثانية تقني رياضي', hallId: 'hall_phys_1', studentCount: 15 },
        { id: 'ex_2_tr_pr', name: '2 ت ر / هـ الطرائق', level: 'second', stream: 'ثانية تقني رياضي', hallId: 'hall_phys_2', studentCount: 14 },
        { id: 'ex_2_tr_el', name: '2 ت ر / هـ كهربائية', level: 'second', stream: 'ثانية تقني رياضي', hallId: 'hall_phys_3', studentCount: 10 },
        { id: 'ex_1_a1_2', name: '1 آ 1 * ف 2 *', level: 'first', stream: 'أولى جذع مشترك آداب', hallId: 'hall_sci_1', studentCount: 18 },
        { id: 'ex_1_a2_2', name: '1 آ 2 * ف 2 *', level: 'first', stream: 'أولى جذع مشترك آداب', hallId: 'hall_sci_2', studentCount: 18 },
      ];

      await api.post('/api/halls/bulk', { halls: mergedHalls });
      setHalls(sortHallsNaturally(mergedHalls));
      setCohorts(sampleCohorts);
      setConfigs(buildDefaultConfigs());
      setConfigsDirty(false);
      setSavedSuccess(false);
      setCurrentStep(2);
      toast.success('تم تحميل المثال التوضيحي — يمكنك معاينته في القاعات ثم الانتقال للحفظ', { id: 'photo-template', duration: 4000 });
    } catch {
      toast.error('حدث خطأ أثناء تحميل المثال التوضيحي', { id: 'photo-template' });
    }
  };

  // Compute expected hall assignedLevel from current cohorts
  const getComputedHallLevel = (hall: Hall): HallAssignedLevel => {
    const assigned = cohortsByHallId.get(String(hall.id || '')) || [];
    if (assigned.length === 0) {
      return excludeEmptyHalls ? 'excluded' : getHallAssignedLevel(hall);
    }
    const levels = new Set<LevelKey>(assigned.map((c: CohortDraft) => c.level));
    if (levels.size === 1) {
      return Array.from(levels)[0];
    }
    if (levels.size === 2 && levels.has('first') && levels.has('second')) {
      return 'first_second';
    }
    return 'all';
  };

  // Save & Sync to Backend (`exam_groups` + `halls.assignedLevel` + optional timing unification)
  const handleSaveAndSync = async () => {
    if (cohorts.length === 0) {
      toast.error('يرجى إدراج الأقسام والأفواج في الخطوة 1 أولاً');
      return;
    }

    const assignedCount = cohorts.filter(c => Boolean(c.hallId)).length;
    if (assignedCount === 0) {
      toast.error('يرجى ربط قسم أو فوج واحد على الأقل بإحدى القاعات في الخطوة 2');
      return;
    }

    setSaving(true);
    toast.loading('جاري حفظ توزيع الأقسام والقاعات ومزامنة التوقيت والحراسة...', { id: 'sync-cohorts' });

    try {
      const hallById = new Map<string, Hall>();
      halls.forEach(h => {
        if (h.id) hallById.set(String(h.id), h);
      });

      const examGroupsPayload: ExamGroup[] = cohorts.map(c => {
        const h = c.hallId ? hallById.get(c.hallId) : undefined;
        return {
          id: c.id,
          name: c.name.trim(),
          level: c.level,
          stream: c.stream.trim(),
          hallId: c.hallId || '',
          hallName: h ? h.name : '',
          studentCount: Number(c.studentCount) || 0,
        };
      });

      let hasMixed1And2 = false;
      const updatedHalls: Hall[] = halls.map(hall => {
        const computed = getComputedHallLevel(hall);
        if (computed === 'first_second') hasMixed1And2 = true;
        return {
          ...hall,
          assignedLevel: computed,
        };
      });

      await api.delete('/api/exam_groups/all');
      await api.post('/api/exam_groups/bulk', { groups: examGroupsPayload });
      if (updatedHalls.length > 0) {
        await api.post('/api/halls/bulk', { halls: updatedHalls });
        setHalls(sortHallsNaturally(updatedHalls));
      }

      let timingMsg = '';
      if (hasMixed1And2 && autoUnifyMergedTimings) {
        const uni = await unifySettingsAndExamsForLevels(['first', 'second'], 'first');
        if (uni.updated) {
          timingMsg = ' • تم توحيد توقيت الأولى والثانية تلقائياً';
        }
      }

      try {
        window.dispatchEvent(new CustomEvent(SETTINGS_CHANGE_EVENT, { detail: settings }));
      } catch {
        // ignore event error
      }

      setSavedSuccess(true);
      toast.success(
        `تم الحفظ والمزامنة بنجاح: ${assignedCount} فوج مربوط بـ ${assignedHallsCount} قاعة${mergedMixedHallsCount > 0 ? ` (${mergedMixedHallsCount} قاعة مدمجة 1ثا+2ثا)` : ''}${timingMsg}!`,
        { id: 'sync-cohorts', duration: 5000 }
      );
    } catch (e) {
      console.error(e);
      toast.error('حدث خطأ أثناء حفظ البيانات والمزامنة', { id: 'sync-cohorts' });
    } finally {
      setSaving(false);
    }
  };

  // Print Official Hall-Cohort Allocation Sheet (matching uploaded photo layout)
  const handlePrintOfficialSheet = () => {
    if (sortedHalls.length === 0) {
      toast.error('لا توجد قاعات للطباعة');
      return;
    }

    const rowsHtml = sortedHalls
      .map(hall => {
        const hid = String(hall.id || '');
        const assigned = cohortsByHallId.get(hid) || [];
        const hallTitle = formatHallDisplayName(hall.name).replace(/^قاعة\s+(\d+)$/, '$1');
        const cohortText = assigned.length > 0 ? assigned.map(c => c.name).join('  +  ') : '';
        const countsText = assigned.length > 0
          ? assigned.map(c => (Number(c.studentCount) > 0 ? String(c.studentCount) : '-')).join('+')
          : '';

        return `
          <tr>
            <td style="border:1.5px solid #000; padding:4px 8px; text-align:center; font-weight:800; font-size:11.5px; background:#f8fafc; width:18%; white-space:nowrap;">
              ${hallTitle}
            </td>
            <td style="border:1.5px solid #000; padding:4px 10px; text-align:center; font-weight:800; font-size:12px; width:64%;">
              ${cohortText || '<span style="color:#94a3b8;">&nbsp;</span>'}
            </td>
            <td style="border:1.5px solid #000; padding:4px 8px; text-align:center; font-weight:800; font-size:11.5px; font-family:monospace; width:18%;" dir="ltr">
              ${countsText || '&nbsp;'}
            </td>
          </tr>
        `;
      })
      .join('');

    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>توزيع التلاميذ على القاعات</title>
        <style>
          * { box-sizing: border-box; }
          body {
            font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif;
            margin: 0;
            padding: 14px 20px;
            color: #000;
            background: #fff;
            direction: rtl;
          }
          @page { size: A4 portrait; margin: 0.5cm; }
          table { width: 100%; border-collapse: collapse; }
        </style>
      </head>
      <body>
        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px; font-weight:800; font-size:12px;">
          <div>${settings.institutionName || 'المؤسسة التعليمية'}${settings.wilaya ? ` - ${settings.wilaya}` : ''}</div>
          <div>الموسم الدراسي : ${settings.schoolYear || '2026/2027'}</div>
        </div>
        <div style="text-align:center; margin-bottom:10px;">
          <h2 style="margin:0; font-size:20px; font-weight:900;">توزيع التلاميذ على القاعات</h2>
          <h3 style="margin:4px 0 0 0; font-size:15px; font-weight:800;">اختبارات ${settings.selectedTerm || 'الفصل الأول'}</h3>
        </div>
        <table>
          <thead>
            <tr style="background:#e2e8f0;">
              <th style="border:1.5px solid #000; padding:6px; font-size:13px; font-weight:900;">القاعة</th>
              <th style="border:1.5px solid #000; padding:6px; font-size:13px; font-weight:900;">الفوج التربوي</th>
              <th style="border:1.5px solid #000; padding:6px; font-size:13px; font-weight:900;">التعداد</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
        <div style="margin-top:14px; text-align:center; font-size:16px; font-weight:900;">
          أمانة الإمتحان : ${secretariatLocation || 'المكتبة'}
        </div>
      </body>
      </html>
    `;

    printHtmlDirectly(html);
  };

  const handleExportExcel = () => {
    if (sortedHalls.length === 0 && cohorts.length === 0) {
      toast.error('لا توجد بيانات للتصدير');
      return;
    }

    const rows = sortedHalls.map(hall => {
      const assigned = cohortsByHallId.get(String(hall.id || '')) || [];
      const lvl = getComputedHallLevel(hall);
      return {
        'القاعة': hall.name,
        'المستوى المحتسب': getHallLevelShortTag(lvl),
        'الفوج التربوي': assigned.length > 0 ? assigned.map(c => c.name).join(' + ') : 'شاغرة / مستبعدة',
        'التعداد': assigned.length > 0 ? assigned.map(c => c.studentCount || 0).join('+') : '0',
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'توزيع_الأقسام_والقاعات');
    XLSX.writeFile(wb, `توزيع_الأقسام_والقاعات_${settings.schoolYear || '2026'}.xlsx`);
    toast.success('تم تصدير جدول توزيع القاعات والأفواج بصيغة Excel');
  };

  const filteredConfigs = useMemo(
    () => configs.filter(c => configLevelTab === 'all' || c.level === configLevelTab),
    [configs, configLevelTab]
  );

  const filteredHallsForStep2 = useMemo(() => {
    return sortedHalls.filter(h => {
      const hid = String(h.id || '');
      const assigned = cohortsByHallId.get(hid) || [];
      if (hallStatusFilter === 'assigned') return assigned.length > 0;
      if (hallStatusFilter === 'empty') return assigned.length === 0;
      return true;
    });
  }, [sortedHalls, cohortsByHallId, hallStatusFilter]);

  if (loading) {
    return (
      <div className="bg-[#121E36] border border-slate-800 rounded-3xl p-10 text-center text-slate-300 text-sm font-bold">
        جاري تحميل إعدادات الأقسام والأفواج والقاعات...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Sequential Stepper */}
      <div className="bg-[#121E36] border border-slate-800 rounded-3xl p-5 lg:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#0099FF] text-white flex items-center justify-center shrink-0">
              <Layers size={22} />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg lg:text-xl font-black text-white">الأقسام والتفويج وتخصيص القاعات (خطوة بخطوة)</h2>
              <p className="text-xs text-slate-400 mt-1">
                أدرج الأقسام ونظام التفويج أولاً، ثم خصّص لكل قاعة قسماً أو فوجاً واحداً أو فوجين معاً، وأخيراً احفظ لمزامنة القاعات وجدول الحراسة.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLoadExampleFromPhoto}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#182643] hover:bg-[#1f3054] text-teal-300 border border-teal-500/30 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sparkles size={14} />
              <span>تحميل المثال التوضيحي</span>
            </button>
          </div>
        </div>

        {/* 3-Step Sequential Progress Bar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {([
            {
              step: 1 as WizardStep,
              title: '1. إدراج الأقسام والتفويج',
              subtitle: `${totalConfiguredSections} قسم • ${cohorts.length > 0 ? cohorts.length : totalEstimatedCohortsFromConfig} فوج`,
            },
            {
              step: 2 as WizardStep,
              title: '2. تخصيص القاعات والأفواج',
              subtitle: `${assignedHallsCount} / ${sortedHalls.length} قاعة مخصصة`,
            },
            {
              step: 3 as WizardStep,
              title: '3. المراجعة والحفظ والمزامنة',
              subtitle: mergedMixedHallsCount > 0 ? `${mergedMixedHallsCount} قاعة مدمجة (1+2ثا)` : 'ربط مع القاعات والحراسة',
            },
          ]).map(item => {
            const isActive = currentStep === item.step;
            const unlocked = isInnerStepUnlocked(item.step);
            const isCompleted =
              (item.step === 1 && isStep1Complete && !isActive) ||
              (item.step === 2 && isStep2Complete && !isActive) ||
              (item.step === 3 && savedSuccess && !isActive);

            return (
              <button
                key={item.step}
                type="button"
                onClick={() => handleSelectWizardStep(item.step)}
                className={`text-right p-3.5 rounded-2xl border transition-colors flex items-center justify-between gap-3 ${
                  isActive
                    ? 'bg-[#0099FF]/15 border-[#0099FF] text-white cursor-pointer'
                    : !unlocked
                    ? 'bg-[#091021]/60 border-slate-800/70 text-slate-500 opacity-70 cursor-not-allowed'
                    : isCompleted
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/15 cursor-pointer'
                    : 'bg-[#091021] border-slate-800 text-slate-300 hover:text-white cursor-pointer'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-black truncate">{item.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums truncate">{item.subtitle}</div>
                </div>
                <div className="shrink-0">
                  {!unlocked ? (
                    <div className="w-7 h-7 rounded-xl bg-[#121E36] text-slate-500 flex items-center justify-center">
                      <Lock size={14} />
                    </div>
                  ) : isCompleted ? (
                    <div className="w-7 h-7 rounded-xl bg-emerald-600/20 text-emerald-400 flex items-center justify-center">
                      <CheckCircle2 size={16} />
                    </div>
                  ) : (
                    <div
                      className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-black tabular-nums ${
                        isActive ? 'bg-[#0099FF] text-white' : 'bg-[#121E36] text-slate-300'
                      }`}
                    >
                      {item.step}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ================= STEP 1: إدراج الأقسام والتفويج ================= */}
      {currentStep === 1 && (
        <div className="bg-[#121E36] border border-slate-800 rounded-3xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-800">
            <div>
              <h3 className="text-base font-black text-white">الخطوة 1: إدراج الأقسام واختيار نظام التفويج</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                حدد عدد الأقسام لكل مستوى وشعبة، واختر «تفويج (ف 1 + ف 2)» عندما ينقسم القسم لقاعتين أو لدمجه مع مستوى آخر، أو «بدون تفويج» ليبقى قسماً واحداً.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleImportStreamsFromSchedule}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#091021] hover:bg-[#182643] text-cyan-300 border border-slate-700 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Calendar size={14} />
                <span>استيراد الشعب من جدول الاختبارات</span>
              </button>

              <div className="flex items-center gap-1 bg-[#091021] p-1 rounded-xl border border-slate-800">
                {([
                  { id: 'all', label: 'الكل' },
                  { id: 'first', label: '1ثا' },
                  { id: 'second', label: '2ثا' },
                  { id: 'third', label: '3ثا' },
                ] as const).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setConfigLevelTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      configLevelTab === tab.id ? 'bg-[#0099FF] text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Add Custom Stream Inline */}
          <div className="flex flex-wrap items-center gap-2 bg-[#091021]/70 p-3 rounded-2xl border border-slate-800">
            <select
              value={newStreamLevel}
              onChange={e => setNewStreamLevel(e.target.value as LevelKey)}
              className="bg-[#182643] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white outline-none"
            >
              <option value="first">السنة الأولى (1ثا)</option>
              <option value="second">السنة الثانية (2ثا)</option>
              <option value="third">السنة الثالثة (3ثا)</option>
            </select>

            <input
              type="text"
              list="standard-streams-datalist"
              value={newStreamName}
              onChange={e => setNewStreamName(e.target.value)}
              placeholder="إضافة شعبة جديدة (مثال: ثانية فنون، ثانية لغات أجنبية)..."
              className="flex-1 min-w-[220px] bg-[#182643] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white outline-none focus:border-cyan-400"
            />
            <datalist id="standard-streams-datalist">
              {STANDARD_STREAM_CHOICES.map(item => (
                <option key={`${item.level}-${item.stream}`} value={item.stream} />
              ))}
            </datalist>

            <button
              type="button"
              onClick={handleAddStreamConfig}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#182643] hover:bg-[#1f3054] text-cyan-300 border border-slate-700 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Plus size={14} />
              <span>إضافة شعبة</span>
            </button>
          </div>

          {/* Stream Configuration Table */}
          <div className="overflow-x-auto border border-slate-800 rounded-2xl">
            <table className="w-full text-right text-xs border-collapse">
              <thead>
                <tr className="bg-[#091021] text-slate-300 border-b border-slate-800">
                  <th className="p-3 font-black w-20">المستوى</th>
                  <th className="p-3 font-black">الشعبة</th>
                  <th className="p-3 font-black w-32">الاختصار بالجدول</th>
                  <th className="p-3 font-black w-28 text-center">عدد الأقسام</th>
                  <th className="p-3 font-black w-64 text-center">خاصية التفويج</th>
                  <th className="p-3 font-black w-28 text-center">تعداد افتراضي</th>
                  <th className="p-3 font-black w-24 text-center">الأفواج الناتجة</th>
                  <th className="p-3 font-black w-14 text-center">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredConfigs.map(cfg => {
                  const resultingGroups = cfg.classCount * (cfg.splitMode === 'two_groups' ? 2 : 1);
                  return (
                    <tr key={cfg.id} className="hover:bg-[#182643]/40">
                      <td className="p-2.5">
                        <span className={`text-xs font-bold ${LEVEL_META[cfg.level].textColor}`}>
                          {LEVEL_META[cfg.level].short}
                        </span>
                      </td>
                      <td className="p-2.5 font-bold text-white">{cfg.stream}</td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={cfg.shortPrefix}
                          onChange={e => handleUpdateConfig(cfg.id, { shortPrefix: e.target.value })}
                          className="w-full bg-[#091021] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold text-cyan-300 outline-none focus:border-cyan-400"
                        />
                      </td>
                      <td className="p-2.5 text-center">
                        <input
                          type="number"
                          min={0}
                          max={30}
                          value={cfg.classCount}
                          onChange={e => handleUpdateConfig(cfg.id, { classCount: Math.max(0, Number(e.target.value) || 0) })}
                          className="w-20 bg-[#091021] border border-slate-700 rounded-lg px-2 py-1.5 text-center font-mono tabular-nums font-black text-white outline-none focus:border-cyan-400"
                        />
                      </td>
                      <td className="p-2.5">
                        <div className="flex items-center justify-center gap-1 bg-[#091021] p-1 rounded-xl border border-slate-800">
                          <button
                            type="button"
                            onClick={() => handleUpdateConfig(cfg.id, { splitMode: 'two_groups' })}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                              cfg.splitMode === 'two_groups' ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            فوجين (ف1 + ف2)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateConfig(cfg.id, { splitMode: 'whole_class' })}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                              cfg.splitMode === 'whole_class' ? 'bg-[#0099FF] text-white' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            بدون تفويج
                          </button>
                        </div>
                      </td>
                      <td className="p-2.5 text-center">
                        <input
                          type="number"
                          min={0}
                          max={80}
                          value={cfg.defaultCount}
                          onChange={e => handleUpdateConfig(cfg.id, { defaultCount: Math.max(0, Number(e.target.value) || 0) })}
                          className="w-20 bg-[#091021] border border-slate-700 rounded-lg px-2 py-1.5 text-center font-mono tabular-nums font-bold text-slate-200 outline-none focus:border-cyan-400"
                        />
                      </td>
                      <td className="p-2.5 text-center font-mono tabular-nums font-black text-cyan-300">
                        {resultingGroups}
                      </td>
                      <td className="p-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteConfig(cfg.id)}
                          className="p-1.5 text-slate-500 hover:text-rose-400 rounded-lg cursor-pointer"
                          title="حذف الشعبة"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Step 1 Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <div className="text-xs text-slate-300 font-bold">
              إجمالي الأقسام: <span className="text-white font-mono tabular-nums">{totalConfiguredSections}</span> • الأفواج المتوقعة: <span className="text-cyan-300 font-mono tabular-nums">{totalEstimatedCohortsFromConfig}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {cohorts.length > 0 && !configsDirty && (
                <button
                  type="button"
                  onClick={() => {
                    const res = generateCohortsFromConfig();
                    if (res) toast.success(`تمت إعادة توليد ${res.length} فوج/قسم`);
                  }}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#091021] hover:bg-[#182643] text-slate-300 border border-slate-700 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Split size={14} />
                  <span>إعادة التوليد من الجدول</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleProceedFromStep1}
                className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-black transition-colors whitespace-nowrap ${
                  totalConfiguredSections > 0
                    ? 'bg-[#0099FF] hover:bg-sky-500 text-white cursor-pointer'
                    : 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
                }`}
              >
                {totalConfiguredSections === 0 && <Lock size={14} />}
                <span>{cohorts.length === 0 || configsDirty ? 'توليد الأقسام والانتقال لتخصيص القاعات' : 'التالي: تخصيص القاعات والأفواج'}</span>
                <ArrowLeft size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= STEP 2: تخصيص القاعات (انطلاقاً من القاعات) ================= */}
      {currentStep === 2 && (
        <div className="space-y-4">
          {/* Unassigned Cohorts Pool Strip */}
          <div className="bg-[#121E36] border border-slate-800 rounded-3xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users size={16} className="text-cyan-400" />
                <h4 className="text-sm font-black text-white">
                  الأفواج والأقسام المتبقية بدون قاعة ({unassignedCohorts.length} من {cohorts.length})
                </h4>
              </div>

              <div className="flex items-center gap-1 bg-[#091021] p-1 rounded-xl border border-slate-800">
                {([
                  { id: 'all', label: `الكل (${unassignedCohorts.length})` },
                  { id: 'first', label: `1ثا (${unassignedCohorts.filter(c => c.level === 'first').length})` },
                  { id: 'second', label: `2ثا (${unassignedCohorts.filter(c => c.level === 'second').length})` },
                  { id: 'third', label: `3ثا (${unassignedCohorts.filter(c => c.level === 'third').length})` },
                ] as const).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setUnassignedLevelFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      unassignedLevelFilter === tab.id ? 'bg-[#0099FF] text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredUnassignedCohorts.length === 0 ? (
              <div className="text-xs font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3.5 py-2">
                {unassignedCohorts.length === 0
                  ? 'تم توزيع جميع الأفواج والأقسام على القاعات بنجاح.'
                  : 'لا توجد أفواج متبقية غير موزعة في هذا المستوى.'}
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto custom-scrollbar">
                {filteredUnassignedCohorts.map(c => (
                  <span
                    key={c.id}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold bg-[#091021] ${
                      c.level === 'first'
                        ? 'border-emerald-500/30 text-emerald-300'
                        : c.level === 'second'
                        ? 'border-sky-500/30 text-sky-300'
                        : 'border-purple-500/30 text-purple-300'
                    }`}
                  >
                    {c.name}
                  </span>
                ))}
              </div>
            )}

            {/* Quick Add Custom Cohort/Specialty (e.g., 2 ت ر / مدنية, 2 لغات إيطالية) */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
              <span className="text-[11px] font-bold text-slate-400">إضافة فوج خاص (اختياري):</span>
              <select
                value={newCohortLevel}
                onChange={e => setNewCohortLevel(e.target.value as LevelKey)}
                className="bg-[#091021] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white outline-none"
              >
                <option value="first">1ثا</option>
                <option value="second">2ثا</option>
                <option value="third">3ثا</option>
              </select>
              <input
                type="text"
                value={newCohortName}
                onChange={e => setNewCohortName(e.target.value)}
                placeholder="اسم الفوج (مثال: 2 ت ر / هـ مدنية أو 1 ع 4/5 * ف 2 *)"
                className="flex-1 min-w-[200px] bg-[#091021] border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-white outline-none focus:border-cyan-400"
              />
              <input
                type="text"
                list="standard-streams-step2"
                value={newCohortStream}
                onChange={e => setNewCohortStream(e.target.value)}
                placeholder="الشعبة المرتبطة بالاختبار..."
                className="w-52 bg-[#091021] border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-200 outline-none focus:border-cyan-400"
              />
              <datalist id="standard-streams-step2">
                {STANDARD_STREAM_CHOICES.map(item => (
                  <option key={`${item.level}-${item.stream}`} value={item.stream} />
                ))}
              </datalist>
              <button
                type="button"
                onClick={handleAddExtraCohortInStep2}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#182643] hover:bg-[#1f3054] text-cyan-300 border border-slate-700 text-xs font-bold cursor-pointer"
              >
                <Plus size={13} />
                <span>إضافة فوج</span>
              </button>
            </div>
          </div>

          {/* Main Hall-by-Hall Assignment Table */}
          <div className="bg-[#121E36] border border-slate-800 rounded-3xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-base font-black text-white">الخطوة 2: اختيار القسم أو الفوج (أو فوجين عند الدمج) لكل قاعة</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  تظهر هنا القاعات المدرجة من «إعداد قاعات الامتحان». اختر في العمود الأول الفوج الأساسي للقاعة، واستخدم العمود الثاني فقط عند دمج فوجين في نفس القاعة.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 bg-[#091021] p-1 rounded-xl border border-slate-800">
                  {([
                    { id: 'all', label: `كل القاعات (${sortedHalls.length})` },
                    { id: 'assigned', label: `مخصصة (${assignedHallsCount})` },
                    { id: 'empty', label: `شاغرة (${sortedHalls.length - assignedHallsCount})` },
                  ] as const).map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHallStatusFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        hallStatusFilter === tab.id ? 'bg-[#0099FF] text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={refreshHallsFromServer}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#091021] hover:bg-[#182643] text-slate-300 border border-slate-700 text-xs font-bold cursor-pointer"
                  title="تحديث القاعات من خانة إعداد القاعات"
                >
                  <RefreshCw size={13} />
                  <span>تحديث القاعات</span>
                </button>
              </div>
            </div>

            {/* Inline Quick Hall Add Bar */}
            <div className="flex flex-wrap items-center gap-2 bg-[#091021]/70 p-3 rounded-2xl border border-slate-800">
              <DoorOpen size={16} className="text-cyan-400 shrink-0" />
              <input
                type="text"
                value={newHallName}
                onChange={e => setNewHallName(e.target.value)}
                placeholder="إضافة قاعة أو مخبر إضافي مباشرة..."
                className="flex-1 min-w-[200px] bg-[#182643] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                onClick={handleAddSingleHall}
                className="px-3.5 py-2 rounded-xl bg-[#182643] hover:bg-[#1f3054] text-cyan-300 border border-slate-700 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                + إضافة قاعة
              </button>
              {sortedHalls.length === 0 && (
                <button
                  type="button"
                  onClick={handleCreateStandardHalls}
                  className="px-3.5 py-2 rounded-xl bg-[#0099FF] hover:bg-sky-500 text-white text-xs font-black cursor-pointer whitespace-nowrap"
                >
                  تهيئة القاعات (01 - 26 + المخابر)
                </button>
              )}
            </div>

            {sortedHalls.length === 0 ? (
              <div className="p-10 text-center bg-[#091021]/60 rounded-2xl border border-slate-800 space-y-3">
                <DoorOpen size={32} className="mx-auto text-slate-500" />
                <p className="text-sm font-bold text-slate-300">
                  لا توجد قاعات مدرجة بعد. أضف القاعات من خانة «إعداد قاعات الامتحان» أو اضغط الزر أعلاه.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-800 rounded-2xl max-h-[600px] overflow-y-auto custom-scrollbar">
                <table className="w-full text-right text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-[#091021] text-slate-300 border-b border-slate-800">
                    <tr>
                      <th className="p-3 font-black w-44">القاعة المدرجة</th>
                      <th className="p-3 font-black w-28 text-center">المستوى</th>
                      <th className="p-3 font-black min-w-[240px]">الفوج / القسم الأساسي (1)</th>
                      <th className="p-3 font-black min-w-[240px]">دمج فوج ثانٍ (2) — اختياري</th>
                      <th className="p-3 font-black w-36 text-center">التعداد</th>
                      <th className="p-3 font-black w-14 text-center">تفريغ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {filteredHallsForStep2.map(hall => {
                      const hid = String(hall.id || '');
                      const assigned = cohortsByHallId.get(hid) || [];
                      const slot0 = assigned[0];
                      const slot1 = assigned[1];
                      const extraCohorts = assigned.slice(2);
                      const showSecondPicker = Boolean(slot1) || Boolean(expandedMergeHalls[hid]);
                      const computedLvl = getComputedHallLevel(hall);

                      const lvlBadgeColor =
                        computedLvl === 'first_second'
                          ? 'text-teal-300'
                          : computedLvl === 'first'
                          ? 'text-emerald-300'
                          : computedLvl === 'second'
                          ? 'text-sky-300'
                          : computedLvl === 'third'
                          ? 'text-purple-300'
                          : 'text-slate-500';

                      const renderCohortOptions = (currentSelectedId: string) => (
                        <>
                          <option value="">-- شاغرة (بدون قسم) --</option>
                          {(['first', 'second', 'third'] as const).map(lvlKey => {
                            const list = cohortsByLevel[lvlKey];
                            if (list.length === 0) return null;
                            return (
                              <optgroup key={lvlKey} label={LEVEL_META[lvlKey].label}>
                                {list.map(c => {
                                  const otherHall =
                                    c.hallId && c.hallId !== hid
                                      ? halls.find(h => String(h.id) === String(c.hallId))
                                      : null;
                                  const suffix = otherHall
                                    ? ` ⟵ (مربوطة بـ ${formatHallDisplayName(otherHall.name)})`
                                    : c.hallId === hid && c.id !== currentSelectedId
                                    ? ' (في نفس القاعة)'
                                    : '';
                                  return (
                                    <option key={c.id} value={c.id}>
                                      {c.name}{suffix}
                                    </option>
                                  );
                                })}
                              </optgroup>
                            );
                          })}
                        </>
                      );

                      return (
                        <tr
                          key={hid}
                          className={assigned.length === 0 ? 'bg-slate-950/25 hover:bg-[#182643]/25' : 'hover:bg-[#182643]/40'}
                        >
                          <td className="p-2.5 font-black text-white">
                            <div>{formatHallDisplayName(hall.name)}</div>
                            <div className="text-[10px] text-slate-400 font-medium">
                              السعة: {hall.capacity || 30}
                            </div>
                          </td>

                          <td className={`p-2.5 text-center font-black ${lvlBadgeColor}`}>
                            {assigned.length === 0 ? 'شاغرة' : getHallLevelShortTag(computedLvl)}
                          </td>

                          {/* Primary Cohort Picker */}
                          <td className="p-2.5">
                            <select
                              value={slot0?.id || ''}
                              onChange={e => handleAssignHallSlot(hid, 0, e.target.value)}
                              className={`w-full border rounded-xl px-2.5 py-2 text-xs font-bold outline-none ${
                                slot0
                                  ? 'bg-[#091021] border-cyan-500/40 text-white'
                                  : 'bg-[#091021] border-slate-700 text-slate-400'
                              }`}
                            >
                              {renderCohortOptions(slot0?.id || '')}
                            </select>
                          </td>

                          {/* Optional Merge Second Cohort Picker */}
                          <td className="p-2.5">
                            {!slot0 ? (
                              <span className="text-[11px] text-slate-600">اختر الفوج الأساسي أولاً</span>
                            ) : showSecondPicker ? (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <select
                                    value={slot1?.id || ''}
                                    onChange={e => handleAssignHallSlot(hid, 1, e.target.value)}
                                    className={`w-full border rounded-xl px-2.5 py-2 text-xs font-bold outline-none ${
                                      slot1
                                        ? 'bg-[#091021] border-teal-500/50 text-teal-200'
                                        : 'bg-[#091021] border-slate-700 text-slate-400'
                                    }`}
                                  >
                                    {renderCohortOptions(slot1?.id || '')}
                                  </select>
                                  {!slot1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedMergeHalls(prev => ({ ...prev, [hid]: false }))
                                      }
                                      className="p-1.5 text-slate-400 hover:text-slate-200 rounded-lg cursor-pointer"
                                      title="إلغاء الدمج"
                                    >
                                      ✕
                                    </button>
                                  )}
                                </div>
                                {extraCohorts.length > 0 && (
                                  <div className="text-[10px] text-teal-300 font-bold">
                                    + {extraCohorts.map(ec => ec.name).join(' + ')}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedMergeHalls(prev => ({ ...prev, [hid]: true }))
                                }
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#091021] hover:bg-[#182643] text-teal-300 border border-teal-500/30 text-[11px] font-bold cursor-pointer"
                              >
                                <Plus size={13} />
                                <span>دمج فوج ثانٍ في هذه القاعة</span>
                              </button>
                            )}
                          </td>

                          {/* Editable student counts for assigned cohorts */}
                          <td className="p-2.5">
                            {assigned.length === 0 ? (
                              <div className="text-center text-slate-600">-</div>
                            ) : (
                              <div className="flex items-center justify-center gap-1" dir="ltr">
                                {assigned.map((c, cIdx) => (
                                  <React.Fragment key={c.id}>
                                    {cIdx > 0 && <span className="text-teal-400 font-black">+</span>}
                                    <input
                                      type="number"
                                      min={0}
                                      max={90}
                                      value={c.studentCount}
                                      onChange={e =>
                                        setCohorts(prev =>
                                          prev.map(item =>
                                            item.id === c.id
                                              ? { ...item, studentCount: Math.max(0, Number(e.target.value) || 0) }
                                              : item
                                          )
                                        )
                                      }
                                      className="w-12 bg-[#091021] border border-slate-700 rounded-lg px-1 py-1 text-center font-mono tabular-nums font-bold text-slate-200 outline-none focus:border-cyan-400"
                                      title={`تعداد ${c.name}`}
                                    />
                                  </React.Fragment>
                                ))}
                              </div>
                            )}
                          </td>

                          <td className="p-2.5 text-center">
                            {assigned.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSavedSuccess(false);
                                  setCohorts(prev =>
                                    prev.map(c => (c.hallId === hid ? { ...c, hallId: '' } : c))
                                  );
                                }}
                                className="p-1.5 text-slate-500 hover:text-amber-300 rounded-lg cursor-pointer"
                                title="تفريغ القاعة"
                              >
                                <Unlink size={14} />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Step 2 Navigation Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#091021] hover:bg-[#182643] text-slate-200 border border-slate-700 text-xs font-bold cursor-pointer"
              >
                <ArrowRight size={15} />
                <span>السابق: تعديل الأقسام والتفويج</span>
              </button>

              <button
                type="button"
                onClick={handleProceedFromStep2}
                className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-black transition-colors ${
                  isStep2Complete
                    ? 'bg-[#0099FF] hover:bg-sky-500 text-white cursor-pointer'
                    : 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
                }`}
              >
                {!isStep2Complete && <Lock size={14} />}
                <span>التالي: المراجعة والحفظ النهائي</span>
                <ArrowLeft size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= STEP 3: المراجعة والحفظ والربط مع القاعات والتوزيع ================= */}
      {currentStep === 3 && (
        <div className="space-y-4">
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[#121E36] border border-slate-800 rounded-2xl p-4">
              <div className="text-xs text-slate-400 font-bold">القاعات المخصصة</div>
              <div className="text-2xl font-black text-white mt-1 tabular-nums">
                {assignedHallsCount} <span className="text-xs font-bold text-slate-400">/ {sortedHalls.length}</span>
              </div>
            </div>
            <div className="bg-[#121E36] border border-slate-800 rounded-2xl p-4">
              <div className="text-xs text-slate-400 font-bold">القاعات المدمجة (1ثا + 2ثا)</div>
              <div className="text-2xl font-black text-teal-300 mt-1 tabular-nums">{mergedMixedHallsCount}</div>
            </div>
            <div className="bg-[#121E36] border border-slate-800 rounded-2xl p-4">
              <div className="text-xs text-slate-400 font-bold">الأفواج المربوطة</div>
              <div className="text-2xl font-black text-cyan-300 mt-1 tabular-nums">
                {cohorts.length - unassignedCohorts.length} <span className="text-xs font-bold text-slate-400">/ {cohorts.length}</span>
              </div>
            </div>
            <div className="bg-[#121E36] border border-slate-800 rounded-2xl p-4">
              <div className="text-xs text-slate-400 font-bold">إجمالي التعداد</div>
              <div className="text-2xl font-black text-emerald-300 mt-1 tabular-nums">{totalEstimatedStudents}</div>
            </div>
          </div>

          {unassignedCohorts.length > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-amber-200 font-bold">
                <AlertTriangle size={16} className="text-amber-400 shrink-0" />
                <span>
                  يوجد {unassignedCohorts.length} فوج/قسم لم يُربط بقاعة بعد ({unassignedCohorts.slice(0, 4).map(c => c.name).join('، ')}{unassignedCohorts.length > 4 ? '...' : ''}).
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className="px-3.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 text-xs font-black cursor-pointer shrink-0"
              >
                تخصيصها الآن
              </button>
            </div>
          )}

          {/* Final Official Review Table */}
          <div className="bg-[#121E36] border border-slate-800 rounded-3xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-base font-black text-white">الخطوة 3: معاينة توزيع التلاميذ على القاعات والحفظ</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  عند الضغط على «حفظ والربط»، يتم تحديث مستويات القاعات في «إعداد قاعات الامتحان» وتفعيل المواد المتزامنة في «جدول الحراسة».
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintOfficialSheet}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#182643] hover:bg-[#1f3054] text-slate-200 border border-slate-700 text-xs font-bold cursor-pointer"
                >
                  <Printer size={14} />
                  <span>طباعة توزيع القاعات (A4)</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#182643] hover:bg-[#1f3054] text-emerald-300 border border-slate-700 text-xs font-bold cursor-pointer"
                >
                  <Download size={14} />
                  <span>تصدير Excel</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-800 rounded-2xl max-h-[460px] overflow-y-auto custom-scrollbar">
              <table className="w-full text-right text-xs border-collapse">
                <thead className="sticky top-0 z-10 bg-[#091021] text-slate-300 border-b border-slate-800">
                  <tr>
                    <th className="p-3 font-black w-44">القاعة</th>
                    <th className="p-3 font-black">الفوج التربوي / الأقسام</th>
                    <th className="p-3 font-black w-28 text-center">التعداد</th>
                    <th className="p-3 font-black w-36 text-center">المستوى في القاعات والحراسة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {sortedHalls.map(hall => {
                    const hid = String(hall.id || '');
                    const assigned = cohortsByHallId.get(hid) || [];
                    const lvl = getComputedHallLevel(hall);
                    const counts = assigned.map(c => c.studentCount || 0).join('+');
                    const lvlColor =
                      lvl === 'first_second'
                        ? 'text-teal-300'
                        : lvl === 'first'
                        ? 'text-emerald-300'
                        : lvl === 'second'
                        ? 'text-sky-300'
                        : lvl === 'third'
                        ? 'text-purple-300'
                        : 'text-rose-400';

                    return (
                      <tr key={hid} className={assigned.length === 0 ? 'bg-slate-950/30 text-slate-500' : 'hover:bg-[#182643]/40'}>
                        <td className="p-3 font-black text-white">{formatHallDisplayName(hall.name)}</td>
                        <td className="p-3 font-bold">
                          {assigned.length > 0 ? (
                            <span className="text-cyan-200">{assigned.map(c => c.name).join('  +  ')}</span>
                          ) : (
                            <span className="text-slate-600">شاغرة</span>
                          )}
                        </td>
                        <td className="p-3 text-center font-mono tabular-nums font-bold text-slate-200" dir="ltr">
                          {assigned.length > 0 ? counts : '-'}
                        </td>
                        <td className={`p-3 text-center font-bold ${lvlColor}`}>
                          {assigned.length === 0 ? (excludeEmptyHalls ? 'مستبعدة' : 'شاغرة') : getHallLevelShortTag(lvl)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Sync Options */}
            <div className="bg-[#091021] border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={excludeEmptyHalls}
                    onChange={e => setExcludeEmptyHalls(e.target.checked)}
                    className="w-4 h-4 accent-[#0099FF] rounded cursor-pointer"
                  />
                  <span className="font-bold">استبعاد القاعات الفارغة تلقائياً من الحراسة</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoUnifyMergedTimings}
                    onChange={e => setAutoUnifyMergedTimings(e.target.checked)}
                    className="w-4 h-4 accent-teal-500 rounded cursor-pointer"
                  />
                  <span className="font-bold">توحيد توقيت (1ثا و 2ثا) عند دمج القاعات</span>
                </label>

                <div className="flex items-center gap-2">
                  <span className="text-slate-400 font-bold">أمانة الامتحان:</span>
                  <input
                    type="text"
                    value={secretariatLocation}
                    onChange={e => setSecretariatLocation(e.target.value)}
                    className="w-28 bg-[#121E36] border border-slate-700 rounded-lg px-2.5 py-1 text-xs font-bold text-white outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentStep(2)}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#121E36] hover:bg-[#182643] text-slate-200 border border-slate-700 text-xs font-bold cursor-pointer"
                >
                  <ArrowRight size={14} />
                  <span>تعديل القاعات</span>
                </button>

                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveAndSync}
                  className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition-colors cursor-pointer disabled:opacity-60"
                >
                  {saving ? <RefreshCw size={15} className="animate-spin" /> : <Save size={15} />}
                  <span>حفظ والربط مع خانة القاعات والتوزيع</span>
                  <CheckCircle2 size={15} />
                </button>
              </div>
            </div>

            {savedSuccess && (
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-black text-emerald-300">
                  <CheckCircle2 size={16} />
                  <span>تم حفظ التوزيع وربطه تلقائياً بخانة «إعداد قاعات الامتحان» وخانة «ضبط جداول الحراسة».</span>
                </div>
                {onGoToProctoring && (
                  <button
                    type="button"
                    onClick={onGoToProctoring}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0099FF] hover:bg-sky-500 text-white text-xs font-black cursor-pointer shrink-0"
                  >
                    <span>الانتقال لتوليد جدول الحراسة</span>
                    <ArrowLeft size={14} />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
