import { describe, it, expect } from 'vitest';
import { buildCatalog, codeOf, geNames, courseKey, courseNoOf, deptOf, isActive, matchOffering, parseTime, semsOf, splitTeacher, statusOf, teacherText, timeGroups, type OfferTuple } from '../src/catalog.ts';
import { isOfferingSheet, parseOfferingRows, prereqText } from '../src/offerings.ts';
import type { Doc } from '../src/search.ts';

const doc = (code: string, name: string, extra: Partial<Doc> = {}): Doc =>
  ({ code, name, nameEn: '', teacher: '王老師', time: 'M3M4', pdfUrl: '', text: '', ...extra });

describe('科號拆解', () => {
  it('系所、課號與同一門課的識別', () => {
    expect(deptOf('11510AES 450100')).toBe('AES');
    expect(deptOf('11510CS  135501')).toBe('CS');
    expect(courseNoOf('11510CS  135501')).toBe('CS  1355');
    // 不同學期、不同班，課名相同 → 同一門課；課名不同 → 不同門
    expect(courseKey('11510CS  135501', '計算機程式設計一')).toBe(courseKey('11420CS  135500', '計算機程式設計一'));
    expect(courseKey('11510CS  135501', 'A')).not.toBe(courseKey('11510CS  135501', 'B'));
  });
});

describe('上課時間', () => {
  it('拆成星期與節次，並歸類時段', () => {
    expect(parseTime('W2W3W4').map(s => [s.day, s.period, s.part])).toEqual([['W', '2', 'morning'], ['W', '3', 'morning'], ['W', '4', 'morning']]);
    expect(parseTime('Mn T5 Ra Wd').map(s => s.part)).toEqual(['noon', 'afternoon', 'evening', 'evening']);
    expect(parseTime('')).toEqual([]);
  });
});

describe('歷年開課資料 Excel', () => {
  const header = ['C_KEY', '課程名稱', 'C_NAME_EN', 'Credit', '授課語言', 'Language of Instruction', '教師', 'Instructor', '系所代碼', 'Program Level', '開課系所全名', '開課學院全名', '學年', '學期', 'Offering Department', 'Offering College'];
  const row = (code: string, name: string, teacher: string, level = '大學部 Undergraduate', lang = '中文授課') =>
    [code, name, 'Eng', '3', lang, '', teacher, '', code.slice(5, 9), level, '資訊工程學系', '電機資訊學院', '', '', 'Department of Computer Science', 'College of EECS'];
  const rows = [header, row('11010CS  135501', '程式設計', '甲'), row('11010CS  135501', '程式設計', '乙'), row('11020CS  540000', '機器學習', '丙', '研究所 Graduate', '英文授課')];

  it('以標題列辨認；同一科號多位教師合併；語言、學制轉成代碼；系所附中英文名稱與學院', () => {
    expect(isOfferingSheet(rows)).toBe(true);
    expect(isOfferingSheet([['科號', 'TAG', '簡述']])).toBe(false);
    const { offerings, depts } = parseOfferingRows(rows);
    expect(offerings).toEqual([
      { code: '11010CS  135501', name: '程式設計', nameEn: 'Eng', credits: '3', lang: '中', level: 'U', teacher: '甲,乙' },
      { code: '11020CS  540000', name: '機器學習', nameEn: 'Eng', credits: '3', lang: '英', level: 'G', teacher: '丙' },
    ]);
    expect(depts).toEqual({ CS: { zh: '資訊工程學系', en: 'Department of Computer Science', college: '電機資訊學院', collegeEn: 'College of EECS' } });
  });
  it('Instructor 欄的英文名與教師一一對應（一列一位教師）', () => {
    const withEn = rows.map((r, i) => (i === 0 ? r : r.map((c, j) => (j === 7 ? `EN-${r[6]}` : c))));
    expect(parseOfferingRows(withEn).offerings.map(o => [o.teacher, o.teacherEn])).toEqual([['甲,乙', ['EN-甲', 'EN-乙']], ['丙', ['EN-丙']]]);
  });
});

