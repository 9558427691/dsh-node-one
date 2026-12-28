# 操作索引

所有请求都发送给 node_one_lab 或 CLI。以 JSON 对象中的 action 选择动作。写入需要 id 和 actor。新事项取新编号，后续操作沿用原编号。actor 代表真正实施当前动作的人或模型。每次写入返回该条详情和台账序号，可在下一次提交时附 expectedSeq。只读查询无需 actor。下面的问号表示选填，条件性要求见各节。

~~~json
{"action":"help","topic":"forecast"}
~~~

## 先确定工作路线

- status 显示所有记录。inspect(id) 只查一项。history(id?,offset?,count?) 按请求编号过滤；默认从首项起取 20 条，最多 100。handoff(scope?) 显示待处理、现实债、历史交付、决定与观察。按范围筛选时，未标注该范围的独立记录可能不在内。
- route(scope,situation?) 返回同类术语、当前本地技能、进行中的方法、冲突案例和建议。routine 指普通任务，uncertain 指关键决定不明，defect 指修复，mismatch 指指标和体验冲突，repeat 指重复失败，integration 指跨模块任务，new_method 指新增方法。direct 代表无需启动额外流程，不是写操作。
- signals 提示待研究的能力缺口。recall(scope) 保留同类成功、反例和未决项。分类依赖 scope 文字一致，不做语义猜测。catalog(scope?) 只展示当前生效版本。
- review_plan(focus?,partBytes?) 按一代当前清单生成阅读分工。focus 是优先路径前缀。片长按原文件字节估算，默认 48000 字节、每片最多 24 项。未直接打开源码、未计算模型 Token、未完成任何评审。

## 方法实验

1. frame(title,scope,question,assumption,metric,criterionRisk,budget?,linked?)。默认两轮，范围 1 到 5。先定义能改变行动的问题。若 linked 指向被质疑的标准，给出新标准。
2. forecast(method,alternative,reason,prediction,counterexample,probe,methodMetric?,command?)。预测写入后不能覆盖。若打算评价做法本身，事先填写 methodMetric。若使用一代验证记录，预先填完整命令；没有填则只能使用外部观察。
3. observe(source,observation,outcome,evidence,environment,limit,debtId?)。source 为 external 或 checkpoint。后者需当前检查点同命令的最新记录，产生于预测之后。outcome 为 supports、contradicts 或 unclear。异常中断不得登记成明确结论。外部材料只保存描述和位置，不自动查证。
4. rethink(criterion,rival,choice,note,next,trigger,revision?,effect?,usefulness?,methodEvidence?)。rival 记录至少一种替代解释。effect 取 changed、unchanged、unknown 表示是否改变决定。usefulness 取 helped、hurt、unclear。keep 要有 helped，drop 要有 hurt，均需 methodMetric 和另述的 methodEvidence，在相同版本下给出。这里不会自动比较文本含义。
5. choice 还可以是 switch、reframe 或 defer。switch 在预算内只能转向前一轮的备选；预算到达时停止。criterion 为 adequate 时可按依据取舍；flawed 时只能 reframe；unknown 时只能重设或暂缓。reframe 必须给出 revision，旧标准和观察保留。以上三种选择将 usefulness 留为 unclear。
6. 任何进行中阶段都可 pause(note,next,trigger) 并结束该条，之后新建带 linked 的问题。只有真实观察足以改变选择时才值得恢复。
7. challenge 比 frame 多传 linked、baseline、costLimit，关联已结束且有观察的普通反思。限定一轮，forecast 的 alternative 应与 baseline 一致。可以把先前的反思步骤或评估办法本身作为研究对象。系统不自动采集时间和成本。

## 专业协作

- term(title,scope,definition,contrast) 定义领域词和反例。redefine(definition,contrast,note,evidence) 保留每个版本。route 展示当前版本。
- slice(title,scope,behavior,boundaryTest,rollback,writes,risk?,depends?) 每次建立一个能从外部观察的切片。writes 填相对路径数组，只读填空数组。risk 为 routine 或 high，仅作标记。depends 引用先前建立的切片、决策、现实债或问题。begin 开始，release(note) 放开写入范围。amend(note) 退回修改，重新 begin。accept(command,evidence,observation,environment,limit) 由另一位执行者在当前检查点交出范围之后取得通过记录，声明实际行为和范围。它不代替修复项的四轴签字。
- 合并多个切片时尽量把前置依赖放在 decision 或 slice 上。依赖已关闭的修复问题时，begin 和 accept 还要求问题的关闭记录覆盖当前版本。变化后须重做判断。路径相交检查只按声明的相对路径，采用大小写折叠，不是系统级写锁。
- [角色](roles.md) 管理委任、主问题、交接、退位与重返。[证据](evidence.md) 管理缺陷、评审和复验。[能力演进](evolution.md) 管理缺口、对照、采纳、退役和回退。
- 旧 trial(title,metric) 和 evaluate(verdict,note,evidence) 仅记一项轻量试用。结论为 keep、drop 或 retry，不会采纳技能。

## 跨项目迁移

在来源项目调用 skill_export(id,label)，label 用不含用户信息的来源别名。它仅返回在用卡片的 packet 和提示。CLI 也可用 node cli.mjs config.json export S01 项目甲 输出单独的 packet。导出内容需自行检查是否含项目私有信息，不自动对外发送。

在目标项目登记 gap_open，创建一个新的编号调用 skill_import(gap,context,packet)。context 说明新旧环境差异和需要重新比较的条件，packet 为对象。程序仅复制技能文字字段，采用本地 scope，保留来源别名和版本，不继承采纳结论。后续从 skill_plan 重新开始。原项目的角色、案例、用户身份和权限不会转移。
