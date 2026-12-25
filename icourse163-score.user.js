// ==UserScript==
// @name         中国大学MOOC · 显示被锁住的测验分数
// @name:en      icourse163 · Show Hidden Quiz Scores
// @namespace    https://github.com/cyhkbl/icourse163-score-visible
// @version      1.1.0
// @description  显示中国大学MOOC被认证服务或公布时间挡住的分数：新版测验、旧版提交记录，以及浙大班 SPOC 的隐藏测验成绩
// @description:en Reveal icourse163 scores hidden behind its certification paywall or pre-release rendering gate
// @author       cyhkbl
// @license      MIT
// @homepageURL  https://github.com/cyhkbl/icourse163-score-visible
// @supportURL   https://github.com/cyhkbl/icourse163-score-visible/issues
// @match        https://www.icourse163.org/mooc/learn/*
// @match        https://www.icourse163.org/learn/*
// @match        https://www.icourse163.org/spoc/learn/*
// @updateURL    https://raw.githubusercontent.com/cyhkbl/icourse163-score-visible/main/icourse163-score.user.js
// @downloadURL  https://raw.githubusercontent.com/cyhkbl/icourse163-score-visible/main/icourse163-score.user.js
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

/*
 背景：2026 年改版后，「测验与作业」里的分数被做成营销位——
   「有效分数」「得分」都是锁图标，旧版成绩页也只显示「本次得分为：/20.00」。
 数据其实还在页面自己调用的接口里：
   GET /front-mooc-learn/api/learn/assessments/quiz/<testId>/summary
   -> { effectiveScore, totalScore, attempts: [{ aid, score, submitTime }] }
   testId 在页面里以 id="assessment-panel-quiz-<testId>" 出现。

  SPOC 旧版「考试」页走的是另一套逻辑：
   POST /web/j/courseBean.getLastLearnedMocTermDto.rpc
   -> result.mocTermDto.exams[]，每项含 chapterId、userScore、bonusScore、totalScore。
   页面只在「当前时间 >= scoreReleaseTime 且 scorePubStatus 已确认」时渲染 userScore；
   未到公布时间时，接口其实已经带着成绩。这里直接嗅探页面收到的响应，
   再把成绩挂到 id=chapterId 的 .u-quizHwListItem 上（站内延迟到点后自己会正常显示）。
*/

