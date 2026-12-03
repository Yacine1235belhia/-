import { Teacher, Exam, Hall, Assignment, ExamGroup } from '../types';
import { AppLanguage, translateArabicText } from '../lib/translations';
import { buildTeacherScheduleRows, compactTimeKey, parseTimeRangeToMinutes } from '../lib/timings';
import { resolveHallExamsForSlot, formatHallSubjectsLabel, doesHallMatchExam } from '../lib/allocation';

export interface PrintSettings {
  institutionName: string;
  wilaya: string;
  schoolYear: string;
  selectedTerm: string;
  morningTime: string;
  afternoonTime: string;
  morningSlots?: string[];
  afternoonSlots?: string[];
  customExamTitle?: string;
  separateLevelTimings?: boolean;
  examGroups?: ExamGroup[];
  allExams?: Exam[];
}

export function getArabicDayName(dateStr: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-').map(Number);
  if (parts.length === 3 && !parts.some(isNaN)) {
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    const days = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    return days[date.getDay()];
  }
  return '';
}

// 1. Convocations Document HTML (Strictly 4 per page A4 portrait)
export function generateConvocationsHtml(
  cards: Array<{
    teacher: Teacher;
    sessionTitle: string;
    assignedSubjects: Array<{
      date: string;
      period: string;
      subject: string;
      hallName: string;
      timeRange?: string;
      levelLabel?: string;
    }>;
    weekDates: string[];
  }>,
  settings: PrintSettings
): string {
  // Chunk cards into groups of 4 per A4 page
  const pages: typeof cards[] = [];
  for (let i = 0; i < cards.length; i += 4) {
    pages.push(cards.slice(i, i + 4));
  }

  let pagesHtml = '';

  const renderSlotItems = (
    items: Array<{
      date: string;
      period: string;
      subject: string;
      hallName: string;
      timeRange?: string;
      levelLabel?: string;
    }>,
    compactMode: boolean
  ) => {
    if (items.length === 0) return '<span style="color:#aaa;">-</span>';
    return items
      .map((item) => {
        const isRes = item.hallName.includes('احتياط');
        const badgeStyle = isRes
          ? 'color:#b45309; background:#fef3c7; border-radius:3px; padding:1px 4px; display:inline-block;'
          : '';
        const timeLine = item.timeRange
          ? `<div style="font-size:${compactMode ? '6pt' : '6.8pt'}; font-family:monospace; color:#1e293b; font-weight:700; margin-top:1px;" dir="ltr">${item.timeRange}</div>`
          : '';
        return `
          <div style="${items.length > 1 ? 'margin:2px 0; border-bottom:1px dotted #cbd5e1; padding-bottom:1px;' : ''}">
            <div style="font-weight:800; font-size:${compactMode ? '8pt' : (items.length > 1 ? '8.5pt' : '9.5pt')}; color:#000; ${badgeStyle}">${item.hallName}</div>
            ${timeLine}
          </div>
        `;
      })
      .join('');
  };

  pages.forEach((pageCards, pageIdx) => {
    let cardsInPageHtml = '';

    pageCards.forEach((card, idx) => {
      const isLastInPage = idx === pageCards.length - 1;
      const scheduleRows = buildTeacherScheduleRows(
        card.assignedSubjects,
        settings.morningSlots && settings.morningSlots.length > 0 ? settings.morningSlots : settings.morningTime,
        settings.afternoonSlots && settings.afternoonSlots.length > 0 ? settings.afternoonSlots : settings.afternoonTime
      );
      const compactMode = scheduleRows.length > 2;
      const cellPad = compactMode ? '3px 3px' : '5px 3px';
      const thPad = compactMode ? '4px 3px' : '5px 3px';

      const bodyRowsHtml = scheduleRows.map((row) => {
        const rowCells = card.weekDates.map((d) => {
          const matched = card.assignedSubjects.filter((a) => {
            if (a.date !== d || a.period !== row.period) return false;
            if (!row.filterByTime) return true;
            return compactTimeKey(a.timeRange) === row.timeKey;
          });
          return `
            <td style="border:1.5px solid #000; padding:${cellPad}; vertical-align:middle; text-align:center; line-height:1.2;">
              ${renderSlotItems(matched, compactMode)}
            </td>
          `;
        }).join('');

        return `
          <tr>
            <td style="border:1.5px solid #000; padding:${cellPad}; background:#fafafa; font-weight:bold; font-size:${compactMode ? '7pt' : '7.5pt'}; text-align:center; vertical-align:middle; line-height:1.2;">
              <div style="font-weight:800;">${row.label}</div>
              <div style="font-family:monospace; font-size:${compactMode ? '5.8pt' : '6pt'}; margin-top:2px; color:#333; line-height:1.2;" dir="ltr">${row.timeRange}</div>
            </td>
            ${rowCells}
          </tr>
        `;
      }).join('');

      const headerDays = card.weekDates.map((d) => `
        <th style="border:1.5px solid #000; padding:${thPad}; background:#f3f4f6; text-align:center; vertical-align:middle; line-height:1.25;">
          <div style="font-size:8pt; font-weight:800; line-height:1.15;">${getArabicDayName(d)}</div>
          <div style="font-size:7pt; font-family:monospace; margin-top:1px; line-height:1.1; color:#333;" dir="ltr">${d}</div>
        </th>
      `).join('');

      cardsInPageHtml += `
        <div style="height: 6.7cm; max-height: 6.7cm; padding: 0.12cm 0.3cm; border-bottom: ${isLastInPage ? 'none' : '1.5px dashed #555'}; box-sizing: border-box; overflow: hidden; page-break-inside: avoid; break-inside: avoid; display: flex; flex-direction: column; justify-content: flex-start;">
          
          <!-- Top Institutional Header Table -->
          <table style="width:100%; border-bottom:2px solid #000; border-collapse:collapse; margin-bottom:${compactMode ? '5px' : '8px'};">
            <tr>
              <td style="text-align:right; font-size:8.5pt; font-weight:bold; line-height:1.5; vertical-align:bottom; padding:0 0 ${compactMode ? '4px' : '6px'} 0; border:none;">
                <div style="margin-bottom:2px; font-weight:800; color:#000;">الجمهورية الجزائرية الديمقراطية الشعبية — وزارة التربية الوطنية</div>
                <div style="font-weight:700; color:#111;">مديرية التربية لولاية ${settings.wilaya} | ${settings.institutionName}</div>
              </td>
              <td style="text-align:left; font-size:8.5pt; font-weight:bold; line-height:1.5; vertical-align:bottom; padding:0 0 ${compactMode ? '4px' : '6px'} 0; border:none; white-space:nowrap; color:#000;">
                السنة الدراسية: ${settings.schoolYear}
              </td>
            </tr>
          </table>

          <!-- Document Title & Teacher Name Table -->
          <table style="width:100%; margin-bottom:4px; border-collapse:collapse;">
            <tr>
              <td style="text-align:right; font-size:8.5pt; font-weight:bold; line-height:1.25; vertical-align:middle; border:none; padding:0;">
                استدعاء لحراسة: <span style="font-weight:800; text-decoration:underline;">${card.sessionTitle}</span>
              </td>
              <td style="text-align:left; font-size:8.5pt; font-weight:bold; line-height:1.25; vertical-align:middle; border:none; padding:0; white-space:nowrap;">
                الأستاذ(ة): <span style="font-size:9.5pt; font-weight:800; text-decoration:underline;">${card.teacher.name}</span>${card.teacher.specialty && card.teacher.specialty !== 'عام' ? ` (${card.teacher.specialty})` : ''}
              </td>
            </tr>
          </table>

          <!-- Timetable Matrix -->
          <table style="width:100%; border-collapse:collapse; text-align:center; font-size:7.5pt; margin:2px 0 0 0; table-layout:fixed;">
            <thead>
              <tr>
                <th style="border:1.5px solid #000; padding:${thPad}; width:78px; background:#f3f4f6; vertical-align:middle; text-align:center; line-height:1.25;">
                  <div style="font-size:8pt; font-weight:800;">الفترة والتوقيت</div>
                </th>
                ${headerDays}
              </tr>
            </thead>
            <tbody>
              ${bodyRowsHtml}
            </tbody>
          </table>

          <!-- Signatures Section - Placed IMMEDIATELY under the table -->
          <table style="width:100%; margin-top:6px; border-top:1.5px solid #000; border-collapse:collapse; letter-spacing:normal; word-spacing:normal;">
            <tr>
              <td style="text-align:right; font-size:8.5pt; font-weight:800; vertical-align:middle; border:none; padding:4px 0 0 0; width:50%; letter-spacing:normal; word-spacing:normal;">
                تأشيرة وتوقيع مدير المؤسسة
              </td>
              <td style="text-align:left; font-size:8.5pt; font-weight:800; vertical-align:middle; border:none; padding:4px 0 0 0; width:50%; letter-spacing:normal; word-spacing:normal;">
                تأشيرة وتوقيع الناظر
              </td>
            </tr>
          </table>

        </div>
      `;
    });

    const isLastPage = pageIdx === pages.length - 1;

    pagesHtml += `
      <div class="convocations-page" style="height:27.5cm; max-height:27.5cm; padding:0.2cm; box-sizing:border-box; display:flex; flex-direction:column; justify-content:flex-start; ${isLastPage ? '' : 'page-break-after:always; break-after:page;'}">
        ${cardsInPageHtml}
      </div>
    `;
  });

  return wrapHtmlPage(pagesHtml, `استدعاءات الحراسة (${cards.length} استدعاء)`, 'A4 portrait');
}

