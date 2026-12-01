# 选择测试（从众心理实验）

一个用于研究**从众行为**的匿名在线小实验。

参与者对每道题作答后，会先看到当前的选择分布，再被邀请确认或修改自己的选择。
管理员在后台可以布置题目，并查看每一位参与者「第一次选了什么、第二次选了什么、有没有改」。

> 前端页面刻意**不告知**参与者实验目的，也不出现「从众」「多数意见」等字眼，
> 否则参与者会意识到自己被观察，从而影响是否改变答案。相关文案请勿随意改回。

![答题界面](docs/images/02-answer.png)

---

## 一、核心设计

### 参与者视角：每题都是「选 → 看 → 选」三页

```
第 1 题  作答 ──→ 看本题统计 ──→ 确认/修改 ──┐
                                              ↓
第 2 题  作答 ──→ 看本题统计 ──→ 确认/修改 ──┤
                                              ↓
最后一题  作答 ──→ 看本题统计 ──→ 确认/修改 ──→ 提交
```

几个关键细节：

| 环节 | 行为 |
|---|---|
| 作答页 | 四个选项，必须选中才能点「查看统计」 |
| 统计页 | 显示**这道题**当前的分布，条形图 + 人数 |
| 确认页 | **自动预选**你刚才的答案，直接点「下一题」即为保持不变 |
| 提 交 | 全部题目走完后统一写入数据库 |

### 统计口径：按「第二次（改后）选择」统计

这一点非常重要，统计函数 `get_question_counts` 取的是 `second_option_index`：

```sql
select second_option_index, count(*)
from public.answers
where question_id = target_question_id
group by second_option_index
```

**为什么不用第一次选择？** 参与者在看统计时还没有做出第二次选择，如果统计依据是「第一次选择」，
那他看到的是与自己无关的旧数据，分布接近随机，反而干扰判断。用改后选择，呈现的才是当前真实的共识。

---

## 二、页面一览

| 页面 | 文件 | 说明 |
|---|---|---|
| 答题端 | `index.html` + `app.js` | 参与者入口，匿名访问 |
| 管理端 | `admin.html` + `admin.js` | 需登录，布置题目、查看数据 |

### 答题端

| 开场 | 作答 |
|---|---|
| ![开场](docs/images/01-intro.png) | ![作答](docs/images/02-answer.png) |

| 统计 | 确认 |
|---|---|
| ![统计](docs/images/03-stats.png) | ![确认](docs/images/04-confirm.png) |

### 管理端

点开任意一道题，顶部先用饼图给出「修改了答案 / 保持不变」的比例，下面是逐人明细。

![管理端](docs/images/05-admin.png)

- 饼图红色＝修改了答案，绿色＝保持不变，百分比直接标在扇区上
- **没有数据时显示一整张灰饼**，不会用随机数伪造分布
- 明细表列出每位参与者的第一次、第二次选择与是否修改
- 每道题右侧有「编辑」「删除」按钮，删除有二次确认

---

## 三、快速开始

### 1. 初始化数据库

在 Supabase 的 **SQL Editor** 中执行 [`supabase.sql`](supabase.sql)。
脚本会创建四张表、配置 RLS 策略、并建立统计函数与对比视图。

### 2. 创建管理员账号

管理员**不在网站上注册**，需要在 Supabase 控制台创建：

1. 打开 Supabase 项目 → `Authentication` → `Users`
2. 点击 `Add user` → `Create new user`
3. 填写邮箱和密码并确认
4. 打开网站的 `/admin`，用这个账号登录

### 3. 填写配置

编辑 [`config.js`](config.js)：

```js
window.SUPABASE_CONFIG = {
  url: 'https://<你的项目>.supabase.co',
  anonKey: 'sb_publishable_...'
};
```

`anonKey` 是公开密钥，安全性由 RLS 保证，可以放心放在前端。

### 4. 本地预览

项目是纯静态页面，任意静态服务器即可：

```bash
python3 -m http.server 8000
# 打开 http://127.0.0.1:8000
```

### 5. 部署

