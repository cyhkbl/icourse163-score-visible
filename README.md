# 中国大学MOOC · 显示被锁住的测验分数

一个用户脚本（Tampermonkey / Violentmonkey）：把中国大学MOOC里被藏起来的分数直接显示出来——包括新版「测验与作业」的有效分数和每次提交得分、新版考试页的成绩、旧版成绩页那句空的「本次得分为：」，以及浙大班 SPOC 旧版考试列表中尚未到公布时间、页面故意不渲染的测验成绩。

![效果](docs/screenshot.jpg)

## 安装

先装 Tampermonkey 或 Violentmonkey，然后点这个链接，在弹出的安装页点「安装」：

<https://raw.githubusercontent.com/cyhkbl/icourse163-score-visible/main/icourse163-score.user.js>

Tampermonkey 会自动检查更新，脚本 @version 升级后自动提示。

## 它做什么

- 测验卡片标题右边直接显示 `有效 18 / 20`，没提交的写「未提交」，不用逐张展开
- 展开后的「有效分数」一栏填上真实数字
- 「有效提交记录」表格里每次提交的「得分」从锁图标换成分数
- 旧版 `#/learn/quizscore?id=…&aid=…` 页面把「本次得分为：」的空缺补上
- 浙大班 SPOC 的 `#/learn/examlist`：嗅探页面自己收到的课程章节响应，把接口已经返回、但被「成绩公布时间」分支藏起来的分数显示在对应测验卡片的右上角（例如 `成绩 18 / 20`）
- 普通 MOOC 的新版考试页（`/learn/<课程>?tid=<学期>#/learn/examlist`，页面有「新版考试」卡片）：嗅探 `getNewExamList.rpc` 响应，在考试标题旁显示接口已有、页面尚未展示的分数（例如 `成绩 88.50 / 100`）
- 页面路由切换、展开收起后会自动重新填充

## 为什么网页上看不到分数

2026 年改版后，慕课把测验分数做成了营销位：

- 提交记录里的分数是一个锁图标，`aria-label` 写着「第1次提交成绩已锁定，点击查看解锁权益」
- 「有效分数」那一栏只放了这个锁按钮
- 旧版成绩页的 `本次得分为：<空>/20.00`，空白处是一个 `j-triggerLockScore` 占位

点锁会引导到「升级认证学习」，认证服务 99 元/半年。分数并不是没算出来，只是被付费墙挡在渲染层外面。

## 数据从哪来

新版页面自己会调这个接口，同源、带登录 Cookie 就能取到：

```
GET /front-mooc-learn/api/learn/assessments/quiz/<testId>/summary
```

```json
{
  "code": 0,
  "result": {
    "kind": "quiz",
    "effectiveScore": 18,
    "effectiveScoreRule": 2,
    "totalScore": 20,
    "usedTryCount": 1,
    "totalTryCount": 3,
    "attempts": [
      { "aid": "3550031295", "testId": "1258628396", "score": 18, "submitTime": 1794060977388 }
    ]
  }
}
```

- `effectiveScore`：有效分数，`effectiveScoreRule: 2` 表示取多次提交里的最高分
- `attempts[].score`：每次提交的得分
- `testId`：页面里以 `id="assessment-panel-quiz-<testId>"` 的形式出现

脚本只读取页面自己调用的接口或响应，不提交、不改动任何数据。

### SPOC 旧版考试列表

概率论等浙大班 SPOC 打开的是旧版 `/spoc/learn/<课程>?tid=<学期>#/learn/examlist` 页面，DOM 和接口都不是上面那套。页面自己会请求：

```
POST /web/j/courseBean.getLastLearnedMocTermDto.rpc
-> result.mocTermDto.exams[]
```

每个考试项包含 `chapterId`（对应卡片的 `id`）、`userScore`、`bonusScore`、`totalScore`、`scoreReleaseTime`。页面只在 `当前时间 >= scoreReleaseTime` 且 `scorePubStatus` 已确认时才把 `userScore` 写进 DOM；在那之前，接口本身已经返回了成绩。

```json
{
  "chapterId": 101,
  "name": "测验1",
  "userScore": 18,
  "bonusScore": 0,
  "totalScore": 20,
  "scoreReleaseTime": 1798423200000,
  "scorePubStatus": 2
}
```