interface PrintTimeSlot {
  key: string;
  date: string;
  period: 'morning' | 'afternoon';
  timeRange: string;
  subjectsLabel: string;
  exams: Exam[];
  examIds: Set<string>;
}

function groupExamsByTimeSlot(exams: Exam[], settings: PrintSettings): PrintTimeSlot[] {
  const map = new Map<string, PrintTimeSlot>();

  exams.forEach(ex => {
    const tStr = ex.timeRange || (ex.period === 'morning' ? settings.morningTime : settings.afternoonTime);
    const tKey = compactTimeKey(tStr) || 'default';
    const key = `${ex.date}::${ex.period}::${tKey}`;

    if (!map.has(key)) {
      map.set(key, {
        key,
        date: ex.date,
        period: ex.period === 'afternoon' ? 'afternoon' : 'morning',
        timeRange: tStr,
        subjectsLabel: ex.subject || 'حراسة القاعات',
        exams: [ex],
        examIds: new Set(ex.id ? [String(ex.id)] : []),
      });
    } else {
      const slot = map.get(key)!;
      slot.exams.push(ex);
      if (ex.id) slot.examIds.add(String(ex.id));
    }
  });

  const slots = Array.from(map.values()).map(slot => {
    const subs = Array.from(new Set(slot.exams.map(e => e.subject).filter(Boolean)));
    let subjectsLabel = 'حراسة القاعات';
    if (subs.length === 1) {
      subjectsLabel = subs[0];
    } else if (subs.length === 2) {
      subjectsLabel = subs.join(' / ');
    } else if (subs.length > 2) {
      subjectsLabel = `${subs.slice(0, 2).join(' / ')} +${subs.length - 2}`;
    }
    return { ...slot, subjectsLabel };
  });

  return slots.sort((a, b) => {
    const dComp = a.date.localeCompare(b.date);
    if (dComp !== 0) return dComp;
    if (a.period !== b.period) return a.period === 'morning' ? -1 : 1;
    const pA = parseTimeRangeToMinutes(a.timeRange);
    const pB = parseTimeRangeToMinutes(b.timeRange);
    if (pA && pB && pA.start !== pB.start) return pA.start - pB.start;
    return a.timeRange.localeCompare(b.timeRange);
  });
}

