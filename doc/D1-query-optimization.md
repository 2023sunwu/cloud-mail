# D1 查询优化

本次代码优化不删除邮件、不重建数据库、不更换绑定。

## 已处理的读取来源

| 来源 | 改进 |
| --- | --- |
| 管理员的邮件列表、轮询请求 | 通过原有登录校验后，跳过管理员本就不依赖的多表权限查询；普通用户仍然实时检查权限 |
| 分析页历史统计 | 默认启用 KV 缓存；整体响应缓存 30 分钟，历史汇总和图表缓存 6 小时；全局汇总跨时区共用 |
| 分析页并发打开 | 同一 Worker 实例合并相同统计刷新；不同实例通过 KV 共用已完成结果 |
| 分析定时任务 | 不再主动遍历并重算所有时区缓存，改为有人查看时按需计算 |
| 趋势图统计 | 原始时间字段先限定最近 15 天范围，使时间索引生效，再按本地日期分组 |
| 验证码配置 | 不需要按 IP 累计验证次数时，不查询验证记录表 |
| 普通删除附件 | 使用目标键的引用检查，避免每封邮件都对整张附件表 GROUP BY |
| 旧列表继续加载 | 后续批次不重复统计总数或查最新邮件；首次统计结果保留 |
| 邮件轮询 | 原有每页 10/20/50/200、至少间隔 60 秒和后台标签页暂停继续保留；视图销毁后终止循环 |

统计页的缓存提示显示历史数据的生成时间；读取暂时失败时可显示一天内的旧统计并标记，邮件列表仍按正常实时查询返回。

## 已有线上数据库需要执行一次索引脚本

GitHub 自动部署只更新程序，不会自动为已有 D1 数据库创建索引。不要重新访问 `/api/init`。

方式一：在 Cloudflare 控制台打开 **存储和数据库 → D1 → cloudmail → 控制台**，复制 `mail-worker/sql/performance-indexes.sql` 的全部内容执行一次。

方式二：在 Windows PowerShell 分行执行：

```powershell
cd E:\codexworks\cloud-mail\mail-worker
pnpm exec wrangler login
pnpm exec wrangler d1 execute cloudmail --remote --file .\sql\performance-indexes.sql
```

脚本只增加非唯一索引，可重复执行，不改邮件内容或用户账号。索引针对邮件翻页、附件归属和键、邮箱查找、回调更新、账号列表、星标、权限关联、验证记录和历史趋势。

若当天 D1 额度已用尽，先等 UTC 零点（北京时间早上 8 点）恢复后再执行。建索引本身也会产生一次性读取/写入，此后索引随数据自动维护。以后新建数据库初始化时会自动创建这些索引。

## 缓存配置

部署配置已设置 `analysis_cache=true`，确保本次优化启用。其他缓存时间无须新增环境变量即可使用默认设置。若要关闭缓存，需同时修改部署配置中的开关。

| 变量 | 默认值 | 含义 |
| --- | --- | --- |
| analysis_cache | true | 分析缓存开关；false 保留实时计算行为 |
| analysis_cache_ttl | 1800 | 分析响应的缓存秒数，范围 300–86400 |
| analysis_history_cache_ttl | 21600 | 历史汇总与图表缓存秒数，范围 1800–86400 |

历史统计允许有延迟，收件、发件和已读状态不等待这些缓存。若特别重视统计实时性，可缩短缓存时间，但会增加 D1 扫描量。

## 验证与观察

```powershell
cd E:\codexworks\cloud-mail\mail-worker
node --test test/read-cache.test.mjs test/security-reads.test.cjs test/analysis-reads.test.cjs test/settings-reads.test.cjs test/inbox-clear.test.cjs
python test/query-plans.test.py
```

测试覆盖并发缓存、缓存过期和故障恢复、不同数据库隔离、跨时区共享、普通用户权限、配置脱敏、正负和半小时时区的日期边界、附件共享引用、索引使用及脚本重复执行。

生产实际节省比例需要在 D1 的 Metrics → Row Metrics 中观察。D1 按扫描行数计费，不按返回邮件数量计费；大量包含匹配搜索（`%关键词%`）、全量汇总和集中批量清理仍会消耗读取额度，不能保证所有业务规模都不超限。

参考：https://developers.cloudflare.com/d1/platform/pricing/ 、 https://developers.cloudflare.com/d1/best-practices/use-indexes/

## 收件箱清空

收件箱的清空图标位于刷新前，只向有邮件删除权限的用户显示。后端 `/email/clear` 同样要求删除权限，并从登录身份取得用户 ID，不接受客户端指定其他用户。

范围为当前邮箱的正常收件；若当前邮箱启用了汇总收件，则为该用户自己的汇总收件。发件、其他用户、其他未汇总邮箱以及任务开始后新收到的邮件保留。附件分批清理，共享文件仍被其他邮件引用时保留。清理任务绑定用户和邮箱，可在失败后重试。
