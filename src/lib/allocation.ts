import { Teacher, Exam, Hall, Assignment, ExamGroup, HallAssignedLevel } from '../types';
import { compactTimeKey, doTimeRangesOverlap, parseTimeRangeToMinutes, getArabicDayName } from './timings';

export interface AllocationCompliance {
  totalPositions: number;
  assignedPositions: number;
  uncoveredPositions: number;
  absenceViolations: number;
  conflictViolations: number;
  specialtyViolations: number;
  ownSubjectPeriodViolations: number;
  maxOnePerDayViolations: number;
  oneDayOffViolations: number;
  minDuties: number;
  maxDuties: number;
  isFullyCompliant: boolean;
}

export interface AllocationResult {
  assignments: Omit<Assignment, 'id'>[];
  stats: Record<string, number>; // teacherId -> totalHours
  compliance: AllocationCompliance;
}

export function normalizeArabic(text: string): string {
  if (!text) return '';
  return text
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u0652]/g, '') // Remove tashkeel
    .replace(/[أإآ]/g, 'ا')         // Normalize Alef
    .replace(/ى/g, 'ي')             // Normalize Ya
    .replace(/ة/g, 'ه')             // Normalize Taa Marbouta
    .replace(/[\-_()\/\\،,]/g, ' ') // Punctuation
    .replace(/\s+/g, ' ')           // Collapse spaces
    .trim();
}

export function isBelhiaYacine(name?: string): boolean {
  if (!name) return false;
  const n = normalizeArabic(name);
  const rawLower = String(name).toLowerCase();
  const isAr = (n.includes('بلحيه') || n.includes('بلحية')) && n.includes('ياسين');
  const isEn = rawLower.includes('belhia') && (rawLower.includes('yacine') || rawLower.includes('yassine'));
  return isAr || isEn;
}

const stripAlPrefix = (str: string): string =>
  str
    .split(' ')
    .filter(Boolean)
    .map(w => (w.startsWith('ال') && w.length > 3 ? w.slice(2) : w))
    .join(' ');

// Generic descriptor tokens that must NOT independently match across distinct subjects
// (e.g. 'لغة' across العربية/الفرنسية/الإنجليزية, 'علوم' across الفيزيائية/الطبيعة/الإسلامية,
// 'هندسة' across المدنية/الميكانيكية/الكهربائية/الطرائق)
const GENERIC_SUBJECT_STOPWORDS = new Set([
  'لغه',
  'اللغه',
  'علوم',
  'العلوم',
  'ماده',
  'الماده',
  'تربيه',
  'التربيه',
  'اداب',
  'ادابها',
  'الاداب',
  'هندسه',
  'الهندسه',
  'تقني',
  'تكنولوجيا',
  'تسيير',
  'اقتصاد',
  'حياة',
  'والحياة',
  'وحياة',
  'طبيعه',
  'اجنبيه',
  'الاجنبيه',
  'عام',
  'عامه',
  'مشترك',
]);

// Canonical curriculum equivalence groups (handles common teacher specialty shorthand)
const SUBJECT_SYNONYM_GROUPS: string[][] = [
  ['عربيه', 'عربي', 'ادب عربي', 'لغه عربيه', 'لغه عربيه وادابها'],
  ['فرنسيه', 'فرنسي', 'لغه فرنسيه'],
  ['انجليزيه', 'انجليزي', 'انقليزيه', 'لغه انجليزيه'],
  ['المانيه', 'الماني', 'لغه المانيه', 'لغه اجنبيه ثالثه', 'لغه ثالثه'],
  ['اسبانيه', 'اسپانيه', 'اسباني', 'لغه اسبانيه', 'لغه اجنبيه ثالثه', 'لغه ثالثه'],
  ['ايطاليه', 'ايطالي', 'لغه ايطاليه', 'لغه اجنبيه ثالثه', 'لغه ثالثه'],
  ['امازيغيه', 'امازيغي', 'لغه امازيغيه'],
  ['فيزياء', 'فيزيائيه', 'علوم فيزيائيه', 'فيزياء وكيمياء'],
  ['علوم طبيعيه', 'طبيعيه', 'علوم طبيعه', 'علوم الطبيعه', 'علوم طبيعه وحياة', 'احياء', 'بيولوجيا'],
  ['اسلاميه', 'تربيه اسلاميه', 'علوم اسلاميه', 'شريعه', 'شريعه اسلاميه'],
  ['رياضيات'],
  ['تاريخ', 'جغرافيا', 'تاريخ وجغرافيا', 'اجتماعيات'],
  ['فلسفه'],
  ['اعلام الي', 'معلوماتيه'],
  ['تسيير مالي', 'محاسبه', 'تسيير مالي ومحاسبي', 'تسيير والمحاسبه'],
  ['اقتصاد ومناجمنت', 'اقتصاد و مناجمنت', 'اقتصاد'],
  ['قانون'],
  ['هندسه مدنيه', 'مدنيه', 'تكنولوجيا', 'هندسه'],
  ['هندسه ميكانيكيه', 'ميكانيك', 'ميكانيكيه', 'تكنولوجيا', 'هندسه'],
  ['هندسه كهربائيه', 'كهرباء', 'كهربائيه', 'تكنولوجيا', 'هندسه'],
  ['هندسه طرائق', 'هندسه الطرائق', 'طرائق', 'تكنولوجيا', 'هندسه'],
  ['تربيه بدنيه', 'بدنيه', 'رياضه', 'تربيه بدنيه ورياضيه', 'رياضه بدنيه'],
  ['فنون', 'تربيه فنيه', 'رسم', 'موسيقي', 'مسرح', 'فنون سمعي بصري موسيقي مسرح رسم'],
];

const getCanonicalSubjectGroups = (clean: string): Set<number> => {
  const matched = new Set<number>();
  if (!clean) return matched;
  const tokens = clean.split(' ').filter(Boolean);
  SUBJECT_SYNONYM_GROUPS.forEach((group, groupIdx) => {
    for (const alias of group) {
      if (clean === alias) {
        matched.add(groupIdx);
        return;
      }
      // Match whole multi-word alias or exact single token (avoid 'رياضيات' hitting 'بدنيه ورياضيه')
      if (alias.includes(' ')) {
        if (clean.includes(alias) || alias.includes(clean)) {
          matched.add(groupIdx);
          return;
        }
      } else if (tokens.includes(alias)) {
        matched.add(groupIdx);
        return;
      }
    }
  });
  return matched;
};

