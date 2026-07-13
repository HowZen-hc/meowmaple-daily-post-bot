// ====== 通知設定範本 ======
// 使用方式：複製本檔為 config.js，再填入你的 webhook 網址。
//   cp config.example.js config.js
// config.js 已被 .gitignore 忽略，不會上傳（避免公開 repo 洩漏 webhook 網址）。
module.exports = {
  // Discord webhook 網址：頻道設定 → 整合 → Webhook → 複製網址，貼在這裡。
  // 留空時，通知功能會自動略過（不影響推文本身）。
  discordWebhookUrl: '',

  // 成功也通知（心跳）：true = 每天跑成功也回報，你就能看出「誰的電腦沒開」。
  notifyOnSuccess: true,

  // 程式端自我節流：同一台機器每小時最多送幾則通知，避免壞掉狂送打爆頻道。
  maxNotifiesPerHour: 10,
};