describe('新版歷年開課資料 Excel（110–115，含上課時間與備註欄）', () => {
  const header = ['C_KEY', '課名', 'C_NAME_EN', '學分', '授課語言', 'Language of Instruction', '教師', 'TEA_NAME_EN', '上課時間', '開課代碼', 'Program Level',
    'NOTE:X-Class', '備註:遠距課', 'Note:Distance Learning', '備註:通識相關課General Education–Related Courses', '系所全名', '院全名', '學年Academic Year', '學期別 Semester',
    'Offering Department', 'Offering College', '是否有擋修'];
  const rows = [header,
    ['11520CS  135501', '程式設計', 'Programming', 3, '中', 'Taught in Chinese', '甲', 'JIA', 'T3T4R3R4', 'CS', '大學部 Undergraduate', 'X-Class', '遠距課:面授＋同步', 'Distance Learning:In-person / Sync',
      '*7:人文歷史類 Humane Studies、Historical Studies', '資訊工程學系', '電機資訊學院', '115', '11520', 'Department of Computer Science', 'College of EECS',
      '\n  擋修對象 : 全校 \n  先修科目 : 排球一-成績需C-以上排球二-成績需C-以上上述條件一定要有，則不擋修。'],
    ['11520CS  135501', '程式設計', 'Programming', 3, '中', 'Taught in Chinese', '乙', 'YI', 'T3T4R3R4', 'CS', '大學部 Undergraduate', 'X-Class', '遠距課:面授＋同步', 'Distance Learning:In-person / Sync',
      '*7:人文歷史類 Humane Studies、Historical Studies', '資訊工程學系', '電機資訊學院', '115', '11520', 'Department of Computer Science', 'College of EECS', ''],
    ['11520CS  540000', '機器學習', 'ML', 3, '英', 'Offered in English', '丙', 'BING', '', 'CS', '研究所 Graduate', '', '', '', '', '資訊工程學系', '電機資訊學院', '115', '11520', 'Department of Computer Science', 'College of EECS', ''],
  ].map(r => r.map(String));

  it('新標題（課名、學分、系所全名…）也認得；讀出上課時間、X-Class、遠距、通識、擋修', () => {
    expect(isOfferingSheet(rows)).toBe(true);
    const { offerings, depts } = parseOfferingRows(rows);
    expect(offerings).toEqual([
      { code: '11520CS  135501', name: '程式設計', nameEn: 'Programming', credits: '3', lang: '中', level: 'U', teacher: '甲,乙', teacherEn: ['JIA', 'YI'],
        time: 'T3T4R3R4', xclass: true, remote: '面授+同步', remoteEn: 'In-person / Sync', ge: '*7:人文歷史類 Humane Studies、Historical Studies',
        prereq: '擋修對象：全校；先修科目：排球一-成績需C-以上、排球二-成績需C-以上；上述條件一定要有，則不擋修。' },
      { code: '11520CS  540000', name: '機器學習', nameEn: 'ML', credits: '3', lang: '英', level: 'G', teacher: '丙', teacherEn: ['BING'] },
    ]);
    expect(depts.CS).toEqual({ zh: '資訊工程學系', en: 'Department of Computer Science', college: '電機資訊學院', collegeEn: 'College of EECS' });
  });

  it('擋修條件整理成易讀格式', () => {
    expect(prereqText('擋修對象 : 全校   先修科目 : 微積分一-成績需D以上曾修微積分一(AP先修課程)上述條件任選一科，而且未修過微積分二(數學系)上述條件一定要有，則不擋修。'))
      .toBe('擋修對象：全校；先修科目：微積分一-成績需D以上、曾修微積分一(AP先修課程)；上述條件任選一科，而且未修過微積分二(數學系)；上述條件一定要有，則不擋修。');
    expect(prereqText('擋修對象 : 數學系   先修科目 : 未修過微積分一(數學系)未修過微積分二(數學系)上述條件一定要有，則不擋修。'))
      .toBe('擋修對象：數學系；先修科目：未修過微積分一(數學系)、未修過微積分二(數學系)；上述條件一定要有，則不擋修。');
  });

  it('通識類別拆成中英文', () => {
    expect(geNames('*7:人文歷史類 Humane Studies、Historical Studies')).toEqual({ zh: '人文歷史類', en: 'Humane Studies、Historical Studies' });
    expect(geNames('*3:向度四：公民、社會與世界 Dimension IV  (109學年度起適用)')).toEqual({ zh: '向度四：公民、社會與世界', en: 'Dimension IV' });
    expect(geNames('*1:向度二：生命、自然與科技 Dimension II  (109學年度起適用')).toEqual({ zh: '向度二：生命、自然與科技', en: 'Dimension II' });
  });

  it('彙整：上課時間以開課資料為準（沒有才用課綱），備註進卡片與各學期明細', () => {
    const { offerings, depts } = parseOfferingRows(rows);
    const sems = [{ id: '11520', docs: [doc('11520CS  135501', '程式設計', { time: 'T3' }), doc('11520CS  540000', '機器學習', { time: 'F5F6' })] }];
    const { courses, history } = buildCatalog(sems, { offerings, depts });
    expect(courses.latest).toBe('11520');
    expect(courses.courses.map(c => c.o[0])).toEqual([
      ['11520', '01', '甲,乙', '3', '中', 'U', 'T3T4R3R4', { x: 1, r: '面授+同步', re: 'In-person / Sync', g: '人文歷史類', ge: 'Humane Studies、Historical Studies', p: 1 }],
      ['11520', '00', '丙', '3', '英', 'G', 'F5F6'],
    ]);
    expect(history[0].courses['CS  1355|程式設計'][0]).toMatchObject({
      time: 'T3T4R3R4', xclass: true, remote: '面授+同步', remoteEn: 'In-person / Sync', ge: '人文歷史類', geEn: 'Humane Studies、Historical Studies',
      prereq: '擋修對象：全校；先修科目：排球一-成績需C-以上、排球二-成績需C-以上；上述條件一定要有，則不擋修。',
    });
    expect(history[0].courses['CS  5400|機器學習'][0]).not.toHaveProperty('prereq');
  });
});