export function isSameSubject(specialty: string, subject: string): boolean {
  if (!specialty || !subject) return false;
  const s1 = normalizeArabic(specialty);
  const s2 = normalizeArabic(subject);

  if (!s1 || !s2) return false;
  if (s1 === 'عام' || s1 === 'عامه') return false;
  if (s1 === s2) return true;

  const clean1 = stripAlPrefix(s1);
  const clean2 = stripAlPrefix(s2);

  if (!clean1 || !clean2) return false;
  if (clean1 === clean2) return true;

  // Substring match when string is distinctive (not a standalone stopword and >= 4 chars)
  if (clean1.length >= 4 && !GENERIC_SUBJECT_STOPWORDS.has(clean1) && clean2.includes(clean1)) {
    return true;
  }
  if (clean2.length >= 4 && !GENERIC_SUBJECT_STOPWORDS.has(clean2) && clean1.includes(clean2)) {
    return true;
  }

  // Canonical synonym group match (e.g. 'فيزياء' <-> 'العلوم الفيزيائية', 'عربية' <-> 'اللغة العربية وآدابها')
  const groups1 = getCanonicalSubjectGroups(clean1);
  const groups2 = getCanonicalSubjectGroups(clean2);
  for (const g of groups1) {
    if (groups2.has(g)) return true;
  }

  // Specific non-stopword keyword overlap (exact word equality only)
  const words1 = clean1.split(' ').filter(w => w.length > 2 && !GENERIC_SUBJECT_STOPWORDS.has(w) && w !== 'و');
  const words2 = clean2.split(' ').filter(w => w.length > 2 && !GENERIC_SUBJECT_STOPWORDS.has(w) && w !== 'و');

  for (const w1 of words1) {
    for (const w2 of words2) {
      if (w1 === w2) {
        return true;
      }
    }
  }

  return false;
}

export interface AllocationOptions {
  proctorsPerHall?: number;
  reserveProctorsPerPeriod?: number; // عدد أساتذة الاحتياط في كل فترة (0، 1، 2، 3)
  maxOnePerDay?: boolean;
  avoidSpecialty?: boolean;
  exemptOnOwnSubjectDay?: boolean; // إعفاء الأستاذ فترة امتحان مادته لمرافقة تلاميذه
  oneDayOff?: boolean;
  separateLevelTimings?: boolean;
  examGroups?: ExamGroup[];
}

interface DutyPosition {
  id: string;
  date: string;
  period: 'morning' | 'afternoon';
  timeRange?: string;
  duration: number;
  hallId: string;
  primaryExam: Exam;
  hallSubjects: string[];
  periodSubjects: string[];
}

export function getHallAssignedLevel(hall?: Pick<Hall, 'assignedLevel'> | null): HallAssignedLevel {
  const lvl = hall?.assignedLevel;
  if (
    lvl === 'first' ||
    lvl === 'second' ||
    lvl === 'first_second' ||
    lvl === 'third' ||
    lvl === 'excluded' ||
    lvl === 'all'
  ) {
    return lvl;
  }
  return 'all';
}

export function getHallLevelLabel(level: HallAssignedLevel): string {
  switch (level) {
    case 'first':
      return 'السنة الأولى (1ثا)';
    case 'second':
      return 'السنة الثانية (2ثا)';
    case 'first_second':
      return 'الأولى والثانية معاً (1و2ثا)';
    case 'third':
      return 'السنة الثالثة (3ثا)';
    case 'excluded':
      return 'مستبعدة (لا تجرى فيها امتحانات)';
    default:
      return 'غير مخصصة';
  }
}

export function getHallLevelShortTag(level: HallAssignedLevel): string {
  switch (level) {
    case 'first':
      return '1ثا';
    case 'second':
      return '2ثا';
    case 'first_second':
      return '1و2ثا';
    case 'third':
      return '3ثا';
    case 'excluded':
      return 'مستبعدة';
    default:
      return 'غير مخصصة';
  }
}

function getExamLevelTag(ex: Exam): 'first' | 'second' | 'third' | 'first_second' | 'all' {
  if (ex.targetLevel === 'first' || ex.targetLevel === 'second' || ex.targetLevel === 'third') {
    return ex.targetLevel;
  }
  const streamStr = normalizeArabic(ex.stream || '');
  if (streamStr.includes('جميع المستويات') || streamStr.includes('كل المستويات') || streamStr.includes('شامل')) {
    return 'all';
  }
  if (ex.targetLevel === 'first_second') return 'first_second';
  if (streamStr.includes('ثالثه') || streamStr.includes('بكالوريا') || streamStr.includes('3ثا')) return 'third';
  if (streamStr.includes('ثانيه') || streamStr.includes('2ثا')) return 'second';
  if (streamStr.includes('اولي') || streamStr.includes('جذع') || streamStr.includes('1ثا')) return 'first';
  return 'first_second';
}

export function doesHallMatchExam(hall: Pick<Hall, 'assignedLevel'>, ex: Exam): boolean {
  const hLvl = getHallAssignedLevel(hall);
  if (hLvl === 'excluded') return false;
  if (hLvl === 'all') return true;
  const eLvl = getExamLevelTag(ex);
  if (eLvl === 'all') return true;
  if (hLvl === 'first_second') {
    return eLvl === 'first' || eLvl === 'second' || eLvl === 'first_second';
  }
  if (eLvl === 'first_second') return hLvl === 'first' || hLvl === 'second';
  return hLvl === eLvl;
}

export function doesHallMatchSession(
  hall: Pick<Hall, 'assignedLevel'>,
  session: 'all' | 'first_second' | 'first' | 'second' | 'third'
): boolean {
  const hLvl = getHallAssignedLevel(hall);
  if (hLvl === 'excluded') return false;
  if (session === 'all') return true;
  if (hLvl === 'all') return true;
  if (hLvl === 'first_second') {
    return session === 'first_second' || session === 'first' || session === 'second';
  }
  if (session === 'first_second') return hLvl === 'first' || hLvl === 'second';
  return hLvl === session;
}

export function doesHallMatchGenerationLevels(
  hall: Pick<Hall, 'assignedLevel'>,
  levels: Array<'first' | 'second' | 'third'>
): boolean {
  const hLvl = getHallAssignedLevel(hall);
  if (hLvl === 'excluded') return false;
  if (hLvl === 'all') return levels.length > 0;
  if (hLvl === 'first_second') return levels.includes('first') || levels.includes('second');
  return levels.includes(hLvl);
}

type CanonicalStreamKey =
  | 'common_science'
  | 'common_arts'
  | 'exp_sciences'
  | 'math'
  | 'math_tech'
  | 'management'
  | 'arts_philo'
  | 'foreign_languages'
  | 'arts'
  | '';

