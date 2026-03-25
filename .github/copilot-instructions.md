# 项目指南

## 构建与测试

- 使用 `npm install` 安装依赖。
- 使用 `npm test` 运行完整测试套件。
- 完成功能后，请依次运行 `npm run typecheck` 和 `npm run lint`，确保类型和代码质量符合规范。

## 架构

- `src/main` 各种运行时入口
- `src/app` 是主业务目录
  - `config` 配置相关代码
	- `llm` 语言模型相关代码，包括 provider、session 管理等
- `src/common/instantiation` 是依赖注入基础设施
- `src/common/basic` 放通用底层工具

## 约定

- 本项目使用 Node.js ESM TypeScript。TypeScript 源码中的导入路径要保留 `.js` 后缀。
- service 依赖注入：
	- 需要共享状态、配置、缓存或外部资源访问的模块，优先收敛为 service
	- service 文件优先采用 `xxxService.ts` + `xxxService.interface.ts` 配对形式，并放在对应 `src/app/<domain>/` 目录下
	- service 间依赖通过构造函数注入和 decorator 标注获取，不在流程代码中直接 `new` 下游依赖
	- 纯函数、轻量映射、算法拼装不必强行 service 化，继续保留在 `pipeline/`、`retrieval/`、`translation/` 等模块的纯函数中
	- 如果一个能力既要读配置又要调模型或缓存，优先抽 service；如果只是对输入做纯变换，优先保留普通函数
    - 新增 service 时，同步考虑：接口定义、单例注册、测试覆盖，以及它是否真的应该进入容器。
- 测试应保持当前 Vitest 风格：断言明确、临时目录要清理、尽量少做 mock。
- 如果涉及注释，请示用中文；如果涉及日志输出，也请使用中文，保持与用户交互的一致性。
- 请尽量使用undefined而不是null来表示缺失值，除非特定场景（如数据库字段）更适合使用null。

## 易错点

- DI 重构过程中避免引入循环依赖；一旦两个 service 互相需要，优先重新划分职责，而不是在容器层做绕行补丁。
- 不要把容器访问下沉到普通业务函数里；容器应停留在 `service.ts`、测试装配代码或极少数明确的装配边界。

## 其它

- 无论用户使用什么语言提问，请始终使用中文回答。
- 命令行运行环境为 PowerShell
- 当你需要验证时，请直接通过命令行，而非vscode中的相关功能，譬如通过命令行来跑测试，不要使用vscode中的测试插件或功能来跑测试。
- 如果你需要创建新的提交，请确保提交信息的简洁，不要超过30个字符，并且使用中文。
