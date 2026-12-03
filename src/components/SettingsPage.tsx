import React, { useState, useEffect, useRef } from 'react';
import { api } from '../lib/api';
import { LevelKey, SystemSettings } from '../types';
import {
  createDefaultLevelTimings,
  syncExamsAndScheduleWithSettings,
} from '../lib/timings';
import {
  Save, Building2, Calendar, Shield, Database, AlertCircle, UserCheck,
  Clock, Layers, Sparkles, RefreshCw, CheckCircle2, ArrowLeft, ArrowRight, Lock
} from 'lucide-react';
import { toast } from 'react-hot-toast';

type InfoWizardStep = 1 | 2 | 3 | 4;

interface SettingsPageProps {
  onComplete?: () => void;
  externalRole?: 'manager' | 'principal' | 'advisor';
}

export default function SettingsPage({ onComplete, externalRole }: SettingsPageProps) {
  const [settings, setSettings] = useState<SystemSettings>({
    institutionName: 'ثانوية محمد بلخير',
    wilaya: 'البيض',
    schoolYear: '2025-2026',
    selectedTerm: 'الفصل الثالث',
    proctorRatio: 2,
    morningTime: '08:00 - 12:00',
    afternoonTime: '13:00 - 17:00',
    morningSlot1: '08:00 - 12:00',
    morningSlot2: '',
    includeAfternoon: true,
    afternoonSlot: '13:00 - 17:00',
    separateLevelTimings: false,
    levelTimings: createDefaultLevelTimings(),
    examStartDate: new Date().toISOString().split('T')[0],
    selectedLevels: ['1ثا', '2ثا', '3ثا'],
    infoStepCompleted: false,
  });

  const [activeRole, setActiveRole] = useState<'manager' | 'principal' | 'advisor'>(externalRole || 'principal');
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [syncingTimings, setSyncingTimings] = useState(false);
  const [savingFinal, setSavingFinal] = useState(false);
  const [baladiya, setBaladiya] = useState('البيض');

  const [innerStep, setInnerStep] = useState<InfoWizardStep>(1);
  const [maxUnlockedStep, setMaxUnlockedStep] = useState<InfoWizardStep>(1);

  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSyncRef = useRef(false);
  const latestStateRef = useRef<{ settings: SystemSettings; baladiya: string; activeRole: 'manager' | 'principal' | 'advisor' }>({
    settings,
    baladiya,
    activeRole,
  });

  useEffect(() => {
    latestStateRef.current = { settings, baladiya, activeRole };
  }, [settings, baladiya, activeRole]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
      }
      if (pendingSyncRef.current) {
        const snap = latestStateRef.current;
        api.post('/api/settings', { ...snap.settings, baladiya: snap.baladiya, activeRole: snap.activeRole }).catch(() => {});
        syncExamsAndScheduleWithSettings(snap.settings).catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    api.get('/api/settings').then((data) => {
      if (data && Object.keys(data).length > 0) {
        const loaded = data as SystemSettings & { baladiya?: string; activeRole?: 'manager' | 'principal' | 'advisor' };
        const defaults = createDefaultLevelTimings();
        const mergedLevelTimings = {
          first: { ...defaults.first, ...(loaded.levelTimings?.first || {}) },
          second: { ...defaults.second, ...(loaded.levelTimings?.second || {}) },
          third: { ...defaults.third, ...(loaded.levelTimings?.third || {}) },
        };
        setSettings((prev) => ({
          ...prev,
          ...loaded,
          levelTimings: mergedLevelTimings,
          selectedLevels: loaded.selectedLevels || ['1ثا', '2ثا', '3ثا'],
          examStartDate: loaded.examStartDate || new Date().toISOString().split('T')[0],
          infoStepCompleted: Boolean(loaded.infoStepCompleted),
        }));
        if (loaded.baladiya) {
          setBaladiya(loaded.baladiya === 'مصطفى بن ابراهيم' ? 'البيض' : loaded.baladiya);
        }
        if (externalRole) {
          setActiveRole(externalRole);
        } else if (loaded.activeRole) {
          setActiveRole(loaded.activeRole);
        }
        if (loaded.infoStepCompleted) {
          setMaxUnlockedStep(4);
        }
      }
      setLoading(false);
    }).catch((err) => {
      console.error(err);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    if (externalRole) {
      setActiveRole(externalRole);
    }
  }, [externalRole]);

  const updateAndAutoPersist = (nextSettings: SystemSettings) => {
    setSettings(nextSettings);
    api.post('/api/settings', { ...nextSettings, baladiya, activeRole }).catch(() => {});
  };

  const scheduleAutoSyncTimings = (nextSettings: SystemSettings, syncDates = false) => {
    pendingSyncRef.current = true;
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = setTimeout(async () => {
      pendingSyncRef.current = false;
      try {
        await syncExamsAndScheduleWithSettings(nextSettings, syncDates ? { syncDatesFromStart: true } : undefined);
      } catch {
        // Silent background sync
      }
    }, 350);
  };

  const flushImmediateTimingSync = async (targetSettings: SystemSettings, syncDates = false) => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    pendingSyncRef.current = false;
    await api.post('/api/settings', { ...targetSettings, baladiya, activeRole }).catch(() => {});
    await syncExamsAndScheduleWithSettings(targetSettings, syncDates ? { syncDatesFromStart: true } : undefined);
  };

  const persistAndSyncTimings = async (
    nextSettings: SystemSettings,
    message?: string,
    options?: { syncDatesFromStart?: boolean }
  ) => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    pendingSyncRef.current = false;
    setSyncingTimings(true);
    try {
      setSettings(nextSettings);
      await api.post('/api/settings', { ...nextSettings, baladiya, activeRole });
      const updatedExamsCount = await syncExamsAndScheduleWithSettings(nextSettings, options);
      if (message) {
        toast.success(
          updatedExamsCount > 0
            ? `${message} (تم تحديث ${updatedExamsCount} اختبار)`
            : message,
          { id: 'timings-sync' }
        );
      }
    } catch {
      toast.error('تعذر مزامنة التوقيتات', { id: 'timings-sync' });
    } finally {
      setSyncingTimings(false);
    }
  };

  const handleExamDateChange = (field: 'examStartDate' | 'examEndDate', value: string) => {
    const nextSettings: SystemSettings = { ...settings, [field]: value };
    setSettings(nextSettings);
    api.post('/api/settings', { ...nextSettings, baladiya, activeRole }).catch(() => {});
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      persistAndSyncTimings(
        nextSettings,
        field === 'examStartDate'
          ? 'تم ربط تاريخ بداية الاختبارات بجدول الاختبارات تلقائياً'
          : 'تم ربط تاريخ نهاية الاختبارات بجدول الاختبارات تلقائياً',
        { syncDatesFromStart: true }
      );
    }
  };

  const handleToggleSeparateTimings = (enabled: boolean) => {
    const defaults = createDefaultLevelTimings();
    const currentLevels = settings.levelTimings || defaults;
    const nextSettings: SystemSettings = {
      ...settings,
      separateLevelTimings: enabled,
      levelTimings: {
        first: { ...defaults.first, ...currentLevels.first },
        second: { ...defaults.second, ...currentLevels.second },
        third: { ...defaults.third, ...currentLevels.third },
      },
    };
    persistAndSyncTimings(
      nextSettings,
      enabled
        ? 'تم تفعيل فصل توقيت الاختبارات حسب المستويات ومزامنة الجداول'
        : 'تم اعتماد التوقيت الموحد لجميع المستويات ومزامنة الجداول'
    );
  };

  const handleApplySplitPreset = (preset: 'split_morning' | 'split_afternoon' | 'standard_periods') => {
    const nextLevels =
      preset === 'split_morning'
        ? {
            first: {
              morningSlot1: '08:00 - 10:00',
              morningSlot2: '',
              includeAfternoon: true,
              afternoonSlot: '13:00 - 17:00',
              morningTime: '08:00 - 10:00',
              afternoonTime: '13:00 - 17:00',
            },
            second: {
              morningSlot1: '08:00 - 10:00',
              morningSlot2: '',
              includeAfternoon: true,
              afternoonSlot: '13:00 - 17:00',
              morningTime: '08:00 - 10:00',
              afternoonTime: '13:00 - 17:00',
            },
            third: {
              morningSlot1: '10:00 - 12:00',
              morningSlot2: '',
              includeAfternoon: true,
              afternoonSlot: '13:00 - 17:00',
              morningTime: '10:00 - 12:00',
              afternoonTime: '13:00 - 17:00',
            },
          }
        : preset === 'split_afternoon'
        ? {
            first: {
              morningSlot1: '08:00 - 12:00',
              morningSlot2: '',
              includeAfternoon: true,
              afternoonSlot: '13:00 - 17:00',
              morningTime: '08:00 - 12:00',
              afternoonTime: '13:00 - 17:00',
            },
            second: {
              morningSlot1: '08:00 - 12:00',
              morningSlot2: '',
              includeAfternoon: true,
              afternoonSlot: '13:00 - 17:00',
              morningTime: '08:00 - 12:00',
              afternoonTime: '13:00 - 17:00',
            },
            third: {
              morningSlot1: '10:00 - 12:00',
              morningSlot2: '',
              includeAfternoon: true,
              afternoonSlot: '14:00 - 16:00',
              morningTime: '10:00 - 12:00',
              afternoonTime: '14:00 - 16:00',
            },
          }
        : createDefaultLevelTimings();

    const nextSettings: SystemSettings = {
      ...settings,
      separateLevelTimings: true,
      levelTimings: nextLevels,
    };

    persistAndSyncTimings(
      nextSettings,
      preset === 'split_morning'
        ? 'تم تطبيق توقيت 08:00 - 10:00 للسنوات 1 و 2 و 10:00 - 12:00 للسنة 3 في الاختبارات والحراسة'
        : preset === 'split_afternoon'
        ? 'تم فصل توقيت السنة 3 (صباحي 10:00-12:00 + مسائي 14:00-16:00) وربطه بالجدول'
        : 'تم ضبط التوقيت القياسي (فترة صباحية وفترة مسائية) لكل مستوى'
    );
  };

  const handleQuickLevelSlotPreset = (level: LevelKey, morning: string) => {
    const currentLevels = settings.levelTimings || createDefaultLevelTimings();
    const cur = {
      ...currentLevels[level],
      morningTime: morning,
      morningSlot1: morning,
      morningSlot2: '',
    };
    const nextSettings: SystemSettings = {
      ...settings,
      separateLevelTimings: true,
      levelTimings: {
        ...currentLevels,
        [level]: cur,
      },
    };
    persistAndSyncTimings(nextSettings, 'تم تحديث توقيت المستوى وربطه بجدول الاختبارات تلقائياً');
  };

  const handleUnifiedTimingField = (
    field: 'morningTime' | 'afternoonTime',
    value: string
  ) => {
    const updated: SystemSettings = { ...settings, [field]: value };
    if (field === 'morningTime') {
      updated.morningSlot1 = value;
      updated.morningSlot2 = '';
    } else if (field === 'afternoonTime') {
      updated.afternoonSlot = value;
      updated.includeAfternoon = Boolean(value.trim());
    }
    updateAndAutoPersist(updated);
    scheduleAutoSyncTimings(updated);
  };

  const handleLevelTimingField = (
    level: LevelKey,
    field: 'morningTime' | 'afternoonTime',
    value: string
  ) => {
    const currentLevels = settings.levelTimings || createDefaultLevelTimings();
    const cur = { ...currentLevels[level], [field]: value };
    if (field === 'morningTime') {
      cur.morningSlot1 = value;
      cur.morningSlot2 = '';
    } else if (field === 'afternoonTime') {
      cur.afternoonSlot = value;
      cur.includeAfternoon = Boolean(value.trim());
    }
    const nextSettings: SystemSettings = {
      ...settings,
      separateLevelTimings: true,
      levelTimings: {
        ...currentLevels,
        [level]: cur,
      },
    };
    updateAndAutoPersist(nextSettings);
    scheduleAutoSyncTimings(nextSettings);
  };

  const handleRoleSelect = (roleId: 'manager' | 'principal' | 'advisor') => {
    setActiveRole(roleId);
    window.dispatchEvent(new CustomEvent('hirasa:role-change', { detail: roleId }));
    api.post('/api/settings', { ...settings, baladiya, activeRole: roleId }).catch(() => {});
  };

  const validateInnerStep = (step: InfoWizardStep): boolean => {
    if (step === 1) {
      if (!settings.institutionName?.trim()) {
        toast.error('يرجى إدخال اسم المؤسسة أولاً قبل الانتقال');
        return false;
      }
      if (!settings.wilaya?.trim()) {
        toast.error('يرجى إدخال ولاية مديرية التربية قبل الانتقال');
        return false;
      }
      if (!settings.schoolYear?.trim()) {
        toast.error('يرجى إدخال الموسم الدراسي قبل الانتقال');
        return false;
      }
      return true;
    }

    if (step === 2) {
      if (!settings.selectedTerm?.trim()) {
        toast.error('يرجى اختيار الفصل الدراسي');
        return false;
      }
      if (!settings.proctorRatio || settings.proctorRatio < 1) {
        toast.error('يرجى تحديد نسبة الحراسة لكل قاعة (1 فأكثر)');
        return false;
      }
      return true;
    }

    if (step === 3) {
      if (!settings.examStartDate || !/^\d{4}-\d{2}-\d{2}$/.test(settings.examStartDate)) {
        toast.error('يرجى تحديد تاريخ بداية الاختبارات أولاً');
        return false;
      }
      if (settings.examEndDate && /^\d{4}-\d{2}-\d{2}$/.test(settings.examEndDate) && settings.examEndDate < settings.examStartDate) {
        toast.error('تاريخ نهاية الاختبارات يجب أن يكون بعد تاريخ البداية');
        return false;
      }
      if (!settings.selectedLevels || settings.selectedLevels.length === 0) {
        toast.error('يرجى اختيار مستوى دراسي واحد على الأقل');
        return false;
      }
      return true;
    }

    if (step === 4) {
      if (!settings.separateLevelTimings) {
        if (!settings.morningTime?.trim()) {
          toast.error('يرجى تحديد توقيت الفترة الصباحية');
          return false;
        }
      } else {
        const lt = settings.levelTimings || createDefaultLevelTimings();
        if (!lt.first.morningTime?.trim() || !lt.second.morningTime?.trim() || !lt.third.morningTime?.trim()) {
          toast.error('يرجى التأكد من ملء توقيت الفترة الصباحية لكل مستوى');
          return false;
        }
      }
      return true;
    }

    return true;
  };

  const handleGoToNextInnerStep = async () => {
    if (!validateInnerStep(innerStep)) return;
    await api.post('/api/settings', { ...settings, baladiya, activeRole }).catch(() => {});
    if (innerStep < 4) {
      const nextStep = (innerStep + 1) as InfoWizardStep;
      setInnerStep(nextStep);
      setMaxUnlockedStep((prev) => (nextStep > prev ? nextStep : prev));
    }
  };

  const handleSelectInnerStep = (target: InfoWizardStep) => {
    if (target <= maxUnlockedStep) {
      setInnerStep(target);
      return;
    }
    toast.error('يرجى إكمال العنصر الحالي ثم الضغط على «التالي» للمتابعة خطوة بخطوة');
  };

  const handleSave = async (e?: React.FormEvent, goNextAfterSave = true) => {
    if (e) e.preventDefault();
    if (!validateInnerStep(1) || !validateInnerStep(2) || !validateInnerStep(3) || !validateInnerStep(4)) {
      return;
    }
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    pendingSyncRef.current = false;
    setSavingFinal(true);
    try {
      const finalSettings: SystemSettings = { ...settings, infoStepCompleted: true };
      setSettings(finalSettings);
      await api.post('/api/settings', { ...finalSettings, baladiya, activeRole });
      await syncExamsAndScheduleWithSettings(finalSettings, { syncDatesFromStart: true });
      window.dispatchEvent(new CustomEvent('hirasa:role-change', { detail: activeRole }));
      toast.success('تم حفظ معلومات المؤسسة ومزامنة التواريخ والتوقيتات بنجاح');
      if (goNextAfterSave && onComplete) {
        onComplete();
      }
    } catch {
      toast.error('حدث خطأ أثناء الحفظ');
    } finally {
      setSavingFinal(false);
    }
  };

  const isThirdTerm = (settings.selectedTerm || 'الفصل الثالث').includes('الثالث') || (settings.selectedTerm || '').includes('3');

  const seedData = async () => {
    setSeeding(true);
    try {
      toast.loading('جاري إضافة البيانات التجريبية...', { id: 'seeding' });
      await api.post('/api/seed', {});
      const updatedSettings: SystemSettings = { ...settings, infoStepCompleted: true };
      setSettings(updatedSettings);
      setMaxUnlockedStep(4);
      await api.post('/api/settings', { ...updatedSettings, baladiya, activeRole }).catch(() => {});
      toast.success('تم إضافة البيانات التجريبية بنجاح', { id: 'seeding' });
    } catch (error) {
      console.error(error);
      toast.error('حدث خطأ أثناء إضافة البيانات', { id: 'seeding' });
    } finally {
      setSeeding(false);
    }
  };

  const clearData = async () => {
    setSeeding(true);
    try {
      toast.loading('جاري مسح البيانات...', { id: 'cleaning' });
      await api.delete('/api/clear-all');
      setInnerStep(1);
      setMaxUnlockedStep(1);
      setSettings((prev) => ({ ...prev, infoStepCompleted: false }));
      toast.success('تم مسح البيانات بنجاح', { id: 'cleaning' });
    } catch (error) {
      console.error(error);
      toast.error('حدث خطأ أثناء مسح البيانات', { id: 'cleaning' });
    } finally {
      setSeeding(false);
    }
  };

  const innerStepsMeta: { id: InfoWizardStep; title: string; subtitle: string }[] = [
    { id: 1, title: '1. التعريف والرتبة', subtitle: 'رتبة المسؤول وبيانات المؤسسة' },
    { id: 2, title: '2. الفصل ونسبة الحراسة', subtitle: 'الفصل الدراسي وعدد الحراس' },
    { id: 3, title: '3. التواريخ والمستويات', subtitle: 'فترة الاختبارات والأطوار' },
    { id: 4, title: '4. التوقيت والحفظ', subtitle: 'توقيت الفترتين والمزامنة' },
  ];

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto p-8 text-center text-slate-400 font-bold text-sm">
        جاري تحميل معلومات المؤسسة...
      </div>
    );
  }

  return (
    <div className="space-y-6 text-slate-100 max-w-6xl mx-auto">

      {/* Top Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2">
        <div>
          <h2 className="text-2xl font-black text-white flex items-center gap-2.5">
            <Building2 className="text-[#0099FF]" size={26} />
            <span>الخطوة 1: إعداد معلومات المؤسسة</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {activeRole === 'advisor'
              ? 'أكمل عناصر المؤسسة واحدة بواحدة بالتتابع لفتح خانة إعداد القاعات والانتقال إليها'
              : 'أكمل عناصر المؤسسة واحدة بواحدة بالتتابع لفتح خانة جداول الاختبارات والانتقال للخطوة التالية'}
          </p>
        </div>

        {settings.infoStepCompleted && onComplete && (
          <button
            type="button"
            onClick={onComplete}
            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-black px-5 py-2.5 rounded-xl text-xs shadow-lg shadow-emerald-600/20 transition-all cursor-pointer w-fit"
          >
            <span>{activeRole === 'advisor' ? 'المتابعة إلى إعداد القاعات' : 'المتابعة إلى جداول الاختبارات'}</span>
            <ArrowLeft size={16} />
          </button>
        )}
      </div>

      {/* Sequential Inner Stepper Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 bg-[#0D162A] p-3 rounded-2xl border border-slate-800 shadow-xl">
        {innerStepsMeta.map((s) => {
          const isCurrent = innerStep === s.id;
          const isCompleted = s.id < innerStep || (Boolean(settings.infoStepCompleted) && !isCurrent);
          const isLocked = s.id > maxUnlockedStep;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => handleSelectInnerStep(s.id)}
              className={`p-3 rounded-xl border text-right transition-all flex items-center justify-between gap-2 ${
                isCurrent
                  ? 'bg-[#0099FF]/20 border-cyan-400 text-white shadow-md cursor-pointer'
                  : isLocked
                  ? 'bg-[#091021]/60 border-slate-800/70 text-slate-500 cursor-not-allowed opacity-70'
                  : 'bg-[#121E36] border-slate-700/70 text-slate-200 hover:border-cyan-500/40 cursor-pointer'
              }`}
            >
              <div className="min-w-0">
                <div className={`text-xs font-black truncate ${isCurrent ? 'text-cyan-300' : isLocked ? 'text-slate-500' : 'text-white'}`}>
                  {s.title}
                </div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5">{s.subtitle}</div>
              </div>
              <div className="shrink-0">
                {isLocked ? (
                  <Lock size={14} className="text-slate-500" />
                ) : isCompleted ? (
                  <CheckCircle2 size={16} className="text-emerald-400" />
                ) : (
                  <span className="w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-400/40 text-[10px] font-black flex items-center justify-center">
                    {s.id}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Step Card Container */}
      <div className="bg-[#0D162A] border border-slate-800 rounded-3xl p-6 lg:p-8 space-y-6 shadow-2xl">
        <form onSubmit={(e) => handleSave(e, true)} className="space-y-6">

          {/* INNER STEP 1: Role + Institution Identity */}
          {innerStep === 1 && (
            <div className="space-y-6">
              <div className="border-b border-slate-800 pb-4">
                <h3 className="text-lg font-black text-white">1. رتبة مستعمل التطبيق وبيانات المؤسسة</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {externalRole
                    ? 'الرتبة المعتمدة عند الدخول ثم أدخل الاسم الرسمي للمؤسسة والولاية والموسم الدراسي'
                    : 'حدد صفتك الإدارية ثم أدخل الاسم الرسمي للمؤسسة والولاية والموسم الدراسي'}
                </p>
              </div>

              <div className="bg-[#121E36] border border-slate-700/60 p-5 rounded-2xl space-y-3">
                <div className="flex items-center gap-2 text-sky-400 font-bold text-sm">
                  <UserCheck size={18} />
                  <span>مدير النظام</span>
                </div>
                <div className={`grid gap-3 ${externalRole ? 'grid-cols-1' : 'grid-cols-3'}`}>
                  {[
                    { id: 'advisor', label: 'مستشار التربية' },
                    { id: 'principal', label: 'ناظر' },
                    { id: 'manager', label: 'مدير' },
                  ]
                    .filter((r) => !externalRole || r.id === externalRole)
                    .map((r) => {
                      const isActive = activeRole === r.id;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            if (!externalRole) {
                              handleRoleSelect(r.id as 'manager' | 'principal' | 'advisor');
                            }
                          }}
                          className={`py-3 px-4 rounded-xl font-black text-sm text-center transition-all ${
                            externalRole ? 'cursor-default' : 'cursor-pointer'
                          } ${
                            isActive
                              ? 'bg-[#0099FF] text-white shadow-lg shadow-sky-500/20'
                              : 'bg-[#182643] text-slate-400 hover:bg-[#1E2F52] border border-slate-700/40'
                          }`}
                        >
                          {r.label}
                        </button>
                      );
                    })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-300">اسم المؤسسة *</label>
                  <input
                    value={settings.institutionName}
                    onChange={e => setSettings({ ...settings, institutionName: e.target.value })}
                    className="w-full p-3.5 bg-[#121E36] border border-slate-700/80 rounded-xl outline-none focus:border-cyan-400 text-white text-sm font-bold transition-all"
                    placeholder="مثلاً: ثانوية محمد بلخير"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-300">البلدية</label>
                  <input
                    value={baladiya}
                    onChange={e => setBaladiya(e.target.value)}
                    className="w-full p-3.5 bg-[#121E36] border border-slate-700/80 rounded-xl outline-none focus:border-cyan-400 text-white text-sm font-bold transition-all"
                    placeholder="مثلاً: البيض"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-300">مديرية التربية لولاية *</label>
                  <input
                    value={settings.wilaya || ''}
                    onChange={e => setSettings({ ...settings, wilaya: e.target.value })}
                    className="w-full p-3.5 bg-[#121E36] border border-slate-700/80 rounded-xl outline-none focus:border-cyan-400 text-white text-sm font-bold transition-all"
                    placeholder="مثلاً: البيض"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-300">الموسم الدراسي *</label>
                  <input
                    value={settings.schoolYear || '2025-2026'}
                    onChange={e => setSettings({ ...settings, schoolYear: e.target.value })}
                    className="w-full p-3.5 bg-[#121E36] border border-slate-700/80 rounded-xl outline-none focus:border-cyan-400 text-white text-sm font-mono text-center font-bold"
                    dir="ltr"
                  />
                </div>
              </div>
            </div>
          )}

          {/* INNER STEP 2: Term & Proctor Ratio */}
          {innerStep === 2 && (
            <div className="space-y-6">
              <div className="border-b border-slate-800 pb-4">
                <h3 className="text-lg font-black text-white">2. الفصل الدراسي ونسبة الحراسة</h3>
                <p className="text-xs text-slate-400 mt-0.5">اختر الفصل المعني بالاختبارات وحدد العدد الافتراضي للحراس في كل قاعة</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-[#121E36] p-6 rounded-2xl border border-slate-700/60">
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-300">الفصل الدراسي الحالي *</label>
                  <select
                    value={settings.selectedTerm || 'الفصل الثالث'}
                    onChange={e => {
                      const newTerm = e.target.value;
                      updateAndAutoPersist({ ...settings, selectedTerm: newTerm });
                      toast.success(`تم اعتماد ${newTerm} ومزامنته مع جدول الحراسة`, { id: 'term-sync' });
                    }}
                    className="w-full p-3.5 bg-[#182643] border border-slate-700/80 rounded-xl outline-none focus:border-cyan-400 text-white text-sm font-bold cursor-pointer"
                  >
                    <option value="الفصل الأول">الفصل الأول</option>
                    <option value="الفصل الثاني">الفصل الثاني</option>
                    <option value="الفصل الثالث">الفصل الثالث</option>
                  </select>
                  <p className="text-[11px] font-bold text-cyan-300/90">
                    {isThirdTerm
                      ? 'السنة 3: امتحان البكالوريا التجريبي'
                      : `اختبارات ${settings.selectedTerm || 'الفصل الأول'}: السنوات 1 و 2 و 3`}
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-300">نسبة الحراسة لكل قاعة *</label>
                  <div className="relative">
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={settings.proctorRatio}
                      onChange={e => updateAndAutoPersist({ ...settings, proctorRatio: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-full p-3.5 bg-[#182643] border border-slate-700/80 rounded-xl outline-none focus:border-cyan-400 text-white text-sm font-bold text-center"
                    />
                    <Shield className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 w-5 h-5" />
                  </div>
                  <p className="text-[11px] text-slate-400">
                    يعتمد كعدد افتراضي للحراس في كل قاعة (ويمكن تخصيصه لكل قاعة لاحقاً)
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* INNER STEP 3: Exam Dates & Selected Levels */}
          {innerStep === 3 && (
            <div className="space-y-6">
              <div className="border-b border-slate-800 pb-4">
                <h3 className="text-lg font-black text-white">3. تواريخ الاختبارات والمستويات المعنية</h3>
                <p className="text-xs text-slate-400 mt-0.5">حدد تاريخ بداية ونهاية الاختبارات والأطوار الدراسية المعنية ليتم ربطها تلقائياً بالرزنامة</p>
              </div>

              <div className="p-6 bg-[#121E36] rounded-2xl border border-slate-700/60 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-sky-400 flex items-center gap-2">
                    <Calendar size={18} />
                    تواريخ بداية ونهاية الاختبارات والسنوات المعنية
                  </h4>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 rounded-full w-fit">
                    <CheckCircle2 size={13} />
                    <span>مرتبط تلقائياً بجدول الاختبارات</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-300">تاريخ بداية الاختبارات (أول يوم) *</label>
                    <input
                      type="date"
                      value={settings.examStartDate || ''}
                      onChange={e => handleExamDateChange('examStartDate', e.target.value)}
                      className="w-full p-3.5 bg-[#182643] border border-slate-700 rounded-xl outline-none focus:border-cyan-400 text-white text-sm font-mono font-bold"
                    />
                    <p className="text-[11px] text-slate-400">
                      يتحدّث أول يوم وأيام الأسبوع في جدول الاختبارات مباشرةً عند تغيير هذا التاريخ.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-300">تاريخ نهاية الاختبارات (آخر يوم)</label>
                    <input
                      type="date"
                      value={settings.examEndDate || ''}
                      onChange={e => handleExamDateChange('examEndDate', e.target.value)}
                      className="w-full p-3.5 bg-[#182643] border border-slate-700 rounded-xl outline-none focus:border-cyan-400 text-white text-sm font-mono font-bold"
                    />
                  </div>
                </div>

                <div className="space-y-3 pt-3 border-t border-slate-700/60">
                  <label className="block text-xs font-bold text-slate-300">اختيار السنوات / المستويات المعنية بالامتحان *</label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      { id: '1ثا', label: 'السنة الأولى ثانوي', badge: '1 ثا' },
                      { id: '2ثا', label: 'السنة الثانية ثانوي', badge: '2 ثا' },
                      { id: '3ثا', label: isThirdTerm ? 'السنة الثالثة (بكالوريا تجريبي)' : 'السنة الثالثة ثانوي', badge: '3 ثا' },
                    ].map((lvl) => {
                      const selected = settings.selectedLevels || ['1ثا', '2ثا', '3ثا'];
                      const isChecked = selected.includes(lvl.id);
                      return (
                        <button
                          key={lvl.id}
                          type="button"
                          onClick={() => {
                            const current = settings.selectedLevels || ['1ثا', '2ثا', '3ثا'];
                            const updated = isChecked
                              ? current.filter((item) => item !== lvl.id)
                              : [...current, lvl.id];
                            updateAndAutoPersist({ ...settings, selectedLevels: updated });
                          }}
                          className={`flex items-center justify-between p-3.5 rounded-xl border transition-all cursor-pointer ${
                            isChecked
                              ? 'border-cyan-400 bg-[#0099FF]/20 text-white font-bold'
                              : 'border-slate-700 bg-[#182643] text-slate-400 hover:bg-[#1E2F52]'
                          }`}
                        >
                          <span className="text-xs font-bold">{lvl.label}</span>
                          <span className="text-[10px] px-2.5 py-0.5 rounded-md bg-[#0099FF] text-white font-black">
                            {lvl.badge}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* INNER STEP 4: Exam & Proctoring Timings + Save & Proceed */}
          {innerStep === 4 && (
            <div className="space-y-6">
              <div className="border-b border-slate-800 pb-4">
                <h3 className="text-lg font-black text-white">4. تحديد توقيت الاختبارات والحراسة والحفظ</h3>
                <p className="text-xs text-slate-400 mt-0.5">اضبط أوقات الفترات الصباحية والمسائية ثم احفظ لفتح خانة جداول الاختبارات</p>
              </div>

              <div className="p-6 bg-[#121E36] rounded-2xl border border-slate-700/60 space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-700/60 pb-4">
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 shrink-0">
                      <Clock size={20} />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-white flex items-center gap-2 flex-wrap">
                        <span>تحديد توقيت الاختبارات والحراسة</span>
                        <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-black border ${
                          settings.separateLevelTimings
                            ? 'bg-purple-500/20 text-purple-200 border-purple-400/40'
                            : 'bg-[#0099FF]/20 text-cyan-200 border-cyan-400/40'
                        }`}>
                          {settings.separateLevelTimings ? 'توقيت منفصل حسب المستوى' : 'توقيت موحد للكل'}
                        </span>
                      </h4>
                      <p className="text-xs text-slate-400 mt-0.5">
                        يرتبط التوقيت المحدد هنا تلقائياً ومباشرةً بخانات <strong className="text-slate-200">جدول الاختبارات</strong> و<strong className="text-slate-200">جدول الحراسة والاستدعاءات</strong>.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex bg-[#091021] p-1 rounded-xl border border-slate-700">
                      <button
                        type="button"
                        onClick={() => handleToggleSeparateTimings(false)}
                        className={`px-3 py-2 rounded-lg text-xs font-black transition-all cursor-pointer ${
                          !settings.separateLevelTimings
                            ? 'bg-[#0099FF] text-white shadow-md'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        توقيت موحد
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleSeparateTimings(true)}
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black transition-all cursor-pointer ${
                          settings.separateLevelTimings
                            ? 'bg-purple-600 text-white shadow-md'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Layers size={14} />
                        <span>فصل توقيت المستويات</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={syncingTimings}
                      onClick={() => persistAndSyncTimings(settings, 'تم تحديث ومزامنة التوقيتات والتواريخ في جدول الاختبارات والحراسة', { syncDatesFromStart: true })}
                      className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 text-xs font-black transition-all cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw size={14} className={syncingTimings ? 'animate-spin' : ''} />
                      <span>مزامنة التوقيت</span>
                    </button>
                  </div>
                </div>

                {!settings.separateLevelTimings ? (
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-purple-950/25 p-3.5 rounded-xl border border-purple-500/30">
                      <div className="flex items-center gap-2 text-xs font-bold text-purple-200">
                        <Sparkles size={15} className="text-purple-400 shrink-0" />
                        <span>هل يختلف توقيت الاختبار بين المستويات (مثلاً: السنوات 1 و2 من 08 إلى 10، والثالثة من 10 إلى 12)؟</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleApplySplitPreset('split_morning')}
                        className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black transition-all cursor-pointer shrink-0 shadow-md"
                      >
                        فصل: 1و2ثا (08-10) • 3ثا (10-12)
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-cyan-300">الفترة الصباحية</label>
                        <input
                          value={settings.morningTime || '08:00 - 12:00'}
                          onChange={e => handleUnifiedTimingField('morningTime', e.target.value)}
                          onBlur={() => flushImmediateTimingSync(settings)}
                          placeholder="08:00 - 12:00"
                          className="w-full p-3.5 bg-[#091021] border border-cyan-500/40 rounded-xl outline-none focus:border-cyan-400 text-cyan-200 text-sm font-mono font-bold text-center"
                          dir="ltr"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-purple-300">الفترة المسائية</label>
                        <input
                          value={settings.afternoonTime ?? '13:00 - 17:00'}
                          onChange={e => handleUnifiedTimingField('afternoonTime', e.target.value)}
                          onBlur={() => flushImmediateTimingSync(settings)}
                          placeholder="13:00 - 17:00"
                          className="w-full p-3.5 bg-[#091021] border border-purple-500/40 rounded-xl outline-none focus:border-purple-400 text-purple-200 text-sm font-mono font-bold text-center"
                          dir="ltr"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-[#091021]/80 p-3 rounded-xl border border-purple-500/30">
                      <span className="text-xs font-bold text-purple-200">قوالب سريعة لفصل توقيت المستويات:</span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleApplySplitPreset('split_morning')}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-600/25 hover:bg-purple-600/40 text-purple-200 border border-purple-400/40 text-xs font-black transition-all cursor-pointer"
                        >
                          <Sparkles size={13} />
                          <span>1و2 ثا (08:00 - 10:00) • 3 ثا (10:00 - 12:00)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplySplitPreset('split_afternoon')}
                          className="px-3 py-1.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-200 border border-cyan-500/35 text-xs font-bold transition-all cursor-pointer"
                        >
                          فصل السنة 3 (10-12 + 14-16)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplySplitPreset('standard_periods')}
                          className="px-3 py-1.5 rounded-xl bg-[#182643] hover:bg-[#1E2F52] text-slate-300 border border-slate-700 text-xs font-bold transition-all cursor-pointer"
                        >
                          إرجاع التوقيت القياسي
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                      {([
                        {
                          key: 'first' as LevelKey,
                          title: 'السنة الأولى ثانوي (1 ثا)',
                          badge: '1 ثا',
                          accent: 'border-sky-500/40',
                          badgeCls: 'bg-[#0099FF] text-white',
                        },
                        {
                          key: 'second' as LevelKey,
                          title: 'السنة الثانية ثانوي (2 ثا)',
                          badge: '2 ثا',
                          accent: 'border-cyan-500/40',
                          badgeCls: 'bg-cyan-600 text-white',
                        },
                        {
                          key: 'third' as LevelKey,
                          title: isThirdTerm ? 'السنة الثالثة (تجريبي)' : 'السنة الثالثة ثانوي (3 ثا)',
                          badge: '3 ثا',
                          accent: 'border-purple-500/50',
                          badgeCls: 'bg-purple-600 text-white',
                        },
                      ]).map((lvl) => {
                        const cfg = (settings.levelTimings || createDefaultLevelTimings())[lvl.key];
                        return (
                          <div key={lvl.key} className={`bg-[#182643] rounded-2xl border ${lvl.accent} p-4 space-y-3`}>
                            <div className="flex items-center justify-between border-b border-slate-700/60 pb-2.5">
                              <span className="text-xs font-black text-white">{lvl.title}</span>
                              <span className={`text-[10px] px-2.5 py-0.5 rounded-md font-black ${lvl.badgeCls}`}>
                                {lvl.badge}
                              </span>
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              {[
                                { label: '08:00 - 10:00', val: '08:00 - 10:00' },
                                { label: '10:00 - 12:00', val: '10:00 - 12:00' },
                                { label: '08:00 - 12:00', val: '08:00 - 12:00' },
                              ].map((preset) => {
                                const active = cfg.morningTime.replace(/\s+/g, '') === preset.val.replace(/\s+/g, '');
                                return (
                                  <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => handleQuickLevelSlotPreset(lvl.key, preset.val)}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                                      active
                                        ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                                        : 'bg-[#091021] border-slate-700 text-slate-400 hover:text-white hover:border-slate-500'
                                    }`}
                                    dir="ltr"
                                  >
                                    {preset.label}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="grid grid-cols-2 gap-2.5 pt-1">
                              <div className="space-y-1">
                                <label className="block text-[11px] font-bold text-cyan-300">الفترة الصباحية</label>
                                <input
                                  value={cfg.morningTime}
                                  onChange={e => handleLevelTimingField(lvl.key, 'morningTime', e.target.value)}
                                  onBlur={() => flushImmediateTimingSync(settings)}
                                  placeholder="08:00 - 12:00"
                                  className="w-full p-2.5 bg-[#091021] border border-cyan-500/30 rounded-xl outline-none focus:border-cyan-400 text-cyan-200 text-xs font-mono font-bold text-center"
                                  dir="ltr"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="block text-[11px] font-bold text-purple-300">الفترة المسائية</label>
                                <input
                                  value={cfg.afternoonTime}
                                  onChange={e => handleLevelTimingField(lvl.key, 'afternoonTime', e.target.value)}
                                  onBlur={() => flushImmediateTimingSync(settings)}
                                  placeholder="13:00 - 17:00"
                                  className="w-full p-2.5 bg-[#091021] border border-purple-500/30 rounded-xl outline-none focus:border-purple-400 text-purple-200 text-xs font-mono font-bold text-center"
                                  dir="ltr"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Developer & Data Management Tools */}
              <div className="pt-2 space-y-3">
                <h4 className="text-xs font-bold text-slate-400 flex items-center gap-2">
                  <Database size={15} className="text-purple-400" />
                  أدوات تجربة النظام والنسخ الاحتياطي (اختياري)
                </h4>
                <div className="bg-[#121E36] p-4 rounded-2xl border border-slate-700/60 flex flex-col md:flex-row items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="text-purple-400 shrink-0 mt-0.5" size={18} />
                    <div>
                      <p className="font-bold text-xs text-white">بيانات تجريبية (Seed Data)</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">ملء النظام بأساتذة وقاعات واختبارات افتراضية مسبقاً</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={seedData}
                      disabled={seeding}
                      className="bg-purple-600 hover:bg-purple-500 text-white font-black px-4 py-2 rounded-xl text-xs transition-all shadow-md cursor-pointer disabled:opacity-50"
                    >
                      {seeding ? 'جاري الإضافة...' : 'إضافة بيانات تجريبية'}
                    </button>
                    <button
                      type="button"
                      onClick={clearData}
                      disabled={seeding}
                      className="bg-rose-900/40 hover:bg-rose-900/60 text-rose-300 border border-rose-700/50 font-bold px-4 py-2 rounded-xl text-xs transition-all cursor-pointer disabled:opacity-50"
                    >
                      مسح البيانات
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Sequential Navigation Footer inside SettingsPage */}
          <div className="pt-5 border-t border-slate-800 flex items-center justify-between gap-3">
            {innerStep > 1 ? (
              <button
                type="button"
                onClick={() => setInnerStep((prev) => (prev - 1) as InfoWizardStep)}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#121E36] hover:bg-[#182643] border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer transition-all"
              >
                <ArrowRight size={15} />
                <span>السابق</span>
              </button>
            ) : (
              <div className="text-[11px] text-slate-400 font-bold">
                العنصر {innerStep} من 4
              </div>
            )}

            {innerStep < 4 ? (
              <button
                type="button"
                onClick={handleGoToNextInnerStep}
                className="flex items-center gap-2 bg-[#0099FF] hover:bg-sky-500 text-white font-black px-6 py-2.5 rounded-xl text-xs shadow-lg shadow-sky-500/20 transition-all cursor-pointer"
              >
                <span>التالي</span>
                <ArrowLeft size={15} />
              </button>
            ) : (
              <button
                type="submit"
                disabled={savingFinal}
                className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-black px-6 py-3 rounded-xl text-xs shadow-lg shadow-emerald-600/25 transition-all cursor-pointer disabled:opacity-60"
              >
                <Save size={16} />
                <span>
                  {savingFinal
                    ? 'جاري الحفظ...'
                    : activeRole === 'advisor'
                    ? 'حفظ المعلومات والانتقال إلى إعداد القاعات'
                    : 'حفظ المعلومات والانتقال إلى جداول الاختبارات'}
                </span>
                <ArrowLeft size={15} />
              </button>
            )}
          </div>

        </form>
      </div>
    </div>
  );
}
