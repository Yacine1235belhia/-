import { Exam, DaySchedule, SystemSettings, LevelTimingConfig } from '../types';

export const OFFICIAL_DEFAULT_START_DATE = '2026-12-06';
export const OFFICIAL_DEFAULT_END_DATE = '2026-12-10';

export function calculateFiveWorkingDays(startDateStr: string = OFFICIAL_DEFAULT_START_DATE): { date: string; dayName: string }[] {
  const parts = startDateStr.split('-').map(Number);
  const cur = (!parts || parts.length !== 3 || parts.some(isNaN))
    ? new Date(2026, 11, 6) // 2026-12-06
    : new Date(parts[0], parts[1] - 1, parts[2]);

  const ARABIC_DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const result: { date: string; dayName: string }[] = [];

  let guard = 0;
  while (result.length < 5 && guard < 30) {
    guard++;
    const dow = cur.getDay();
    // In Algeria working days for exams are Sunday (0) to Thursday (4)
    if (dow !== 5 && dow !== 6) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      result.push({
        date: `${y}-${m}-${d}`,
        dayName: ARABIC_DAYS[dow]
      });
    }
    cur.setDate(cur.getDate() + 1);
  }

  return result;
}

export function buildOfficialDaysSchedule(daysList: { date: string; dayName: string }[]): DaySchedule[] {
  return daysList.map((d, idx) => {
    const isDay5 = idx === 4; // Thursday: afternoon has no exams

    return {
      date: d.date,
      dayName: d.dayName,
      timeSlots: [
        { id: `t_u_${idx}_1`, timeRange: '08:00 - 11:00' },
        ...(isDay5 ? [] : [{ id: `t_u_${idx}_2`, timeRange: '14:00 - 16:00' }])
      ],
      timeSlotsByLevel: {
        first: [
          { id: `t_1_${idx}_1`, timeRange: '08:00 - 10:00' },
          ...(isDay5 ? [] : [{ id: `t_1_${idx}_2`, timeRange: '14:00 - 16:00' }])
        ],
        second: [
          { id: `t_2_${idx}_1`, timeRange: '08:00 - 10:00' },
          ...(isDay5 ? [] : [{ id: `t_2_${idx}_2`, timeRange: '14:00 - 16:00' }])
        ],
        third: [
          { id: `t_3_${idx}_1`, timeRange: '08:00 - 11:00' },
          ...(isDay5 ? [] : [{ id: `t_3_${idx}_2`, timeRange: '14:00 - 16:00' }])
        ]
      }
    };
  });
}

export function buildOfficialSettings(startDateStr: string = OFFICIAL_DEFAULT_START_DATE): Partial<SystemSettings> {
  const workingDays = calculateFiveWorkingDays(startDateStr);
  const endDate = workingDays[workingDays.length - 1]?.date || OFFICIAL_DEFAULT_END_DATE;

  const firstSecondTiming: LevelTimingConfig = {
    morningSlot1: '08:00 - 10:00',
    morningSlot2: '',
    includeAfternoon: true,
    afternoonSlot: '14:00 - 16:00',
    morningTime: '08:00 - 10:00',
    afternoonTime: '14:00 - 16:00'
  };

  const thirdTiming: LevelTimingConfig = {
    morningSlot1: '08:00 - 11:00',
    morningSlot2: '',
    includeAfternoon: true,
    afternoonSlot: '14:00 - 16:00',
    morningTime: '08:00 - 11:00',
    afternoonTime: '14:00 - 16:00'
  };

  return {
    institutionName: 'ثانوية محمد بلخير',
    wilaya: 'البيض',
    schoolYear: '2025-2026',
    selectedTerm: 'الفصل الأول',
    examStartDate: workingDays[0]?.date || OFFICIAL_DEFAULT_START_DATE,
    examEndDate: endDate,
    proctorRatio: 2,
    morningTime: '08:00 - 11:00',
    afternoonTime: '14:00 - 16:00',
    morningSlot1: '08:00 - 10:00',
    afternoonSlot: '14:00 - 16:00',
    includeAfternoon: true,
    separateLevelTimings: true,
    levelTimings: {
      first: { ...firstSecondTiming },
      second: { ...firstSecondTiming },
      third: { ...thirdTiming }
    },
    selectedLevels: ['1ثا', '2ثا', '3ثا']
  };
}

