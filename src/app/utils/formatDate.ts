/**
 * 统一标准时间格式化工具：严格输出 YYYY-MM-DD HH:mm:ss（两位补零）
 * 避免 toLocaleString('zh-CN') 产出不补零斜杠格式导致字符串倒序排序错乱。
 */
export function formatDateTime(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