// 2. Hall Proctoring Timetable (جدول توزيع الأساتذة على القاعات - قابل للضبط على صفحة واحدة)
export function generateHallTimetableHtml(
  halls: Hall[],
  exams: Exam[],
  assignments: Assignment[],
  teachers: Teacher[],
  settings: PrintSettings,
  orientation: 'landscape' | 'portrait' = 'landscape',
  fitOnePage: boolean = true
): string {
  const timeSlots = groupExamsByTimeSlot(exams, settings);
  const hallCount = halls.length;
  const slotCount = timeSlots.length;
  const isDense = fitOnePage && (hallCount > 15 || slotCount >= 8 || orientation === 'portrait');
  const isMedium = fitOnePage && (hallCount > 11 || slotCount >= 6);

  const fontSize = isDense ? '6.2pt' : (isMedium ? '7pt' : (fitOnePage ? '8pt' : '8.5pt'));
  const subFontSize = isDense ? '5.3pt' : (isMedium ? '6pt' : '6.8pt');
  const cellPadding = isDense ? '1.5px 2px' : (isMedium ? '2px 2.5px' : (fitOnePage ? '2.5px 3px' : '3px 4px'));
  const firstColWidth = slotCount >= 9 ? '11%' : (slotCount >= 6 ? '13%' : '15%');
  const slotColWidth = slotCount > 0
    ? `${(((100 - parseFloat(firstColWidth)) / slotCount)).toFixed(2)}%`
    : 'auto';
  const compactHeader = fitOnePage && (hallCount > 12 || slotCount >= 7);

  let thExams = timeSlots.map(slot => `
    <th style="width:${slotColWidth}; border:1px solid #000; padding:${cellPadding}; background:#f1f5f9; text-align:center; vertical-align:middle; word-break:break-word; overflow-wrap:break-word;">
      <div style="font-weight:800; font-size:${fontSize}; line-height:1.2;">${slot.subjectsLabel}</div>
      <div style="font-size:${subFontSize}; color:#334155; font-weight:700; line-height:1.15; margin-top:1px;">${getArabicDayName(slot.date)} ${slot.date} (${slot.period === 'morning' ? 'صباح' : 'مساء'})</div>
      <div style="font-size:${subFontSize}; color:#0369a1; font-family:monospace; font-weight:700; line-height:1.15;" dir="ltr">${slot.timeRange}</div>
    </th>
  `).join('');

  const allGroups = settings.examGroups || [];

  let rowsHtml = halls.map(hall => {
    const customCount = Number(hall.proctorsCount);
    const customLabel =
      Number.isFinite(customCount) && customCount >= 1
        ? customCount === 1
          ? `<div style="font-size:${subFontSize}; color:#b45309; font-weight:700; line-height:1.1;">(حارس واحد)</div>`
          : `<div style="font-size:${subFontSize}; color:#0369a1; font-weight:700; line-height:1.1;">(${customCount} حراس)</div>`
        : '';
    const hallLvl = hall.assignedLevel;
    const levelLabel =
      hallLvl === 'first'
        ? `<div style="font-size:${subFontSize}; color:#047857; font-weight:700; line-height:1.1;">(السنة الأولى 1ثا)</div>`
        : hallLvl === 'second'
        ? `<div style="font-size:${subFontSize}; color:#0369a1; font-weight:700; line-height:1.1;">(السنة الثانية 2ثا)</div>`
        : hallLvl === 'first_second'
        ? `<div style="font-size:${subFontSize}; color:#0f766e; font-weight:700; line-height:1.1;">(الأولى والثانية 1و2ثا)</div>`
        : hallLvl === 'third'
        ? `<div style="font-size:${subFontSize}; color:#6d28d9; font-weight:700; line-height:1.1;">(السنة الثالثة 3ثا)</div>`
        : '';

    const hallLinkedGroups = allGroups.filter(g => String(g.hallId || '') === String(hall.id));
    const cohortsLine = hallLinkedGroups.length > 0
      ? `<div style="font-size:${subFontSize}; color:#0f172a; font-weight:700; line-height:1.15; margin-top:1px; word-break:break-word;">${hallLinkedGroups.map(g => g.name).filter(Boolean).join(' + ')}</div>`
      : '';

    let cells = timeSlots.map(slot => {
      const hallAssigns = assignments.filter(a => String(a.hallId) === String(hall.id) && slot.examIds.has(String(a.examId)));
      const proctorNames = hallAssigns.map(a => {
        const t = teachers.find(t => String(t.id) === String(a.teacherId));
        return t ? t.name : 'غير محدد';
      });

      const slotHallExams = allGroups.length > 0 ? resolveHallExamsForSlot(hall, slot.exams, allGroups) : [];
      const hasNoExam = hallLinkedGroups.length > 0 && slotHallExams.length === 0;
      const hallSubjects = slotHallExams.length > 0 ? formatHallSubjectsLabel(slotHallExams) : '';
      const distinctSlotSubs = new Set(slot.exams.map(e => e.subject).filter(Boolean));
      const showSubjectHint = hallSubjects && (distinctSlotSubs.size > 1 || hallSubjects !== slot.subjectsLabel);

      return `
        <td style="border:1px solid #000; padding:${cellPadding}; font-size:${fontSize}; vertical-align:middle; text-align:center; word-break:break-word; overflow-wrap:break-word;">
          ${showSubjectHint && proctorNames.length > 0
            ? `<div style="font-size:${subFontSize}; color:#0369a1; font-weight:700; margin-bottom:1px; line-height:1.1;">${hallSubjects}</div>`
            : ''}
          ${proctorNames.length > 0 
            ? proctorNames.map(n => `<div style="font-weight:bold; margin:0.5px 0; line-height:1.2;">• ${n}</div>`).join('') 
            : hasNoExam
            ? `<span style="color:#94a3b8; font-size:${subFontSize};">بدون اختبار</span>`
            : '<span style="color:#94a3b8;">-</span>'}
        </td>
      `;
    }).join('');

    return `
      <tr>
        <td style="width:${firstColWidth}; border:1px solid #000; padding:${cellPadding}; background:#f8fafc; font-weight:bold; font-size:${fontSize}; text-align:center; word-break:break-word;">
          <div>${hall.name.includes('قاعة') ? hall.name : `قاعة ${hall.name}`}</div>
          ${cohortsLine}
          ${levelLabel}
          ${customLabel}
        </td>
        ${cells}
      </tr>
    `;
  }).join('');

  // Add Reserve Row to Hall Timetable
  let reserveCells = timeSlots.map(slot => {
    const reserveAssigns = assignments.filter(a => String(a.hallId) === 'reserve' && slot.examIds.has(String(a.examId)));
    const reserveNames = reserveAssigns.map(a => {
      const t = teachers.find(t => String(t.id) === String(a.teacherId));
      return t ? t.name : 'غير محدد';
    });

    return `
      <td style="border:1px solid #000; padding:${cellPadding}; font-size:${fontSize}; vertical-align:middle; text-align:center; background:#fffbeb; word-break:break-word;">
        ${reserveNames.length > 0 
          ? reserveNames.map(n => `<div style="font-weight:bold; color:#b45309; margin:0.5px 0; line-height:1.2;">🛡️ ${n}</div>`).join('') 
          : '<span style="color:#94a3b8;">-</span>'}
      </td>
    `;
  }).join('');

  const reserveRowHtml = `
    <tr style="border-top:2px solid #000; background:#fef3c7;">
      <td style="width:${firstColWidth}; border:1px solid #000; padding:${cellPadding}; font-weight:bold; font-size:${fontSize}; text-align:center; color:#92400e; background:#fef3c7; word-break:break-word;">
        حراس الاحتياط
      </td>
      ${reserveCells}
    </tr>
  `;

  const bodyContent = `
    <div style="text-align:center; margin-bottom:${compactHeader ? '6px' : '10px'}; border-bottom:2px solid #000; padding-bottom:${compactHeader ? '4px' : '7px'}; line-height:1.45;">
      <h2 style="margin:0 0 2px 0; font-size:${compactHeader ? '11.5px' : '13.5px'}; font-weight:800;">الجمهورية الجزائرية الديمقراطية الشعبية — وزارة التربية الوطنية</h2>
      <h3 style="margin:0 0 3px 0; font-size:${compactHeader ? '10.5px' : '12.5px'}; font-weight:700;">مديرية التربية لولاية ${settings.wilaya} | ${settings.institutionName}</h3>
      <h4 style="margin:3px 0 0 0; font-size:${compactHeader ? '12.5px' : '14.5px'}; font-weight:800; text-decoration:underline;">جدول توزيع الأساتذة الحراس حسب القاعات والاحتياط — ${settings.selectedTerm} (${settings.schoolYear})</h4>
    </div>

    <table style="width:100%; border-collapse:collapse; text-align:center; table-layout:fixed;">
      <thead>
        <tr>
          <th style="width:${firstColWidth}; border:1px solid #000; padding:${cellPadding}; background:#e2e8f0; font-size:${fontSize}; font-weight:bold; word-break:break-word;">القاعة / الاختبار</th>
          ${thExams}
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        ${reserveRowHtml}
      </tbody>
    </table>

    <table style="width:100%; margin-top:${compactHeader ? '6px' : '12px'}; margin-bottom:6px; border:none; border-top:1px solid #000; padding-top:${compactHeader ? '4px' : '8px'}; letter-spacing:normal; word-spacing:normal; page-break-inside:avoid; break-inside:avoid;">
      <tr>
        <td style="border:none; text-align:right; font-weight:800; font-size:${compactHeader ? '9.5px' : '11px'}; color:#000; width:50%; padding-right:12px; letter-spacing:normal; word-spacing:normal;">
          تأشيرة وتوقيع مدير المؤسسة
        </td>
        <td style="border:none; text-align:left; font-weight:800; font-size:${compactHeader ? '9.5px' : '11px'}; color:#000; width:50%; padding-left:12px; letter-spacing:normal; word-spacing:normal;">
          تأشيرة وتوقيع الناظر
        </td>
      </tr>
    </table>
  `;

  return wrapHtmlPage(
    bodyContent,
    'جدول توزيع القاعات والتفويجات',
    orientation === 'landscape' ? 'A4 landscape' : 'A4 portrait',
    fitOnePage
  );
}