describe('新版歷年開課資料 Excel（含 AIA、通識中英分欄）', () => {
  const header = ['C_KEY', '課名', 'C_NAME_EN', '學分', '授課語言', 'Language of Instruction', '教師', 'TEA_NAME_EN', '上課時間', '開課代碼', 'Program Level',
    'NOTE:AIA Course', 'NOTE:X-Class', '備註:遠距課', 'Note:Distance Learning', '通識相關課', 'New:General Education–Related Courses', '系所全名', '院全名',
    '學年Academic Year', '學期別 Semester', 'Offering Department', 'Offering College'];
  const row = (code: string, aia: string, ge: string, geEn: string) =>
    [code, '課', 'Course', '3', '中', '', '甲', 'JIA', 'M1', code.slice(5, 9).trim(), '大學部 Undergraduate', aia, '', '', '', ge, geEn, '人工智慧學程', '電資院', '115', '11510', '', ''];
  const rows = [header,
    row('11510AIA 400100', 'TAICA (AIA course)', '', ''),
    row('11510GE  100100', '', '*7:選修通識(人文學領域)', '*7:Elective GE course (Humanities)'),
    row('11510GE  100200', '', '*3:選修通識(自然科學領域)', '*3:Elective GE course ( Natural Sciences)'),
    row('11510GE  100300', '', '*7:選修通識(自然科學領域)', '*7:Elective GE course: Natural Sciences'),
    row('11510GE  100400', '', '*3:核心通識(向度四)', '*3:Core GE Course (Dimension IV )'),
  ];

  it('108、109 學年度的通識寫法整理成與 110 起一致', () => {
    expect(geNames('*1:核心通識 (向度2)', '*1:Core GE Course (Dimension II )')).toEqual({ zh: '核心通識(向度二)', en: 'Core GE Course (Dimension II)' });
    expect(geNames('*1:核心通識（向度１） (108學年度前適用)', '*1: Core GE Course (Dimension I) (Applicable before AY 108)'))
      .toEqual({ zh: '核心通識(向度一)(108學年度前適用)', en: 'Core GE Course (Dimension I) (Applicable before AY 108)' });
    expect(geNames('*1:核心通識 (向度6) (108學年度前適用)', '*1:Core GE Course (Dimension VI) (Applicable before AY 108)(Applicable before AY 108)'))
      .toEqual({ zh: '核心通識(向度六)(108學年度前適用)', en: 'Core GE Course (Dimension VI) (Applicable before AY 108)' });
    expect(geNames('*1:選修通識 (人文學領域)', '*7:Elective GE course: (Humanities)')).toEqual({ zh: '選修通識(人文學領域)', en: 'Elective GE course (Humanities)' });
    expect(geNames('*1:選修通識', '*1:Elective GE course')).toEqual({ zh: '選修通識', en: 'Elective GE course' });
  });

  it('讀出 AIA 與中英文各一欄的通識類別', () => {
    const { offerings } = parseOfferingRows(rows);
    expect(offerings[0]).toMatchObject({ aia: true });
    expect(offerings[1]).toMatchObject({ ge: '*7:選修通識(人文學領域)', geEn: '*7:Elective GE course (Humanities)' });
    expect(offerings[1]).not.toHaveProperty('aia');
  });

  it('通識類別：去掉代號、整理英文寫法；AIA 進卡片與明細', () => {
    const { offerings, depts } = parseOfferingRows(rows);
    const { courses, history } = buildCatalog([], { offerings, depts });
    const notes = Object.fromEntries(courses.courses.map(c => [c.k.slice(0, c.k.indexOf('|')), c.o[0][7]]));
    expect(notes).toEqual({
      'AIA 4001': { a: 1 },
      'GE  1001': { g: '選修通識(人文學領域)', ge: 'Elective GE course (Humanities)' },
      'GE  1002': { g: '選修通識(自然科學領域)', ge: 'Elective GE course (Natural Sciences)' },
      'GE  1003': { g: '選修通識(自然科學領域)', ge: 'Elective GE course (Natural Sciences)' },
      'GE  1004': { g: '核心通識(向度四)', ge: 'Core GE Course (Dimension IV)' },
    });
    const aia = history.find(x => x.dept === 'AIA')!;
    expect(Object.values(aia.courses)[0][0]).toMatchObject({ aia: true });
  });
});