脚本设置为 `@run-at document-start`，包住 `XMLHttpRequest.open`，只读观测目标请求的响应，不额外发请求，也不改请求参数或服务端数据。页面自身的框架会在 `readyState === 4` 的回调里立刻取走响应并回收 XHR，所以脚本会在 `open` 时先包住已有的 `onreadystatechange` 回调，在原回调消费前复制结果，同时兼容普通事件监听。若脚本注入晚于页面请求，则回退读取页面自己缓存的 `sessionStorage["MOOC_LEARN_CHAPTER_LIST_<tid>"]`。显示值是 `userScore + bonusScore`；鼠标悬停可看到页面标注的正式公布时间，最终以课程团队公布为准。站点到点正常显示数字成绩后，脚本不会再加一份重复的。

### 普通 MOOC 新版考试页

普通 `/learn/<课程>?tid=<学期>#/learn/examlist` 若显示「新版考试」卡片，则走另一条接口：

```
POST /web/j/courseBean.getNewExamList.rpc
-> result[]
```

数组每项包含 `termId`、`chapterId`、`name`、`userScore`、`bonusScore`、`totalScore`、`scoreReleaseTime`、`scorePubStatus`。当 `scorePubStatus` 为 `0` 且未到公布时间时，页面只显示「评分阶段」「期中/期末考试还未开放」等状态，不把 `userScore` 写进 DOM；接口已经返回了分数。

```json
{
  "termId": 123456,
  "chapterId": 101,
  "name": "期末考试",
  "userScore": 88.5,
  "bonusScore": 0,
  "totalScore": 100,
  "scoreReleaseTime": 1799978418476,
  "scorePubStatus": 0
}
```

脚本同样在 `document-start` 只读观测页面自己发出的 XHR，不额外发请求。拿到数组后按 `termId` 缓存，用 `chapterId` 找到 `#j-new-exam-card` 内对应的考试卡片，再按接口返回的考试名称定位标题节点，把 `成绩 userScore+bonusScore / totalScore` 插到标题节点外侧的同一个 flex 容器里（标题自身有 `max-width`、`overflow: hidden` 和省略号裁剪，不能塞进标题内部）。考试标题本身含数字也不会误判为已有成绩；没有 `userScore` 的考试不显示。

## 已知限制

- 每题对错和答案解析看不到：接口里 `stdAnswer`、`analyse` 都是 `null`，是服务端抹掉的，改前端拿不到
- 课程总评成绩同样在认证服务后面
- SPOC 旧版页目前处理的是「考试」列表（`#/learn/examlist`）里已有 `userScore` 的测验；没有 `userScore` 的未提交/未评分项不显示，SPOC 的普通测验与作业列表尚未适配
- 新版考试页只处理页面返回 `userScore` 的考试；页面未渲染、接口也没给分的考试不会猜测。新版考试响应目前只靠 `document-start` 的 XHR 嗅探，没有额外请求回退
- 提前显示的是页面接口的原始返回值，不是官方提前公布；教师调整或复核后以正式发布为准

## 兼容性

Chrome / Edge + Tampermonkey 5.x 可用。1.2.1 已在 Edge 159 + 篡改猴 5.4.1 的浙大班 SPOC 旧版考试页和普通 MOOC 新版考试页实测；Firefox + Tampermonkey 理论可用，未实测。

## 测试

回归测试用 jsdom 执行真实用户脚本，覆盖 SPOC 旧版与普通 MOOC 新版考试 XHR 嗅探（含 `send` 被页面改写、页面回调先消费并回收 XHR 的场景）、`sessionStorage` 回退、0 分/加分、含数字的考试标题、已显示成绩不重复以及新版测验页面回归：

```bash
npm install
npm test
```

## 维护提示

站点改版时先看这几处还成不成立：

- 卡片 `article.learn-assessment-card`，标题 ` .learn-assessment-head`
- 折叠面板 `[id^="assessment-panel-quiz-"]`
- 接口 `/front-mooc-learn/api/learn/assessments/quiz/<id>/summary`
- SPOC 旧版卡片 `.u-quizHwListItem.eaxmListItem`（`id` 是 `chapterId`）、分数位 `.j-validScore`、缓存键 `MOOC_LEARN_CHAPTER_LIST_<tid>`、接口 `POST /web/j/courseBean.getLastLearnedMocTermDto.rpc` 的 `result.mocTermDto.exams[]`
- 普通 MOOC 新版考试容器 `#j-new-exam-card`（考试卡片 `id` 是 `chapterId`，标题是接口返回的 `name`）、接口 `POST /web/j/courseBean.getNewExamList.rpc`（`termId` 表单参数）的 `result[]`

## License

MIT