// 3. Color-Coded Master Timetable Grid (الجدول العام الملون لجميع الأساتذة)
export function generateMasterGridHtml(
  teachers: Teacher[],
  exams: Exam[],
  assignments: Assignment[],
  halls: Hall[],
  settings: PrintSettings,
  orientation: 'landscape' | 'portrait' = 'landscape',
  fitOnePage: boolean = true
): string {
  const timeSlots = groupExamsByTimeSlot(exams, settings);

  const teacherCount = teachers.length;
  const slotCount = timeSlots.length;

  // Auto-fit font size and padding factoring in teachers count, columns count & orientation
  const isDense = fitOnePage && (teacherCount > 24 || slotCount >= 8 || orientation === 'portrait');
  const fontSize = isDense ? '5.8pt' : (fitOnePage ? (teacherCount > 16 || slotCount >= 6 ? '6.8pt' : '7.8pt') : (teacherCount > 25 ? '7pt' : '9pt'));
  const subFontSize = isDense ? '5pt' : (fitOnePage ? '5.8pt' : '7pt');
  const cellPadding = isDense ? '1px 1.5px' : (fitOnePage ? '1.5px 2px' : '3px 4px');

  const colors = [
    { bg: '#dbeafe', text: '#1e40af' }, // blue
    { bg: '#f3e8ff', text: '#6b21a8' }, // purple
    { bg: '#dcfce7', text: '#166534' }, // green
    { bg: '#ffedd5', text: '#9a3412' }, // orange
    { bg: '#fce7f3', text: '#9d174d' }, // pink
    { bg: '#e0e7ff', text: '#3730a3' }, // indigo
    { bg: '#ccfbf1', text: '#115e59' }, // teal
    { bg: '#fef3c7', text: '#92400e' }  // yellow
  ];

  const hallColorMap: Record<string, { bg: string; text: string }> = {};
  halls.forEach((h, i) => {
    hallColorMap[h.id || h.name] = colors[i % colors.length];
  });

  const numW = '2.5%';
  const nameW = slotCount >= 8 ? '13%' : '15%';
  const specW = slotCount >= 8 ? '8%' : '9.5%';
  const slotW = slotCount > 0
    ? `${(((100 - 2.5 - parseFloat(nameW) - parseFloat(specW)) / slotCount)).toFixed(2)}%`
    : 'auto';

  let thExams = timeSlots.map(slot => `
    <th style="width:${slotW}; border:1px solid #000; padding:${cellPadding}; background:#f1f5f9; text-align:center; word-break:break-word;">
      <div style="font-weight:bold; font-size:${fontSize}; line-height:1.15;">${slot.subjectsLabel}</div>
      <div style="font-size:${subFontSize}; color:#475569; line-height:1.1;">${getArabicDayName(slot.date)} ${slot.date} (${slot.period === 'morning' ? 'صباح' : 'مساء'})</div>
      <div style="font-size:${subFontSize}; color:#0369a1; font-family:monospace; font-weight:700; line-height:1.1;" dir="ltr">${slot.timeRange}</div>
    </th>
  `).join('');

  let rowsHtml = teachers.map((t, idx) => {
    let cells = timeSlots.map(slot => {
      const assign = assignments.find(a => String(a.teacherId) === String(t.id) && slot.examIds.has(String(a.examId)));
      if (!assign) return `<td style="border:1px solid #000; padding:${cellPadding}; text-align:center; color:#cbd5e1; font-size:${fontSize};">-</td>`;

      if (assign.hallId === 'reserve') {
        return `
          <td style="border:1px solid #000; padding:${cellPadding}; text-align:center; vertical-align:middle; background:#fffbeb; word-break:break-word;">
            <div style="background:#fef3c7; color:#92400e; font-weight:bold; font-size:${fontSize}; padding:1px 2px; border-radius:3px; border:1px solid #f59e0b; line-height:1.15;">
              احتياط
            </div>
          </td>
        `;
      }

      const hall = halls.find(h => String(h.id) === String(assign.hallId));
      const hallName = hall ? (hall.name.includes('قاعة') ? hall.name : `قاعة ${hall.name}`) : 'محذوفة';
      const color = hallColorMap[assign.hallId] || { bg: '#e2e8f0', text: '#0f172a' };

      return `
        <td style="border:1px solid #000; padding:${cellPadding}; text-align:center; vertical-align:middle; word-break:break-word;">
          <div style="background:${color.bg}; color:${color.text}; font-weight:bold; font-size:${fontSize}; padding:1px 2px; border-radius:3px; border:1px solid rgba(0,0,0,0.1); line-height:1.15;">
            ${hallName}
          </div>
        </td>
      `;
    }).join('');

    return `
      <tr>
        <td style="width:${numW}; border:1px solid #000; padding:${cellPadding}; font-weight:bold; font-size:${fontSize}; text-align:center; background:#f8fafc;">${idx + 1}</td>
        <td style="width:${nameW}; border:1px solid #000; padding:${cellPadding}; font-weight:bold; font-size:${fontSize}; text-align:right; word-break:break-word;">${t.name}</td>
        <td style="width:${specW}; border:1px solid #000; padding:${cellPadding}; font-size:${subFontSize}; text-align:right; color:#475569; word-break:break-word;">${t.specialty && t.specialty !== 'عام' ? t.specialty : ''}</td>
        ${cells}
      </tr>
    `;
  }).join('');

  const bodyContent = `
    <div style="text-align:center; margin-bottom:${fitOnePage ? '6px' : '12px'}; border-bottom:2px solid #000; padding-bottom:${fitOnePage ? '4px' : '8px'}; line-height:1.45;">
      <h2 style="margin:0 0 2px 0; font-size:${fitOnePage ? '11.5px' : '13px'}; font-weight:800;">الجمهورية الجزائرية الديمقراطية الشعبية — وزارة التربية الوطنية</h2>
      <h3 style="margin:0 0 3px 0; font-size:${fitOnePage ? '10.5px' : '12px'}; font-weight:700;">مديرية التربية لولاية ${settings.wilaya} | ${settings.institutionName}</h3>
      <h4 style="margin:3px 0 0 0; font-size:${fitOnePage ? '12.5px' : '14px'}; font-weight:800; text-decoration:underline;">الجدول العام الملون لحراسة الأساتذة — ${settings.selectedTerm} (${settings.schoolYear})</h4>
    </div>

    <table style="width:100%; border-collapse:collapse; table-layout:fixed;">
      <thead>
        <tr>
          <th style="width:${numW}; border:1px solid #000; padding:${cellPadding}; background:#e2e8f0; font-size:${fontSize};">#</th>
          <th style="width:${nameW}; border:1px solid #000; padding:${cellPadding}; background:#e2e8f0; font-size:${fontSize}; text-align:right;">اسم ولقب الأستاذ</th>
          <th style="width:${specW}; border:1px solid #000; padding:${cellPadding}; background:#e2e8f0; font-size:${fontSize}; text-align:right;">التخصص</th>
          ${thExams}
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <table style="width:100%; margin-top:${fitOnePage ? '6px' : '12px'}; margin-bottom:6px; border:none; border-top:1px solid #000; padding-top:6px; letter-spacing:normal; word-spacing:normal; page-break-inside:avoid; break-inside:avoid;">
      <tr>
        <td style="border:none; text-align:right; font-weight:800; font-size:${fitOnePage ? '9.5px' : '10.5px'}; color:#000; width:50%; padding-right:10px; letter-spacing:normal; word-spacing:normal;">
          تأشيرة وتوقيع مدير المؤسسة
        </td>
        <td style="border:none; text-align:left; font-weight:800; font-size:${fitOnePage ? '9.5px' : '10.5px'}; color:#000; width:50%; padding-left:10px; letter-spacing:normal; word-spacing:normal;">
          تأشيرة وتوقيع الناظر
        </td>
      </tr>
    </table>
  `;

  return wrapHtmlPage(
    bodyContent,
    'الجدول العام الملون لجميع الأساتذة',
    orientation === 'landscape' ? 'A4 landscape' : 'A4 portrait',
    fitOnePage
  );
}

