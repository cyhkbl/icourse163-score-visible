# 中国大学MOOC · 显示被锁住的测验分数

一个用户脚本（Tampermonkey / Violentmonkey）：把中国大学MOOC「测验与作业」里被藏起来的分数直接显示出来——包括有效分数、每次提交的得分，以及旧版成绩页那句空的「本次得分为：」。

![效果](docs/screenshot.jpg)

## 安装

- Greasy Fork：<https://greasyfork.org/zh-CN/scripts/>（待发布）
- 直装（需要先装 Tampermonkey 或 Violentmonkey）：
  <https://raw.githubusercontent.com/cyhkbl/icourse163-score-visible/main/icourse163-score.user.js>

## 它做什么

- 测验卡片标题右边直接显示 `有效 18 / 20`，没提交的写「未提交」，不用逐张展开
- 展开后的「有效分数」一栏填上真实数字
- 「有效提交记录」表格里每次提交的「得分」从锁图标换成分数
- 旧版 `#/learn/quizscore?id=…&aid=…` 页面把「本次得分为：」的空缺补上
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

脚本只读这一个接口，不提交、不改动任何数据。

## 已知限制

- 「考试」页的分数没处理，等考试开放后再说
- 每题对错和答案解析看不到：接口里 `stdAnswer`、`analyse` 都是 `null`，是服务端抹掉的，改前端拿不到
- 课程总评成绩同样在认证服务后面

## 兼容性

Chrome / Edge + Tampermonkey 5.x 实测通过；Firefox + Tampermonkey 理论可用，未实测。

## 维护提示

站点改版时先看这三处还成不成立：

- 卡片 `article.learn-assessment-card`，标题 ` .learn-assessment-head`
- 折叠面板 `[id^="assessment-panel-quiz-"]`
- 接口 `/front-mooc-learn/api/learn/assessments/quiz/<id>/summary`

## License

MIT