describe('跨學期彙整', () => {
  const sems = [
    { id: '11510', docs: [doc('11510CS  135501', '程式設計', { teacher: '甲', pdfUrl: 'https://p/1.pdf' }), doc('11510CS  135502', '程式設計', { teacher: '乙', text: '全文' })] },
    { id: '11420', docs: [doc('11420CS  135500', '程式設計', { teacher: '甲', time: 'T5T6' })] },
    // 超過 10 個學年度的不收
    { id: '10510', docs: [doc('10510EE  100000', '電路學')] },
  ];
  const offerings = {
    offerings: [
      { code: '11420CS  135500', name: '程式設計', nameEn: 'Programming', credits: '3', lang: '英', level: 'U', teacher: '甲,丁' },
      { code: '11210EE  100000', name: '電路學', nameEn: 'Circuits', credits: '3', lang: '中', level: 'U', teacher: '戊' },
    ],
    depts: { CS: { zh: '資訊工程學系', en: 'CS', college: '電資院', collegeEn: 'EECS' } },
  };
  const { courses, history } = buildCatalog(sems, offerings);

  it('合併課綱與歷年開課資料，只收最近 10 個學年度；學制、學分以其他學期補上', () => {
    expect(courses).toMatchObject({
      latest: '11510', recentFrom: 113, keepFrom: 106,
      semesters: ['11510', '11420', '11210'], syllabusSems: ['11510', '11420'], offeringSems: ['11420', '11210'],
      depts: offerings.depts,
    });
    expect(courses.courses).toEqual([
      { k: 'CS  1355|程式設計', nameEn: 'Programming', o: [
        ['11510', '01', '甲', '3', '', 'U', 'M3M4'],
        ['11510', '02', '乙', '3', '', 'U', 'M3M4'],
        // 同一科號兩邊都有：教師、學分、語言、學制取歷年開課資料，時間取課綱
        ['11420', '00', '甲,丁', '3', '英', 'U', 'T5T6'],
      ] },
      { k: 'EE  1000|電路學', nameEn: 'Circuits', o: [['11210', '00', '戊', '3', '中', 'U', '']] },
    ]);
    expect(codeOf('CS  1355|程式設計', courses.courses[0].o[1])).toBe('11510CS  135502');
    expect(semsOf(courses.courses[0])).toEqual(['11510', '11420']);
  });

  it('各系所一個歷年明細檔，每次開課一筆（新到舊）；缺學分時同樣以其他學期補上', () => {
    expect(history.map(h => h.dept)).toEqual(['CS', 'EE']);
    expect(history[0].courses['CS  1355|程式設計']).toEqual([
      { sem: '11510', code: '11510CS  135501', teacher: '甲', time: 'M3M4', credits: '3', pdfUrl: 'https://p/1.pdf', text: false },
      { sem: '11510', code: '11510CS  135502', teacher: '乙', time: 'M3M4', credits: '3', pdfUrl: '', text: true },
      { sem: '11420', code: '11420CS  135500', teacher: '甲,丁', time: 'T5T6', credits: '3', pdfUrl: '', text: false },
    ]);
  });

  it('開課概況：最近開課學期、開過幾個學期、近 3 年是否開過', () => {
    expect(statusOf(courses.courses[0], courses)).toEqual({ latest: '11510', times: 2, recent: true });
    expect(statusOf(courses.courses[1], courses)).toEqual({ latest: '11210', times: 1, recent: false });
    expect(statusOf(undefined, courses)).toBeNull();
  });
});