// 4A. Daily Attendance & Signature Sheet BY DAY (محضر الحضور والإمضاء اليومي بالأيام يظهر كل القاعات وأسماء الحراس وخانة الإمضاء)
export function generateDailySignSheetByDayHtml(
  date: string,
  periodFilter: 'all' | 'morning' | 'afternoon',
  halls: Hall[],
  exams: Exam[],
  assignments: Assignment[],
  teachers: Teacher[],
  settings: PrintSettings
): string {
  const allGroups = settings.examGroups || [];
  const dayName = getArabicDayName(date);
  const dayExams = exams.filter(ex => ex.date === date);

  const periodsToRender: Array<'morning' | 'afternoon'> = [];
  if (periodFilter === 'morning' || periodFilter === 'all') {
    if (
      dayExams.some(ex => ex.period !== 'afternoon') ||
      assignments.some(a => a.date === date && a.period !== 'afternoon') ||
      periodFilter === 'morning'
    ) {
      periodsToRender.push('morning');
    }
  }
  if (periodFilter === 'afternoon' || periodFilter === 'all') {
    if (
      dayExams.some(ex => ex.period === 'afternoon') ||
      assignments.some(a => a.date === date && a.period === 'afternoon') ||
      periodFilter === 'afternoon'
    ) {
      periodsToRender.push('afternoon');
    }
  }
  if (periodsToRender.length === 0) {
    periodsToRender.push(periodFilter === 'afternoon' ? 'afternoon' : 'morning');
  }

  const sortedHalls = [...halls]
    .filter(h => h.assignedLevel !== 'excluded')
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar', { numeric: true }));

  const sectionsHtml = periodsToRender.map((period, pIdx) => {
    const periodLabel = period === 'morning' ? 'الفترة الصباحية' : 'الفترة المسائية';
    const defaultTime = period === 'morning' ? settings.morningTime : settings.afternoonTime;
    const periodExams = dayExams.filter(ex => (period === 'afternoon' ? ex.period === 'afternoon' : ex.period !== 'afternoon'));
    const periodExamIds = new Set(periodExams.map(ex => String(ex.id)));

    const periodTimes = Array.from(
      new Set(
        periodExams
          .map(ex => ex.timeRange || defaultTime)
          .filter(Boolean)
      )
    );
    const periodTimeDisplay = periodTimes.length > 0 ? periodTimes.join(' | ') : defaultTime;

    let rowIndex = 0;
    const hallTableRowsHtml = sortedHalls.map(hall => {
      const hallDisplayName = hall.name.includes('قاعة') ? hall.name : `قاعة ${hall.name}`;
      const cohortsLabel = allGroups
        .filter(g => String(g.hallId || '') === String(hall.id))
        .map(g => g.name)
        .filter(Boolean)
        .join(' + ');

      const hallMatchingExams = allGroups.length > 0
        ? resolveHallExamsForSlot(hall, periodExams, allGroups)
        : periodExams.filter(ex => doesHallMatchExam(hall, ex));

      const hallSubjects = formatHallSubjectsLabel(hallMatchingExams);
      const hallTimeRange = hallMatchingExams[0]?.timeRange || periodTimeDisplay;

      const hallAssigns = assignments.filter(a => {
        if (String(a.hallId) !== String(hall.id)) return false;
        if (a.date !== date) return false;
        const aPeriod = a.period === 'afternoon' ? 'afternoon' : 'morning';
        if (aPeriod !== period) return false;
        if (periodExamIds.size > 0 && a.examId) {
          return periodExamIds.has(String(a.examId));
        }
        return true;
      });

      const hasGroupsConfigured = allGroups.some(g => String(g.hallId || '') === String(hall.id));
      const noExamInHall = hasGroupsConfigured && hallMatchingExams.length === 0 && hallAssigns.length === 0;

      if (hallAssigns.length === 0) {
        rowIndex += 1;
        return `
          <tr style="${noExamInHall ? 'background:#f8fafc; color:#64748b;' : ''}">
            <td style="border:1px solid #000; padding:4px; text-align:center; font-weight:bold; font-size:9.5px;">${rowIndex}</td>
            <td style="border:1px solid #000; padding:4px; text-align:center; font-weight:800; font-size:10px; background:#f8fafc;">
              <div>${hallDisplayName}</div>
              ${cohortsLabel ? `<div style="font-size:7.8px; color:#334155; font-weight:700; margin-top:1px;">${cohortsLabel}</div>` : ''}
            </td>
            <td style="border:1px solid #000; padding:4px; text-align:center; font-size:9px;">
              ${noExamInHall
                ? '<span style="color:#64748b; font-weight:700;">بدون اختبار</span>'
                : `<div style="font-weight:700; color:#0f172a;">${hallSubjects || 'حراسة عامة'}</div><div style="font-size:8px; font-family:monospace; color:#0369a1;" dir="ltr">${hallTimeRange}</div>`}
            </td>
            <td style="border:1px solid #000; padding:4px; text-align:right; font-size:9.5px; color:#64748b; font-style:italic;">
              ${noExamInHall ? '—' : 'غير مسند لحارس'}
            </td>
            <td style="border:1px solid #000; padding:4px; text-align:right; font-size:9px; color:#475569;"></td>
            <td style="border:1px solid #000; padding:4px; height:26px;"></td>
          </tr>
        `;
      }

      return hallAssigns.map((assign, aIdx) => {
        rowIndex += 1;
        const teacher = teachers.find(t => String(t.id) === String(assign.teacherId));
        const spec = teacher?.specialty && teacher.specialty !== 'عام' ? teacher.specialty : '';
        const assignExam = periodExams.find(ex => String(ex.id) === String(assign.examId));
        const subjectText = hallSubjects || assignExam?.subject || 'حراسة عامة';
        const timeText = assignExam?.timeRange || hallTimeRange;

        return `
          <tr>
            <td style="border:1px solid #000; padding:4px; text-align:center; font-weight:bold; font-size:9.5px;">${rowIndex}</td>
            ${aIdx === 0 ? `
              <td rowspan="${hallAssigns.length}" style="border:1px solid #000; padding:4px; text-align:center; vertical-align:middle; font-weight:800; font-size:10px; background:#f8fafc;">
                <div>${hallDisplayName}</div>
                ${cohortsLabel ? `<div style="font-size:7.8px; color:#334155; font-weight:700; margin-top:1px;">${cohortsLabel}</div>` : ''}
              </td>
              <td rowspan="${hallAssigns.length}" style="border:1px solid #000; padding:4px; text-align:center; vertical-align:middle; font-size:9px;">
                <div style="font-weight:700; color:#0f172a;">${subjectText}</div>
                <div style="font-size:8px; font-family:monospace; color:#0369a1; margin-top:1px;" dir="ltr">${timeText}</div>
              </td>
            ` : ''}
            <td style="border:1px solid #000; padding:4px 6px; text-align:right; font-weight:800; font-size:10px; color:#000;">
              ${teacher?.name || 'محذوف'}
            </td>
            <td style="border:1px solid #000; padding:4px 6px; text-align:right; font-size:9px; color:#334155;">
              ${spec}
            </td>
            <td style="border:1px solid #000; padding:4px; height:26px;"></td>
          </tr>
        `;
      }).join('');
    }).join('');

    const reserveAssigns = assignments.filter(a => {
      if (String(a.hallId) !== 'reserve') return false;
      if (a.date !== date) return false;
      const aPeriod = a.period === 'afternoon' ? 'afternoon' : 'morning';
      if (aPeriod !== period) return false;
      if (periodExamIds.size > 0 && a.examId) {
        return periodExamIds.has(String(a.examId));
      }
      return true;
    });

    // Deduplicate reserve teachers if multiple exams share the same slot
    const seenReserveTeachers = new Set<string>();
    const uniqueReserveAssigns = reserveAssigns.filter(a => {
      const tid = String(a.teacherId);
      if (seenReserveTeachers.has(tid)) return false;
      seenReserveTeachers.add(tid);
      return true;
    });

    const reserveRowsHtml = uniqueReserveAssigns.map((assign, rIdx) => {
      const teacher = teachers.find(t => String(t.id) === String(assign.teacherId));
      const spec = teacher?.specialty && teacher.specialty !== 'عام' ? teacher.specialty : '';
      return `
        <tr style="background:#fffbeb;">
          <td style="border:1px solid #000; padding:4px; text-align:center; font-weight:bold; font-size:9.5px; color:#92400e;">احتياط ${rIdx + 1}</td>
          <td style="border:1px solid #000; padding:4px; text-align:center; font-weight:800; font-size:9.5px; background:#fef3c7; color:#92400e;">حارس احتياط</td>
          <td style="border:1px solid #000; padding:4px; text-align:center; font-family:monospace; font-size:8.5px; color:#0369a1;" dir="ltr">${periodTimeDisplay}</td>
          <td style="border:1px solid #000; padding:4px 6px; text-align:right; font-weight:800; font-size:10px; color:#92400e;">${teacher?.name || 'محذوف'}</td>
          <td style="border:1px solid #000; padding:4px 6px; text-align:right; font-size:9px; color:#334155;">${spec}</td>
          <td style="border:1px solid #000; padding:4px; height:26px;"></td>
        </tr>
      `;
    }).join('');

    return `
      <div style="${pIdx > 0 ? 'margin-top:14px; page-break-before:auto;' : ''}">
        <div style="display:flex; justify-content:space-between; align-items:center; background:#e2e8f0; border:1px solid #000; border-bottom:none; padding:5px 10px; font-weight:800; font-size:11px;">
          <span>${periodLabel} — يوم ${dayName} (${date})</span>
          <span style="font-family:monospace; color:#0369a1; font-size:10px;" dir="ltr">${periodTimeDisplay}</span>
        </div>

        <table style="width:100%; border-collapse:collapse; margin-bottom:8px;">
          <thead>
            <tr style="background:#f1f5f9; font-size:9.5px;">
              <th style="border:1px solid #000; padding:4px; width:34px; text-align:center;">#</th>
              <th style="border:1px solid #000; padding:4px; width:105px; text-align:center;">القاعة والأفواج</th>
              <th style="border:1px solid #000; padding:4px; width:115px; text-align:center;">المادة / التوقيت</th>
              <th style="border:1px solid #000; padding:4px; text-align:right;">اسم ولقب الأستاذ الحارس</th>
              <th style="border:1px solid #000; padding:4px; width:105px; text-align:right;">التخصص</th>
              <th style="border:1px solid #000; padding:4px; width:135px; text-align:center;">الإمضاء</th>
            </tr>
          </thead>
          <tbody>
            ${hallTableRowsHtml || `
              <tr>
                <td colspan="6" style="border:1px solid #000; padding:10px; text-align:center; color:#64748b; font-weight:bold;">
                  لا توجد قاعات مفعلة لهذه الفترة.
                </td>
              </tr>
            `}
            ${reserveRowsHtml}
          </tbody>
        </table>
      </div>
    `;
  }).join('');

  const periodFilterLabel =
    periodFilter === 'morning'
      ? 'الفترة الصباحية'
      : periodFilter === 'afternoon'
      ? 'الفترة المسائية'
      : 'الفترتين الصباحية والمسائية';

  const bodyContent = `
    <div style="text-align:center; margin-bottom:10px; border-bottom:2px solid #000; padding-bottom:7px; line-height:1.5;">
      <h2 style="margin:0 0 3px 0; font-size:13.5px; font-weight:800;">الجمهورية الجزائرية الديمقراطية الشعبية — وزارة التربية الوطنية</h2>
      <h3 style="margin:0 0 4px 0; font-size:12.5px; font-weight:700;">مديرية التربية لولاية ${settings.wilaya} | ${settings.institutionName}</h3>
      <h4 style="margin:4px 0 0 0; font-size:14.5px; font-weight:800; text-decoration:underline;">
        محضر حضور وإمضاء الأساتذة الحراس — يوم ${dayName} (${date})
      </h4>
      <div style="font-size:10px; font-weight:bold; margin-top:3px; color:#1e293b;">
        ${settings.selectedTerm} (${settings.schoolYear}) • ${periodFilterLabel} • عدد القاعات: ${sortedHalls.length}
      </div>
    </div>

    ${sectionsHtml}

    <table style="width:100%; margin-top:14px; margin-bottom:10px; border:none; border-top:1px solid #000; padding-top:8px; letter-spacing:normal; word-spacing:normal; page-break-inside:avoid; break-inside:avoid;">
      <tr>
        <td style="border:none; text-align:right; font-weight:800; font-size:11px; color:#000; width:50%; padding-right:10px; letter-spacing:normal; word-spacing:normal;">
          تأشيرة وتوقيع مدير المؤسسة
        </td>
        <td style="border:none; text-align:left; font-weight:800; font-size:11px; color:#000; width:50%; padding-left:10px; letter-spacing:normal; word-spacing:normal;">
          تأشيرة وتوقيع الناظر
        </td>
      </tr>
    </table>
  `;

  return wrapHtmlPage(bodyContent, `محضر إمضاء الحراس - ${dayName} ${date}`, 'A4 portrait', false);
}