export function generateOfficialExams(startDateStr: string = OFFICIAL_DEFAULT_START_DATE): Exam[] {
  const days = calculateFiveWorkingDays(startDateStr);
  const [d1, d2, d3, d4, d5] = days.map(d => d.date);

  const exams: Exam[] = [];
  let idCounter = 1;
  const nextId = (prefix: string) => `ex_${prefix}_${idCounter++}`;

  // Streams definition matching Lycée Mohamed Belkheir (El Bayadh)
  const streams3AS = [
    'ثالثة آداب وفلسفة',
    'ثالثة لغات أجنبية',
    'ثالثة علوم تجريبية',
    'ثالثة رياضيات',
    'ثالثة تقني رياضي',
    'ثالثة تسيير واقتصاد'
  ];

  const streams2AS = [
    'ثانية آداب وفلسفة',
    'ثانية لغات أجنبية',
    'ثانية علوم تجريبية',
    'ثانية رياضيات',
    'ثانية تقني رياضي',
    'ثانية تسيير واقتصاد'
  ];

  const streams1AS = [
    'أولى جذع مشترك علوم وتكنولوجيا',
    'أولى جذع مشترك آداب'
  ];

  // ==========================================
  // DAY 1: الأحد (d1)
  // ==========================================
  // 1. Morning:
  // 3AS (08:00 - 11:00) -> اللغة العربية وآدابها (All 6 streams)
  streams3AS.forEach(st => {
    exams.push({
      id: nextId('3_d1_m'),
      subject: 'اللغة العربية وآدابها',
      date: d1,
      period: 'morning',
      timeRange: '08:00 - 11:00',
      duration: 3,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'third',
      stream: st
    });
  });

  // 2AS (08:00 - 10:00) -> اللغة العربية وآدابها (All 6 streams)
  streams2AS.forEach(st => {
    exams.push({
      id: nextId('2_d1_m'),
      subject: 'اللغة العربية وآدابها',
      date: d1,
      period: 'morning',
      timeRange: '08:00 - 10:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'second',
      stream: st
    });
  });

  // 1AS (08:00 - 10:00) -> اللغة العربية وآدابها (Both streams)
  streams1AS.forEach(st => {
    exams.push({
      id: nextId('1_d1_m'),
      subject: 'اللغة العربية وآدابها',
      date: d1,
      period: 'morning',
      timeRange: '08:00 - 10:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'first',
      stream: st
    });
  });

  // 2. Afternoon:
  // 3AS (14:00 - 16:00) -> العلوم الإسلامية (All 6 streams)
  streams3AS.forEach(st => {
    exams.push({
      id: nextId('3_d1_a'),
      subject: 'العلوم الإسلامية',
      date: d1,
      period: 'afternoon',
      timeRange: '14:00 - 16:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'third',
      stream: st
    });
  });

  // 2AS (14:00 - 16:00) -> العلوم الإسلامية (All 6 streams)
  streams2AS.forEach(st => {
    exams.push({
      id: nextId('2_d1_a'),
      subject: 'العلوم الإسلامية',
      date: d1,
      period: 'afternoon',
      timeRange: '14:00 - 16:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'second',
      stream: st
    });
  });

  // 1AS (14:00 - 16:00) -> العلوم الإسلامية (Both streams)
  streams1AS.forEach(st => {
    exams.push({
      id: nextId('1_d1_a'),
      subject: 'العلوم الإسلامية',
      date: d1,
      period: 'afternoon',
      timeRange: '14:00 - 16:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'first',
      stream: st
    });
  });

  // ==========================================
  // DAY 2: الإثنين (d2)
  // ==========================================
  // 1. Morning:
  // 3AS (08:00 - 11:00) -> الرياضيات (All 6 streams)
  streams3AS.forEach(st => {
    exams.push({
      id: nextId('3_d2_m'),
      subject: 'الرياضيات',
      date: d2,
      period: 'morning',
      timeRange: '08:00 - 11:00',
      duration: 3,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'third',
      stream: st
    });
  });

  // 2AS (08:00 - 10:00) -> الرياضيات (All 6 streams)
  streams2AS.forEach(st => {
    exams.push({
      id: nextId('2_d2_m'),
      subject: 'الرياضيات',
      date: d2,
      period: 'morning',
      timeRange: '08:00 - 10:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'second',
      stream: st
    });
  });

  // 1AS (08:00 - 10:00) -> الرياضيات (Both streams)
  streams1AS.forEach(st => {
    exams.push({
      id: nextId('1_d2_m'),
      subject: 'الرياضيات',
      date: d2,
      period: 'morning',
      timeRange: '08:00 - 10:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'first',
      stream: st
    });
  });

  // 2. Afternoon:
  // 3AS (14:00 - 16:00) -> اللغة الإنجليزية (All 6 streams)
  streams3AS.forEach(st => {
    exams.push({
      id: nextId('3_d2_a'),
      subject: 'اللغة الإنجليزية',
      date: d2,
      period: 'afternoon',
      timeRange: '14:00 - 16:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'third',
      stream: st
    });
  });

  // 2AS (14:00 - 16:00) -> التاريخ والجغرافيا (All 6 streams)
  streams2AS.forEach(st => {
    exams.push({
      id: nextId('2_d2_a'),
      subject: 'التاريخ والجغرافيا',
      date: d2,
      period: 'afternoon',
      timeRange: '14:00 - 16:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'second',
      stream: st
    });
  });

  // 1AS (14:00 - 16:00) -> التاريخ والجغرافيا (Both streams)
  streams1AS.forEach(st => {
    exams.push({
      id: nextId('1_d2_a'),
      subject: 'التاريخ والجغرافيا',
      date: d2,
      period: 'afternoon',
      timeRange: '14:00 - 16:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'first',
      stream: st
    });
  });

  // ==========================================
  // DAY 3: الثلاثاء (d3)
  // ==========================================
  // 1. Morning:
  // 3AS (08:00 - 11:00):
  // آداب وفلسفة & لغات أجنبية -> الفلسفة
  // علوم تجريبية & رياضيات -> علوم الطبيعة والحياة
  // تقني رياضي -> تكنولوجيا (دمج الهندسات)
  // تسيير واقتصاد -> التسيير المالي والمحاسبي
  const day3Morning3AS: Record<string, string> = {
    'ثالثة آداب وفلسفة': 'الفلسفة',
    'ثالثة لغات أجنبية': 'الفلسفة',
    'ثالثة علوم تجريبية': 'علوم الطبيعة والحياة',
    'ثالثة رياضيات': 'علوم الطبيعة والحياة',
    'ثالثة تقني رياضي': 'تكنولوجيا',
    'ثالثة تسيير واقتصاد': 'التسيير المالي والمحاسبي'
  };
  Object.entries(day3Morning3AS).forEach(([st, sub]) => {
    exams.push({
      id: nextId('3_d3_m'),
      subject: sub,
      date: d3,
      period: 'morning',
      timeRange: '08:00 - 11:00',
      duration: 3,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'third',
      stream: st
    });
  });

  // 2AS (08:00 - 10:00):
  // ثانية آداب وفلسفة -> الفلسفة
  // ثانية لغات أجنبية -> لغة أجنبية ثالثة (دمج ألمانية / إيطالية / إسبانية)
  // ثانية علوم تجريبية -> علوم الطبيعة والحياة
  // ثانية رياضيات -> علوم الطبيعة والحياة
  // ثانية تقني رياضي -> تكنولوجيا (دمج الهندسات)
  // ثانية تسيير واقتصاد -> التسيير المالي والمحاسبي
  const day3Morning2AS: Record<string, string> = {
    'ثانية آداب وفلسفة': 'الفلسفة',
    'ثانية لغات أجنبية': 'لغة أجنبية ثالثة',
    'ثانية علوم تجريبية': 'علوم الطبيعة والحياة',
    'ثانية رياضيات': 'علوم الطبيعة والحياة',
    'ثانية تقني رياضي': 'تكنولوجيا',
    'ثانية تسيير واقتصاد': 'التسيير المالي والمحاسبي'
  };
  Object.entries(day3Morning2AS).forEach(([st, sub]) => {
    exams.push({
      id: nextId('2_d3_m'),
      subject: sub,
      date: d3,
      period: 'morning',
      timeRange: '08:00 - 10:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'second',
      stream: st
    });
  });

  // 1AS (08:00 - 10:00): Both -> علوم الطبيعة والحياة
  streams1AS.forEach(st => {
    exams.push({
      id: nextId('1_d3_m'),
      subject: 'علوم الطبيعة والحياة',
      date: d3,
      period: 'morning',
      timeRange: '08:00 - 10:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'first',
      stream: st
    });
  });

  // 2. Afternoon:
  // 3AS (14:00 - 16:00) -> اللغة الفرنسية (All 6 streams)
  streams3AS.forEach(st => {
    exams.push({
      id: nextId('3_d3_a'),
      subject: 'اللغة الفرنسية',
      date: d3,
      period: 'afternoon',
      timeRange: '14:00 - 16:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'third',
      stream: st
    });
  });

  // 2AS (14:00 - 16:00) -> اللغة الفرنسية (All 6 streams)
  streams2AS.forEach(st => {
    exams.push({
      id: nextId('2_d3_a'),
      subject: 'اللغة الفرنسية',
      date: d3,
      period: 'afternoon',
      timeRange: '14:00 - 16:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'second',
      stream: st
    });
  });

  // 1AS (14:00 - 16:00) -> اللغة الفرنسية (Both streams)
  streams1AS.forEach(st => {
    exams.push({
      id: nextId('1_d3_a'),
      subject: 'اللغة الفرنسية',
      date: d3,
      period: 'afternoon',
      timeRange: '14:00 - 16:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'first',
      stream: st
    });
  });

  // ==========================================
  // DAY 4: الأربعاء (d4)
  // ==========================================
  // 1. Morning:
  // 3AS (08:00 - 11:00) -> التاريخ والجغرافيا (All 6 streams)
  streams3AS.forEach(st => {
    exams.push({
      id: nextId('3_d4_m'),
      subject: 'التاريخ والجغرافيا',
      date: d4,
      period: 'morning',
      timeRange: '08:00 - 11:00',
      duration: 3,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'third',
      stream: st
    });
  });

  // 2AS (08:00 - 10:00) -> اللغة الإنجليزية (All 6 streams)
  streams2AS.forEach(st => {
    exams.push({
      id: nextId('2_d4_m'),
      subject: 'اللغة الإنجليزية',
      date: d4,
      period: 'morning',
      timeRange: '08:00 - 10:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'second',
      stream: st
    });
  });

  // 1AS (08:00 - 10:00) -> اللغة الإنجليزية (Both streams)
  streams1AS.forEach(st => {
    exams.push({
      id: nextId('1_d4_m'),
      subject: 'اللغة الإنجليزية',
      date: d4,
      period: 'morning',
      timeRange: '08:00 - 10:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'first',
      stream: st
    });
  });

  // 2. Afternoon:
  // 3AS (14:00 - 16:00):
  // علوم تجريبية، رياضيات، تقني رياضي، تسيير واقتصاد -> الفلسفة
  // (آداب وفلسفة ولغات أجنبية: فارغ)
  const day4Afternoon3AS = [
    'ثالثة علوم تجريبية',
    'ثالثة رياضيات',
    'ثالثة تقني رياضي',
    'ثالثة تسيير واقتصاد'
  ];
  day4Afternoon3AS.forEach(st => {
    exams.push({
      id: nextId('3_d4_a'),
      subject: 'الفلسفة',
      date: d4,
      period: 'afternoon',
      timeRange: '14:00 - 16:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'third',
      stream: st
    });
  });

  // 2AS (14:00 - 16:00):
  // ثانية آداب وفلسفة -> علوم الطبيعة والحياة
  // ثانية تسيير واقتصاد -> القانون
  // (بقية الشعب: فارغ)
  exams.push({
    id: nextId('2_d4_a'),
    subject: 'علوم الطبيعة والحياة',
    date: d4,
    period: 'afternoon',
    timeRange: '14:00 - 16:00',
    duration: 2,
    hallCount: 1,
    proctorsPerHall: 2,
    targetLevel: 'second',
    stream: 'ثانية آداب وفلسفة'
  });
  exams.push({
    id: nextId('2_d4_a'),
    subject: 'القانون',
    date: d4,
    period: 'afternoon',
    timeRange: '14:00 - 16:00',
    duration: 2,
    hallCount: 1,
    proctorsPerHall: 2,
    targetLevel: 'second',
    stream: 'ثانية تسيير واقتصاد'
  });

  // 1AS (14:00 - 16:00): Both -> إعلام آلي
  streams1AS.forEach(st => {
    exams.push({
      id: nextId('1_d4_a'),
      subject: 'إعلام آلي',
      date: d4,
      period: 'afternoon',
      timeRange: '14:00 - 16:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'first',
      stream: st
    });
  });

  // ==========================================
  // DAY 5: الخميس (d5)
  // ==========================================
  // 1. Morning:
  // 3AS (08:00 - 11:00):
  // لغات أجنبية -> لغة أجنبية ثالثة
  // علوم تجريبية، رياضيات، تقني رياضي -> العلوم الفيزيائية
  // تسيير واقتصاد -> الاقتصاد والمناجمنت
  // (آداب وفلسفة: فارغ)
  exams.push({
    id: nextId('3_d5_m'),
    subject: 'لغة أجنبية ثالثة',
    date: d5,
    period: 'morning',
    timeRange: '08:00 - 11:00',
    duration: 3,
    hallCount: 1,
    proctorsPerHall: 2,
    targetLevel: 'third',
    stream: 'ثالثة لغات أجنبية'
  });

  ['ثالثة علوم تجريبية', 'ثالثة رياضيات', 'ثالثة تقني رياضي'].forEach(st => {
    exams.push({
      id: nextId('3_d5_m'),
      subject: 'العلوم الفيزيائية',
      date: d5,
      period: 'morning',
      timeRange: '08:00 - 11:00',
      duration: 3,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'third',
      stream: st
    });
  });

  exams.push({
    id: nextId('3_d5_m'),
    subject: 'الاقتصاد والمناجمنت',
    date: d5,
    period: 'morning',
    timeRange: '08:00 - 11:00',
    duration: 3,
    hallCount: 1,
    proctorsPerHall: 2,
    targetLevel: 'third',
    stream: 'ثالثة تسيير واقتصاد'
  });

  // 2AS (08:00 - 10:00):
  // ثانية آداب وفلسفة، ثانية علوم تجريبية، ثانية رياضيات، ثانية تقني رياضي -> العلوم الفيزيائية
  // ثانية تسيير واقتصاد -> الاقتصاد والمناجمنت
  // (ثانية لغات أجنبية: فارغ)
  ['ثانية آداب وفلسفة', 'ثانية علوم تجريبية', 'ثانية رياضيات', 'ثانية تقني رياضي'].forEach(st => {
    exams.push({
      id: nextId('2_d5_m'),
      subject: 'العلوم الفيزيائية',
      date: d5,
      period: 'morning',
      timeRange: '08:00 - 10:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'second',
      stream: st
    });
  });

  exams.push({
    id: nextId('2_d5_m'),
    subject: 'الاقتصاد والمناجمنت',
    date: d5,
    period: 'morning',
    timeRange: '08:00 - 10:00',
    duration: 2,
    hallCount: 1,
    proctorsPerHall: 2,
    targetLevel: 'second',
    stream: 'ثانية تسيير واقتصاد'
  });

  // 1AS (08:00 - 10:00): Both -> العلوم الفيزيائية
  streams1AS.forEach(st => {
    exams.push({
      id: nextId('1_d5_m'),
      subject: 'العلوم الفيزيائية',
      date: d5,
      period: 'morning',
      timeRange: '08:00 - 10:00',
      duration: 2,
      hallCount: 1,
      proctorsPerHall: 2,
      targetLevel: 'first',
      stream: st
    });
  });

  // 2. Afternoon: No exams for any level (Thursday afternoon empty)

  return exams;
}
