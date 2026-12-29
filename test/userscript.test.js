const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const USERSCRIPT = fs.readFileSync(
  path.join(__dirname, '..', 'icourse163-score.user.js'),
  'utf8'
);
const TERM_ID = '1488310507';
const COURSE_URL =
  'https://www.icourse163.org/spoc/learn/ZJU-1206351805?tid=' + TERM_ID + '#/learn/examlist';
const LEGACY_API = '/web/j/courseBean.getLastLearnedMocTermDto.rpc';
const NEW_EXAM_API = '/web/j/courseBean.getNewExamList.rpc';
const NEW_EXAM_TERM_ID = '1488189468';
const NEW_EXAM_URL =
  'https://www.icourse163.org/learn/ZJU-1206460831?tid=' + NEW_EXAM_TERM_ID + '#/learn/examlist';

function legacyDom(exams, extraHeaders = '') {
  const cards = exams
    .map((exam) => {
      return `
        <div class="u-quizHwListItem eaxmListItem f-pr" id="${exam.chapterId}">
          <div class="titleBox j-titleBox f-cb">
            <h4 class="j-name name f-fl f-thide">${exam.name}</h4>
            <div class="j-totalScore score f-fl">总分：${exam.totalScore}分。</div>
            <div class="j-validScore score f-fr">${extraHeaders}</div>
          </div>
        </div>`;
    })
    .join('');
  return new JSDOM(`<!doctype html><html><body>${cards}</body></html>`, {
    url: COURSE_URL,
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
}

function newExamDom(exams) {
  const cards = exams
    .map((exam) => {
      return `
        <div class="fIbzU" id="${exam.chapterId}">
          <div class="_3Qk6i">
            <div class="_11abr">
              <div class="fBcjZ">${exam.name}</div>
              <div class="SoBJH">提交截止时间： 2027-01-15 00:00</div>
            </div>
            <div class="EDY7U"><span class="r77A_">评分阶段</span></div>
          </div>
          <div class="_3bx3S"><div class="hxSoQ"><div class="_1JB_J">总分：</div><div class="_3a4YB"><p>${exam.totalScore} 分</p></div></div></div>
        </div>`;
    })
    .join('');
  return new JSDOM(
    `<!doctype html><html><body>
      <div class="u-learn-exam-list-page">
        <div id="j-new-exam-card"><div class="N1JUD"><div class="ScjZA">新版考试</div>${cards}</div></div>
      </div>
    </body></html>`,
    { url: NEW_EXAM_URL, runScripts: 'outside-only', pretendToBeVisual: true }
  );
}

function installImmediateXHR(dom, response, options = {}) {
  const completionEvent = options.completionEvent || 'load';
  const reactions = new Map();
  class ImmediateXHR {
    constructor() {
      this.listeners = new Map();
      this.status = 0;
      this.responseText = '';
      this.readyState = 0;
    }
    open(method, url) {
      this.method = method;
      this.url = String(url);
    }
    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(listener);
    }
    send(body) {
      this.body = body;
      reactions.set(this.url, response);
      const next = reactions.get(this.url);
      if (next === undefined) return;
      this.status = 200;
      this.responseText = typeof next === 'string' ? next : JSON.stringify(next);
      this.readyState = 4;
      if (completionEvent === 'readystatechange' && typeof this.onreadystatechange === 'function') {
        const handler = this.onreadystatechange;
        handler.call(this, new dom.window.Event('readystatechange'));
        if (options.pageHandlerConsumesAndResets) {
          this.status = 0;
          this.responseText = '';
          this.readyState = 0;
        }
      }
      for (const listener of this.listeners.get(completionEvent) || []) {
        listener.call(this, new dom.window.Event(completionEvent));
      }
    }
  }
  dom.window.XMLHttpRequest = ImmediateXHR;
  return ImmediateXHR;
}

function chapterList(exams) {
  return {
    code: 0,
    result: {
      lastLearnUnitId: 1,
      mocTermDto: { id: Number(TERM_ID), chapters: [], exams }
    }
  };
}

async function waitFor(predicate, timeout = 2500) {
  const started = Date.now();
  for (;;) {
    const value = predicate();
    if (value) return value;
    if (Date.now() - started > timeout) {
      throw new Error('Timed out waiting for expected score to render');
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

function exam(overrides = {}) {
  return {
    id: 9000000001,
    chapterId: 101,
    name: '测验1',
    totalScore: 20,
    userScore: 18,
    bonusScore: 0,
    scoreReleaseType: 2,
    scorePubStatus: 2,
    scoreReleaseTime: 1798423200000,
    ...overrides
  };
}

test('sniffs a hidden legacy exam score from the page XHR and shows it on the matching card', async () => {
  const exams = [
    exam({ id: 9000000001, chapterId: 101, name: '测验1', userScore: 18 }),
    exam({ id: 9000000002, chapterId: 102, name: '测验2', userScore: null }),
    exam({ id: 9000000003, chapterId: 103, name: '测验3', userScore: 0 }),
    exam({ id: 9000000004, chapterId: 104, name: '测验4', userScore: 17, bonusScore: 1.5 })
  ];
  const dom = legacyDom(exams);
  const XHR = installImmediateXHR(dom, chapterList(exams));
  dom.window.eval(USERSCRIPT);

  const xhr = new XHR();
  xhr.open('POST', LEGACY_API + '?csrfKey=test-token');
  xhr.send('termId=' + TERM_ID);

  const first = await waitFor(() => dom.window.document.querySelector('#\\31 01 .j-validScore .dsh-real-score'));
  assert.equal(first.textContent, '成绩 18 / 20');
  assert.match(first.title, /接口/);
  assert.equal(dom.window.document.querySelector('#\\31 02 .j-validScore').textContent.trim(), '');
  const zero = await waitFor(() => dom.window.document.querySelector('#\\31 03 .j-validScore .dsh-real-score'));
  assert.equal(zero.textContent, '成绩 0 / 20');
  const bonus = await waitFor(() => dom.window.document.querySelector('#\\31 04 .j-validScore .dsh-real-score'));
  assert.equal(bonus.textContent, '成绩 18.50 / 20');
  dom.window.close();
});

test('falls back to the page sessionStorage cache when injection happens after the request', async () => {
  const exams = [exam({ chapterId: 101, userScore: 16.5 })];
  const dom = legacyDom(exams);
  dom.window.sessionStorage.setItem(
    'MOOC_LEARN_CHAPTER_LIST_' + TERM_ID,
    JSON.stringify(chapterList(exams).result)
  );
  dom.window.eval(USERSCRIPT);

  const badge = await waitFor(() => dom.window.document.querySelector('#\\31 01 .j-validScore .dsh-real-score'));
  assert.equal(badge.textContent, '成绩 16.50 / 20');
  dom.window.close();
});

test('still sees the response when another page script replaces XHR.send with a wrapper around the native send', async () => {
  const exams = [exam({ chapterId: 101, userScore: 15 })];
  const dom = legacyDom(exams);
  const XHR = installImmediateXHR(dom, chapterList(exams));
  const originalSend = XHR.prototype.send;
  dom.window.eval(USERSCRIPT);

  // Mirrors icourse163's later Accept-Language wrapper: its captured send
  // is the native one, so a send() hook installed by the userscript is bypassed.
  XHR.prototype.send = function (data) {
    return originalSend.call(this, data);
  };

  const xhr = new XHR();
  xhr.open('POST', LEGACY_API + '?csrfKey=test-token');
  xhr.send('termId=' + TERM_ID);

  const badge = await waitFor(() => dom.window.document.querySelector('#\\31 01 .j-validScore .dsh-real-score'));
  assert.equal(badge.textContent, '成绩 15 / 20');
  dom.window.close();
});

test('captures a response delivered only through readystatechange', async () => {
  const exams = [exam({ chapterId: 101, userScore: 14 })];
  const dom = legacyDom(exams);
  const XHR = installImmediateXHR(dom, chapterList(exams), { completionEvent: 'readystatechange' });
  dom.window.eval(USERSCRIPT);

  const xhr = new XHR();
  xhr.open('POST', LEGACY_API);
  xhr.send('termId=' + TERM_ID);

  const badge = await waitFor(() => dom.window.document.querySelector('#\\31 01 .j-validScore .dsh-real-score'));
  assert.equal(badge.textContent, '成绩 14 / 20');
  dom.window.close();
});

test('captures the result before a page onreadystatechange handler consumes and resets the XHR', async () => {
  const exams = [exam({ chapterId: 101, userScore: 13 })];
  const dom = legacyDom(exams);
  const XHR = installImmediateXHR(dom, chapterList(exams), {
    completionEvent: 'readystatechange',
    pageHandlerConsumesAndResets: true
  });
  dom.window.eval(USERSCRIPT);

  const xhr = new XHR();
  let consumed = false;
  // NEJ installs its own handler before calling open(). Its state-4 handler
  // consumes the response and resets the native XHR before later listeners run.
  xhr.onreadystatechange = function () {
    if (this.readyState === 4) consumed = true;
  };
  xhr.open('POST', LEGACY_API);
  xhr.send('termId=' + TERM_ID);

  const badge = await waitFor(() => dom.window.document.querySelector('#\\31 01 .j-validScore .dsh-real-score'));
  assert.equal(badge.textContent, '成绩 13 / 20');
  assert.equal(consumed, true);
  dom.window.close();
});

test('keeps a numeric score already rendered by the site instead of adding a duplicate', async () => {
  const exams = [exam({ chapterId: 101, userScore: 18 })];
  const dom = legacyDom(exams, '成绩：18.00分。');
  const XHR = installImmediateXHR(dom, chapterList(exams));
  dom.window.eval(USERSCRIPT);

  const xhr = new XHR();
  xhr.open('POST', LEGACY_API);
  xhr.send('termId=' + TERM_ID);
  await new Promise((resolve) => setTimeout(resolve, 500));

  const host = dom.window.document.querySelector('#\\31 01 .j-validScore');
  assert.equal(host.textContent, '成绩：18.00分。');
  assert.equal(host.querySelector('.dsh-real-score'), null);
  dom.window.close();
});

test('sniffs the new exam-list XHR and puts scores beside each exam title, even when a title contains digits', async () => {
  const exams = [
    {
      id: 9000000010,
      chapterId: 201,
      termId: Number(NEW_EXAM_TERM_ID),
      name: '模拟电子技术基础期末考试',
      totalScore: 100,
      userScore: 91.25,
      bonusScore: 0,
      scoreReleaseTime: 1799978418476,
      scorePubStatus: 0
    },
    {
      id: 9000000011,
      chapterId: 202,
      termId: Number(NEW_EXAM_TERM_ID),
      name: '2026期末补考',
      totalScore: 50,
      userScore: 42,
      bonusScore: 1.5,
      scoreReleaseTime: 1799978418476,
      scorePubStatus: 0
    },
    {
      id: 9000000012,
      chapterId: 203,
      termId: Number(NEW_EXAM_TERM_ID),
      name: '尚未出分的考试',
      totalScore: 100,
      userScore: null,
      bonusScore: null,
      scoreReleaseTime: 1799978418476,
      scorePubStatus: 0
    }
  ];
  const dom = newExamDom(exams);
  const XHR = installImmediateXHR(dom, { code: 0, result: exams });
  dom.window.eval(USERSCRIPT);

  const xhr = new XHR();
  xhr.open('POST', NEW_EXAM_API + '?csrfKey=test-token');
  xhr.send('termId=' + NEW_EXAM_TERM_ID);

  const first = await waitFor(() =>
    dom.window.document.querySelector('#j-new-exam-card [id="201"] .fBcjZ + .dsh-real-score')
  );
  assert.equal(first.textContent, '成绩 91.25 / 100');
  assert.match(first.title, /接口/);
  assert.match(first.title, /正式公布/);
  assert.equal(
    dom.window.document.querySelector('#j-new-exam-card [id="201"] .fBcjZ').textContent,
    '模拟电子技术基础期末考试'
  );
  assert.equal(first.previousElementSibling.className, 'fBcjZ');

  const second = await waitFor(() =>
    dom.window.document.querySelector('#j-new-exam-card [id="202"] .fBcjZ + .dsh-real-score')
  );
  assert.equal(second.textContent, '成绩 43.50 / 50');

  assert.equal(
    dom.window.document.querySelector('#j-new-exam-card [id="203"] .dsh-real-score'),
    null
  );
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(dom.window.document.querySelectorAll('#j-new-exam-card .dsh-real-score').length, 2);
  dom.window.close();
});

test('does not break the existing new-style quiz summary rendering', async () => {
  const dom = new JSDOM(
    `<!doctype html><html><body>
      <article class="learn-assessment-card">
        <div class="learn-assessment-head"><span>单元测验</span></div>
        <div id="assessment-panel-quiz-12345">
          <div class="learn-assessment-score-actions">
            <button class="learn-assessment-score-lock">锁</button>
          </div>
          <table><tr><td>1</td><td><button class="learn-assessment-attempt-lock">锁</button></td></tr></table>
        </div>
      </article>
    </body></html>`,
    {
      url: 'https://www.icourse163.org/mooc/learn/ZJU-1/assessments',
      runScripts: 'outside-only',
      pretendToBeVisual: true
    }
  );
  let calls = 0;
  dom.window.fetch = async () => {
    calls += 1;
    return {
      json: async () => ({
        code: 0,
        result: {
          kind: 'quiz',
          effectiveScore: 17,
          totalScore: 20,
          attempts: [{ aid: '1', score: 17 }]
        }
      })
    };
  };
  dom.window.eval(USERSCRIPT);

  const headBadge = await waitFor(() =>
    dom.window.document.querySelector('.learn-assessment-head .dsh-real-score')
  );
  assert.equal(headBadge.textContent, '有效 17 / 20');
  assert.equal(
    dom.window.document.querySelector('#assessment-panel-quiz-12345 td .dsh-real-score').textContent,
    '17 / 20'
  );
  assert.equal(calls, 1);
  dom.window.close();
});
