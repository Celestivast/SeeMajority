window.SUPABASE_CONFIG={
  url:'https://sctnhdjtlukuypfoeuxv.supabase.co',
  anonKey:'sb_publishable_YZlmmMg0llD25aeJ150EWA_NSoTXJPP',

  // Turnstile 的 Site Key 是公开的，可以放在前端
  turnstileSiteKey:'0x4AAAAAAGbCGcrzyNPl-YfQ',

  // 提交走 Edge Function：服务端校验人机验证后再写库
  // Secret Key 只配置在 Supabase 的 secrets 里，绝不写进本文件
  submitEndpoint:'https://sctnhdjtlukuypfoeuxv.supabase.co/functions/v1/submit-response'
};