describe('教師英文名', () => {
  it('課綱的「中文名 英文名」拆開；歷年開課資料只有中文名時，各學期都補上同一個英文名', () => {
    expect(splitTeacher('焦傳金 Chiao Chuan-Chin')).toEqual({ zh: '焦傳金', en: 'Chiao Chuan-Chin' });
    expect(splitTeacher('王家祥 Wang, Jia-Shung')).toEqual({ zh: '王家祥', en: 'Wang, Jia-Shung' });
    expect(splitTeacher('指導教授')).toEqual({ zh: '指導教授', en: '' });
    expect(splitTeacher('NYCU邱德亮')).toEqual({ zh: 'NYCU邱德亮', en: '' });
    const sems = [
      { id: '11510', docs: [doc('11510LS  114300', '腦與心智', { teacher: '焦傳金 Chiao Chuan-Chin' })] },
      { id: '11410', docs: [doc('11410LS  114300', '腦與心智', { teacher: '焦傳金 Chiao Chuan-Chin' })] },
    ];
    const offerings = { offerings: [
      { code: '11410LS  114300', name: '腦與心智', nameEn: '', credits: '3', lang: '中', level: 'U', teacher: '焦傳金,黃貞祥' },
      { code: '11310LS  114300', name: '腦與心智', nameEn: '', credits: '3', lang: '中', level: 'U', teacher: '焦傳金' },
    ], depts: {} };
    const { courses, history } = buildCatalog(sems, offerings);
    // 資料只存中文名，英文名另列一份對照表
    expect(courses.courses[0].o.map(x => x[2])).toEqual(['焦傳金', '焦傳金,黃貞祥', '焦傳金']);
    expect(history[0].courses['LS  1143|腦與心智'].map(x => x.teacher)).toEqual(['焦傳金', '焦傳金,黃貞祥', '焦傳金']);
    expect(courses.teacherEn).toEqual({ 焦傳金: 'Chiao Chuan-Chin' });
    expect(teacherText('焦傳金,黃貞祥', courses)).toBe('焦傳金 Chiao Chuan-Chin、黃貞祥');
    // 教師篩選也比對英文名
    const t = courses.courses[0].o[2];
    expect(matchOffering(courses.courses[0].k, t, { teacher: 'chiao' }, {}, courses)).toBe(true);
    expect(matchOffering(courses.courses[0].k, t, { teacher: '焦傳金' }, {}, courses)).toBe(true);
  });

  it('英文名以開課資料的 Instructor 欄為準，其次是簡述的教師英文名（刪去法配對多位教師），最後才是課綱', () => {
    const sems = [
      { id: '11510', docs: [
        // 115 沒有開課資料：簡述列出兩位教師，英文名順序與中文不同；課綱只有主授教師
        doc('11510LS  220400', '分子', { teacher: '林郁婷 Lin Yu-Ting', briefTeacher: '林郁婷, 傅化文', briefTeacherEn: 'FU, HUA-WEN; LIN, YU-TING' }),
        doc('11510GEC 120100', '當代', { teacher: '周秀專', briefTeacher: '周秀專', briefTeacherEn: 'CHOU, HSIU-CHUAN' }),
        doc('11510X   100100', '甲課', { teacher: '陳國華', briefTeacher: '陳國華', briefTeacherEn: 'TAN KOK HWA' }),
      ] },
    ];
    const offerings = { offerings: [
      { code: '11420LS  220400', name: '分子', nameEn: '', credits: '3', lang: '中', level: 'U', teacher: '王歐力,傅化文', teacherEn: ['WANG OU-LI', 'FU, HUA-WEN'] },
      { code: '11420Y   100100', name: '乙課', nameEn: '', credits: '3', lang: '中', level: 'U', teacher: '陳國華', teacherEn: ['CHEN, KUO-HUA'] },
      { code: '11410Y   100100', name: '乙課', nameEn: '', credits: '3', lang: '中', level: 'U', teacher: '陳國華', teacherEn: ['CHEN, KUO-HUA'] },
    ], depts: {} };
    const { courses } = buildCatalog(sems, offerings);
    expect(courses.teacherEn).toEqual({
      王歐力: 'WANG OU-LI', 傅化文: 'FU, HUA-WEN', 周秀專: 'CHOU, HSIU-CHUAN',
      // 開課資料（較可信）優先於簡述
      陳國華: 'CHEN, KUO-HUA',
      // 簡述有兩位教師：傅化文已知，刪去法得到林郁婷（簡述優先於課綱的寫法）
      林郁婷: 'LIN, YU-TING',
    });
    // 同名不同人：個別科號另記
    expect(courses.teacherEnAt).toEqual({ '11510X   100100': { 陳國華: 'TAN KOK HWA' } });
    // 沒有開課資料的學期，教師用簡述的完整名單
    const ls = courses.courses.find(c => c.k.startsWith('LS'))!;
    expect(ls.o.map(x => x[2])).toEqual(['林郁婷,傅化文', '王歐力,傅化文']);
    expect(teacherText(ls.o[0][2], courses, '11510LS  220400')).toBe('林郁婷 LIN, YU-TING、傅化文 FU, HUA-WEN');
    expect(teacherText('陳國華', courses, '11510X   100100')).toBe('陳國華 TAN KOK HWA');
    expect(teacherText('陳國華', courses, '11420Y   100100')).toBe('陳國華 CHEN, KUO-HUA');
  });
});