(function () {
  'use strict';

  var API = function (testId) {
    return '/front-mooc-learn/api/learn/assessments/quiz/' + testId + '/summary';
  };
  var cache = new Map();
  var legacyExamsByTerm = new Map();

  function loadSummary(testId) {
    if (!cache.has(testId)) {
      cache.set(
        testId,
        fetch(API(testId), { credentials: 'include', headers: { Accept: 'application/json' } })
          .then(function (r) { return r.json(); })
          .then(function (j) { return j && j.code === 0 ? j.result : null; })
          .catch(function () { return null; })
      );
    }
    return cache.get(testId);
  }

  function num(v) {
    if (v === null || v === undefined || v === '') return '?';
    var n = Number(v);
    if (!isFinite(n)) return String(v);
    return Number.isInteger(n) ? String(n) : n.toFixed(2);
  }

  function makeScore(score, total, opts) {
    opts = opts || {};
    var el = document.createElement('span');
    el.className = 'dsh-real-score';
    el.textContent = opts.text || num(score) + ' / ' + num(total);
    el.title = opts.tip || '站点的分数接口返回的真实分数';
    el.style.cssText =
      'display:inline-block;font-weight:700;color:' + (opts.color || '#c2410c') + ';' +
      'font-size:' + (opts.fontSize || '15px') + ';line-height:1.4;' +
      (opts.marginLeft ? 'margin-left:8px;' : '');
    return el;
  }

  function firstNumber(values) {
    for (var i = 0; i < values.length; i++) {
      var v = values[i];
      if (v === null || v === undefined || v === '') continue;
      var n = Number(v);
      if (isFinite(n)) return n;
    }
    return null;
  }

  function formatReleaseTime(ms) {
    var n = firstNumber([ms]);
    if (n === null) return '';
    var d = new Date(n);
    if (isNaN(d.getTime())) return '';
    var pad = function (x) { return (x < 10 ? '0' : '') + x; };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  /* ---------------- SPOC / 旧版考试页：#/learn/examlist ---------------- */
  function rememberLegacyExams(payload) {
    if (!payload || typeof payload !== 'object') return false;
    var body = payload.result && typeof payload.result === 'object' ? payload.result : payload;
    var term = body && body.mocTermDto;
    if (!term || !Array.isArray(term.exams)) return false;
    legacyExamsByTerm.set(String(term.id), term.exams);
    return true;
  }

  function legacyExamsFor(termId) {
    if (!termId) return null;
    termId = String(termId);
    if (legacyExamsByTerm.has(termId)) return legacyExamsByTerm.get(termId);
    try {
      var raw = sessionStorage.getItem('MOOC_LEARN_CHAPTER_LIST_' + termId);
      if (raw) {
        rememberLegacyExams(JSON.parse(raw));
        if (legacyExamsByTerm.has(termId)) return legacyExamsByTerm.get(termId);
      }
    } catch (e) {}
    return null;
  }

  function legacyExamScore(exam, card) {
    if (!exam) return null;
    var base = firstNumber([
      exam.userScore,
      exam.objectTest && exam.objectTest.userScore,
      exam.objectTestVo && exam.objectTestVo.userScore
    ]);
    if (base === null) return null;
    var bonus = firstNumber([
      exam.bonusScore,
      exam.objectTest && exam.objectTest.bonusScore,
      exam.objectTestVo && exam.objectTestVo.bonusScore
    ]);
    var total = firstNumber([
      exam.totalScore,
      exam.objectTest && exam.objectTest.objTotalScore,
      exam.objectTestVo && exam.objectTestVo.totalScore
    ]);
    if (total === null && card) {
      var totalNode = card.querySelector('.j-totalScore');
      var m = totalNode && (totalNode.textContent || '').match(/(\d+(?:\.\d+)?)/);
      if (m) total = Number(m[1]);
    }
    return {
      score: base + (bonus === null ? 0 : bonus),
      total: total,
      bonus: bonus === null ? 0 : bonus,
      release: exam.scoreReleaseTime || (exam.objectTest && exam.objectTest.evaluateScoreReleaseTime)
    };
  }

  function legacyExamTip(view) {
    var tip = '页面自己的课程接口已经返回了这次测验的成绩，但还没到页面的正式公布渲染条件';
    var release = formatReleaseTime(view.release);
    if (release) tip += '（页面标注公布时间：' + release + '）';
    if (view.bonus) tip += '；含加分 ' + num(view.bonus);
    return tip + '。当前显示的是接口真实返回值，最终以课程团队公布为准。';
  }

  function paintLegacyExamScore(card, view) {
    var host = card.querySelector('.j-validScore');
    if (!host) return;
    var text = '成绩 ' + num(view.score) + ' / ' + num(view.total);
    var tip = legacyExamTip(view);
    var existing = host.querySelector('.dsh-real-score');
    if (existing) {
      if (existing.textContent !== text) existing.textContent = text;
      if (existing.title !== tip) existing.title = tip;
      return;
    }
    // 已到公布时间后站点会自己显示带数字的正式成绩，保留它，避免重复。
    if (/\d/.test(host.textContent || '')) return;
    host.replaceChildren(makeScore(view.score, view.total, { text: text, tip: tip }));
  }

  async function fillLegacyExamList() {
    var cards = document.querySelectorAll('.u-quizHwListItem.eaxmListItem');
    if (!cards.length) return;
    var tid = '';
    try { tid = new URLSearchParams(location.search).get('tid') || ''; } catch (e) {}
    var exams = legacyExamsFor(tid);
    if (!exams || !exams.length) return;
    var byChapter = new Map();
    for (var i = 0; i < exams.length; i++) {
      var item = exams[i];
      if (item && item.chapterId !== null && item.chapterId !== undefined) {
        byChapter.set(String(item.chapterId), item);
      }
    }
    for (var j = 0; j < cards.length; j++) {
      var card = cards[j];
      var exam = byChapter.get(String(card.id || ''));
      if (!exam) continue;
      var view = legacyExamScore(exam, card);
      if (!view) continue;
      paintLegacyExamScore(card, view);
    }
  }

  /* 页面用 XMLHttpRequest 加载 mocTermDto.exams；在 document-start 包住 open。
     不要改 send：站点之后会用捕获到的原生 send 再包一层（Accept-Language），
     若监听只装在 send 包装器里会被绕过。NEJ 还在 open 前装好 onreadystatechange，
     并在自己的 readyState=4 回调里取走响应、随即回收 XHR；后加的监听只能看到
     readyState=0 的空对象。因此 open 时先把已有 onreadystatechange 包一层，
     让它在原回调消费之前读一次结果，同时保留普通 addEventListener 路径。
     若注入晚了一步，fillLegacyExamList 还会从页面自己写的 sessionStorage 缓存读取。 */
  function installLegacySniffer() {
    if (typeof XMLHttpRequest === 'undefined') return;
    var urls = new WeakMap();
    var proto = XMLHttpRequest.prototype;
    var nativeOpen = proto.open;
    var targetPattern = /\/web\/j\/courseBean\.getLastLearnedMocTermDto\.rpc(?:[?#]|$)/;
    proto.open = function (method, url) {
      var xhr = this;
      var requestUrl = String(url || '');
      try { urls.set(xhr, requestUrl); } catch (e) {}
      var result = nativeOpen.apply(this, arguments);
      if (!targetPattern.test(requestUrl)) return result;

      var done = false;
      var readResult = function () {
        if (done || xhr.readyState !== 4) return;
        done = true;
        try {
          var current = urls.get(xhr) || '';
          if (!targetPattern.test(current)) return;
          if (xhr.status < 200 || xhr.status >= 300) return;
          var data = xhr.responseType === 'json' ? xhr.response : JSON.parse(xhr.responseText);
          if (rememberLegacyExams(data)) schedule();
        } catch (e) {}
      };

      var prior = xhr.onreadystatechange;
      if (prior && prior.__dshExamSniffer) prior = prior.__dshExamOriginal;
      if (typeof prior === 'function') {
        var wrapped = function () {
          readResult();
          return prior.apply(this, arguments);
        };
        wrapped.__dshExamSniffer = true;
        wrapped.__dshExamOriginal = prior;
        try { xhr.onreadystatechange = wrapped; } catch (e) {}
      }
      // 普通/异步 XHR 以及只走 readystatechange 的实现都覆盖到。
      xhr.addEventListener('readystatechange', readResult);
      xhr.addEventListener('load', readResult);
      return result;
    };
  }

  /* ---------------- 新版页面：/mooc/learn/<cid>/assessments ---------------- */
  async function fillNewPage() {
    var cards = document.querySelectorAll('article.learn-assessment-card');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var panel = card.querySelector('[id^="assessment-panel-quiz-"]');
      if (!panel) continue;
      var testId = panel.id.replace('assessment-panel-quiz-', '');
      var data = await loadSummary(testId);
      if (!data) continue;
      var attempts = data.attempts || [];
      var pending = attempts.length === 0;

      // 卡片头部：不展开就能看到有效分数
      var head = card.querySelector('.learn-assessment-head');
      if (head && !head.querySelector('.dsh-real-score')) {
        head.appendChild(
          pending
            ? makeScore(0, 0, {
                text: '未提交',
                color: '#9ca3af',
                fontSize: '13px',
                marginLeft: true,
                tip: '还没有提交记录'
              })
            : makeScore(data.effectiveScore, data.totalScore, {
                text: '有效 ' + num(data.effectiveScore) + ' / ' + num(data.totalScore),
                fontSize: '13px',
                marginLeft: true,
                tip: '有效分数：按课程规则（取最高分）计入本测验的成绩'
              })
        );
      }

      // 展开后的「有效分数」一行
      var scoreLock = panel.querySelector('button.learn-assessment-score-lock');
      if (scoreLock) {
        var host = scoreLock.closest('.learn-assessment-score-actions') || scoreLock.parentElement;
        if (host) {
          host.insertBefore(
            pending
              ? makeScore(0, 0, { text: '未提交', color: '#9ca3af', tip: '还没有提交记录' })
              : makeScore(data.effectiveScore, data.totalScore, {
                  tip: '有效分数：按课程规则（取最高分）计入本测验的成绩'
                }),
            scoreLock
          );
          scoreLock.remove();
        }
      }

      // 有效提交记录里的每次得分
      var locks = panel.querySelectorAll('button.learn-assessment-attempt-lock');
      for (var k = 0; k < locks.length; k++) {
        var btn = locks[k];
        var tr = btn.closest('tr');
        var td = btn.closest('td');
        if (!tr || !td) continue;
        var no = parseInt(String(tr.cells[0] ? tr.cells[0].textContent : '').trim(), 10);
        var rec = attempts[no - 1] || null;
        td.replaceChildren(
          makeScore(rec ? rec.score : data.effectiveScore, data.totalScore, {
            fontSize: '14px',
            tip: rec ? '第 ' + no + ' 次提交得分' : '该次得分接口未返回'
          })
        );
      }
    }
  }

  /* ---------------- 旧版页面：#/learn/quizscore?id=..&aid=.. ---------------- */
  async function fillLegacyPage() {
    var m = location.hash.match(/quizscore\?id=(\d+)(?:&aid=(\d+))?/);
    if (!m) return;
    var data = await loadSummary(m[1]);
    if (!data) return;

    var attempts = data.attempts || [];
    var rec = null;
    for (var i = 0; i < attempts.length; i++) {
      if (m[2] && String(attempts[i].aid) === String(m[2])) rec = attempts[i];
    }
    if (!rec && attempts.length) rec = attempts[attempts.length - 1];

    var span = document.querySelector('.j-triggerLockScore');
    if (span && !span.dataset.dshDone) {
      span.dataset.dshDone = '1';
      span.textContent = num(rec ? rec.score : data.effectiveScore);
      span.style.color = '#c2410c';
      span.style.fontWeight = '700';
      span.title = '站点默认锁住不显示，脚本从成绩接口读出';
    }
  }

  /* ---------------- 常驻监听 ---------------- */
  async function run() {
    try {
      await fillNewPage();
      await fillLegacyPage();
      await fillLegacyExamList();
    } catch (e) {
      console.warn('[MOOC 分数] 出错：', e);
    }
  }

  var scheduled = null;
  function schedule() {
    if (scheduled) return;
    scheduled = setTimeout(function () {
      scheduled = null;
      run();
    }, 400);
  }

  installLegacySniffer();
  if (document.documentElement) {
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  } else {
    document.addEventListener('DOMContentLoaded', function () {
      new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
    }, { once: true });
  }
  window.addEventListener('load', run);
  window.addEventListener('hashchange', run);
  run();
})();