export function classifyCanonicalStreamKey(streamStr: string, levelHint?: string): CanonicalStreamKey {
  const s = normalizeArabic(streamStr || '');
  if (!s) return '';

  // Order matters: check tech math before math; management before general economics; languages before arts
  if (
    s.includes('تقني') ||
    s.includes('ت ر') ||
    s.includes('تر') ||
    s.includes('هندسه') ||
    s.includes('مدنيه') ||
    s.includes('ميكانيك') ||
    s.includes('كهربائيه') ||
    s.includes('طرائق')
  ) {
    return 'math_tech';
  }
  if (s.includes('لغات') || s.includes('المانيه') || s.includes('اسبانيه') || s.includes('ايطاليه')) {
    return 'foreign_languages';
  }
  if (s.includes('تسيير') || s.includes('اقتصاد') || s.includes('ت اق')) {
    return 'management';
  }
  if (s.includes('فنون')) {
    return 'arts';
  }
  if (s.includes('رياضيات')) {
    return 'math';
  }
  if (s.includes('جذع') && (s.includes('اداب') || s.includes('ا'))) {
    return 'common_arts';
  }
  if (s.includes('جذع') && (s.includes('علوم') || s.includes('تكنولوجيا') || s.includes('ع'))) {
    return 'common_science';
  }
  if (s.includes('ج م ا') || /^1\s*ا(\s|$|\d)/.test(s)) {
    return 'common_arts';
  }
  if (s.includes('ج م ع') || /^1\s*ع(\s|$|\d)/.test(s)) {
    return 'common_science';
  }
  if (s.includes('تجريبيه') || s.includes('ع ت')) {
    return levelHint === 'first' ? 'common_science' : 'exp_sciences';
  }
  if (s.includes('فلسفه') || s.includes('افل') || s.includes('اداب')) {
    return levelHint === 'first' ? 'common_arts' : 'arts_philo';
  }
  if (s.includes('علوم') && !s.includes('اسلاميه') && !s.includes('طبيعيه') && !s.includes('فيزيائيه')) {
    return levelHint === 'first' ? 'common_science' : 'exp_sciences';
  }

  return '';
}

export function doesGroupMatchExam(group: ExamGroup, ex: Exam): boolean {
  const gLvl = String(group.level || '').toLowerCase();
  const eLvl = getExamLevelTag(ex);

  const levelMatch =
    eLvl === 'all'
      ? true
      : eLvl === 'first_second'
      ? gLvl === 'first' || gLvl === 'second'
      : gLvl === eLvl;

  if (!levelMatch) return false;

  const exStream = normalizeArabic(ex.stream || '');
  const gStream = normalizeArabic(group.stream || '');
  if (
    !exStream ||
    exStream.includes('جميع الشعب') ||
    exStream.includes('كل الشعب') ||
    exStream.includes('جميع المستويات') ||
    exStream.includes('كل المستويات') ||
    exStream === 'السنه الاولي ثانوي' ||
    exStream === 'السنه الثانيه ثانوي' ||
    exStream === 'السنه الثالثه ثانوي'
  ) {
    return true;
  }
  if (!gStream) return true;

  const exKey = classifyCanonicalStreamKey(ex.stream || '', eLvl === 'first' || eLvl === 'second' || eLvl === 'third' ? eLvl : gLvl);
  const gKey = classifyCanonicalStreamKey(group.stream || '', gLvl);
  if (exKey && gKey) {
    return exKey === gKey;
  }

  if (exStream.includes(gStream) || gStream.includes(exStream)) return true;

  return false;
}

export function resolveHallExamsForSlot(
  hall: Pick<Hall, 'id' | 'assignedLevel'> | undefined | null,
  slotExams: Exam[],
  examGroups: ExamGroup[]
): Exam[] {
  if (!slotExams || slotExams.length === 0) return [];
  const hid = hall?.id ? String(hall.id) : '';
  const hallGroups = hid ? examGroups.filter(g => String(g.hallId || '') === hid) : [];

  if (hallGroups.length > 0) {
    const matched = slotExams.filter(ex => hallGroups.some(g => doesGroupMatchExam(g, ex)));
    if (matched.length > 0) return matched;
    const isGenericSlot = slotExams.every(
      ex => !ex.stream || normalizeArabic(ex.stream).includes('جميع') || ex.subject === 'حراسة عامة'
    );
    if (isGenericSlot && hall) {
      return slotExams.filter(ex => doesHallMatchExam(hall, ex));
    }
    return [];
  }

  if (hall) {
    return slotExams.filter(ex => doesHallMatchExam(hall, ex));
  }
  return slotExams;
}

export function formatHallSubjectsLabel(examsInHall: Exam[]): string {
  if (!examsInHall || examsInHall.length === 0) return '';
  const subjectsMap = new Map<string, Set<string>>();
  examsInHall.forEach(ex => {
    const sub = String(ex.subject || '').trim();
    if (!sub) return;
    if (!subjectsMap.has(sub)) subjectsMap.set(sub, new Set());
    const lvl = getExamLevelTag(ex);
    const shortLvl = lvl === 'first' ? '1ثا' : lvl === 'second' ? '2ثا' : lvl === 'third' ? '3ثا' : '';
    if (shortLvl) subjectsMap.get(sub)!.add(shortLvl);
  });

  const entries = Array.from(subjectsMap.entries());
  if (entries.length === 0) return '';
  if (entries.length === 1) return entries[0][0];

  return entries
    .map(([sub, lvls]) => {
      const lvlStr = Array.from(lvls).join('،');
      return lvlStr ? `${sub} (${lvlStr})` : sub;
    })
    .join(' + ');
}

export function isTeacherAbsentForSlot(
  teacher: Pick<Teacher, 'availabilityExceptions'>,
  date: string,
  period: 'morning' | 'afternoon'
): boolean {
  const list = teacher.availabilityExceptions;
  if (!Array.isArray(list) || list.length === 0) return false;

  const normDate = String(date || '').trim();
  const periodVariants =
    period === 'morning'
      ? new Set(['morning', 'صباح', 'صباحا', 'صباحاً', 'صباحي', 'صباحية'])
      : new Set(['afternoon', 'مساء', 'مساءا', 'مساءً', 'مسائي', 'مسائية']);

  for (const rawEx of list) {
    const ex = String(rawEx || '').trim().toLowerCase();
    if (!ex) continue;
    if (ex === normDate) return true;
    if (ex.startsWith(normDate)) {
      const rest = ex
        .slice(normDate.length)
        .replace(/^[\s\-_:]+/, '')
        .trim();
      if (!rest || periodVariants.has(rest) || periodVariants.has(normalizeArabic(rest))) {
        return true;
      }
    }
  }
  return false;
}