// 4B. Daily Attendance & Signature Sheet by Exam Subject (legacy helper preserved)
export function generateDailySignSheetHtml(
  exam: Exam,
  assignments: Assignment[],
  teachers: Teacher[],
  halls: Hall[],
  settings: PrintSettings
): string {
  const timeSlot = exam.timeRange || (exam.period === 'morning' ? settings.morningTime : settings.afternoonTime);
  const targetTimeKey = compactTimeKey(timeSlot);
  const allGroups = settings.examGroups || [];
  const allExams = settings.allExams || [];

  const examAssigns = assignments.filter(a => {
    if (String(a.examId) === String(exam.id)) return true;
    if (a.date !== exam.date || a.period !== exam.period) return false;

    const assignedExam = allExams.find(e => String(e.id) === String(a.examId));
    if (assignedExam && targetTimeKey) {
      const assignedTimeKey = compactTimeKey(
        assignedExam.timeRange || (assignedExam.period === 'morning' ? settings.morningTime : settings.afternoonTime)
      );
      if (assignedTimeKey && assignedTimeKey !== targetTimeKey) return false;
    }

    if (a.hallId === 'reserve') {
      return allExams.length > 0;
    }

    if (allGroups.length > 0) {
      const hall = halls.find(h => String(h.id) === String(a.hallId));
      if (hall) {
        return resolveHallExamsForSlot(hall, [exam], allGroups).length > 0;
      }
    }
    return false;
  });
  
  const hallAssigns = examAssigns.filter(a => a.hallId !== 'reserve').map(a => {
    const t = teachers.find(teacher => String(teacher.id) === String(a.teacherId));
    const h = halls.find(hall => String(hall.id) === String(a.hallId));
    const cohortsLabel = allGroups
      .filter(g => String(g.hallId || '') === String(a.hallId))
      .map(g => g.name)
      .filter(Boolean)
      .join(' + ');
    return { assignment: a, teacher: t, hall: h, cohortsLabel };
  }).sort((a, b) => {
    const hA = a.hall?.name || '';
    const hB = b.hall?.name || '';
    return hA.localeCompare(hB, 'ar', { numeric: true });
  });

  const reserveAssigns = examAssigns.filter(a => a.hallId === 'reserve').map(a => {
    const t = teachers.find(teacher => String(teacher.id) === String(a.teacherId));
    return { assignment: a, teacher: t };
  });

  let hallRowsHtml = hallAssigns.map((item, idx) => `
    <tr>
      <td style="border:1px solid #000; padding:4px; text-align:center; font-weight:bold; font-size:10px;">${idx + 1}</td>
      <td style="border:1px solid #000; padding:4px; font-weight:bold; font-size:10.5px;">${item.teacher?.name || 'محذوف'}</td>
      <td style="border:1px solid #000; padding:4px; font-size:9.5px; color:#334155;">${item.teacher?.specialty && item.teacher.specialty !== 'عام' ? item.teacher.specialty : ''}</td>
      <td style="border:1px solid #000; padding:4px; text-align:center; font-weight:bold; font-size:10.5px; background:#f8fafc;">
        <div>${item.hall?.name ? (item.hall.name.includes('قاعة') ? item.hall.name : `قاعة ${item.hall.name}`) : 'غير محددة'}</div>
        ${item.cohortsLabel ? `<div style="font-size:8px; color:#334155; font-weight:600; margin-top:1px;">${item.cohortsLabel}</div>` : ''}
      </td>
      <td style="border:1px solid #000; padding:4px; text-align:center; font-family:monospace; font-size:9.5px;" dir="ltr">${timeSlot}</td>
      <td style="border:1px solid #000; padding:4px; height:28px;"></td>
    </tr>
  `).join('');

  let reserveRowsHtml = reserveAssigns.map((item, idx) => `
    <tr style="background:#fffbeb;">
      <td style="border:1px solid #000; padding:4px; text-align:center; font-weight:bold; font-size:10px; color:#92400e;">احتياط ${idx + 1}</td>
      <td style="border:1px solid #000; padding:4px; font-weight:bold; font-size:10.5px; color:#92400e;">${item.teacher?.name || 'محذوف'}</td>
      <td style="border:1px solid #000; padding:4px; font-size:9.5px; color:#334155;">${item.teacher?.specialty && item.teacher.specialty !== 'عام' ? item.teacher.specialty : ''}</td>
      <td style="border:1px solid #000; padding:4px; text-align:center; font-weight:bold; font-size:9.5px; background:#fef3c7; color:#92400e;">
        حارس احتياط
      </td>
      <td style="border:1px solid #000; padding:4px; text-align:center; font-family:monospace; font-size:9.5px;" dir="ltr">${timeSlot}</td>
      <td style="border:1px solid #000; padding:4px; height:28px;"></td>
    </tr>
  `).join('');

  const bodyContent = `
    <div style="text-align:center; margin-bottom:12px; border-bottom:2px solid #000; padding-bottom:8px; line-height:1.6;">
      <h2 style="margin:0 0 4px 0; font-size:14px; font-weight:800; line-height:1.5;">الجمهورية الجزائرية الديمقراطية الشعبية — وزارة التربية الوطنية</h2>
      <h3 style="margin:0 0 6px 0; font-size:13px; font-weight:700; line-height:1.5;">مديرية التربية لولاية ${settings.wilaya} | ${settings.institutionName}</h3>
      <h4 style="margin:6px 0 0 0; font-size:15px; font-weight:800; text-decoration:underline; line-height:1.5;">
        محضر حضور وإمضاء الأساتذة الحراس — مادة: <span style="color:#0f172a;">${exam.subject}</span>
      </h4>
      <div style="font-size:10.5px; font-weight:bold; margin-top:4px; display:flex; justify-content:center; gap:20px;">
        <span>التاريخ: ${getArabicDayName(exam.date)} ${exam.date}</span>
        <span>الفترة: ${exam.period === 'morning' ? 'صباحية' : 'مسائية'} (${timeSlot})</span>
        <span>المدة: ${exam.duration} ساعة</span>
      </div>
    </div>

    <table style="width:100%; border-collapse:collapse; margin-bottom: 10px;">
      <thead>
        <tr style="background:#e2e8f0; font-size:9.5px;">
          <th style="border:1px solid #000; padding:4px; width:35px; text-align:center;">#</th>
          <th style="border:1px solid #000; padding:4px; text-align:right;">اسم ولقب الأستاذ الحارس</th>
          <th style="border:1px solid #000; padding:4px; text-align:right; width:120px;">مادة التخصص</th>
          <th style="border:1px solid #000; padding:4px; text-align:center; width:100px;">القاعة المكلف بها</th>
          <th style="border:1px solid #000; padding:4px; text-align:center; width:100px;">التوقيت</th>
          <th style="border:1px solid #000; padding:4px; text-align:center; width:130px;">إمضاء الحضور بالمركز</th>
        </tr>
      </thead>
      <tbody>
        ${hallRowsHtml.length > 0 ? hallRowsHtml : `
          <tr>
            <td colspan="6" style="border:1px solid #000; padding:10px; text-align:center; color:#64748b; font-weight:bold;">
              لا يوجد أساتذة مكلفون بقاعات هذه المادة.
            </td>
          </tr>
        `}
      </tbody>
    </table>

    ${reserveRowsHtml.length > 0 ? `
      <div style="font-weight:bold; font-size:10.5px; margin: 8px 0 3px 0; color:#92400e;">
        قائمة الأساتذة المكلفين بالحراسة الاحتياطية لهذه الفترة:
      </div>
      <table style="width:100%; border-collapse:collapse; margin-bottom: 12px;">
        <thead>
          <tr style="background:#fef3c7; font-size:9.5px;">
            <th style="border:1px solid #000; padding:4px; width:65px; text-align:center;">الصفة</th>
            <th style="border:1px solid #000; padding:4px; text-align:right;">اسم ولقب أستاذ الاحتياط</th>
            <th style="border:1px solid #000; padding:4px; text-align:right; width:120px;">مادة التخصص</th>
            <th style="border:1px solid #000; padding:4px; text-align:center; width:100px;">المهمة المسندة</th>
            <th style="border:1px solid #000; padding:4px; text-align:center; width:100px;">التوقيت</th>
            <th style="border:1px solid #000; padding:4px; text-align:center; width:130px;">إمضاء الحضور بالمركز</th>
          </tr>
        </thead>
        <tbody>
          ${reserveRowsHtml}
        </tbody>
      </table>
    ` : ''}

    <table style="width:100%; margin-top:16px; margin-bottom:12px; border:none; border-top:1px solid #000; padding-top:8px; letter-spacing:normal; word-spacing:normal; page-break-inside:avoid; break-inside:avoid;">
      <tr>
        <td style="border:none; text-align:right; font-weight:800; font-size:11px; color:#000; width:50%; padding-right:10px; letter-spacing:normal; word-spacing:normal;">
          تأشيرة وتوقيع مدير المؤسسة
        </td>
        <td style="border:none; text-align:left; font-weight:800; font-size:11px; color:#000; width:50%; padding-left:10px; letter-spacing:normal; word-spacing:normal;">
          تأشيرة وتوقيع الناظر
        </td>
      </tr>
    </table>
  `;

  return wrapHtmlPage(bodyContent, `محضر حضور - ${exam.subject}`, 'A4 portrait');
}

