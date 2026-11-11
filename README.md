# 匿名调研问卷

## 管理员账号

管理员账号不是在网站上注册，而是在 Supabase 控制台创建：

1. 打开 Supabase 项目。
2. 进入 `Authentication` → `Users`。
3. 点击 `Add user` / `Create new user`。
4. 填写管理员邮箱和密码，并确认创建。
5. 打开网站的 `/admin`，使用这个邮箱和密码登录。

## 添加题目

登录 `/admin` 后，在左侧填写题目和四个选项，点击“保存题目”。右侧选择题目后，可以查看参与者的第一次与第二次选择，以及是否修改答案。

## Supabase 初始化

先在 Supabase 的 SQL Editor 中执行 `supabase.sql`，再使用 `config.js` 中的项目 URL 和 publishable key 部署到 Cloudflare Pages。