describe('簡述查無資料（#N/A）的科號', () => {
  it('歷年開課資料也沒有就不列入；有開課資料的照常列入', () => {
    const sems = [{ id: '11420', docs: [
      doc('11420IACU500100', '後殖民飲食研究', { teacher: 'NYCU邱德亮', missing: true }),
      doc('11420KMS 541100', '課', { missing: true }),
      doc('11420CS  100100', '程式', {}),
    ] }];
    const offerings = { offerings: [{ code: '11420KMS 541100', name: '課', nameEn: '', credits: '3', lang: '英', level: 'G', teacher: '甲' }], depts: {} };
    const { courses, history } = buildCatalog(sems, offerings);
    expect(courses.courses.map(c => c.k)).toEqual(['CS  1001|程式', 'KMS 5411|課']);
    expect(history.map(h => h.dept)).toEqual(['CS', 'KMS']);
  });
});

describe('篩選（每一次開課）', () => {
  const k = 'CS  1355|程式設計';
  const t: OfferTuple = ['11410', '01', '胡敏君,羅婈', '3', '英', 'U', 'M7M8R6'];
  const depts = { CS: { zh: '資訊工程學系', en: '', college: '電機資訊學院', collegeEn: '' } };
  const m = (f: Parameters<typeof matchOffering>[2], x = t) => matchOffering(k, x, f, depts);

  it('學年度、學期、學院、系所、學制、教師、學分、語言', () => {
    expect(m({ years: [113, 114] })).toBe(true);
    expect(m({ years: [110, 113] })).toBe(false);
    expect(m({ terms: ['1'] })).toBe(true);
    expect(m({ terms: ['2', '3'] })).toBe(false);
    expect(m({ college: '電機資訊學院' })).toBe(true);
    expect(m({ college: '理學院' })).toBe(false);
    expect(m({ dept: 'CS' })).toBe(true);
    expect(m({ dept: 'EE' })).toBe(false);
    expect(m({ level: 'U' })).toBe(true);
    expect(m({ level: 'G' })).toBe(false);
    expect(m({ teacher: '羅' })).toBe(true);
    expect(m({ teacher: '陳' })).toBe(false);
    expect(m({ credits: '3' })).toBe(true);
    expect(m({ credits: '2' })).toBe(false);
    expect(m({ lang: '英' })).toBe(true);
    expect(m({ lang: '中' })).toBe(false);
  });

  it('星期、時段：上課時間要全部落在所選範圍內；沒有上課時間的不列出', () => {
    expect(m({ days: ['M', 'R'] })).toBe(true);
    expect(m({ days: ['M'] })).toBe(false);
    expect(m({ parts: ['afternoon'] })).toBe(true);
    expect(m({ parts: ['morning'] })).toBe(false);
    expect(m({ days: ['M'] }, [...t.slice(0, 6), ''] as unknown as OfferTuple)).toBe(false);
  });

  it('沒有任何條件時不算啟用', () => {
    expect(isActive({})).toBe(false);
    expect(isActive({ teacher: '  ', days: [], terms: [] })).toBe(false);
    expect(isActive({ years: [110, 114] })).toBe(true);
  });
});

describe('timeGroups', () => {
  it('同一天的連續節次寫成範圍，中午 n 不併入', () => {
    expect(timeGroups('W2W3W4')).toEqual([{ day: 'W', periods: '2–4' }]);
    expect(timeGroups('R3T3T4')).toEqual([{ day: 'T', periods: '3–4' }, { day: 'R', periods: '3' }]);
    expect(timeGroups('F4FnF5F6')).toEqual([{ day: 'F', periods: '4 n 5–6' }]);
    expect(timeGroups('')).toEqual([]);
  });
});