// Wrapper to create clean printable HTML with standard Cairo font & optional single-page auto-fit
function wrapHtmlPage(
  contentHtml: string,
  title: string,
  pageFormat: 'A4 portrait' | 'A4 landscape',
  fitOnePage: boolean = false
): string {
  const isLandscape = pageFormat === 'A4 landscape';

  const autoFitScript = fitOnePage
    ? `
      <script>
        (function () {
          function applyFitToOnePage() {
            var page = document.querySelector('.page');
            if (!page) return;
            page.style.zoom = '1';
            var maxW = ${isLandscape ? 1065 : 745};
            var maxH = ${isLandscape ? 725 : 1045};
            var rect = page.getBoundingClientRect();
            var contentW = Math.max(page.scrollWidth || 0, rect.width || 0);
            var contentH = Math.max(page.scrollHeight || 0, rect.height || 0);
            if (contentW <= 0 || contentH <= 0) return;
            var scaleW = maxW / contentW;
            var scaleH = maxH / contentH;
            var scale = Math.min(1, scaleW, scaleH);
            if (scale < 0.995) {
              page.style.zoom = scale.toFixed(4);
            }
          }
          if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', applyFitToOnePage);
          } else {
            applyFitToOnePage();
          }
          window.addEventListener('load', applyFitToOnePage);
          window.addEventListener('beforeprint', applyFitToOnePage);
        })();
      </script>
    `
    : '';

  return `
    <!DOCTYPE html>
    <html dir="rtl" lang="ar">
    <head>
      <meta charset="utf-8">
      <title>${title}</title>
      <style>
        * { box-sizing: border-box; }
        html, body {
          font-family: 'Cairo', system-ui, -apple-system, 'Segoe UI', Roboto, Tahoma, Geneva, sans-serif !important;
          margin: 0;
          padding: 0;
          background: #ffffff !important;
          color: #000000 !important;
          direction: rtl;
          width: 100%;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        @page {
          size: ${isLandscape ? 'A4 landscape' : 'A4 portrait'};
          margin: 0.3cm 0.4cm;
        }
        .page {
          width: 100%;
          margin: 0 auto;
          background: #ffffff;
          padding: 0.2cm 0.3cm;
          ${fitOnePage ? 'page-break-inside: avoid; break-inside: avoid;' : ''}
        }
        thead { display: table-header-group; }
        tr { page-break-inside: avoid; break-inside: avoid; }
        button, nav, header, footer, .print-hidden, .print\\:hidden {
          display: none !important;
        }
        @media print {
          body { background: #ffffff !important; }
          .page {
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
          }
          button, nav, header, footer, .print-hidden, .print\\:hidden {
            display: none !important;
          }
        }
      </style>
    </head>
    <body>
      <div class="page">
        ${contentHtml}
      </div>
      ${autoFitScript}
    </body>
    </html>
  `;
}

export const EXIT_PRINT_EVENT = 'hirasa:exit-print';

