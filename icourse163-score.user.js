// ==UserScript==
// @name         中国大学MOOC · 显示被锁住的测验分数
// @name:en      icourse163 · Show Hidden Quiz Scores
// @namespace    https://github.com/cyhkbl/icourse163-score-visible
// @version      1.0.0
// @description  把「测验与作业」里被认证服务挡住的分数（有效分数、每次提交得分、「本次得分为」）直接显示出来
// @description:en Show the quiz scores that icourse163 hides behind its certification paywall
// @author       cyhkbl
// @license      MIT
// @homepageURL  https://github.com/cyhkbl/icourse163-score-visible
// @supportURL   https://github.com/cyhkbl/icourse163-score-visible/issues
// @match        https://www.icourse163.org/mooc/learn/*
// @match        https://www.icourse163.org/learn/*
// @run-at       document-idle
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
*/

(function () {
  'use strict';

  var API = function (testId) {
    return '/front-mooc-learn/api/learn/assessments/quiz/' + testId + '/summary';
  };
  var cache = new Map();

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

  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('load', run);
  window.addEventListener('hashchange', run);
  run();
})();
