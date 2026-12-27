# 专注记 iOS 开发交接说明

## 目标

在保留估计、实践、复盘、调整主线的前提下，提供一个适合 iPhone 使用的原生移动入口。iOS 版本优先解决开工、计时、快速记录、今日执行、提醒和回顾，任务树、AI 助手、同步和详情编辑逐步补齐。

## 技术路线

采用 React Native + TypeScript，优先使用 Expo modules，并保留原有 TypeScript 领域核心。现有桌面端的 React 组件和 CSS 不直接搬到 iOS，移动端重新使用 Native primitives 设计信息层级。

选择这条路线的原因是核心业务已经是 TypeScript，事项树、投入记录、依赖、重复提醒、截止日期、AI 提案和同步协议可以共享。SwiftUI 适合原生体验，但会要求把现有领域逻辑和大量测试重新移植一遍。

## 共享层拆分

后续从 `desktop/core` 提取为独立 workspace package。

- `packages/domain` 保存纯业务规则、命令、快照、日期、投入、依赖和回顾计算
- `packages/contracts` 保存 API、同步和 AI 提案协议
- `packages/storage` 提供 SQLite、备份和迁移接口
- `apps/desktop` 保留 Electron 适配层
- `apps/ios` 提供 React Native 界面和 iOS 原生适配层

提取过程保持现有桌面测试不变。每次移动一组模块都先让桌面核心测试通过，再接入 iOS。

## iOS 适配规则

桌面能力需要移动端替代方案。

| 桌面能力 | iOS 方案 |
| --- | --- |
| 托盘计时器 | App 内计时卡片、锁屏 Live Activity、动态岛和本地通知 |
| 全局快速记录 | 主屏快捷指令、App Shortcuts、Widget 和应用内快速记录 |
| 常驻置顶提醒 | 本地通知、Live Activity 和锁屏提醒 |
| Electron SQLite | SQLite 原生适配，优先 `expo-sqlite`，保留迁移和备份格式 |
| 本机 API | iOS 内部 service bridge。外部控制继续走明确授权的同步/API 服务 |
| 鼠标拖拽树 | 长按拖拽、底部移动操作和键盘不可用时的层级选择器 |
| 多窗口详情 | Navigation stack、sheet 和 split view |
| Windows/macOS 快捷键 | iOS 快捷指令、菜单命令和外接键盘快捷键 |

计时不能依赖应用一直在前台运行。开始、暂停、结束和恢复都必须写入持久化状态，后台只使用系统允许的时间和通知能力。应用恢复时以持久化的实际区间重新计算投入，不把离线时间伪造为工作时间。

## 首个可用切片

第一阶段只做一个完整闭环。

1. 今日页显示当前计时、今天做、手头清单和今日进展
2. 快速添加事项，支持自然日期和标签前缀
3. 开始、暂停、结束、补记和放弃投入
4. 25 分钟结束后进入 5 分钟休息卡片，休息结束只提示继续，不自动开工
5. 本地通知和 Live Activity 显示计时状态
6. SQLite 持久化，重启后恢复事项和投入
7. 从桌面导入一份备份，验证事项、标签、历史投入和回顾记录不丢失

第二阶段加入任务树、分组、截止时间、提醒和日历回顾。第三阶段加入 AI 助手、同步和依赖编辑。

## 不在第一阶段搬运的内容

- Windows 托盘和 Electron 窗口控制
- macOS 专属菜单和浮动窗口
- 复杂的多列任务表格
- 远程控制本机的 loopback API

## macOS 构建验收

在 Mac 上执行以下验收。

```sh
cd focus-journal
npm ci --prefix desktop
npm test --prefix desktop
npm run lint --prefix desktop
npm run ios:doctor --prefix desktop
npm run ios:build --prefix desktop
npm run ios:test --prefix desktop
```

新增的 iOS 命令必须明确失败原因。没有 Xcode、模拟器或签名配置时只报告缺失条件，不修改桌面数据和用户密钥。

## 交接前检查

- Mac 端通过 Codex/Paseo 连接并能看到本仓库
- Mac 安装 Xcode、iOS Simulator 和 Node.js
- 不在聊天中发送 Apple 密码、证书私钥或 API 密钥
- 先使用模拟器验证，再决定是否进行真机签名