推送到 GitHub 后由 Cloudflare Pages 自动构建，或直接把整个目录拖到任意静态托管。

---

## 四、重要：关闭自助注册

本项目**只需要管理员账号**，不需要任何公开注册入口。
请在 Supabase 控制台关闭：

> `Authentication` → `Sign In / Providers` → 关闭 **Allow new users to sign up** → `Save changes`

验证方式（应返回 422）：

```bash
curl -X POST "https://<项目>.supabase.co/auth/v1/signup" \
  -H "apikey: <anonKey>" -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","password":"Test123456!"}'
# {"code":422,"error_code":"signup_disabled","msg":"Signups not allowed for this instance"}
```

---

## 五、数据表结构

| 表 | 作用 | 谁可写 |
|---|---|---|
| `questions` | 题目 | 匿名只读（`is_active=true`），登录用户可增删改 |
| `question_options` | 选项，`sort_order` 决定 A/B/C/D | 匿名只读，登录用户可写 |
| `responses` | 一次完整的答题会话 | 匿名可插入 |
| `answers` | 每题一条，记录两次选择 | 匿名可插入 |

辅助对象：

- `get_question_counts(question_id)` —— 统计函数，按**第二次选择**聚合
- `answer_comparison` —— 视图，把两次选择的索引翻译成选项文字，并算出 `changed`

### 关于写入的两点注意

1. **作答不会回查插入结果**。`submit()` 在前端用 `crypto.randomUUID()` 生成 `responses.id`，
   插入时不带 `.select()`。因为匿名角色对 `responses` 只有 INSERT 权限，一旦要求返回数据
   （`Prefer: return=representation`）就会触发 RLS 报错 `42501`。
2. **管理员登录后可编辑删除**。相关策略是 `to authenticated`，
   意味着只要是登录状态就能管理题目——请勿开启公开注册，否则任何人都能拿到这个权限。

---

## 六、项目结构

```
.
├── index.html          答题端页面
├── app.js              答题端逻辑（三页循环状态机）
├── admin.html          管理端页面
├── admin.js            管理端逻辑（增删改题目 + 饼图统计）
├── styles.css          两端共用样式
├── config.js           Supabase URL 与 anonKey
├── supabase.sql        建表、RLS、统计函数、对比视图
├── vendor/
│   └── supabase.js     本地化的 supabase-js（避免 CDN 超时）
└── docs/images/        README 配图
```

---

## 七、踩过的坑（请勿回退）

这些是实际修复过的问题，改动时注意别改回去：

| 问题 | 原因 | 正确做法 |
|---|---|---|
| 页面一直卡在「正在载入」 | `app.js` 里 `const supabase` 与 SDK 的全局 `var supabase` 重名，整份脚本语法报错不执行 | 客户端变量必须叫 `db` |
| 页面空白无任何提示 | 从 CDN 加载 supabase-js，国内网络常超时 | 使用 `vendor/supabase.js` 本地文件 |
| 提交后数据没进库 | `.insert().select()` 触发 RLS 的 SELECT 校验 | 前端生成 UUID，不带 `.select()` |
| 统计数字是假的 | 查不到数据时用 `Math.random()` 兜底 | 已移除，无数据就是 0 |
| 统计分布随机 | 按第一次选择统计 | 改为按第二次选择统计 |
| 按钮左右横跳 | 统计页没有复用 `.actions` 容器 | 统一右对齐 |

---

## 八、常见问题

**参与者能看到「从众」「多数意见」之类的字眼吗？**
不能。前端文案已全部中性化，用「选择测试」「当前选择分布」等表述。

**为什么统计页不显示百分比，只有人数？**
答题端只给人数，避免参与者过度解读；管理端的饼图才带百分比。

**多道题时，会不会只显示最后一题的统计？**
不会。现在是每题独立循环，看的是**当前这道题**的统计。

**想调整选项数量？**
前端固定四选项。若要改动，需同时修改 `admin.js` 的表单（`[1,2,3,4]` 处）和 `questions.options` 的渲染逻辑。

---

## License

MIT