export function generateAssignments(
  teachers: Teacher[],
  exams: Exam[],
  halls: Hall[],
  options: AllocationOptions = {}
): AllocationResult {
  const {
    proctorsPerHall = 2,
    reserveProctorsPerPeriod = 1,
    maxOnePerDay = true,
    avoidSpecialty = true,
    exemptOnOwnSubjectDay = true,
    oneDayOff = true,
    examGroups = [],
  } = options;

  const activeTeachers = teachers.filter(t => !t.isExempt && t.id);

  // Deduplicate halls while preserving order
  const uniqueHalls: Hall[] = [];
  const seenHallIds = new Set<string>();
  for (const h of halls) {
    const hid = String(h.id || '');
    if (!hid || seenHallIds.has(hid)) continue;
    seenHallIds.add(hid);
    uniqueHalls.push(h);
  }

  if (activeTeachers.length === 0 || exams.length === 0 || uniqueHalls.length === 0) {
    const zeroStats: Record<string, number> = {};
    teachers.forEach(t => {
      if (t.id) zeroStats[String(t.id)] = 0;
    });
    return {
      assignments: [],
      stats: zeroStats,
      compliance: {
        totalPositions: 0,
        assignedPositions: 0,
        uncoveredPositions: 0,
        absenceViolations: 0,
        conflictViolations: 0,
        specialtyViolations: 0,
        ownSubjectPeriodViolations: 0,
        maxOnePerDayViolations: 0,
        oneDayOffViolations: 0,
        minDuties: 0,
        maxDuties: 0,
        isFullyCompliant: true,
      },
    };
  }

  // Group exam groups by hallId for accurate exam matching per hall
  const groupsByHallId = new Map<string, ExamGroup[]>();
  examGroups.forEach(g => {
    const hid = String(g.hallId || '');
    if (!hid) return;
    if (!groupsByHallId.has(hid)) groupsByHallId.set(hid, []);
    groupsByHallId.get(hid)!.push(g);
  });

  // 1. Construct discrete DutyPositions across ALL distinct time slots and ALL halls without exception
  const dutyPositions: DutyPosition[] = [];
  const periodsMap = new Map<string, Exam[]>();

  exams.forEach(ex => {
    const timeKey = compactTimeKey(ex.timeRange) || 'default';
    const key = `${ex.date}::${ex.period}::${timeKey}`;
    if (!periodsMap.has(key)) periodsMap.set(key, []);
    periodsMap.get(key)!.push(ex);
  });

  const sortedPeriodKeys = Array.from(periodsMap.keys()).sort((a, b) => {
    const [dateA, periodA, timeA = ''] = a.split('::');
    const [dateB, periodB, timeB = ''] = b.split('::');
    const dComp = dateA.localeCompare(dateB);
    if (dComp !== 0) return dComp;
    if (periodA !== periodB) return periodA === 'morning' ? -1 : 1;

    const exA = periodsMap.get(a)?.[0];
    const exB = periodsMap.get(b)?.[0];
    const parsedA = parseTimeRangeToMinutes(exA?.timeRange);
    const parsedB = parseTimeRangeToMinutes(exB?.timeRange);
    if (parsedA && parsedB && parsedA.start !== parsedB.start) {
      return parsedA.start - parsedB.start;
    }
    return timeA.localeCompare(timeB);
  });

  let positionCounter = 1;

  for (const periodKey of sortedPeriodKeys) {
    const periodExams = periodsMap.get(periodKey) || [];
    if (periodExams.length === 0) continue;

    const examDate = periodExams[0].date;
    const examPeriod = periodExams[0].period;
    const periodSubjects = Array.from(new Set(periodExams.map(e => e.subject).filter(Boolean)));
    const representativeExam = periodExams[0];
    const effectiveTimeRange = representativeExam.timeRange;

    const isEngSubject = (sub: string) =>
      sub.includes('هندسة') || sub.includes('تكنولوجيا') || isSameSubject('هندسة مدنية', sub) || isSameSubject('هندسة كهربائية', sub) || isSameSubject('تكنولوجيا', sub);
    const isLangSubject = (sub: string) =>
      sub.includes('ألمانية') || sub.includes('إسبانية') || sub.includes('إيطالية') || sub.includes('لغات أجنبية') || sub.includes('لغة أجنبية ثالثة') || isSameSubject('لغة أجنبية ثالثة', sub);

    // Only schedule halls whose linked examGroups (or assignedLevel when no groups are linked) match this slot, never 'excluded'
    const activeHallsForSlot = uniqueHalls.filter(hall => {
      if (getHallAssignedLevel(hall) === 'excluded') return false;
      const hallGroups = groupsByHallId.get(String(hall.id!)) || [];
      if (hallGroups.length > 0) {
        return resolveHallExamsForSlot(hall, periodExams, examGroups).length > 0;
      }
      return periodExams.some(ex => doesHallMatchExam(hall, ex));
    });
    if (activeHallsForSlot.length === 0) continue;

    let usedMergedEng = false;
    let usedMergedLang = false;
    let normalRoundRobinIdx = 0;

    // Cover EVERY active level-matched / cohort-matched hall in this time slot
    activeHallsForSlot.forEach((hall, hallIdx) => {
      const hid = String(hall.id!);
      const hallGroups = groupsByHallId.get(hid) || [];
      let targetExams: Exam[] = [];

      if (hallGroups.length > 0) {
        targetExams = resolveHallExamsForSlot(hall, periodExams, examGroups);
      } else {
        const hallMatchingExams = periodExams.filter(ex => doesHallMatchExam(hall, ex));
        const engExams = hallMatchingExams.filter(e => isEngSubject(e.subject));
        const langExams = hallMatchingExams.filter(e => isLangSubject(e.subject));
        const normalExams = hallMatchingExams.filter(e => !isEngSubject(e.subject) && !isLangSubject(e.subject));

        if (engExams.length > 0 && !usedMergedEng) {
          targetExams = engExams;
          usedMergedEng = true;
        } else if (langExams.length > 0 && !usedMergedLang) {
          targetExams = langExams;
          usedMergedLang = true;
        } else if (normalExams.length > 0) {
          targetExams = [normalExams[normalRoundRobinIdx % normalExams.length]];
          normalRoundRobinIdx++;
        } else {
          targetExams = [hallMatchingExams[hallIdx % hallMatchingExams.length]];
        }
      }

      if (targetExams.length === 0) return;

      const primaryExam = targetExams[0];
      const hallSubjects = Array.from(new Set(targetExams.map(e => e.subject).filter(Boolean)));
      const duration = Math.max(...targetExams.map(e => Number(e.duration) || 2));

      // Respect per-hall proctorsCount override (e.g. 1 proctor exceptional case), otherwise global rule
      const customProctors = Number(hall.proctorsCount);
      const numProctors =
        Number.isFinite(customProctors) && customProctors >= 1
          ? customProctors
          : Math.max(1, proctorsPerHall);

      for (let p = 0; p < numProctors; p++) {
        dutyPositions.push({
          id: `pos_${positionCounter++}`,
          date: examDate,
          period: examPeriod,
          timeRange: effectiveTimeRange,
          duration,
          hallId: hid,
          primaryExam,
          hallSubjects,
          periodSubjects,
        });
      }
    });

    // Reserve Duty Positions (حراس الاحتياط) for this time slot
    const reserveNeeded = Math.max(0, reserveProctorsPerPeriod || 0);
    const maxDurationInPeriod = Math.max(...periodExams.map(e => Number(e.duration) || 2));
    for (let r = 0; r < reserveNeeded; r++) {
      dutyPositions.push({
        id: `pos_${positionCounter++}`,
        date: examDate,
        period: examPeriod,
        timeRange: effectiveTimeRange,
        duration: maxDurationInPeriod,
        hallId: 'reserve',
        primaryExam: representativeExam,
        hallSubjects: [],
        periodSubjects,
      });
    }
  }

  // Distinct sorted exam dates for oneDayOff logic
  const allDates = Array.from(new Set(dutyPositions.map(p => p.date))).sort();

  // Special constraint: Teacher Belhia Yacine gets Sunday or Thursday off
  const belhiaTeacher = activeTeachers.find(t => isBelhiaYacine(t.name));
  const belhiaId = belhiaTeacher ? String(belhiaTeacher.id!) : null;
  let belhiaDesignatedRestDate: string | null = null;
  if (belhiaTeacher && allDates.length > 0) {
    const sunDates = allDates.filter(d => getArabicDayName(d) === 'الأحد');
    const thurDates = allDates.filter(d => getArabicDayName(d) === 'الخميس');
    const alreadyMarked = [...thurDates, ...sunDates].find(
      d => isTeacherAbsentForSlot(belhiaTeacher, d, 'morning') || isTeacherAbsentForSlot(belhiaTeacher, d, 'afternoon')
    );
    belhiaDesignatedRestDate = alreadyMarked || thurDates[0] || sunDates[0] || null;
  }

  // Shuffle teacher order once for fair tie-breaking, then assign rotating rest days
  const shuffledTeachers = [...activeTeachers];
  for (let i = shuffledTeachers.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffledTeachers[i], shuffledTeachers[j]] = [shuffledTeachers[j], shuffledTeachers[i]];
  }

  const preferredRestDay = new Map<string, string>();
  if (oneDayOff && allDates.length >= 2) {
    shuffledTeachers.forEach((t, idx) => {
      if (belhiaTeacher && String(t.id!) === String(belhiaTeacher.id) && belhiaDesignatedRestDate) {
        preferredRestDay.set(String(t.id!), belhiaDesignatedRestDate);
      } else {
        preferredRestDay.set(String(t.id!), allDates[idx % allDates.length]);
      }
    });
  }

  // Live assignment state tracking
  const posById = new Map<string, DutyPosition>();
  dutyPositions.forEach(p => posById.set(p.id, p));

  const assignedTeacher = new Map<string, string>(); // positionId -> teacherId
  const teacherPositions = new Map<string, DutyPosition[]>();
  const teacherCount = new Map<string, number>();
  const teacherHours = new Map<string, number>();

  shuffledTeachers.forEach(t => {
    const tId = String(t.id!);
    teacherPositions.set(tId, []);
    teacherCount.set(tId, 0);
    teacherHours.set(tId, 0);
  });

  const teacherById = new Map<string, Teacher>();
  shuffledTeachers.forEach(t => teacherById.set(String(t.id!), t));

  const positionsOverlap = (p1: DutyPosition, p2: DutyPosition): boolean => {
    if (p1.date !== p2.date) return false;
    if (p1.timeRange && p2.timeRange) {
      return doTimeRangesOverlap(p1.timeRange, p2.timeRange);
    }
    return p1.period === p2.period;
  };

  const hasTeacherConflict = (tId: string, pos: DutyPosition, ignorePosId?: string): boolean => {
    const list = teacherPositions.get(tId) || [];
    return list.some(ep => ep.id !== ignorePosId && positionsOverlap(ep, pos));
  };

  const isTeacherAbsent = (teacher: Teacher, pos: DutyPosition): boolean => {
    if (belhiaTeacher && String(teacher.id!) === String(belhiaTeacher.id) && belhiaDesignatedRestDate) {
      if (pos.date === belhiaDesignatedRestDate) {
        return true;
      }
    }
    return isTeacherAbsentForSlot(teacher, pos.date, pos.period);
  };

  const violatesOwnSubjectPeriod = (teacher: Teacher, pos: DutyPosition): boolean => {
    if (!exemptOnOwnSubjectDay) return false;
    return pos.periodSubjects.some(sub => isSameSubject(teacher.specialty, sub));
  };

  const violatesHallSpecialty = (teacher: Teacher, pos: DutyPosition): boolean => {
    if (!avoidSpecialty || pos.hallId === 'reserve') return false;
    return pos.hallSubjects.some(sub => isSameSubject(teacher.specialty, sub));
  };

  const violatesSpecialty = (teacher: Teacher, pos: DutyPosition): boolean => {
    return violatesOwnSubjectPeriod(teacher, pos) || violatesHallSpecialty(teacher, pos);
  };

  const violatesMaxOnePerDay = (tId: string, pos: DutyPosition, ignorePosId?: string): boolean => {
    if (!maxOnePerDay) return false;
    const list = teacherPositions.get(tId) || [];
    return list.some(ep => ep.id !== ignorePosId && ep.date === pos.date);
  };

  const violatesOneDayOff = (
    tId: string,
    pos: DutyPosition,
    strictPreferredDay: boolean,
    ignorePosId?: string
  ): boolean => {
    if (!oneDayOff || allDates.length < 2) return false;
    if (strictPreferredDay && preferredRestDay.get(tId) === pos.date) {
      return true;
    }
    const list = teacherPositions.get(tId) || [];
    const datesUsed = new Set<string>();
    for (const ep of list) {
      if (ep.id !== ignorePosId) datesUsed.add(ep.date);
    }
    datesUsed.add(pos.date);
    return datesUsed.size >= allDates.length;
  };

  // Tier scale:
  // 1 = Strictest (all rules including rotating rest day)
  // 2 = All rules (keeps >=1 day off anywhere, maxOnePerDay, specialty/own-subject)
  // 3 = Relaxes oneDayOff (keeps maxOnePerDay, specialty/own-subject)
  // 4 = Relaxes maxOnePerDay (keeps specialty/own-subject)
  // 5 = Relaxes specialty (hard invariants only: no time overlap, not absent)
  const isEligibleAtTier = (
    teacher: Teacher,
    pos: DutyPosition,
    tier: 1 | 2 | 3 | 4 | 5,
    ignorePosId?: string
  ): boolean => {
    const tId = String(teacher.id!);
    if (hasTeacherConflict(tId, pos, ignorePosId)) return false;
    if (isTeacherAbsent(teacher, pos)) return false;

    if (tier <= 4 && violatesSpecialty(teacher, pos)) return false;
    if (tier <= 3 && violatesMaxOnePerDay(tId, pos, ignorePosId)) return false;
    if (tier <= 2 && violatesOneDayOff(tId, pos, tier === 1, ignorePosId)) return false;

    return true;
  };

  const assignPosition = (pos: DutyPosition, tId: string) => {
    assignedTeacher.set(pos.id, tId);
    teacherPositions.get(tId)!.push(pos);
    teacherCount.set(tId, (teacherCount.get(tId) || 0) + 1);
    teacherHours.set(tId, (teacherHours.get(tId) || 0) + pos.duration);
  };

  const unassignPosition = (pos: DutyPosition, tId: string) => {
    assignedTeacher.delete(pos.id);
    const list = teacherPositions.get(tId)!;
    const idx = list.findIndex(p => p.id === pos.id);
    if (idx > -1) list.splice(idx, 1);
    teacherCount.set(tId, Math.max(0, (teacherCount.get(tId) || 0) - 1));
    teacherHours.set(tId, Math.max(0, (teacherHours.get(tId) || 0) - pos.duration));
  };

  const movePosition = (pos: DutyPosition, fromId: string, toId: string) => {
    unassignPosition(pos, fromId);
    assignPosition(pos, toId);
  };

  // Pre-sort duty positions by hardest-to-fill first within tier-1 availability count,
  // preserving chronological order as tie-breaker so constrained hall/subject slots get priority.
  const orderedPositionsForGreedy = [...dutyPositions].sort((a, b) => {
    const tier1CountA = shuffledTeachers.reduce(
      (acc, t) => acc + (!isTeacherAbsent(t, a) && !violatesSpecialty(t, a) ? 1 : 0),
      0
    );
    const tier1CountB = shuffledTeachers.reduce(
      (acc, t) => acc + (!isTeacherAbsent(t, b) && !violatesSpecialty(t, b) ? 1 : 0),
      0
    );
    if (tier1CountA !== tier1CountB) return tier1CountA - tier1CountB;
    const isResA = a.hallId === 'reserve' ? 1 : 0;
    const isResB = b.hallId === 'reserve' ? 1 : 0;
    return isResA - isResB;
  });

  // 2. Phase 1: Tiered Greedy Initial Allocation prioritizing Least Duties, then Least Hours
  for (const pos of orderedPositionsForGreedy) {
    let candidates: Teacher[] = [];
    for (const tier of [1, 2, 3, 4, 5] as const) {
      candidates = shuffledTeachers.filter(t => isEligibleAtTier(t, pos, tier));
      if (candidates.length > 0) break;
    }

    if (candidates.length === 0) continue;

    candidates.sort((a, b) => {
      const idA = String(a.id!);
      const idB = String(b.id!);
      const isBelhiaA = isBelhiaYacine(a.name) ? 1 : 0;
      const isBelhiaB = isBelhiaYacine(b.name) ? 1 : 0;

      const cA = (teacherCount.get(idA) || 0) + (isBelhiaA * 3);
      const cB = (teacherCount.get(idB) || 0) + (isBelhiaB * 3);
      if (cA !== cB) return cA - cB;

      const hA = teacherHours.get(idA) || 0;
      const hB = teacherHours.get(idB) || 0;
      return hA - hB;
    });

    assignPosition(pos, String(candidates[0].id!));
  }

  // 3. Phase 2: Exact Constraint-Aware Equalization Pass
  // Strictly minimizes maxCount - minCount (target <= 1, and 0 when divisible) AND balances hours.
  // CRITICAL RULE PROTECTION: Never relax oneDayOff (tier 3), maxOnePerDay (tier 4), or specialty (tier 5)
  // unless closing a true duty-count imbalance (cD - cR >= 2)! Pure hour adjustments ONLY run at tier <= 2.
  const maxPasses = Math.max(4000, dutyPositions.length * 8);
  const teacherIds = shuffledTeachers.map(t => String(t.id!));
  const getEffCount = (tId: string): number =>
    (teacherCount.get(tId) || 0) + (belhiaId && tId === belhiaId ? 1 : 0);

  for (let pass = 0; pass < maxPasses; pass++) {
    let minCount = Infinity;
    let maxCount = -1;
    let minEff = Infinity;
    let maxEff = -1;
    let minHours = Infinity;
    let maxHours = -1;

    for (const tId of teacherIds) {
      const c = teacherCount.get(tId) || 0;
      const eff = getEffCount(tId);
      const h = teacherHours.get(tId) || 0;
      if (c < minCount) minCount = c;
      if (c > maxCount) maxCount = c;
      if (eff < minEff) minEff = eff;
      if (eff > maxEff) maxEff = eff;
      if (h < minHours) minHours = h;
      if (h > maxHours) maxHours = h;
    }

    if (maxEff - minEff === 0 && maxHours - minHours <= 1) {
      break;
    }

    const donors = [...teacherIds].sort((a, b) => {
      const cDiff = getEffCount(b) - getEffCount(a);
      if (cDiff !== 0) return cDiff;
      return (teacherHours.get(b) || 0) - (teacherHours.get(a) || 0);
    });

    const receivers = [...teacherIds].sort((a, b) => {
      const cDiff = getEffCount(a) - getEffCount(b);
      if (cDiff !== 0) return cDiff;
      return (teacherHours.get(a) || 0) - (teacherHours.get(b) || 0);
    });

    let improved = false;

    const shouldAttemptDirectTransfer = (
      dId: string,
      rId: string,
      posDuration: number,
      countGapOnly: boolean
    ): boolean => {
      const effD = getEffCount(dId);
      const effR = getEffCount(rId);
      if (effD >= effR + 2) return true;
      if (!countGapOnly && effD === effR + 1) {
        if (belhiaId && rId === belhiaId) return false;
        const hD = teacherHours.get(dId) || 0;
        const hR = teacherHours.get(rId) || 0;
        return hD - hR > posDuration;
      }
      return false;
    };

    const tryDirectTransferAtTier = (tier: 1 | 2 | 3 | 4 | 5, countGapOnly: boolean): boolean => {
      for (const dId of donors) {
        const effD = getEffCount(dId);
        if (effD <= minEff + (countGapOnly ? 1 : 0)) break;
        const dPositions = [...(teacherPositions.get(dId) || [])];

        for (const rId of receivers) {
          if (rId === dId) continue;
          const effR = getEffCount(rId);
          if (countGapOnly && effD - effR < 2) break;
          if (!countGapOnly && effD - effR < 1) break;

          const receiver = teacherById.get(rId)!;
          for (const pos of dPositions) {
            if (!shouldAttemptDirectTransfer(dId, rId, pos.duration, countGapOnly)) continue;
            if (isEligibleAtTier(receiver, pos, tier)) {
              movePosition(pos, dId, rId);
              return true;
            }
          }
        }
      }
      return false;
    };

    const tryTwoStepChainAtTier = (tier: 1 | 2 | 3 | 4 | 5, countGapOnly: boolean): boolean => {
      for (const dId of donors) {
        const effD = getEffCount(dId);
        if (effD <= minEff + (countGapOnly ? 1 : 0)) break;
        const dPositions = [...(teacherPositions.get(dId) || [])];

        for (const rId of receivers) {
          if (rId === dId) continue;
          const effR = getEffCount(rId);
          if (countGapOnly && effD - effR < 2) break;
          if (!countGapOnly && effD - effR < 1) break;

          const receiver = teacherById.get(rId)!;

          for (const midId of teacherIds) {
            if (midId === dId || midId === rId) continue;
            const mid = teacherById.get(midId)!;
            const midPositions = [...(teacherPositions.get(midId) || [])];

            for (const posB of midPositions) {
              if (!isEligibleAtTier(receiver, posB, tier)) continue;

              for (const posA of dPositions) {
                const netDurationDelta = posA.duration - posB.duration;
                if (effD === effR + 1) {
                  if (belhiaId && rId === belhiaId) continue;
                  // Only swap for pure hours balancing if count stays balanced and hours strictly improve
                  const hD = teacherHours.get(dId) || 0;
                  const hR = teacherHours.get(rId) || 0;
                  if (Math.abs(netDurationDelta) > 0 || hD - hR <= posA.duration) continue;
                }
                if (isEligibleAtTier(mid, posA, tier, posB.id)) {
                  movePosition(posB, midId, rId);
                  movePosition(posA, dId, midId);
                  return true;
                }
              }
            }
          }
        }
      }
      return false;
    };

    // Equal-count duration balancing (strictly at tier 2 so rules are NEVER broken for hours tweaks)
    const tryDurationEqualizationSwap = (tier: 1 | 2): boolean => {
      for (const dId of donors) {
        const effD = getEffCount(dId);
        const hD = teacherHours.get(dId) || 0;
        if (hD <= minHours + 1) continue;
        const donor = teacherById.get(dId)!;
        const dPositions = [...(teacherPositions.get(dId) || [])];

        for (const rId of receivers) {
          if (rId === dId) continue;
          if (belhiaId && rId === belhiaId) continue;
          const effR = getEffCount(rId);
          const hR = teacherHours.get(rId) || 0;
          if (effR !== effD || hD - hR < 2) continue;
          const receiver = teacherById.get(rId)!;
          const rPositions = [...(teacherPositions.get(rId) || [])];

          for (const posD of dPositions) {
            for (const posR of rPositions) {
              const diff = posD.duration - posR.duration;
              if (diff <= 0 || diff >= hD - hR) continue;
              if (
                isEligibleAtTier(receiver, posD, tier, posR.id) &&
                isEligibleAtTier(donor, posR, tier, posD.id)
              ) {
                movePosition(posD, dId, rId);
                movePosition(posR, rId, dId);
                return true;
              }
            }
          }
        }
      }
      return false;
    };

    // 1) Strictly rule-compliant equalization first (tier 2)
    if (tryDirectTransferAtTier(2, false) || tryTwoStepChainAtTier(2, false)) {
      improved = true;
    }

    // 2) Only when a true duty-count gap >= 2 remains, progressively relax soft tiers (3 -> 4 -> 5)
    //    strictly with countGapOnly=true so effD - effR === 1 never triggers rule violations
    if (!improved && maxEff - minEff >= 2) {
      for (const tier of [3, 4, 5] as const) {
        if (tryDirectTransferAtTier(tier, true) || tryTwoStepChainAtTier(tier, true)) {
          improved = true;
          break;
        }
      }
    }

    // 3) Pure duration swap only at rule-strict tier 2
    if (!improved && maxHours - minHours >= 2) {
      if (tryDurationEqualizationSwap(2)) {
        improved = true;
      }
    }

    if (!improved) {
      break;
    }
  }

  // 4. Phase 3: Dedicated Rule-Repair Swap & Move Pass
  // Resolves any remaining avoidable specialty, maxOnePerDay, or oneDayOff violations
  // introduced by greedy ordering or count-gap closing, while strictly preserving duty-count fairness (max - min <= 1).
  const getTeacherPenaltyScore = (tId: string): number => {
    const teacher = teacherById.get(tId)!;
    const list = teacherPositions.get(tId) || [];
    let score = 0;

    const dateCounts = new Map<string, number>();
    for (const pos of list) {
      if (violatesOwnSubjectPeriod(teacher, pos)) score += 1000;
      else if (violatesHallSpecialty(teacher, pos)) score += 500;
      dateCounts.set(pos.date, (dateCounts.get(pos.date) || 0) + 1);
    }

    if (maxOnePerDay) {
      dateCounts.forEach(cnt => {
        if (cnt > 1) score += (cnt - 1) * 100;
      });
    }

    if (oneDayOff && allDates.length >= 2 && dateCounts.size >= allDates.length) {
      score += 10;
    }

    return score;
  };

  let curMinCount = Infinity;
  let curMaxCount = 0;
  for (const tId of teacherIds) {
    const c = teacherCount.get(tId) || 0;
    if (c < curMinCount) curMinCount = c;
    if (c > curMaxCount) curMaxCount = c;
  }

  const maxRepairIterations = Math.max(500, dutyPositions.length * 4);
  for (let iter = 0; iter < maxRepairIterations; iter++) {
    let repaired = false;

    for (const tA of teacherIds) {
      const scoreA = getTeacherPenaltyScore(tA);
      if (scoreA === 0) continue;

      const teacherA = teacherById.get(tA)!;
      const listA = [...(teacherPositions.get(tA) || [])];

      // 4a. Try 1-to-1 position swap with another teacher tB (preserves ALL teacher duty counts identically)
      for (const posA of listA) {
        const posAViolates =
          violatesSpecialty(teacherA, posA) ||
          violatesMaxOnePerDay(tA, posA, posA.id) ||
          (oneDayOff && allDates.length >= 2 && (teacherPositions.get(tA)?.length || 0) >= allDates.length);

        if (!posAViolates) continue;

        for (const tB of teacherIds) {
          if (tB === tA) continue;
          const teacherB = teacherById.get(tB)!;
          if (isTeacherAbsent(teacherB, posA)) continue;

          const scoreB = getTeacherPenaltyScore(tB);
          const beforePairScore = scoreA + scoreB;
          const listB = [...(teacherPositions.get(tB) || [])];

          for (const posB of listB) {
            if (hasTeacherConflict(tA, posB, posA.id) || isTeacherAbsent(teacherA, posB)) continue;
            if (hasTeacherConflict(tB, posA, posB.id)) continue;

            movePosition(posA, tA, tB);
            movePosition(posB, tB, tA);
            const afterPairScore = getTeacherPenaltyScore(tA) + getTeacherPenaltyScore(tB);

            if (afterPairScore < beforePairScore) {
              repaired = true;
              break;
            } else {
              // Revert swap
              movePosition(posB, tA, tB);
              movePosition(posA, tB, tA);
            }
          }
          if (repaired) break;
        }
        if (repaired) break;

        // 4b. Direct move from tA -> tB ONLY if duty count stays strictly inside [curMinCount, curMaxCount]
        const cA = teacherCount.get(tA) || 0;
        if (cA - 1 >= curMinCount) {
          for (const tB of teacherIds) {
            if (tB === tA) continue;
            const cB = teacherCount.get(tB) || 0;
            if (cB + 1 > curMaxCount) continue;
            if (belhiaId && tB === belhiaId && cB + 1 >= curMaxCount) continue;
            if (cB + 1 - (cA - 1) >= 2) continue;

            const teacherB = teacherById.get(tB)!;
            if (hasTeacherConflict(tB, posA) || isTeacherAbsent(teacherB, posA)) continue;

            const beforePairScore = scoreA + getTeacherPenaltyScore(tB);
            movePosition(posA, tA, tB);
            const afterPairScore = getTeacherPenaltyScore(tA) + getTeacherPenaltyScore(tB);

            if (afterPairScore < beforePairScore) {
              repaired = true;
              break;
            } else {
              movePosition(posA, tB, tA);
            }
          }
          if (repaired) break;
        }
      }

      if (repaired) break;
    }

    if (!repaired) break;
  }

  // 5. Construct final clean Assignment objects + Compliance Audit
  const assignments: Omit<Assignment, 'id'>[] = [];
  const finalStats: Record<string, number> = {};
  teachers.forEach(t => {
    if (t.id) finalStats[String(t.id)] = 0;
  });

  assignedTeacher.forEach((tId, posId) => {
    const pos = posById.get(posId);
    if (!pos || !pos.primaryExam?.id) return;

    assignments.push({
      examId: String(pos.primaryExam.id),
      teacherId: tId,
      hallId: pos.hallId,
      period: pos.period,
      date: pos.date,
    });

    finalStats[tId] = (finalStats[tId] || 0) + pos.duration;
  });

  // Independent Compliance Audit across final positions
  let absenceViolations = 0;
  let conflictViolations = 0;
  let specialtyViolations = 0;
  let ownSubjectPeriodViolations = 0;
  let maxOnePerDayViolations = 0;
  let oneDayOffViolations = 0;

  let auditMinDuties = Infinity;
  let auditMaxDuties = 0;

  for (const tId of teacherIds) {
    const t = teacherById.get(tId)!;
    const list = teacherPositions.get(tId) || [];
    if (list.length < auditMinDuties) auditMinDuties = list.length;
    if (list.length > auditMaxDuties) auditMaxDuties = list.length;

    const datesMap = new Map<string, number>();
    for (let i = 0; i < list.length; i++) {
      const p1 = list[i];
      if (isTeacherAbsent(t, p1)) absenceViolations++;
      if (violatesOwnSubjectPeriod(t, p1)) ownSubjectPeriodViolations++;
      if (violatesHallSpecialty(t, p1)) specialtyViolations++;

      datesMap.set(p1.date, (datesMap.get(p1.date) || 0) + 1);
      for (let j = i + 1; j < list.length; j++) {
        if (positionsOverlap(p1, list[j])) conflictViolations++;
      }
    }

    if (maxOnePerDay) {
      datesMap.forEach(cnt => {
        if (cnt > 1) maxOnePerDayViolations += cnt - 1;
      });
    }
    if (oneDayOff && allDates.length >= 2 && datesMap.size >= allDates.length) {
      oneDayOffViolations++;
    }
  }

  if (auditMinDuties === Infinity) auditMinDuties = 0;

  const uncoveredPositions = Math.max(0, dutyPositions.length - assignments.length);
  const isFullyCompliant =
    uncoveredPositions === 0 &&
    absenceViolations === 0 &&
    conflictViolations === 0 &&
    specialtyViolations === 0 &&
    ownSubjectPeriodViolations === 0 &&
    maxOnePerDayViolations === 0 &&
    oneDayOffViolations === 0 &&
    auditMaxDuties - auditMinDuties <= 1;

  return {
    assignments,
    stats: finalStats,
    compliance: {
      totalPositions: dutyPositions.length,
      assignedPositions: assignments.length,
      uncoveredPositions,
      absenceViolations,
      conflictViolations,
      specialtyViolations,
      ownSubjectPeriodViolations,
      maxOnePerDayViolations,
      oneDayOffViolations,
      minDuties: auditMinDuties,
      maxDuties: auditMaxDuties,
      isFullyCompliant,
    },
  };
}