export function printHtmlDirectly(htmlContent: string) {
  const existingOverlay = document.getElementById('hirasa-print-overlay');
  if (existingOverlay && document.body.contains(existingOverlay)) {
    try { document.body.removeChild(existingOverlay); } catch (e) {}
  }
  const existingFrame = document.getElementById('hirasa-print-iframe');
  if (existingFrame && document.body.contains(existingFrame)) {
    try { document.body.removeChild(existingFrame); } catch (e) {}
  }
  const existingBar = document.getElementById('hirasa-print-exit-bar');
  if (existingBar && document.body.contains(existingBar)) {
    try { document.body.removeChild(existingBar); } catch (e) {}
  }

  const prevBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  const activeLang = ((typeof localStorage !== 'undefined' ? localStorage.getItem('hirasa_lang') : null) || 'ar') as AppLanguage;
  const activeDir = activeLang === 'ar' ? 'rtl' : 'ltr';

  const overlay = document.createElement('div');
  overlay.id = 'hirasa-print-overlay';
  overlay.setAttribute('dir', activeDir);
  overlay.style.cssText = [
    'position: fixed',
    'inset: 0',
    'z-index: 2147483640',
    'display: flex',
    'flex-direction: column',
    'background: #091021'
  ].join(';');

  // Top Control Bar (always visible above print preview in browser & standalone PWA, never printed)
  const exitBar = document.createElement('div');
  exitBar.id = 'hirasa-print-exit-bar';
  exitBar.setAttribute('dir', activeDir);
  exitBar.className = 'print:hidden';
  exitBar.style.cssText = [
    'display: flex',
    'flex-wrap: wrap',
    'align-items: center',
    'justify-content: space-between',
    'gap: 10px',
    'background: #091021',
    'border-bottom: 1px solid rgba(56, 189, 248, 0.25)',
    'padding: max(10px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) 10px max(14px, env(safe-area-inset-left))',
    'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45)',
    'font-family: Cairo, system-ui, sans-serif',
    'box-sizing: border-box',
    'width: 100%',
    'flex-shrink: 0'
  ].join(';');

  const titleWrap = document.createElement('div');
  titleWrap.style.cssText = 'display: flex; align-items: center; gap: 10px; color: #f8fafc;';

  const cornerCloseBtn = document.createElement('button');
  cornerCloseBtn.type = 'button';
  cornerCloseBtn.textContent = '✕';
  const closeTitle = translateArabicText('إغلاق الطباعة والعودة إلى التطبيق', activeLang);
  cornerCloseBtn.title = closeTitle;
  cornerCloseBtn.setAttribute('aria-label', closeTitle);
  cornerCloseBtn.style.cssText = [
    'width: 40px',
    'height: 40px',
    'display: inline-flex',
    'align-items: center',
    'justify-content: center',
    'background: #e11d48',
    'color: #ffffff',
    'border: 1px solid rgba(255, 255, 255, 0.25)',
    'border-radius: 12px',
    'font-weight: 900',
    'font-size: 20px',
    'line-height: 1',
    'cursor: pointer',
    'box-shadow: 0 4px 14px rgba(225, 29, 72, 0.45)',
    'flex-shrink: 0'
  ].join(';');

  const titleLabel = document.createElement('span');
  titleLabel.textContent = translateArabicText('وضع الطباعة والمعاينة', activeLang);
  titleLabel.style.cssText = 'font-weight: 800; font-size: 13px; color: #e2e8f0;';

  titleWrap.appendChild(cornerCloseBtn);
  titleWrap.appendChild(titleLabel);

  const actionsWrap = document.createElement('div');
  actionsWrap.style.cssText = 'display: flex; flex-wrap: wrap; align-items: center; gap: 8px;';

  const reprintBtn = document.createElement('button');
  reprintBtn.type = 'button';
  reprintBtn.textContent = translateArabicText('🖨️ طباعة الآن', activeLang);
  reprintBtn.style.cssText = [
    'background: #0099ff',
    'color: #ffffff',
    'border: none',
    'padding: 8px 14px',
    'border-radius: 10px',
    'font-weight: 800',
    'font-size: 13px',
    'cursor: pointer',
    'font-family: inherit'
  ].join(';');

  const exitBtn = document.createElement('button');
  exitBtn.type = 'button';
  exitBtn.textContent = translateArabicText('✕ خروج والعودة للتطبيق', activeLang);
  exitBtn.style.cssText = [
    'background: #e11d48',
    'color: #ffffff',
    'border: none',
    'padding: 8px 16px',
    'border-radius: 10px',
    'font-weight: 900',
    'font-size: 13px',
    'cursor: pointer',
    'font-family: inherit',
    'box-shadow: 0 4px 12px rgba(225, 29, 72, 0.4)'
  ].join(';');

  actionsWrap.appendChild(reprintBtn);
  actionsWrap.appendChild(exitBtn);

  exitBar.appendChild(titleWrap);
  exitBar.appendChild(actionsWrap);

  const printFrame = document.createElement('iframe');
  printFrame.id = 'hirasa-print-iframe';
  printFrame.style.cssText = [
    'flex: 1 1 auto',
    'min-height: 0',
    'width: 100%',
    'border: none',
    'background: #ffffff'
  ].join(';');

  overlay.appendChild(exitBar);
  overlay.appendChild(printFrame);
  document.body.appendChild(overlay);

  let cleanedUp = false;
  const cleanupImmediate = (notifyAppExit = false) => {
    if (cleanedUp) return;
    cleanedUp = true;
    document.body.style.overflow = prevBodyOverflow;
    try { window.removeEventListener('keydown', onKeyDown); } catch (e) {}
    try {
      if (overlay && document.body.contains(overlay)) {
        document.body.removeChild(overlay);
      }
    } catch (e) {}
    try { window.focus(); } catch (e) {}
    if (notifyAppExit) {
      try {
        window.dispatchEvent(new CustomEvent(EXIT_PRINT_EVENT));
      } catch (e) {}
    }
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      cleanupImmediate(true);
    }
  };

  const cleanupAfterPrint = () => {
    setTimeout(() => cleanupImmediate(false), 350);
  };

  cornerCloseBtn.addEventListener('click', () => cleanupImmediate(true));
  exitBtn.addEventListener('click', () => cleanupImmediate(true));
  window.addEventListener('keydown', onKeyDown);

  const frameWin = printFrame.contentWindow;
  const frameDoc = frameWin?.document || printFrame.contentDocument;

  if (frameDoc && frameWin) {
    frameDoc.open();
    frameDoc.write(htmlContent);
    frameDoc.close();

    reprintBtn.addEventListener('click', () => {
      try {
        frameWin.focus();
        frameWin.print();
      } catch (e) {
        window.print();
      }
    });

    try {
      frameWin.addEventListener('keydown', onKeyDown);
      frameWin.addEventListener('afterprint', cleanupAfterPrint, { once: true });
    } catch (e) {}

    // Instant non-blocking trigger for 100% offline reliability
    setTimeout(() => {
      if (cleanedUp) return;
      try {
        frameWin.focus();
        frameWin.print();
      } catch (e) {
        console.error('Print iframe error:', e);
        window.print();
      }
    }, 150);
  }
}

/**
 * Utility to sanitize cloned DOM nodes for html2canvas to eliminate 'oklch' CSS parsing errors
 */
export function sanitizeOklchInClonedDoc(clonedDoc: Document) {
  try {
    // 1. Remove all print:hidden elements, buttons, style sheets, and interactive UI toolbars
    const hiddenEls = clonedDoc.querySelectorAll('.print\\:hidden, .print-hidden, button, script, iframe');
    hiddenEls.forEach((el) => el.remove());

    const styleEls = clonedDoc.querySelectorAll('style, link[rel="stylesheet"]');
    styleEls.forEach((s) => s.remove());

    // 2. Walk all elements in the cloned document and replace any oklch color references
    const allNodes = clonedDoc.querySelectorAll('*');
    allNodes.forEach((node) => {
      const el = node as HTMLElement;
      
      // Clean style attribute text
      const styleAttr = el.getAttribute('style');
      if (styleAttr && styleAttr.includes('oklch')) {
        const cleaned = styleAttr.replace(/oklch\([^)]+\)/gi, '#0099FF');
        el.setAttribute('style', cleaned);
      }

      // Clean SVG & color attributes
      ['fill', 'stroke', 'color', 'background', 'background-color'].forEach((attr) => {
        const attrVal = el.getAttribute(attr);
        if (attrVal && attrVal.includes('oklch')) {
          el.setAttribute(attr, '#0099FF');
        }
      });

      // Override inline style properties
      if (el.style) {
        if (el.style.color && el.style.color.includes('oklch')) el.style.color = '#000000';
        if (el.style.backgroundColor && el.style.backgroundColor.includes('oklch')) el.style.backgroundColor = '#ffffff';
        if (el.style.borderColor && el.style.borderColor.includes('oklch')) el.style.borderColor = '#000000';
      }
    });

    // 3. Inject clean Cairo font + basic table print styles
    const cleanStyle = clonedDoc.createElement('style');
    cleanStyle.textContent = `
      * { 
        font-family: 'Cairo', system-ui, -apple-system, 'Segoe UI', Roboto, Tahoma, Geneva, sans-serif !important; 
        box-sizing: border-box !important; 
        letter-spacing: normal !important; 
        word-spacing: normal !important; 
      }
      body { 
        background-color: #ffffff !important; 
        color: #000000 !important; 
        margin: 0 !important; 
        padding: 0 !important; 
        letter-spacing: normal !important; 
        word-spacing: normal !important; 
      }
      table { border-collapse: collapse !important; width: 100% !important; }
      th, td { border-color: #000000 !important; letter-spacing: normal !important; word-spacing: normal !important; }
    `;
    clonedDoc.head.appendChild(cleanStyle);
  } catch (err) {
    console.warn('Failed to sanitize oklch in cloned document:', err);
  }
}



